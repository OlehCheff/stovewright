// Екран: тексти двома мовами, підписи, одиниці, доступність, будова сторінки. Що робить кожна кнопка, перевіряє браузер (npm run smoke).
// Лише цей файл: node tests/ui.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, base, uiCell, readApp, JS_FILES, UI_FILES, UI, CODE_BOM, threeStub } from './helper.mjs';
import { PhysicsModel, compareOutlets } from '../js/physics-model.js';
import {
  OPERATION_PRESETS, MODEL_PRESETS, defaultConfig, OPERATION_MODES, CONFIG_SCHEMA, normalizeConfig, INTAKE_MIN_STOP_PCT, applyModelPreset,
  validateConfig, applyModeAir, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { PURPOSES, OVERSIZE_RATIO, evaluateRoom } from '../js/room.js';
import { configSnapshot } from '../js/calibration.js';
import { computeTestBurnCore, checkTestBurnPlausibility } from '../js/test-burn.js';
import { buildBOM, bomToCsv, buildDrawingSVG } from '../js/bom.js';
import { MODEL_TEMPS, USER_TEMPS, HIDDEN_TEMP_METRICS } from '../js/temperatures.js';
import { STR, TB_TXT, WARN_TXT, WARN_ARG, VALIDATION_TXT, OUTLET_TXT, TOUR } from '../js/i18n.js';
import * as TH from '../js/thresholds.js';

// 46. Кожен ПАРАМЕТРИЗОВАНИЙ текст попередження знає, яке поле метрик у нього
// підставляти. Раніше код екрана вгадував: невідомий код отримував m.draftPa, і
// CONNECTOR_LONG показував «патрубок 21 см > 40 см» замість 150 см.
{
  const metrics = PhysicsModel.evaluate(designInternals(normalizeConfig(clone(defaultConfig)))).metrics;
  for (const l of ['uk', 'en']) {
    const missing = Object.entries(WARN_TXT[l]).filter(([code, v]) => typeof v === 'function' && !WARN_ARG[code]).map(([code]) => code);
    ok(missing.length === 0, `every parameterised WARN_TXT.${l} entry has a WARN_ARG mapping`, JSON.stringify(missing));
  }
  const unknownField = Object.entries(WARN_ARG).filter(([, field]) => metrics[field] === undefined).map(([code, field]) => `${code}->${field}`);
  ok(unknownField.length === 0, 'every WARN_ARG field actually exists in the metrics', JSON.stringify(unknownField));
  const orphan = Object.keys(WARN_ARG).filter((code) => typeof WARN_TXT.uk[code] !== 'function');
  ok(orphan.length === 0, 'WARN_ARG has no entries for non-parameterised codes', JSON.stringify(orphan));
  // Кожен код, який модель реально видає, має текст в обох мовах.
  const emitted = new Set();
  for (const name of ['ws1', 'ws10']) for (const mode of ['low', 'medium', 'overnight']) {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(c, mode); c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 150; designInternals(c);
    for (const wn of PhysicsModel.evaluate(c).warnings) emitted.add(wn.code);
  }
  const noText = [...emitted].filter((code) => !WARN_TXT.uk[code] || !WARN_TXT.en[code]);
  ok(noText.length === 0, 'every warning the model emits has text in both languages', JSON.stringify({ emitted: [...emitted], noText }));
  ok(emitted.has('CONNECTOR_LONG'), 'the 150 cm connector sweep really emits CONNECTOR_LONG');
  const connMetric = PhysicsModel.evaluate({ ...designInternals(normalizeConfig(clone(defaultConfig))), chimney: { ...defaultConfig.chimney, outlet: 'rear', connectorLengthCm: 150 } }).metrics;
  ok(WARN_TXT.uk.CONNECTOR_LONG(connMetric[WARN_ARG.CONNECTOR_LONG]).includes('150'), 'CONNECTOR_LONG text reports the connector length, not the draft', WARN_TXT.uk.CONNECTOR_LONG(connMetric[WARN_ARG.CONNECTOR_LONG]));
}

// 53. i18n: нові ключі й коди є в ОБОХ словниках і рендеряться без сміття,
// а кожен data-i18n у index.html має переклад.
{
  for (const l of ['uk', 'en']) {
    for (const k of ['bottomIntake', 'intakeAreaLbl', 'intakePathLbl', 'airModeHint']) {
      ok(typeof STR[l][k] === 'string' && STR[l][k].length > 2, `new UI key ${k} exists in ${l}`);
    }
    ok(typeof WARN_TXT[l].SECONDARY_INTAKE_LOW === 'function' && !/undefined|NaN/.test(WARN_TXT[l].SECONDARY_INTAKE_LOW(12)), `SECONDARY_INTAKE_LOW renders in ${l}`);
    for (const code of ['BOTTOM_INTAKE_NO_ROOM', 'BOTTOM_INTAKE_CHOKED']) {
      const fn = VALIDATION_TXT[l][code];
      ok(typeof fn === 'function' && !/undefined|NaN/.test(fn({ legs: 2, need: 4.5, area: 12, holes: 18 })), `${code} renders in ${l}`);
    }
  }
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  ok(!cyr.test(`${STR.en.bottomIntake}${STR.en.airModeHint}${WARN_TXT.en.SECONDARY_INTAKE_LOW(5)}${VALIDATION_TXT.en.BOTTOM_INTAKE_NO_ROOM({ legs: 2, need: 4.5 })}`), 'EN texts have no Cyrillic');
  const html = readApp('index.html');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  const missing = [...new Set(keys)].filter((k) => !STR.uk[k] || !STR.en[k]);
  ok(keys.length > 20 && missing.length === 0, 'every data-i18n key in index.html exists in both dictionaries', JSON.stringify(missing));
}

// ---------- Фаза 1b: безпека UI (екранування, журнал, тости, WebGL, SRI) ----------
{
  const { esc, html, raw, setHtml, writeHtml, isSafeHtml } = await import('../js/html.js');
  const { parseJournal, appendEntry, JOURNAL_MAX, csvField, csvDate } = await import('../js/journal.js');
  const { createToaster } = await import('../js/toast.js');

  // --- esc / html`` / raw ---
  const evil = `"><img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'\`&`;
  const escaped = esc(evil);
  ok(!/[<>"'`]/.test(escaped) && escaped.includes('&lt;img') && escaped.includes('&amp;'), 'esc() removes every markup-significant character');
  ok(esc(null) === '' && esc(undefined) === '' && esc(0) === '0' && esc(12.5) === '12.5', 'esc() is safe for null/undefined/numbers');
  const frag = html`<li class="${evil}">${evil}</li>`;
  ok(isSafeHtml(frag) && !String(frag).includes('<img') && !String(frag).includes('<script') && String(frag).startsWith('<li class="&quot;&gt;&lt;img') && String(frag).endsWith('</li>'), 'html`` escapes interpolations in both content and attribute position');
  ok(String(html`<b>${html`<i>${'<x>'}</i>`}</b>`) === '<b><i>&lt;x&gt;</i></b>', 'nested html`` is not double-escaped, its own values are escaped');
  ok(String(html`${[html`<i>${'a&b'}</i>`, '<s>']}`) === '<i>a&amp;b</i>&lt;s&gt;', 'arrays join: SafeHtml parts kept, plain strings escaped');
  ok(String(html`${raw('<b>x</b>')}`) === '<b>x</b>' && String(html`${'<b>x</b>'}`) === '&lt;b&gt;x&lt;/b&gt;', 'raw() is the only way to keep markup');
  const fakeEl = { innerHTML: '' };
  setHtml(fakeEl, '<img src=x onerror=1>');
  ok(fakeEl.innerHTML === '&lt;img src=x onerror=1&gt;', 'setHtml() with a plain string renders it as text, not markup');
  setHtml(fakeEl, html`<b>${'<i>'}</b>`);
  ok(fakeEl.innerHTML === '<b>&lt;i&gt;</b>', 'setHtml() with html`` keeps the template markup and escapes the data');
  let written = '';
  writeHtml({ write: (x) => { written += x; } }, '<script>1</script>');
  ok(written === '&lt;script&gt;1&lt;/script&gt;', 'writeHtml() escapes plain strings too');

  // --- журнал: толерантний розбір і не мовчазне обрізання ---
  ok(parseJournal(null).length === 0 && parseJournal('{broken').length === 0 && parseJournal('{"a":1}').length === 0 && parseJournal('"x"').length === 0, 'parseJournal: junk (null, bad JSON, object, string) gives an empty journal instead of throwing');
  ok(parseJournal('[1,"a",null,[2],{"mode":"low"}]').length === 1, 'parseJournal keeps only object entries');
  const fullLog = Array.from({ length: JOURNAL_MAX }, (_, i) => ({ ts: i }));
  const ap = appendEntry(fullLog, { ts: 999 });
  ok(ap.log.length === JOURNAL_MAX && ap.dropped.length === 1 && ap.dropped[0].ts === 0 && ap.log[JOURNAL_MAX - 1].ts === 999 && ap.all.length === JOURNAL_MAX + 1, 'appendEntry on a full journal drops exactly the oldest entry and reports it (nothing is lost silently)');
  const ap2 = appendEntry(fullLog.slice(0, 5), { ts: 1 });
  ok(ap2.dropped.length === 0 && ap2.log.length === 6, 'appendEntry below the limit drops nothing');

  // --- CSV: недовірені поля журналу ---
  ok(csvField('a,b') === '"a,b"' && csvField('say "hi"') === '"say ""hi"""' && csvField('l1\nl2') === '"l1\nl2"' && csvField(null) === '' && csvField(12.5) === '12.5' && csvField(-3) === '-3', 'csvField quotes commas, quotes and newlines (RFC 4180) and leaves numbers alone');
  ok(csvField('=HYPERLINK("x")') === `"'=HYPERLINK(""x"")"` && csvField('+1') === "'+1" && csvField('-1+2') === "'-1+2" && csvField('@SUM(A1)') === "'@SUM(A1)", 'csvField neutralises spreadsheet formulas (= + - @) with a leading apostrophe');
  ok(csvDate(0) === '1970-01-01T00:00:00.000Z' && csvDate('x') === '' && csvDate(NaN) === '' && csvDate(1e20) === '' && csvDate(undefined) === '', 'csvDate returns "" for invalid timestamps instead of throwing RangeError');

  // --- тости: таймер, заміна, дія, пауза (фейковий DOM і таймери, без годинника) ---
  const mkEl = (tag) => ({
    tag, children: [], listeners: {}, className: '', textContent: '', removed: false, focused: false,
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(n, f) { this.listeners[n] = f; },
    remove() { this.removed = true; },
    focus() { this.focused = true; },
    querySelector() { return this.children.find((c) => c.tag === 'button') || null; },
  });
  const rootEl = mkEl('div'); rootEl.appendChild = function (c) { this.children.push(c); return c; };
  const timers = new Map(); let tid = 0;
  const tst = createToaster(rootEl, { doc: { createElement: mkEl }, setT: (f, ms) => { timers.set(++tid, { f, ms }); return tid; }, clearT: (id) => timers.delete(id) });
  const closes = [];
  tst.show({ message: 'one', autoMs: 9000, onClose: (r) => closes.push('one:' + r), actions: [{ label: 'Undo' }] });
  ok(tst.isOpen() && timers.size === 1 && [...timers.values()][0].ms === 9000, 'toast arms a single auto-dismiss timer of the requested length');
  const first = rootEl.children[0];
  first.listeners.mouseenter();
  ok(timers.size === 0, 'hovering a toast pauses its timer (WCAG 2.2.1)');
  first.listeners.mouseleave();
  ok(timers.size === 1, 'leaving the toast re-arms the timer');
  tst.show({ message: 'two', autoMs: 0, focusFirst: true, onClose: (r) => closes.push('two:' + r), actions: [{ label: 'No' }, { label: 'Yes', primary: true, onClick: () => closes.push('yes-clicked') }] });
  ok(first.removed && closes.join() === 'one:replaced' && timers.size === 0, 'a new toast replaces the old one (reason "replaced") and a sticky toast (autoMs 0) arms no timer');
  const second = rootEl.children[1];
  ok(second.children[1].focused, 'confirm toast puts focus on its first (safe) button');
  second.children[2].listeners.click();
  ok(closes.join() === 'one:replaced,two:action,yes-clicked' && !tst.isOpen() && second.removed, 'clicking an action closes the toast first, then runs the action');
  let langNow = 'uk';
  tst.show({ message: () => 'msg-' + langNow, autoMs: 0, actions: [{ label: () => 'ok-' + langNow }] });
  const tr = rootEl.children[rootEl.children.length - 1];
  langNow = 'en'; tst.retranslate();
  ok(tr.children[0].textContent === 'msg-en' && tr.children[1].textContent === 'ok-en', 'retranslate() re-evaluates message and button labels of the open toast');
  tst.dismiss();
  tst.show({ message: 'x', autoMs: 5, actions: [] });
  [...timers.values()][0].f();
  ok(!tst.isOpen(), 'the auto-dismiss timer closes the toast');
  tst.show({ message: 'keep', autoMs: 0, actions: [{ label: 'CSV', keepOpen: true, onClick: () => closes.push('csv') }] });
  rootEl.children[rootEl.children.length - 1].children[1].listeners.click();
  ok(tst.isOpen() && closes.at(-1) === 'csv', 'keepOpen action (CSV export) leaves the toast on screen');

  // --- статична перевірка: жодного небезпечного sink-а поза js/html.js ---
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(])\/\/.*$/gm, '$1');
  // Повертає список порушень у вихідному тексті (порожній = чисто).
  function findUnsafeSinks(src, { allowRaw = [] } = {}) {
    const code = stripComments(src);
    const bad = [];
    const rules = [
      [/\.(inner|outer)HTML\s*\+?=(?!=)/, 'direct innerHTML/outerHTML assignment'],
      [/insertAdjacentHTML\s*\(/, 'insertAdjacentHTML'],
      [/\.write(ln)?\s*\(/, 'document.write'],
      [/\beval\s*\(|new\s+Function\s*\(/, 'eval / new Function'],
      [/setHtml\s*\(\s*[^,()]+,\s*[`'"]/, 'setHtml() given a raw string/template instead of html``'],
      [/setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|\bsrcdoc\b|\bDOMParser\b/, 'other HTML-parsing sink'],
      [/\[\s*['"`](inner|outer)/i, 'bracket access to innerHTML/outerHTML'],
      [/\[\s*['"`][A-Za-z]*['"`]\s*\+/, 'computed property name built by concatenation'],
    ];
    for (const [re, label] of rules) if (re.test(code)) bad.push(label);
    // raw() дозволений лише в конкретному РЯДКУ (весь рядок має збігтися з allow-list, а не
    // лише ім'я змінної): те саме raw(li) деінде не проходить.
    for (const m of code.matchAll(/\braw\(([^)]*)\)/g)) {
      const ls = code.lastIndexOf('\n', m.index) + 1;
      const le = code.indexOf('\n', m.index);
      const line = code.slice(ls, le === -1 ? code.length : le).trim();
      if (!allowRaw.some((re) => re.test(line))) bad.push('raw() outside allow-list: ' + m[0].slice(0, 40));
    }
    return bad;
  }
  // Самоперевірка сканера: він має ловити саме те, що було вразливістю.
  ok(findUnsafeSinks('el.innerHTML = `<b>${x}</b>`;').length === 1, 'sink scanner flags an innerHTML template assignment');
  ok(findUnsafeSinks('el.innerHTML += x').length === 1 && findUnsafeSinks('a.insertAdjacentHTML("beforeend", x)').length === 1 && findUnsafeSinks('w.document.write(x)').length === 1, 'sink scanner flags innerHTML+=, insertAdjacentHTML and document.write');
  ok(findUnsafeSinks('setHtml(el, `<b>${x}</b>`)').length === 1 && findUnsafeSinks('setHtml(el, html`<b>${x}</b>`)').length === 0, 'sink scanner flags setHtml() with a plain template but accepts html``');
  ok(findUnsafeSinks('const a = raw(user)').length === 1 && findUnsafeSinks('// el.innerHTML = x\nconst b = 1; /* document.write(x) */').length === 0, 'sink scanner flags unlisted raw() and ignores comments');
  ok(findUnsafeSinks('ul["inner"+"HTML"] = x').length >= 1 && findUnsafeSinks("ul['innerHTML'] = x").length >= 1 && findUnsafeSinks('ul.setHTMLUnsafe(x)').length === 1 && findUnsafeSinks('el.srcdoc = x').length === 1 && findUnsafeSinks('new DOMParser()').length === 1, 'sink scanner flags bracket/concatenated innerHTML, setHTMLUnsafe, srcdoc and DOMParser');
  const RAW_ALLOW = {
    // TOUR: статичні константи i18n.js (весь рядок, не лише ім'я змінної)
    'js/ui/panel.js': [/^setHtml\(byId\('tourList'\), html`\$\{TOUR\[lang\]\.map\(\(li\) => html`<li>\$\{raw\(li\)\}<\/li>`\)\}`\);$/],
    // друк: статичний скрипт звіту (зі знімком і без)
    'js/ui/documents.js': [/^const printJs = picture \? raw\(`<script>document\.getElementById\('repImg'\)[^`]*`\) : raw\('<script>window\.print\(\)<\\\/script>'\);$/],
  };
  for (const f of JS_FILES.filter((x) => x !== 'js/html.js')) {
    const bad = findUnsafeSinks(readApp(f), { allowRaw: RAW_ALLOW[f] });
    ok(bad.length === 0, `${f}: no unescaped HTML sinks`, bad.join('; '));
  }
  const htmlSrc = stripComments(readApp('js/html.js'));
  ok((htmlSrc.match(/\.innerHTML\s*=/g) || []).length === 1 && (htmlSrc.match(/\.write\(/g) || []).length === 1, 'js/html.js is the ONLY place with an innerHTML assignment and a document.write (one each)');

  // --- i18n: кожен ключ, названий у коді екрана, є в обох мовах ---
  // Ключі стоять у t(…) і в діях, що самі показують текст. У t(…) бувають умови й таблиці, тож беремо всі слова в лапках, крім тих, з
  // якими щось порівнюють. Складені ключі (shareErr_…) перевіряє браузер: назва ключа на екрані там - помилка.
  const code = stripComments(UI), named = new Set();
  for (const [, ...keys] of code.matchAll(/\b(?:offerUndo|withUndo|showNotice|confirmThen)\('(\w+)'(?:, '(\w+Yes)')?/g)) for (const key of keys) if (key) named.add(key);
  for (const { index } of code.matchAll(/\bt\(/g)) {
    let end = index + 2;
    for (let depth = 1; depth; end++) depth += { '(': 1, ')': -1 }[code[end]] ?? 0;
    for (const [, key] of code.slice(index, end).replace(/[!=]== '\w*'/g, '').matchAll(/'(\w+)'/g)) named.add(key);
  }
  const missingKeys = [...named].filter((k) => !(STR.uk[k] && STR.en[k]));
  ok(named.size > 90 && missingKeys.length === 0, 'кожен ключ тексту з коду екрана є в обох мовах', JSON.stringify([named.size, missingKeys]));
  const newEn = ['undoBtn', 'confirmCancel', 'csvBtn', 'confirmResetMsg', 'confirmResetYes', 'confirmClearLogMsg', 'confirmClearLogYes', 'undoReset', 'undoClearLog', 'undoImport', 'undoPreset', 'undoFitRoom', 'undoRedesign', 'undoCalReset', 'undoCalibrate', 'undoRestored', 'journalTruncated', 'webglUnavailable', 'webglDisabledReason'].map((k) => STR.en[k]).join(' ');
  ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(newEn), 'new English UI strings contain no Cyrillic');
  const allowRaw = RAW_ALLOW['js/ui/panel.js'];
  ok(findUnsafeSinks('setHtml(byId(\'tourList\'), html`${TOUR[lang].map((li) => html`<li>${raw(li)}</li>`)}`);', { allowRaw }).length === 0 && findUnsafeSinks('setHtml(ul, html`<li>${raw(li)}</li>`);', { allowRaw }).length === 1, 'raw(li) is allowed only on the TOUR line, the same variable name elsewhere is flagged');
  ok(STR.uk.journalTruncated.includes('${max}') && STR.en.journalTruncated.includes('${max}'), 'journalTruncated carries the ${max} placeholder in both languages');

  // --- index.html: SRI і 3D-елементи ---
  const indexSrc = readApp('index.html');
  const importmap = JSON.parse(indexSrc.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const threeBase = importmap.imports['three/addons/'].replace('examples/jsm/', '');
  ok(/three@\d+\.\d+\.\d+\//.test(threeBase) && importmap.imports.three.startsWith(threeBase), 'three is pinned to an exact version in the importmap (no @latest / ranges)');
  const integ = importmap.integrity || {};
  const needed = [importmap.imports.three, ...['controls/OrbitControls.js', 'exporters/GLTFExporter.js', 'exporters/STLExporter.js', 'utils/TextureUtils.js'].map((x) => importmap.imports['three/addons/'] + x)];
  ok(needed.every((u) => /^sha384-[A-Za-z0-9+/]{64}$/.test(integ[u] || '')), 'importmap integrity has a sha384 for three.module.js and every examples/jsm module that is loaded', needed.filter((u) => !integ[u]).join(','));
  // Усі three/addons/... імпорти мають хеш (щоб новий імпорт без SRI не пройшов).
  const addonImports = new Set();
  for (const f of JS_FILES) for (const m of readApp(f).matchAll(/['"]three\/addons\/([^'"]+)['"]/g)) addonImports.add(importmap.imports['three/addons/'] + m[1]);
  ok(addonImports.size > 0 && [...addonImports].every((u) => integ[u]), 'every three/addons module imported by the app has an SRI hash', [...addonImports].filter((u) => !integ[u]).join(','));
  const preloads = [...indexSrc.matchAll(/<link rel="modulepreload" href="([^"]+)" integrity="([^"]+)"/g)];
  ok(preloads.length >= 2 && preloads.every((m) => integ[m[1]] === m[2]), 'modulepreload links carry the same hash as the importmap (fallback for browsers without importmap integrity)');
  const needs3d = [...indexSrc.matchAll(/<[a-z]+[^>]*\bid="([A-Za-z0-9_]+)"[^>]*\bdata-needs-3d/g)].map((m) => m[1]);
  ok(['viewMode', 'toggleDoor', 'toggleExplode', 'screenshot', 'exportGltf', 'exportStl', 'cameraFov', 'showSection'].every((id) => needs3d.includes(id)), '3D-only controls are marked data-needs-3d (disabled when WebGL is missing)');
  ok(!['operationMode', 'exportBom', 'exportDrawing', 'exportDxf', 'shareConfig', 'langToggle', 'fitRoom', 'saveJson', 'resetConfig'].some((id) => needs3d.includes(id)), 'calculation/export/share controls are NOT disabled without WebGL');
  ok(/id="toasts"[^>]*role="status"[^>]*aria-live="polite"/.test(indexSrc), 'toast container is an accessible live region (role=status, aria-live=polite)');
  ok(/const renderer = createRenderer\(\)/.test(UI) && /try\s*\{\s*const r = new THREE\.WebGLRenderer/.test(UI), 'WebGLRenderer is created inside try/catch (no top-level throw)');
}

// B. Кластер «статуси»: один вердикт, пороги з констант, Φ-датчик = список «Проблеми».
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const names = Object.keys(MODEL_PRESETS);
  // (1) configVerdict: чиста логіка
  const V = TH.configVerdict;
  ok(V({ errors: [], warnings: [] }, []).level === 'ok', 'verdict: порожньо -> ok');
  ok(V({ errors: [], warnings: [] }, [{ level: 'info' }]).level === 'ok', 'verdict: info не знімає «ok»');
  ok(V({ errors: [], warnings: [] }, [{ level: 'warn' }]).level === 'warn', 'verdict: physics warn -> warn');
  ok(V({ errors: [], warnings: [{}] }, []).level === 'warn', 'verdict: geometry warning -> warn');
  ok(V({ errors: [], warnings: [] }, [], 2).level === 'warn', 'verdict: fitIssues -> warn');
  ok(V({ errors: [], warnings: [] }, [{ level: 'warn' }, { level: 'danger' }]).level === 'danger', 'verdict: danger переважає warn');
  ok(V({ errors: [{}], warnings: [] }, [{ level: 'danger' }]).level === 'error', 'verdict: errors переважають danger');
  // (2) інваріант на 50 клітинках: «ok» => жодних errors/danger/warn; danger у списку => не «ok»
  const bad = []; let sawDanger = 0; let roomNotOk = 0;
  for (const n of names) for (const m of MODES) {
    const { cfg, e } = uiCell(n, m);
    const val = validateConfig(cfg);
    const v = V(val, e.warnings, 0, evaluateRoom(cfg).status);
    const hasDanger = e.warnings.some((w) => w.level === 'danger');
    const hasWarn = e.warnings.some((w) => w.level === 'warn');
    if (hasDanger) sawDanger++;
    if (hasDanger && (v.level === 'ok' || v.level === 'warn')) bad.push(`${n}/${m}:danger->${v.level}`);
    if (v.level === 'ok' && (hasDanger || hasWarn || !val.valid)) bad.push(`${n}/${m}:ok-but-issues`);
    const rs = evaluateRoom(cfg).status;
    if (rs !== 'ok') roomNotOk++;
    if (rs !== 'ok' && v.level === 'ok') bad.push(`${n}/${m}:ok-but-room-${rs}`);
  }
  ok(sawDanger > 0 && roomNotOk > 0 && bad.length === 0, 'verdict: банер «коректна» ніколи не поруч із danger/warn/«піч завелика|замала» у 50 клітинках', JSON.stringify({ sawDanger, bad: bad.slice(0, 4) }));
  // Одна оцінка (assess) для екрана й друку; посадки деталей у ній - лише тут: жодна готова модель із будь-яким повзунком їх не дає, тож у браузері цього не видно.
  ok(UI.split('configVerdict(').length === 2 && UI.includes('verdict: configVerdict(validation, physics.warnings, bom?.fitIssues, room?.status)') && /assess\(\)/.test(readApp('js/ui/documents.js')) && !/\.valid\b/.test(UI), 'банер, «Проблем не виявлено» і друк - з одного вердикту: геометрія, фізика, посадки деталей, приміщення');
  for (const l of ['uk', 'en']) ok(['validConfigNotes', 'validConfigDanger', 'validConfigErrors', 'noPhysicsWarnings'].every((k) => STR[l][k]), `ключі вердикту є в ${l}`);

  // (3) Φ-датчик <=> MIX_* у списку: «ризик» (tone warn) рівно тоді, коли попередження є
  const cells = names.flatMap((n) => MODES.map((m) => ({ n, m, e: uiCell(n, m).e })));
  for (const n of ['ws1', 'ws5', 'ws10']) for (const m of MODES) {
    const base0 = uiCell(n, m).cfg;
    for (const w of [10, 40, 100]) for (const p of [10, 50, 95]) {
      const cfg = clone(base0); cfg.airWash.intakePct = w; cfg.primaryAir.openPct = p;
      cells.push({ n, m, e: PhysicsModel.evaluate(cfg) });
    }
  }
  const badPhi = [];
  for (const { n, m, e } of cells) {
    const st = TH.phiGaugeState(e.metrics.equivalenceRatio2, m);
    const rich = e.warnings.some((w) => w.code === 'MIX_RICH');
    const lean = e.warnings.some((w) => w.code === 'MIX_LEAN');
    if ((st.key === 'phiRich') !== rich || (st.key === 'phiLean') !== lean || (st.tone === 'warn') !== (rich || lean)) badPhi.push(`${n}/${m}:phi=${e.metrics.equivalenceRatio}:${st.key}:${rich}/${lean}`);
  }
  ok(badPhi.length === 0, 'Φ-датчик каже «ризик»/«забагато повітря» лише коли в «Проблемах» є MIX_RICH/MIX_LEAN (і навпаки)', JSON.stringify(badPhi.slice(0, 4)));
  ok(TH.phiGaugeState(0.61, 'overnight').key === 'phiModeRich' && TH.phiGaugeState(0.32, 'start-up').key === 'phiModeOpen', 'Φ-датчик: overnight/start-up навмисні режими без «ризик»');
  ok(TH.phiGaugeState(0.51, 'low').tone === 'soft' && TH.phiGaugeState(0.37, 'medium').tone === 'soft' && TH.phiGaugeState(0.45, 'medium').tone === 'ok', 'Φ-датчик: буфер 0.35–0.4 / 0.5–0.55 нейтральний, зона зелена');

  // (4) Числа в текстах = константи, КОЖЕН код за власним очікуваним набором (а не спільним Set):
  // підміна «58» на інше дозволене число (напр. 40) тепер ловиться.
  const S = (...v) => new Set(v.map(String));
  const expectedWarn = {
    OVERHEAT_RISK: S(TH.STEEL_THIN_MM), STEEL_OVERHEAT: S(TH.STEEL_THIN_MM), INEFFICIENT_MODE: S(TH.EFFICIENCY_LOW_PCT),
    SECONDARY_SLIDE_LOW: S(INTAKE_MIN_STOP_PCT), SECONDARY_INTAKE_LOW: S(INTAKE_MIN_STOP_PCT), CREOSOTE_RISK: S(TH.CREOSOTE_WARN_C), CONNECTOR_LONG: S(TH.CONNECTOR_MAX_CM),
  };
  const expectedStr = {
    phiInBand: S(), phiRich: S(), phiLean: S(), phiRichSoft: S(), phiModeRich: S(), phiLeanSoft: S(), phiModeOpen: S(),
    bomCut: S(TH.BLANK_ALLOWANCE_PCT), roomOversized: S(),
  };
  const numsOf = (str) => (String(str).replace(/Φ=\S+/g, '').match(/\d+(?:\.\d+)?/g) || []);
  const stray = []; let checked = 0;
  for (const l of ['uk', 'en']) {
    const texts = [];
    for (const [code, v] of Object.entries(WARN_TXT[l])) texts.push([`WARN.${code}`, typeof v === 'function' ? v(123457) : v, expectedWarn[code] || S()]);
    texts.push(['VAL.CONNECTOR_LONG', VALIDATION_TXT[l].CONNECTOR_LONG({ length: 123457 }), S(TH.CONNECTOR_MAX_CM)]);
    for (const [k, exp] of Object.entries(expectedStr)) texts.push([k, STR[l][k], exp]);
    texts.push(['TB_HOURS_SHORT', TB_TXT[l].TB_HOURS_SHORT({ hours: 123457, min: TH.TB_BURN_HOURS_MIN }), S(TH.TB_BURN_HOURS_MIN)]);
    for (const [k, txt, exp] of texts) { checked++; for (const nn of numsOf(txt)) if (nn !== '123457' && !exp.has(nn)) stray.push(`${l}.${k}:${nn}`); }
  }
  ok(stray.length === 0 && checked > 20, 'числа в текстах порогів = очікувані константи КОЖНОГО коду (62 vs 58, 40 vs 58 тощо)', JSON.stringify(stray));
  // TB_TXT: числа лише з values - жодних захардкоджених у шаблонах (крім фізичної межі 100 %)
  const tbStray = [];
  for (const l of ['uk', 'en']) for (const [code, fn] of Object.entries(TB_TXT[l])) {
    const v = { eff: 123457, max: 123457, kg: 123457, glass: 123457, top: 123457, hours: 123457, min: 123457, fuelKw: 123457, grossKw: 123457, ratio: 123457, measuredKw: 123457, predictedKw: 123457 };
    for (const nn of numsOf(fn(v))) if (+nn !== 123457 && nn !== '100') tbStray.push(`${l}.${code}:${nn}`);
  }
  ok(tbStray.length === 0, 'TB_TXT: усі числа йдуть із values (поріг «100 %» = фізична межа ККД)', JSON.stringify(tbStray));
  ok(WARN_TXT.uk.INEFFICIENT_MODE.includes(`< ${TH.EFFICIENCY_LOW_PCT}%`) && WARN_TXT.en.INEFFICIENT_MODE.includes(`< ${TH.EFFICIENCY_LOW_PCT}%`), 'INEFFICIENT_MODE: текст містить поріг із константи');
  ok(WARN_TXT.uk.CREOSOTE_RISK(120).includes(`< ${TH.CREOSOTE_WARN_C}°C`) && WARN_TXT.uk.CONNECTOR_LONG(50).includes(`~${TH.CONNECTOR_MAX_CM} см`) && WARN_TXT.uk.SECONDARY_INTAKE_LOW(10).includes(`(менше ${INTAKE_MIN_STOP_PCT} %)`), 'CREOSOTE/CONNECTOR/INTAKE: тексти беруть пороги з констант');
  // Статичні повідомлення моделі збігаються з текстами uk (однакові числа).
  const diffMsg = [];
  for (const { e } of cells) for (const w of e.warnings) if (typeof WARN_TXT.uk[w.code] === 'string' && w.message !== WARN_TXT.uk[w.code]) diffMsg.push(w.code);
  ok(diffMsg.length === 0, 'статичні повідомлення моделі збігаються з WARN_TXT.uk', JSON.stringify(diffMsg.slice(0, 3)));
}

const MODES_ALL = ['start-up', 'low', 'medium', 'high', 'overnight'];
// 99. Кластер C-dead-controls: реєстр «елемент UI -> що змінює».
// Реєстр (id -> споживач):
//   catalystEnabled      -> physics (ККД +2.5 п.п., secondaryIgnitionC), 3D (stove-builder), BOM
//   catalystLightoffC    -> ПРИБРАНО зі слайдерів: T згоряння моделі (мін. ~830 °C у 50 клітинках, клемп 450)
//                           завжди вища за будь-який поріг 150..500, тож на ККД/попередження він НЕ діяв.
//                           Поле lightoffC лишилось у схемі (дефолт 260, міграція) і впливає лише на внутрішнє
//                           metrics.secondaryIgnitionC; у UI показано пояснювальну підказку (catalystLightoff).
//   woodMoisturePct      -> physics + Test Burn; loadKg/measuredBurnHours/measuredUsefulHeatKwh -> Test Burn, журнал
//   flueTempC/stoveTopTempC/glassTempC -> лише перевірка TB_TEMP_ORDER і текст-підсумок (у фізику/калібрування НЕ входять)
//   smokeOpacityPct      -> ЛИШЕ 3D-дим і текст-підсумок (на розрахунок не впливає); 0 = дим вимкнено
//   widthCm..doorHeightCm, steel*, firebrick*, chimney*, *AirPct -> геометрія/фізика/BOM
//   camera*, *Color, steelRoughness/Metalness, explodeDistanceCm -> лише 3D
//   combustion.catalyst.areaCm2 -> ПРИБРАНО (мертве поле без споживачів)
// Чи справді кожне поле щось міняє на екрані, перевіряє браузер (npm run smoke); зв'язки поле - config - хто малює - блок «Панель» у кінці.
{
  const htmlSrc = readApp('index.html');
  ok(!/catalystLightoffC|lightoffC/.test(htmlSrc + UI), 'мертвий слайдер порогу каталізатора прибрано з UI');
  ok(/не регулю/.test(STR.uk.catalystLightoff) && /not adjustable/.test(STR.en.catalystLightoff) && /data-i18n="catalystLightoff"/.test(htmlSrc), 'на місці слайдера - чесна підказка «фіксована оцінка, на результат не впливає» (uk/en)');
  // Доказ, що слайдер справді був мертвим (а отже прибрати його чесно): 3 пресети x 5 режимів, каталізатор увімкнено,
  // lightoffC 150 vs 500 - ККД, secondaryActive і набір попереджень ідентичні, CATALYST_COLD не спрацьовує.
  {
    const diffs = []; let minT = Infinity; let cold = 0;
    for (const n of ['ws1', 'ws6', 'ws10']) for (const m of MODES_ALL) {
      const lo = clone(uiCell(n, m).cfg); lo.combustion.catalyst = { enabled: true, lightoffC: 150 };
      const hi = clone(lo); hi.combustion.catalyst.lightoffC = 500;
      const a = PhysicsModel.evaluate(lo), b = PhysicsModel.evaluate(hi);
      minT = Math.min(minT, a.metrics.combustionTempC);
      if (a.warnings.some((w) => w.code === 'CATALYST_COLD') || b.warnings.some((w) => w.code === 'CATALYST_COLD')) cold++;
      if (a.metrics.efficiencyPct !== b.metrics.efficiencyPct || a.metrics.secondaryActive !== b.metrics.secondaryActive || a.metrics.catalystActive !== b.metrics.catalystActive
        || JSON.stringify(a.warnings.map((w) => w.code)) !== JSON.stringify(b.warnings.map((w) => w.code))) diffs.push(`${n}/${m}`);
    }
    ok(diffs.length === 0 && cold === 0 && minT > 500, 'поріг каталізатора 150..500 не змінює видимих результатів (T згоряння завжди > 500), тож слайдер прибрано', JSON.stringify({ diffs, cold, minT }));
  }

  const cc = designInternals(normalizeConfig(clone(defaultConfig)));
  cc.combustion.catalyst.enabled = true;
  const ign = [150, 260, 500].map((l) => { const x = clone(cc); x.combustion.catalyst.lightoffC = l; return PhysicsModel.evaluate(x).metrics.secondaryIgnitionC; });
  ok(ign[0] < ign[1] && ign[1] < ign[2], 'lightoffC змінює secondaryIgnitionC', JSON.stringify(ign));

  const sm = (v) => { const x = clone(defaultConfig); x.testBurn.smokeOpacityPct = v; return normalizeConfig(x).testBurn.smokeOpacityPct; };
  ok(sm(0) === 0 && sm('0') === 0 && sm(1) === 1 && sm(100) === 100 && sm(150) === 100 && sm(-5) === 0, 'smokeOpacityPct: 0 не перетворюється на 5, межі 0..100', JSON.stringify([sm(0), sm(1), sm(150), sm(-5)]));
  ok(sm(undefined) === 5 && sm(NaN) === 5 && sm('abc') === 5, 'smokeOpacityPct: відсутнє/NaN -> дефолт 5');

  const old = clone(base); old.combustion.catalyst = { enabled: true, lightoffC: 300, areaCm2: 999 };
  let migrated = null, threw = false;
  try { migrated = normalizeConfig(old); } catch { threw = true; }
  ok(!threw && !('areaCm2' in migrated.combustion.catalyst) && migrated.combustion.catalyst.lightoffC === 300 && migrated.combustion.catalyst.enabled === true, 'старий збережений catalyst.areaCm2 мовчки відкидається, решта лишається');
  ok(!('areaCm2' in base.combustion.catalyst) && !('areaCm2' in CONFIG_SCHEMA.combustion.catalyst), 'areaCm2 відсутнє в defaultConfig і схемі');

  const dictTxt = JSON.stringify([STR.uk.bomCut, STR.en.bomCut, STR.uk.bomArea, STR.en.bomArea]);
  ok(!/різу|nested|розкладк|Cut area/i.test(dictTxt) && /заготов/.test(STR.uk.bomCut) && /[Bb]lank/.test(STR.en.bomCut), 'bomCut: назва = площа заготовок із запасом, без «різу/розкладки/nested»', dictTxt);
  const bomT = buildBOM(normalizeConfig(clone(defaultConfig)), null, 'uk');
  const csvUk = bomToCsv(bomT, 'uk'), csvEn = bomToCsv(bomT, 'en');
  ok(!/Площа різу/.test(csvUk) && /Площа заготовки/.test(csvUk) && /Blank area/.test(csvEn) && !/Cut area/.test(csvEn), 'CSV BOM: заголовок колонки = площа заготовки');
  ok(new RegExp(`заготовки .* м2 \\(\\+${TH.BLANK_ALLOWANCE_PCT}% запас\\)`).test(csvUk) && new RegExp(`blanks .* m2 \\(\\+${TH.BLANK_ALLOWANCE_PCT}% allowance\\)`).test(csvEn) && !/(^|[\s,;])різ \d/.test(csvUk), 'CSV BOM: підсумок називає заготовки й запас (число з BLANK_ALLOWANCE)');
  ok(TH.BLANK_ALLOWANCE === 1.12 && TH.BLANK_ALLOWANCE_PCT === Math.round((TH.BLANK_ALLOWANCE - 1) * 100) && STR.uk.bomCut.includes(`+${TH.BLANK_ALLOWANCE_PCT}%`) && STR.en.bomCut.includes(`+${TH.BLANK_ALLOWANCE_PCT}%`) && !/const BLANK_ALLOWANCE/.test(readApp('js/bom.js')), 'запас заготовок: одна константа BLANK_ALLOWANCE (thresholds.js) для bom.js, bomCut і CSV');
  ok(bomT.totals.cutAreaM2 > bomT.totals.steelAreaM2 && Math.abs(bomT.totals.cutAreaM2 / bomT.totals.steelAreaM2 - TH.BLANK_ALLOWANCE) < 0.02, 'заготовки = площа деталей x 1.12 (запас, не розкладка)');
  const cc2 = normalizeConfig(clone(defaultConfig)); cc2.combustion.catalyst.enabled = true;
  const catRow = buildBOM(cc2, null, 'uk').parts.find((p) => /Каталітичний/.test(p.name));
  ok(catRow && !/cell\/cm/.test(catRow.note || ''), 'BOM каталізатора не вигадує щільність комірок (cellsPerCm2 не існує)');
  ok(STR.uk.smokeShort && STR.en.smokeShort && /3D/.test(STR.uk.smokeHint) && /3D/.test(STR.en.smokeHint) && !/прогріву|warm-up/.test(STR.uk.smokeHint + STR.en.smokeHint), 'smokeHint/smokeShort: обидві мови, «лише 3D», без вигаданого «прогріву»');
}

// --- Фаза 2 (виправлення знахідок рецензентів): тести на кожен пункт ---
{
  const V = TH.configVerdict;
  const okVal = { errors: [], warnings: [] };
  const htmlSrc2 = readApp('index.html');

  // (1) Кімната в єдиному вердикті: verdict=ok + room=oversized більше неможливо.
  ok(V(okVal, [], 0, 'oversized').level === 'warn' && V(okVal, [], 0, 'oversized').counts.room === 1, 'verdict: room oversized -> warn (counts.room=1)');
  ok(V(okVal, [], 0, 'low').level === 'warn' && V(okVal, [], 0, 'ok').level === 'ok' && V(okVal, []).level === 'ok', 'verdict: room low -> warn; room ok/за замовчуванням -> ok');
  ok(V(okVal, [{ level: 'danger' }], 0, 'oversized').level === 'danger', 'verdict: danger переважає зауваження кімнати');
  {
    // Пара з відгуку: геометрія й фізика без зауважень, а кімната «завелика» (WS-10 medium).
    let pairs = 0; const missed = [];
    for (const n of names0()) for (const m of MODES_ALL) {
      const { cfg, e } = uiCell(n, m);
      const room = evaluateRoom(cfg);
      const without = V(validateConfig(cfg), e.warnings, 0);
      if (without.level === 'ok' && room.status === 'oversized') { pairs++; if (V(validateConfig(cfg), e.warnings, 0, room.status).level === 'ok') missed.push(`${n}/${m}`); }
    }
    ok(pairs > 0 && missed.length === 0, 'пара verdict=ok + room=oversized існує в пресетах і тепер дає «є зауваження»', JSON.stringify({ pairs, missed }));
  }
  ok(['js/ui/results.js', 'js/ui/documents.js'].every((f) => /\.\.\.roomProblem\(room\)/.test(readApp(f))), 'приміщення стоїть у списку перевірки і на екрані, і на друку');
  ok(TH.OVERSIZE_RATIO === OVERSIZE_RATIO && !/export const OVERSIZE_RATIO/.test(readApp('js/room.js')), 'OVERSIZE_RATIO живе в thresholds.js (room.js лише реекспортує)');

  // (6) Оцінка кімнати - за режимом призначення, а не за поточним режимом перемикача.
  {
    const results = MODES_ALL.map((m) => {
      const c = clone(uiCell('ws6', 'medium').cfg); applyModePreset(c, m);
      const r = evaluateRoom(c); return `${r.status}/${r.actualKw}/${r.mode}`;
    });
    ok(new Set(results).size === 1 && results[0].endsWith(`/${PURPOSES.room.mode}`), 'evaluateRoom не залежить від поточного режиму (start-up/overnight не дають «завелика/замало»)', JSON.stringify(results));
    const sauna = clone(base); sauna.room.purpose = 'sauna';
    ok(evaluateRoom(sauna).mode === PURPOSES.sauna.mode, 'evaluateRoom: режим = режим призначення (баня -> high)');
    ok(STR.uk.roomForMode && STR.en.roomForMode && /t\('roomForMode'/.test(UI), 'підпис «для режиму X» поруч із потужністю кімнати (uk/en)');
  }

  // (2)+(10) Test Burn: нереальна маса/час/потужність.
  {
    const pred = PhysicsModel.evaluate(base);
    const tb = (o) => ({ ...base.testBurn, loadMode: 'manual', loadKg: 7.8, measuredBurnHours: 7.5, ...o });
    const cs = (o) => checkTestBurnPlausibility(computeTestBurnCore(pred, tb(o)));
    const has = (list, code) => list.find((i) => i.code === code);
    // сценарій з відгуку: 30 кг, 0.1 год, 5 кВт·год
    const bad = cs({ loadKg: 30, measuredBurnHours: 0.1, measuredUsefulHeatKwh: 5 });
    ok(has(bad, 'TB_HOURS_SHORT') && has(bad, 'TB_POWER_HIGH') && has(bad, 'TB_POWER_FAR') && bad.filter((i) => i.suspect).length >= 2, 'Test Burn: 30 кг за 0.1 год і 50 кВт -> HOURS_SHORT, POWER_HIGH, POWER_FAR (підозрілі)', JSON.stringify(bad.map((i) => i.code)));
    const noMeas = cs({ loadKg: 30, measuredBurnHours: 0.1, measuredUsefulHeatKwh: 0 });
    ok(has(noMeas, 'TB_POWER_HIGH') && has(noMeas, 'TB_HOURS_SHORT') && !has(noMeas, 'TB_POWER_FAR') && !noMeas.some((i) => i.suspect), 'Test Burn: без вимірювання теж попереджає про масу/час, але запису це не стосується');
    ok(cs({ measuredUsefulHeatKwh: 7.8 * pred.metrics.woodEnergyKwhKg * 0.7 }).length === 0, 'Test Burn: нормальний ввід лишається без попереджень');
    const fuelP = (kg, h) => kg * pred.metrics.woodEnergyKwhKg / h;
    const limitHours = (TH.TB_FUEL_POWER_RATIO_MAX * pred.metrics.grossHeatOutputKw);
    const justOk = cs({ loadKg: 7.8, measuredBurnHours: Math.max(TH.TB_BURN_HOURS_MIN, 7.8 * pred.metrics.woodEnergyKwhKg / (limitHours * 0.95)), measuredUsefulHeatKwh: 0 });
    ok(!has(justOk, 'TB_POWER_HIGH') && !has(justOk, 'TB_HOURS_SHORT') && fuelP(7.8, 7.8 * pred.metrics.woodEnergyKwhKg / (limitHours * 1.1)) > limitHours, 'Test Burn: межа TB_POWER_HIGH береться з grossHeatOutputKw моделі (x TB_FUEL_POWER_RATIO_MAX)');
    const low = cs({ measuredUsefulHeatKwh: pred.metrics.heatOutputKw * 7.5 / (TH.TB_MEASURED_POWER_RATIO * 1.5) });
    ok(has(low, 'TB_POWER_FAR'), 'Test Burn: виміряна потужність у кілька разів нижча за модельну теж підозріла');
    ok(has(cs({ measuredUsefulHeatKwh: 7.8 * pred.metrics.woodEnergyKwhKg * 0.95 }), 'TB_EFF_HIGH').suspect === true, 'Test Burn: TB_EFF_HIGH позначений suspect');
    for (const code of ['TB_HOURS_SHORT', 'TB_POWER_HIGH', 'TB_POWER_FAR']) {
      const item = has(bad, code);
      const txt = ['uk', 'en'].map((l) => TB_TXT[l][code](item.values));
      ok(txt.every((x) => typeof x === 'string' && x.length > 10 && !/NaN|undefined/.test(x)), `TB_TXT.${code}: тексти uk/en будуються без NaN`);
    }
    ok(['tbConfirmSaveMsg', 'tbConfirmSaveYes', 'tbSuspectMark'].every((k) => STR.uk[k] && STR.en[k]), 'ключі підтвердження підозрілого запису є в uk/en');
  }

  // (5) Стан шкали повітря не каже загального «проблем немає» і не згадує Φ та λ.
  ok(!/проблем немає/.test(STR.uk.phiRichSoft + STR.uk.phiLeanSoft + STR.uk.phiModeRich + STR.uk.phiModeOpen) && !/no problem/.test(STR.en.phiRichSoft + STR.en.phiLeanSoft)
    && ['uk', 'en'].every((l) => Object.entries(STR[l]).filter(([k]) => /^(phi|air[A-Z])/.test(k)).every(([, v]) => !/[Φλ]|primary|secondary|air-wash/i.test(v)) && !/[Φλ]/.test(WARN_TXT[l].MIX_RICH + WARN_TXT[l].MIX_LEAN)), 'Блок повітря: прості слова, без Φ, λ і «проблем немає»');

  // (18) Подвійне округлення Φ: датчик бере те саме округлене значення, що й MIX_*.
  {
    const bad = [];
    for (const n of names0()) for (const m of MODES_ALL) {
      const mt = uiCell(n, m).e.metrics;
      if (Math.abs(mt.equivalenceRatio2 - mt.equivalenceRatio) > 0.0051 || mt.equivalenceRatio2 !== +mt.equivalenceRatio2.toFixed(2)) bad.push(`${n}/${m}`);
    }
    ok(bad.length === 0, 'metrics.equivalenceRatio2: Φ з 2 знаками, узгоджене з equivalenceRatio', JSON.stringify(bad));
    // Межа: 0.555 (round 3) -> toFixed(2) дало б 0.56 (ризик), хоча модель (round 2 від 0.5549) = 0.55 (немає MIX_RICH)
    ok(TH.phiGaugeState(0.55, 'medium').tone === 'soft' && TH.phiGaugeState(0.56, 'medium').tone === 'warn' && TH.phiGaugeState(0.35, 'medium').tone === 'soft' && TH.phiGaugeState(0.34, 'medium').tone === 'warn', 'phiGaugeState: межі 0.55/0.35 (нерівність строга) збігаються з MIX_RICH/MIX_LEAN');
    // Φ на екрані має три знаки, поріг і датчик - два. Округлити вдруге не можна: 0,5547 -> 0,555 -> 0,56 дало б «ризик», хоча попередження немає.
    const twice = [], differ = [];
    for (let pct = 0; pct <= 100; pct += 0.05) {
      const c = clone(uiCell('ws6', 'medium').cfg); c.airWash.intakePct = pct;
      const { metrics: m, warnings } = PhysicsModel.evaluate(c);
      if (+m.equivalenceRatio.toFixed(2) !== m.equivalenceRatio2) twice.push(pct);
      if (warnings.some((w) => w.code === 'MIX_RICH') !== (m.equivalenceRatio2 > TH.PHI_RICH_WARN)) differ.push(pct);
    }
    ok(twice.length > 0 && differ.length === 0, 'Φ округлено один раз: попередження MIX_RICH і датчик бачать те саме число навіть на межі', JSON.stringify([twice.length, differ.slice(0, 3)]));
  }
  // (12) Зсув меж MIX_*: оптимізатор і автопроєкт не читають попередження, тож вибір бафля не залежить від MIX_*.
  ok(!/MIX_|\.warnings/.test(readApp('js/autodesign.js')) && !/MIX_|\.warnings/.test(readApp('js/room.js')), 'autodesign.js і room.js не залежать від MIX_*/warnings (зсув меж Φ не міняє підбір)');

  // (3) Каталізатор: див. блок 99. (4)/(16) Підказки.
  // Підказка біля слайдера вологості (видна завжди) несе те саме затверджене речення про креозот, що й WET_WOOD: закриває вікна 12-22 % і 19-22 %, де WET_WOOD ще немає.
  ok(STR.uk.moistureHint.endsWith('Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.') && WARN_TXT.uk.WET_WOOD(30).endsWith('Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.') && STR.en.moistureHint.endsWith('The model does not factor moisture into creosote risk: in reality, wet wood produces more creosote.') && !/[А-Яа-яІіЇїЄєҐґ]/.test(STR.en.moistureHint) && htmlSrc2.includes(STR.uk.moistureHint), 'moistureHint (uk, en): речення про креозот на місці, збігається з WET_WOOD, статична копія в index.html = словник');
  ok(!/сертифікований проєкт|certified design/i.test(htmlSrc2 + JSON.stringify(TOUR)) && /оцінка, а не проєкт, експертиза чи сертифікація/.test(TOUR.uk[4]) && /not a design, expert review or certification/.test(TOUR.en[4]), 'Тур: крок «Експорт» не вживає двозначного «не сертифікований проєкт» (uk, en)');
  ok(/вся модель/.test(STR.uk.moisture) && /whole model/.test(STR.en.moisture) && /усієї моделі/.test(STR.uk.moistureHint) && /whole-model/.test(STR.en.moistureHint) && /усієї моделі/.test(htmlSrc2), 'слайдер вологості підписаний як параметр усієї моделі (uk/en, index.html)');
  ok(STR.uk.tbRefTempsHint && STR.en.tbRefTempsHint && /data-i18n="tbRefTempsHint"/.test(htmlSrc2) && /не входять/.test(STR.uk.tbRefTempsHint) && /not used/.test(STR.en.tbRefTempsHint), 'температури димоходу/верху/скла позначені як довідкові (не входять у розрахунок і журнал)');
  ok(!/flueTempC|stoveTopTempC|glassTempC/.test(readApp('js/physics-model.js')) && !/flueTempC|stoveTopTempC|glassTempC/.test(readApp('js/calibration.js')), 'підказка правдива: фізика й калібрування справді не читають три довідкові температури');

  // (7) Одиниці з i18n у UK-інтерфейсі.
  for (const k of ['unitKw', 'unitKwh', 'unitKg', 'unitM3', 'unitM2', 'unitM', 'unitH']) ok(STR.uk[k] && STR.en[k] && STR.uk[k] !== STR.en[k], `одиниця ${k} є в обох мовах і локалізована`);
  const hard = [...UI.matchAll(/\$\{[^}]+\} (kW|kWh|kg|m³|m²|h)\b/g)].map((m) => m[0]);
  ok(hard.length === 0, 'код екрана: kW/kWh/kg/m²/m³/h не захардкоджені англійською (беруться з t(unit..))', JSON.stringify(hard));
  ok(/раз(?!а)/.test(STR.uk.roomOversized) === false && /\$\{ratio\}×/.test(STR.uk.roomOversized) && /\$\{ratio\}×/.test(STR.en.roomOversized) && !/ - /.test(Object.values(TB_TXT.uk).map((f) => f({ eff: 1, max: 1, kg: 1, glass: 1, top: 1, hours: 1, min: 1, fuelKw: 1, grossKw: 1, ratio: 1, measuredKw: 1, predictedKw: 1 })).join('')), 'мовні шорсткості: «у N× більша», тире замість дефіса в TB_TXT');


  // (14) Статичні fallback-тексти index.html = словник uk (будь-який data-i18n).
  {
    const mism = [];
    for (const m of htmlSrc2.matchAll(/data-i18n="(\w+)"[^>]*>([^<]*)</g)) {
      const u = STR.uk[m[1]];
      if (u === undefined || String(u).trim() !== m[2].trim()) mism.push(m[1]);
    }
    ok(mism.length === 0, 'index.html: fallback-текст кожного data-i18n збігається зі словником uk', JSON.stringify(mism));
    ok(htmlSrc2.includes(`<meta name="description" content="${STR.uk.slogan} `) && readApp('README.md').includes(`\n**${STR.uk.slogan}**\n`), 'слоган той самий біля назви, в описі сторінки й у README');
  }

  // (11)/(13) Документація.
  const readme = readApp('README.md'), agents = readApp('AGENTS.md'), roadmap = readApp('docs/ROADMAP.md'), report = readApp('REPORT.md');
  ok(/thresholds\.js/.test(readme) && /test-burn\.js/.test(readme), 'README: дерево файлів містить thresholds.js і test-burn.js');
  ok(/thresholds\.js/.test(agents), 'AGENTS.md: правило про пороги з thresholds.js');
  ok(!/оновлює лише Test Burn/.test(roadmap) && /Правдивість UI \(\*\*виконано/.test(roadmap), 'ROADMAP: слайдер вологості не «лише Test Burn»; статус фази 2 позначено');
  ok(!/різ \(з розкладкою\)/.test(report) && /площа заготовок/.test(report) && /configVerdict/.test(report) && /phiGaugeState/.test(report), 'REPORT: без «різ (з розкладкою)»; описано єдиний вердикт, Φ-датчик і межі правдоподібності');
}
function names0() { return Object.keys(MODEL_PRESETS); }

// Фаза 3, кластер L «підписи температур і позначка "розрахункове значення"». Фізику не міняли: це підписи, тексти й реєстр
// js/temperatures.js. Тест - специфікація: очікувані слова подано літералами, а не береться з реєстру чи словників (інакше він
// нічого б не ловив). (1) реєстр повний і узгоджений з index.html, js/ui/ і метриками моделі; (2) кожна температура має
// підпис uk/en з роллю, місцем у тракті й позначкою джерела; (3) вимір Test Burn справді не входить у модель; (4) позначка
// «розрахункове» є біля ККД, T виходу газів і в тексті CREOSOTE_RISK; (5) КОЖЕН текст зі «°C» несе позначку джерела; (6) 3D-зони
// й документи. Годинника в перевірках немає.
{
  const { TOUR: TOUR_L } = await import('../js/i18n.js');
  const htmlL = readApp('index.html'), i18nCode = readApp('js/i18n.js').replace(/^\s*\/\/.*$/gm, '');
  const cyrL = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const LANGS = ['uk', 'en'];
  // Опорна піч - default medium ПІСЛЯ підбору внутрішньої геометрії (WS-6 medium = default): саме її числа в таблиці REPORT §10.
  const cfgL = uiCell('ws6', 'medium').cfg, mL = uiCell('ws6', 'medium').e.metrics;
  const argObj = new Proxy({}, { get: () => 123457 });
  const renderText = (v) => { if (typeof v !== 'function') return String(v); for (const a of [argObj, 123457]) { try { return String(v(a)); } catch { /* інший аргумент */ } } return ''; };

  // ---- (1) Реєстр: повнота й узгодженість з моделлю та index.html. Чи стоять у клітинках саме ці числа, перевіряє браузер (усі моделі, усі режими) ----
  const registered = new Set(MODEL_TEMPS.map((r) => r.metric));
  const metricTemps = Object.keys(mL).filter((k) => /C$/.test(k));
  const unregistered = metricTemps.filter((k) => !registered.has(k) && !HIDDEN_TEMP_METRICS.includes(k));
  ok(metricTemps.length >= 10 && unregistered.length === 0 && HIDDEN_TEMP_METRICS.every((k) => k in mL && !registered.has(k)) && [...registered].every((k) => Number.isFinite(mL[k])),
    'реєстр температур повний: кожна метрика-температура моделі (…C) або в MODEL_TEMPS, або в списку «не показується»; нова непомічено не з\'явиться', JSON.stringify({ metricTemps, unregistered }));
  ok(new Set(MODEL_TEMPS.map((r) => r.key)).size === MODEL_TEMPS.length && registered.size === MODEL_TEMPS.length && new Set(USER_TEMPS.map((r) => r.key)).size === USER_TEMPS.length
    && MODEL_TEMPS.every((r) => ['gas', 'air', 'surface'].includes(r.role) && r.place), 'реєстр: ключі й метрики унікальні, у кожного ряду є роль і місце в тракті');
  const warnTemps = Object.values(WARN_ARG).filter((f) => /C$/.test(f));
  ok(warnTemps.length >= 4 && warnTemps.every((f) => registered.has(f)), 'температури з WARN_ARG (тексти попереджень: корпус, допалювання, вихід димоходу) усі є в реєстрі', JSON.stringify(warnTemps));
  const directTemps = [...UI.matchAll(/\b(?:m|metrics)\.(\w*(?:TempC|PreheatC|GasC))\b/g)].map((m) => m[1]);
  ok(directTemps.length === 0 && !/moisturePenaltyC|secondaryIgnitionC/.test(UI + htmlL), 'екран не читає температурні метрики напряму (metrics.…TempC): лише через реєстр; «не показується» справді не показується', JSON.stringify(directTemps));
  // Зміст за кодом: теплообмінні ходи міняють T за теплообмінником (і ККД), але НЕ T виходу; висота труби міняє T виходу, але не T за теплообмінником.
  {
    const hx = clone(cfgL); hx.thermal.heatExchangePasses = 3;
    const tall = clone(cfgL); tall.chimney.totalHeightM = 8;
    const a = PhysicsModel.evaluate(hx).metrics, b = PhysicsModel.evaluate(tall).metrics;
    ok(a.modeledFlueTempC < mL.modeledFlueTempC - 50 && a.efficiencyPct > mL.efficiencyPct && a.exitFlueTempC === mL.exitFlueTempC && a.stackGasC === mL.stackGasC, 'T за теплообмінними ходами печі задає ККД і втрати з димом, але не T виходу й не T на вході в димохід (окремі формули)');
    ok(b.exitFlueTempC < mL.exitFlueTempC - 30 && Math.abs(b.modeledFlueTempC - mL.modeledFlueTempC) <= 2 && b.stackGasC === mL.stackGasC && b.draftPa > mL.draftPa, 'висота димоходу міняє T виходу й тягу, але не T за теплообмінником і не T на вході в димохід');
  }
  // Шлях газу на стандартній серії: допалювання >= за бафлем >= за теплообмінником >= вхід у димохід >= вихід (порядок рядків у блоці).
  {
    const bad = [];
    for (const n of names0()) for (const m of MODES_ALL) {
      const t = uiCell(n, m).e.metrics;
      if (!(t.combustionTempC >= t.baffleExitTempC && t.baffleExitTempC >= t.modeledFlueTempC && t.modeledFlueTempC >= t.stackGasC && t.stackGasC >= t.exitFlueTempC)) bad.push(`${n}/${m}`);
    }
    ok(bad.length === 0, 'T газу не суперечить сама собі: допалювання ≥ за бафлем ≥ за теплообмінником ≥ вхід у димохід ≥ вихід на всіх 50 клітинках серії (тож показ рядка «вхід у димохід» чесний)', JSON.stringify(bad.slice(0, 5)));
  }

  // ---- (2) Підписи: роль + місце в тракті + джерело, uk і en ----
  const SRC = { model: { uk: /модельна оцінка/, en: /model estimate/ }, user: { uk: /ваш вимір, у модель не входить/, en: /your reading, not used by the model/ } };
  const PLACE = {
    secondaryChannel: { uk: [/^T повітря бафля/, /після підігріву/], en: [/^Secondary air temp\./, /after preheat/] },
    airwashChannel: { uk: [/^T повітря на скло/, /після підігріву/], en: [/^Air-wash air temp\./, /after preheat/] },
    afterburnZone: { uk: [/^T газу/, /в зоні допалювання/], en: [/^Gas temp\./, /afterburn zone/] },
    heatExchange: { uk: [/^T газу/, /за теплообмінними ходами печі/, /до патрубка/], en: [/^Gas temp\./, /stove heat-exchange passes/, /before the connector/] },
    flueInlet: { uk: [/^T газу/, /на вході в димохід/], en: [/^Gas temp\./, /at the flue inlet/] },
    flueOutlet: { uk: [/^T газу/, /на виході з димоходу/], en: [/^Gas temp\./, /at the flue outlet/] },
    flue: { uk: [/^T димоходу/], en: [/^Flue temp\./] },
    stoveTop: { uk: [/^T верху печі/], en: [/^Stove-top temp\./] },
    glass: { uk: [/^T скла/], en: [/^Glass temp\./] },
  };
  const numeric = MODEL_TEMPS.filter((r) => r.cell);
  const labelled = [...numeric.map((r) => ({ ...r, src: 'model' })), ...USER_TEMPS.map((r) => ({ ...r, src: 'user' }))];
  const labelBad = [];
  for (const r of labelled) for (const l of LANGS) {
    const txt = STR[l][r.label] || '';
    if (!PLACE[r.place] || !PLACE[r.place][l].every((re) => re.test(txt))) labelBad.push(`${r.key}.${l}:роль/місце`);
    if (!SRC[r.src][l].test(txt)) labelBad.push(`${r.key}.${l}:джерело`);
    if (l === 'en' && cyrL.test(txt)) labelBad.push(`${r.key}.en:кирилиця`);
  }
  ok(labelled.length === 9 && labelBad.length === 0, 'кожна температура, що показується числом (6 модельних у Expert + 3 виміри Test Burn), має підпис uk/en з роллю, місцем у тракті й позначкою джерела («модельна оцінка» / «ваш вимір, у модель не входить»)', JSON.stringify(labelBad));
  ok(LANGS.every((l) => new Set(labelled.map((r) => STR[l][r.label])).size === labelled.length), 'підписи температур попарно різні (раніше «димохід» у двох підписах означав різні місця)');
  ok(!/Розрахункова температура димоходу|T димових газів \(вихід\)|Температура допалювання|Підігрів secondary|Підігрів air-wash|Температура димоходу|Температура верху|Температура скла|Фізика v\d/.test(JSON.stringify(STR.uk) + JSON.stringify(TOUR_L.uk) + htmlL)
    && !/Modeled flue temperature|Flue gas T \(exit\)|Afterburn temperature|Secondary preheat|Air-wash preheat|Flue temperature|Stove top temperature|Glass temperature|Physics v\d/.test(JSON.stringify(STR.en) + JSON.stringify(TOUR_L.en)), 'застарілі двозначні підписи (uk, en, index.html) прибрано');
  // Температури без власного підпису-значення: колір 3D-зони над бафлем (легенда) і корпус (текст STEEL_OVERHEAT).
  {
    const legend = { uk: STR.uk.thermalZonesHint, en: STR.en.thermalZonesHint };
    ok(/модельна оцінка/.test(legend.uk) && /шкала в кожної зони своя/.test(legend.uk) && /Топка — T газу в зоні допалювання/.test(legend.uk) && /над бафлем — T газу на виході бафля \(проміжна оцінка\)/.test(legend.uk) && /димохід — T газу за теплообмінними ходами печі, а не в самій трубі/.test(legend.uk)
      && /model estimate/.test(legend.en) && /its own scale/.test(legend.en) && /Firebox: gas temp\. in the afterburn zone/.test(legend.en) && /above the baffle: gas temp\. at the baffle exit \(an intermediate estimate\)/.test(legend.en) && /chimney: gas temp\. after the stove heat-exchange passes, not in the pipe itself/.test(legend.en) && !cyrL.test(legend.en),
      'легенда 3D-зон (uk, en): кольори — модельна оцінка, шкала в кожної зони своя; топка = T допалювання, над бафлем = T на виході бафля, димохід = T за теплообмінними ходами (не в трубі)');
    ok(/модельна оцінка/.test(STR.uk.thermalZones) && /model estimate/.test(STR.en.thermalZones), 'чекбокс «Температурні зони» каже, що кольори — модельна оцінка (uk, en)');
    ok(/^Корпус ~/.test(WARN_TXT.uk.STEEL_OVERHEAT(300)) && /модельна оцінка/.test(WARN_TXT.uk.STEEL_OVERHEAT(300)) && /^Body ~/.test(WARN_TXT.en.STEEL_OVERHEAT(300)) && /model estimate/.test(WARN_TXT.en.STEEL_OVERHEAT(300)), 'корпус (bodyTempC) показується лише в тексті STEEL_OVERHEAT і названий там моделлю: «Корпус ~…°C (модельна оцінка)»');
  }
  // Розмітка index.html: значення стоїть поруч із підписом з реєстру, усі температури блоку - в одній сітці.
  {
    const grid = (htmlL.match(/<div class="flow-grid temps">([\s\S]*?)\n    <\/div>/) || [])[1] || '';
    const keyOf = (id) => (htmlL.match(new RegExp(`<div><span data-i18n="(\\w+)">[^<]*</span><b id="${id}">`)) || [])[1];
    ok(numeric.length === 6 && numeric.every((r) => keyOf(r.cell) === r.label && grid.includes(`id="${r.cell}"`)), 'index.html: кожне значення модельної температури стоїть у сітці температур разом із підписом, вказаним у реєстрі', JSON.stringify(numeric.map((r) => [r.cell, keyOf(r.cell)])));
    const sliderOk = (r) => new RegExp(`<label for="${r.input}" data-i18n="${r.label}">[^<]*</label><output id="${r.input}-v"></output><input type="range" id="${r.input}" data-path="testBurn\\.${r.field}"`).test(htmlL);
    ok(USER_TEMPS.length === 3 && USER_TEMPS.every((r) => sliderOk(r) && /TempC$/.test(r.field) && typeof base.testBurn[r.field] === 'number' && STR.uk[r.short] && STR.en[r.short] && !cyrL.test(STR.en[r.short])), 'виміри Test Burn: слайдер, підпис і поле testBurn.* з реєстру збігаються з index.html (uk, en)');
    ok(/Ваші виміри \(не в моделі\)/.test(STR.uk.tbYourReadings) && /Your readings \(not in the model\)/.test(STR.en.tbYourReadings), 'підсумок Test Burn зве температури вашими вимірами, а не модельними');
  }

  // ---- (3) Виміри Test Burn НЕ входять у модель ----
  {
    const cells = [];
    for (const n of ['ws1', 'ws6', 'ws10']) for (const m of MODES_ALL) cells.push(uiCell(n, m).cfg);
    const fields = USER_TEMPS.map((r) => r.field);
    // Значення лишаються в межах кожного слайдера (flue 20…800, top 20…1000, glass 20…600).
    const variants = [...fields.flatMap((f) => [20, 333, 600].map((v) => ({ [f]: v }))), Object.fromEntries(fields.map((f) => [f, 20])), Object.fromEntries(fields.map((f) => [f, 600]))];
    let diffs = 0, evals = 0, outletDiffs = 0;
    for (const cfg of cells) {
      const ref = JSON.stringify(PhysicsModel.evaluate(cfg));
      for (const v of variants) { const c = clone(cfg); Object.assign(c.testBurn, v); evals++; if (JSON.stringify(PhysicsModel.evaluate(c)) !== ref) diffs++; }
    }
    ok(cells.length === 15 && evals === 15 * 11 && diffs === 0, `flueTempC / stoveTopTempC / glassTempC (кожне й усі разом) не змінюють PhysicsModel.evaluate: ${evals} перерахунків на 15 клітинках (3 моделі × 5 режимів) - результат ідентичний`, `diffs=${diffs}`);
    for (const cfg of [cells[2], cells[7], cells[12]]) {
      const refOut = JSON.stringify(compareOutlets(cfg));
      for (const v of variants.slice(-2)) { const c = clone(cfg); Object.assign(c.testBurn, v); if (JSON.stringify(compareOutlets(c)) !== refOut) outletDiffs++; }
    }
    const hi = clone(base); Object.assign(hi.testBurn, { flueTempC: 20, stoveTopTempC: 20, glassTempC: 20 });
    const lo = clone(base); Object.assign(lo.testBurn, { flueTempC: 600, stoveTopTempC: 600, glassTempC: 600 });
    const dA = designInternals(hi), dB = designInternals(lo); delete dA.testBurn; delete dB.testBurn;
    ok(outletDiffs === 0 && JSON.stringify(dA) === JSON.stringify(dB), 'compareOutlets і designInternals (підбір бафля, труби, отворів) теж не залежать від вимірів Test Burn');
    // Контроль: тест чутливий - параметр, що Є в моделі (вологість), результат міняє.
    const wet = clone(cells[7]); wet.testBurn.woodMoisturePct = 35;
    ok(JSON.stringify(PhysicsModel.evaluate(wet)) !== JSON.stringify(PhysicsModel.evaluate(cells[7])), 'контроль: вологість дров (є в моделі) результат змінює - тож перевірка вище не порожня');
    // Єдине місце в логіці, що читає виміри, - TB_TEMP_ORDER («скло не гарячіше за верх»); flueTempC не читає ніхто.
    const predL = PhysicsModel.evaluate(base);
    const plaus = (o) => checkTestBurnPlausibility(computeTestBurnCore(predL, { ...base.testBurn, measuredUsefulHeatKwh: 10, ...o }));
    const codesOf = (list) => JSON.stringify(list.map((i) => i.code));
    const noOrder = (list) => JSON.stringify(list.filter((i) => i.code !== 'TB_TEMP_ORDER').map((i) => i.code));
    ok([20, 400, 800].every((v) => codesOf(plaus({ flueTempC: v })) === codesOf(plaus({ flueTempC: 260 }))), 'flueTempC не читає навіть перевірка правдоподібності Test Burn');
    ok(plaus({ glassTempC: 500, stoveTopTempC: 300 }).some((i) => i.code === 'TB_TEMP_ORDER') && !plaus({ glassTempC: 180, stoveTopTempC: 420 }).some((i) => i.code === 'TB_TEMP_ORDER')
      && [[500, 300], [180, 420], [20, 20], [600, 1000]].every(([g, tp]) => noOrder(plaus({ glassTempC: g, stoveTopTempC: tp })) === noOrder(plaus({}))), 'T скла й верху читає лише TB_TEMP_ORDER (скло не гарячіше за верх); решту перевірок вони не зачіпають');
    // Калібрування масштабує потужність (і час горіння), але ККД і температури лишаються чистою моделлю.
    const calCfg = clone(cells[7]); calCfg.calibration = { ...calCfg.calibration, enabled: true, globalScale: 1.2, modeScale: { medium: 1.1 } };
    const c0 = PhysicsModel.evaluate(cells[7]).metrics, c1 = PhysicsModel.evaluate(calCfg).metrics;
    ok(c1.heatOutputKw !== c0.heatOutputKw && c1.calibrationFactor !== 1 && [...registered, ...HIDDEN_TEMP_METRICS, 'efficiencyPct', 'combustionEfficiencyPct', 'flueLossPct'].every((k) => c1[k] === c0[k]), 'калібрування міняє потужність, а ККД і всі температури лишаються чистою моделлю (про це сказано в REPORT §10)');
  }

  // ---- (4) Позначка «розрахункове значення, у реальності коливається (вологість дров, тяга, погода)» ----
  const PHRASE = { uk: 'розрахункове значення, у реальності коливається (вологість дров, тяга, погода)', en: 'calculated value; in reality it fluctuates (wood moisture, draft, weather)' };
  const sentence = (s) => `${s[0].toUpperCase()}${s.slice(1)}.`;
  ok(LANGS.every((l) => STR[l].calcNote === sentence(PHRASE[l]) && !/\d/.test(STR[l].calcNote)) && !cyrL.test(STR.en.calcNote), 'calcNote (uk, en): фраза власника «розрахункове значення, у реальності коливається (вологість дров, тяга, погода)», без цифр');
  // Біля ККД: підказка - у блоці KPI одразу після карток (ККД - перша), поза згортуваним елементом; у підписах ККД є «(розрахунок)».
  {
    const kpi = (htmlL.match(/<div class="kpi">([\s\S]*?)\n    <\/div>\n    <div class="hint disclaimer"/) || [])[1] || '';
    ok(kpi.indexOf('id="m-eff"') > 0 && (kpi.match(/class="card"/g) || []).length === 4 && kpi.indexOf('class="card"') < kpi.indexOf('id="m-eff"') && kpi.lastIndexOf('class="card"') < kpi.indexOf('data-i18n="calcNote"') && !/<details/.test(kpi),
      'біля ККД: підказка calcNote стоїть у блоці KPI одразу після карток (ККД - перша картка), не всередині згортуваного елемента');
    ok(['kEff', 'metricEfficiency', 'thermalEff'].every((k) => /\(розрахунок\)/.test(STR.uk[k]) && /\(calculated\)/.test(STR.en[k])) && /ККД/.test(STR.uk.kEff) && /efficiency/i.test(STR.en.kEff), 'підписи ККД (KPI і «Габарити», порівняння й друк, рядок «допалювання → корисний»): «(розрахунок)» / «(calculated)»');
  }
  // Біля T виходу газів: підказка одразу під сіткою температур, останньою в сітці є T виходу.
  ok(/id="m-exit-flue">—<\/b><\/div>\n    <\/div>\n    <div class="calc-note" data-i18n="calcNote">/.test(htmlL) && /<div class="calc-note" data-i18n="calcNote">[^<]*<\/div>\n    <div class="hint" data-i18n="tempChainHint">/.test(htmlL),
    'біля T виходу газів: підказка calcNote стоїть одразу під сіткою температур (T виходу - остання в ній), пояснення «трьох температур» - після неї');
  // Текст CREOSOTE_RISK (екран і друк беруть його з WARN_TXT): та сама фраза, поріг із константи, у uk і en.
  for (const l of LANGS) {
    const txt = WARN_TXT[l].CREOSOTE_RISK(120);
    ok(txt.toLowerCase().includes(PHRASE[l]) && txt.includes(`< ${TH.CREOSOTE_WARN_C}°C`) && txt.includes('120°C') && (l === 'uk' ? /димоходу/.test(txt) : (/flue outlet/.test(txt) && !cyrL.test(txt))), `CREOSOTE_RISK (${l}): містить «${PHRASE[l]}» і поріг ${TH.CREOSOTE_WARN_C} °C із константи`, txt);
  }
  ok(!/\d/.test([STR.uk.tempChainHint, STR.en.tempChainHint, STR.uk.thermalZonesHint, STR.en.thermalZonesHint, STR.uk.tbRefTempsHint, STR.en.tbRefTempsHint, STR.uk.tbYourReadings, STR.en.tbYourReadings, ...labelled.flatMap((r) => [STR.uk[r.label], STR.en[r.label]])].join(' ')), 'нові тексти про температури без цифр (числа порогів - лише з thresholds.js)');
  ok(/const CALC_PHRASE = \{/.test(i18nCode) && (i18nCode.match(/розрахункове значення, у реальності коливається/g) || []).length === 1 && (i18nCode.match(/calculated value; in reality it fluctuates/g) || []).length === 1
    && /calcNote: calcSentence\('uk'\)/.test(i18nCode) && /calcNote: calcSentence\('en'\)/.test(i18nCode) && /креозот\. \$\{calcSentence\('uk'\)\}/.test(i18nCode) && /creosote\. \$\{calcSentence\('en'\)\}/.test(i18nCode),
    'фраза «розрахункове значення, у реальності коливається (…)» живе в i18n.js в ОДНОМУ місці (CALC_PHRASE): calcNote і CREOSOTE_RISK беруть її звідти, копій немає');
  ok(!UI.includes('у реальності коливається') && !readApp('css/styles.css').includes('у реальності коливається') && (htmlL.match(/розрахункове значення, у реальності коливається/gi) || []).length === 2, 'у index.html фраза лише у двох fallback-елементах calcNote (KPI й Expert; їх звіряє тест fallback = словник uk), в коді екрана і CSS її немає');

  // ---- (5) КОЖЕН текст зі «°C» у словниках несе позначку джерела ----
  {
    const MARK = { model: { uk: /модельн\p{L}* оцінк|розрахунков\p{L}* значення/iu, en: /model estimate|calculated value/i }, user: { uk: /вимір/i, en: /reading/i } };
    const hasMark = (l, s) => MARK.model[l].test(s) || MARK.user[l].test(s);
    const degTexts = [];
    const collect = (p, v) => {
      if (typeof v === 'string' || typeof v === 'function') { const s = renderText(v); if (/°\s?C/.test(s)) degTexts.push([p, p.split('.')[1], s]); }
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) collect(`${p}.${k}`, x);
    };
    for (const [n, d] of [['STR', STR], ['WARN_TXT', WARN_TXT], ['VALIDATION_TXT', VALIDATION_TXT], ['OUTLET_TXT', OUTLET_TXT], ['TB_TXT', TB_TXT]]) collect(n, d);
    const unmarked = degTexts.filter(([, l, s]) => !hasMark(l, s)).map(([p]) => p);
    ok(degTexts.length >= 10 && unmarked.length === 0, `кожен текст зі «°C» (попередження, вердикт виходу труби, перевірка Test Burn: ${degTexts.length} текстів) несе позначку джерела - «модельна оцінка» / «розрахункове значення» або «ваш вимір»`, JSON.stringify(unmarked));
    ok(hasMark('uk', 'Корпус ~300°C (модельна оцінка) при сталі') && !hasMark('uk', 'Корпус ~300°C при сталі ≤4 мм') && hasMark('uk', 'Ваш вимір T скла (300°C)') && hasMark('uk', 'Димові гази 120°C. Розрахункове значення, у реальності коливається') && hasMark('en', 'Body ~300°C (model estimate) with') && !hasMark('en', 'Body ~300°C with ≤4 mm steel') && hasMark('en', 'Your glass temp. reading (300°C)') && hasMark('en', 'Calculated value; in reality'),
      'самоперевірка детектора позначок: ловить текст зі «°C» без джерела, пропускає з позначкою (uk, en)');
    const w = (l, c) => WARN_TXT[l][c](321);
    ok(/T зони допалювання 321°C/.test(w('uk', 'SECONDARY_INACTIVE')) && /afterburn-zone temperature 321°C/.test(w('en', 'SECONDARY_INACTIVE')) && /T зони допалювання 321°C, модельна оцінка/.test(w('uk', 'CATALYST_COLD')) && /afterburn-zone temperature 321°C, model estimate/.test(w('en', 'CATALYST_COLD')),
      'SECONDARY_INACTIVE і CATALYST_COLD: називають T зони допалювання (а не «каталізатора») і позначають її модельною оцінкою');
    const outletValues = compareOutlets(designInternals(normalizeConfig(clone(defaultConfig)))).values;
    ok(/модельна оцінка; менше креозоту/.test(OUTLET_TXT.uk.ROUTE_UP(outletValues)) && /model estimate; less creosote/.test(OUTLET_TXT.en.ROUTE_UP(outletValues)) && /\(модельна оцінка\)\. ККД печі той самий/.test(OUTLET_TXT.uk.ROUTE_WALL(outletValues)) && /\(model estimate\)\. Stove efficiency is unchanged/.test(OUTLET_TXT.en.ROUTE_WALL(outletValues)),
      'вердикт виходу труби (ROUTE_UP, ROUTE_WALL): різниця T виходу газів і «менше креозоту» подані як модельна оцінка');
    ok(/Ваш вимір T скла/.test(TB_TXT.uk.TB_TEMP_ORDER({ glass: 500, top: 300 })) && /Your glass temp\. reading/.test(TB_TXT.en.TB_TEMP_ORDER({ glass: 500, top: 300 })), 'TB_TEMP_ORDER називає обидві температури вимірами користувача (uk, en)');
    // Підказка під слайдерами Test Burn: правдива (CSV не містить - його шапку звіряє браузер, знімок конфігу містить) і зберігає «не входять»/«not used».
    ok(USER_TEMPS.every(({ field }) => configSnapshot(base).testBurn[field] === base.testBurn[field]), 'підказка Test Burn правдива: знімок печі в записі журналу зберігає ваші температури');
    ok(/не входять/.test(STR.uk.tbRefTempsHint) && /у CSV журналу/.test(STR.uk.tbRefTempsHint) && /зберігаються разом із налаштуваннями печі/.test(STR.uk.tbRefTempsHint) && /«скло не гарячіше за верх»/.test(STR.uk.tbRefTempsHint) && /not used/.test(STR.en.tbRefTempsHint) && /log CSV/.test(STR.en.tbRefTempsHint) && /stored with the stove settings/.test(STR.en.tbRefTempsHint) && !cyrL.test(STR.en.tbRefTempsHint), 'tbRefTempsHint (uk, en): виміри не входять у розрахунок і CSV, зберігаються з налаштуваннями, читає їх лише перевірка «скло не гарячіше за верх»');
  }

  // ---- (6) 3D-зони: колір і шкали не змінено, легенда з'являється лише при увімкненому чекбоксі ----
  {
    const zones = MODEL_TEMPS.filter((r) => r.zone).map((r) => [r.zone.mesh, r.metric, r.zone.lo, r.zone.hi]);
    ok(JSON.stringify(zones) === JSON.stringify([['zoneFirebox', 'combustionTempC', 420, 1100], ['zoneAfterburn', 'baffleExitTempC', 160, 900], ['zoneChimney', 'modeledFlueTempC', 120, 650]]), 'кольори й шкали 3D-зон не змінено (топка: T допалювання 420–1100; над бафлем: 160–900; димохід: T за теплообмінником 120–650)', JSON.stringify(zones));
    const { refs } = (await threeStub()).buildStove(base);
    ok(zones.every(([mesh]) => refs[mesh]?.name === mesh && refs.thermalZones.children.includes(refs[mesh])) && UI.split('heatColor(').length === 3 && UI.includes('for (const { metric, zone } of MODEL_TEMPS) if (zone) refs[zone.mesh].material.color.copy(heatColor(metrics[metric], zone.lo, zone.hi));'),
      'меші 3D-зон фарбуються за реєстром (метрика й шкала) і є в побудованій печі');
    ok(/<div class="hint" id="thermalZonesHint" data-i18n="thermalZonesHint" hidden>/.test(htmlL) && htmlL.indexOf('id="thermalZonesHint"') > htmlL.indexOf('id="showThermal"') && htmlL.indexOf('id="thermalZonesHint"') < htmlL.indexOf('id="showShields"'),
      'легенда 3D-зон стоїть під чекбоксом «Температурні зони», прихована за замовчуванням (що він її показує, перевіряє браузер)');
    ok(/#physics \.kpi \.calc-note\{grid-column:1 \/ -1\}/.test(readApp('css/styles.css')) && /\.calc-note\{[^}]*font-style:italic/.test(readApp('css/styles.css')), 'CSS: підказка calcNote тиха (дрібний курсив) і займає всю ширину сітки KPI');
  }

  // ---- (7) Документи ----
  {
    const report = readApp('REPORT.md'), readme = readApp('README.md'), agents = readApp('AGENTS.md'), roadmap = readApp('docs/ROADMAP.md');
    const iL = report.indexOf('### Кластер L');
    const secL = iL > 0 ? report.slice(iL) : '';
    ok(iL > report.indexOf('## 10. ') && report.indexOf('## 10. ') > 0 && /temperatures\.js/.test(secL) && /\| Температура \(default medium, труба 5 м\) \|/.test(secL) && /модельна оцінка/.test(secL) && /ваш вимір, у модель не входить/.test(secL)
      && /T виходу газів при цьому НЕ падає/.test(secL) && /FLUE\.roomC = 20/.test(secL) && /calcNote/.test(secL) && /CALC_PHRASE/.test(secL),
      'REPORT §10: кластер L - таблиця температур (джерело, що це за кодом, де в UI, підпис), позначка «розрахункове», межі чесного формулювання (вологість → T виходу не падає, погода не моделюється)');
    // Числа таблиці - ті самі, що рахує модель і що стоять на повзунках на початку.
    const inTable = [...secL.matchAll(/^\| `(\w+)`(?: \/ `(\w+)`)? ≈ (\d+)(?: \/ (\d+))? °C/gm)].flatMap(([, k1, k2, v1, v2]) => [[k1, +v1], ...(k2 ? [[k2, +v2]] : [])]);
    const stale = inTable.filter(([key, v]) => Math.abs(mL[key] - v) > 1).map(([key, v]) => `${key}: ${v} → ${mL[key]}`), start = USER_TEMPS.map((r) => defaultConfig.testBurn[r.field]);
    ok(inTable.length === MODEL_TEMPS.length && stale.length === 0 && secL.includes(`(за замовчуванням ${start.join(' / ')})`), 'REPORT §10: температури в таблиці - ті самі, що рахує модель для WS-6 у medium (ні: виправити таблицю й текст під нею)', JSON.stringify({ rows: inTable.length, stale, start }));
    ok(!/рядок UI «Розрахункова температура\s+димоходу»/.test(report) && /температури димоходу\/верху\/скла — ваші виміри, у модель не входять/.test(report) && /temperatures\.js\s+# реєстр температур UI/.test(report), 'REPORT: застарілі назви замінено (§4, §9), у дереві файлів є temperatures.js');
    ok(/temperatures\.js/.test(readme) && /модельна оцінка/.test(readme) && /ваш вимір/.test(readme) && /вологість дров, тяга, погода/.test(readme) && /не відтворює\s+вплив вологості на креозот/.test(readme), 'README: дерево файлів із temperatures.js; «Чесні обмеження» кажуть про два роди температур і коливання значень');
    ok(/js\/temperatures\.js/.test(agents) && /CALC_PHRASE/.test(agents) && /USER_TEMPS/.test(agents), 'AGENTS.md: правило про реєстр температур і єдину фразу «розрахункове значення»');
    ok(/\|\s*3\. Безпека монтажу й чесність моделі \(\*\*виконано\*\*, див\. REPORT §10\)/.test(roadmap) && /вплив вологості на ККД і креозот; пояснити три температури \(557 \/ 318 \/ 184 °C\)/.test(roadmap), 'ROADMAP: змінено лише позначку статусу фази 3 («виконано»), текст рядка історичний');
  }

  // ---- Правки за рецензіями фази 3 ----
  {
    const { SAFETY_TXT: ST, TOUR: TR, STR: S2, PROD_TXT: PT } = await import('../js/i18n.js');
    // EN-текст безпеки: заперечення не губляться (інверсія застереження «do not pour water» тощо не проходить непоміченою).
    const NEG = /\b(?:do not|does not|not|never)\b/gi;
    ok(JSON.stringify(ST.en.sections.map((s) => (s.body.match(NEG) || []).length)) === '[0,1,0,3,2,1,2,0,0,1,0]', 'EN: у кожному розділі збережено заперечення (інверсія застереження не проходить непоміченою)');
    // CSS не ховає рядок безпеки, calcNote і блок інструкції.
    const css = readApp('css/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const hiding = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel, body]) => /safety-short|safetyShort|safetyFull|safety-print|calc-note|thermalZonesHint/.test(sel) && /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])|(?:max-)?height\s*:\s*0(?![.\d])|clip(?:-path)?\s*:|text-indent\s*:\s*-/i.test(body)).map((m) => m[1].trim());
    ok(hiding.length === 0, 'CSS не ховає рядок безпеки, calcNote і блок інструкції', JSON.stringify(hiding));
    // REPORT чесно описує вологість і креозот.
    const rep10 = readApp('REPORT.md');
    ok(!/практично не\s+залежить/.test(rep10) && /клітинок серії \(ws10\/low\)/.test(rep10) && /артефакт моделі/.test(rep10), 'REPORT §10: вологість і креозот описані чесно (у моделі вологіші дрова креозот не додають, а в 1 клітинці гасять - артефакт)');
    // Test Burn: початкові значення не називаються «вашими вимірами».
    ok(S2.uk.tbExampleReadings && S2.en.tbExampleReadings && !/\d/.test(S2.uk.tbExampleReadings + S2.en.tbExampleReadings) && /приклад/.test(S2.uk.tbRefTempsHint) && /examples/.test(S2.en.tbRefTempsHint), 'Test Burn: початкові температури названо прикладом без цифр, підказка це каже (що підсумок міняє назву після першої правки, перевіряє браузер)');
    // Тур: GLTF/STL не «для виробництва».
    ok(![...TR.uk, ...TR.en].some((s) => /для виробництва, JSON|for manufacturing/.test(s)) && /нотатки безпеки/.test(TR.uk[4]) && /no safety note/.test(TR.en[4]) && readApp('index.html').includes(TR.uk[4]), 'тур не обіцяє придатність GLTF/STL до виробництва; index.html збігається з TOUR.uk');
    // BOM: ухил - практична рекомендація, а не «≥2%».
    ok(!/≥2%/.test(CODE_BOM) && (CODE_BOM.match(/практична рекомендація/g) || []).length === 2, 'BOM: нотатки про ухил труби - практична рекомендація, без «≥2%»');
    // Температури посадок креслення названо припущенням.
    const fitS = { lengthMm: 1, tempC: 800, growthMm: 1, gapMm: 1, cutMm: 1, floatMm: 1, holeMm: 1 };
    ok(['baffle', 'tube', 'brick'].every((k) => /припущення/.test(PT.uk.fit[k](fitS)) && /assum/.test(PT.en.fit[k](fitS))), 'PROD_TXT.fit (бафль, труба, шамот): температура підписана як припущення (uk, en)');
    ok(/img\{max-width:100%;max-height:340px/.test(UI), 'друк обмежує висоту знімка');
    ok(/#notices \.notice button\{position:sticky/.test(readApp('css/styles.css')), 'CSS: кнопка × у повідомленні лишається видимою при прокрутці');
  }
}

// Блок «Повітря для горіння»: режим ставить три повзунки, кнопка повертає їх; при розпалі повітря бафля в рамі прикрите (схема 2026-12-25, п. 7).
{
  const air = (c) => [c.primaryAir.openPct, c.operation.secondaryAirPct, c.airWash.intakePct];
  const mk = (type, mode) => { const c = normalizeConfig(clone(defaultConfig)); c.baffle.type = type; return applyModePreset(c, mode); };
  const bad = [];
  for (const type of ['plate', 'frame']) for (const mode of OPERATION_MODES) {
    const p = OPERATION_PRESETS[mode], want = [p.primaryAirOpenPct, type === 'frame' && mode === 'start-up' ? INTAKE_MIN_STOP_PCT : p.secondaryAirPct, p.airWashIntakePct], c = mk(type, mode), gap = c.airWash.gapCm;
    if (air(c).join() !== want.join()) bad.push(`${type}/${mode}:${air(c)}`);
    // Кнопка вертає лише повзунки: корпус, бафль, щілина й режим лишаються.
    const x = clone(c); x.primaryAir.openPct = 11; x.operation.secondaryAirPct = 77; x.airWash.intakePct = 5; x.airWash.gapCm = 1.7; const before = clone(x); applyModeAir(x);
    if (air(x).join() !== want.join() || x.airWash.gapCm !== 1.7 || JSON.stringify({ ...x, primaryAir: 0, operation: 0, airWash: 0 }) !== JSON.stringify({ ...before, primaryAir: 0, operation: 0, airWash: 0 }) || x.operation.mode !== mode || !(gap > 0)) bad.push(`${type}/${mode}:reset`);
  }
  ok(bad.length === 0, 'Повітря за режимом: три повзунки, у рами при розпалі повітря бафля 20 %; «Повернути як у режимі» міняє лише їх', JSON.stringify(bad));
  const warm = PhysicsModel.evaluate(designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws3p'), 'start-up')));
  ok(warm.metrics.secondaryAirPct === INTAKE_MIN_STOP_PCT && warm.warnings.length === 0, 'WS-3 прототип, розпал: прикрите повітря бафля не дає попереджень', JSON.stringify(warm.warnings.map((w) => w.code)));
  ok(/id="airReset"/.test(readApp('index.html')) && !/phiAuto|fitAirToPhi|intakeNote/.test(readApp('index.html') + UI), 'UI: кнопка «Повернути як у режимі» замість «Авто»');
}

// Перший екран (фаза 5): кімната -> порада моделі.
{
  const { adviseModel, modelForRoom } = await import('../js/room.js'), before = JSON.stringify(MODEL_PRESETS), ids = Object.keys(MODEL_PRESETS).filter((id) => id !== 'ws3p');
  const start = designInternals(normalizeConfig(clone(defaultConfig))), room = (over, c = start) => ({ ...c, room: { ...c.room, ...over } });
  const wrong = []; let some = 0, none = 0;
  for (const purpose of Object.keys(PURPOSES)) for (const areaM2 of [2, 8, 15, 22, 30, 45, 70, 110, 180, 300]) {
    const c = room({ purpose, inputMode: 'area', areaM2, ceilingM: 2.7 }), keep = JSON.stringify(c), a = adviseModel(c);
    // Незалежно: ставимо кожну модель і беремо першу, якої досить.
    const first = ids.find((id) => evaluateRoom(modelForRoom(c, id)).enough) || null;
    if ((a ? a.id : null) !== first || JSON.stringify(c) !== keep) wrong.push(`${purpose} ${areaM2}: ${a && a.id} ${first}`);
    if (a) { some++; if (evaluateRoom(modelForRoom(c, a.id)).actualKw !== a.room.actualKw) wrong.push(`${purpose} ${areaM2}: кВт`); } else none++;
  }
  ok(wrong.length === 0 && some > 15 && none > 2 && JSON.stringify(MODEL_PRESETS) === before, 'Порада: найменша готова модель, якої досить, і після кнопки саме ця потужність', `${some} порад, ${none} без моделі; ${wrong.join('; ')}`);
  const c30 = room({ purpose: 'room', inputMode: 'area', areaM2: 30, ceilingM: 2.7 }), wet = clone(c30); wet.testBurn.woodMoisturePct = 35; wet.chimney.totalHeightM = 3;
  ok(adviseModel(c30).room.actualKw !== adviseModel(wet).room.actualKw && adviseModel(c30).id === 'ws7' && evaluateRoom(start).status === 'ok', 'Порада: 30 м² - WS-7, дрова й димохід враховано; нова піч підходить до типової кімнати', `${adviseModel(c30).room.actualKw} ${adviseModel(wet).room.actualKw}`);
  // Перший екран: картка кімнати вгорі, далі результат; відкриті лише розрахунок і перевірка.
  const page = readApp('index.html'), at = (s) => page.indexOf(s), open = [...page.matchAll(/<details[^>]*\bopen\b[^>]*><summary data-i18n="(\w+)"/g)].map((m) => m[1]).join();
  ok(at('id="roomCard"') > 0 && at('id="roomCard"') < at('id="physics"') && at('id="safetyShort"') < at('data-i18n="secProduct"') && open === 'secPhys,secValidation', 'Перший екран: кімната, результат і безпека вгорі, експертні розділи згорнуті', open);
}

// Доступність (фаза 5, шматок 3): підписи, числа, вікна, контраст, легенда 3D, модель на аркуші креслення.
{
  const css = readApp('css/styles.css'), page = readApp('index.html');
  const controls = [...page.matchAll(/<(?:input|select)\b([^>]*)>/g)].map((m) => m[1]).filter((s) => !/type="file"/.test(s)).map((s) => s.match(/ id="(\w+)"/)[1]), labels = [...page.matchAll(/<label\b([^>]*)>/g)].map((m) => (m[1].match(/ for="(\w+)"/) || [])[1]);
  ok(controls.length > 60 && [...controls].sort().join() === [...labels].sort().join(), 'Кожен повзунок, список, колір і галочка має рівно один свій підпис', controls.filter((id) => !labels.includes(id)).join());

  // Рядки, які читач екрана озвучує сам: їх пише лише setLive (без змін не переписує).
  ok(['roomAdvice', 'phiStatus'].every((id) => new RegExp(`id="${id}"[^>]* role="status"`).test(page) && UI.includes(`setLive('${id}', `)), 'Порада й стан повітря: читач екрана чує їх лише тоді, коли текст змінився');
  // Вікна: рідний <dialog> із назвою; Escape, фокус усередині й повернення фокуса - його власні.
  ok(['compareModal', 'tour'].every((id) => new RegExp(`<dialog id="${id}" aria-labelledby="(\\w+)">[\\s\\S]*?<h2 id="\\1"`).test(page)) && page.split('<dialog').length === 3, 'Порівняння й Тур - рідні вікна <dialog> з назвою');
  // Контраст за WCAG: білий текст на кнопках не менше 4.5, рамка полів до панелі не менше 3.
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }, bg = (sel) => css.match(new RegExp(`(?:^|\\n)${sel}\\{[^}]*background:(#[0-9a-f]{6})`))[1];
  const seen = ['button', 'button\\.ghost', 'button\\.green', 'button\\.accent', '#toasts \\.toast-btn\\.primary'].map((s) => +ratio(bg(s), '#ffffff').toFixed(2)), field = +ratio(css.match(/--field:(#[0-9a-f]{6})/)[1], '#14171d').toFixed(2);
  ok(seen.every((r) => r >= 4.5) && field >= 3, 'Контраст: текст кнопок від 4.5, рамка полів від 3', JSON.stringify([seen, field]));
  // Легенда 3D: кольори - ті самі, що в деталей, слова - ті самі, що на повзунках.
  const { AIR_COLORS } = await threeStub(), items = page.match(/<ul id="legend3d"[\s\S]*?<\/ul>/)[0], keyOf = { wood: 'primaryAirOpenPct', baffle: 'operationSecondaryAirPct', glass: 'airWashIntakePct' };
  const wrong = Object.entries(AIR_COLORS).filter(([k, v]) => !css.includes(`.${k}{--dot:#${v.toString(16)}}`) || (keyOf[k] ? items.match(new RegExp(`class="${k}" data-i18n="(\\w+)"`))[1] !== page.match(new RegExp(`<label for="${keyOf[k]}" data-i18n="(\\w+)"`))[1] : !items.includes(`class="${k}"`)));
  ok(wrong.length === 0, 'Легенда 3D: кольори деталей, слова повзунків', String(wrong));
  // Модель на аркуші: угорі й у штампі; без назви аркуш такий, як був. Назва з чужими знаками розмітку не ламає.
  const c7 = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws7'), plain = buildDrawingSVG(c7, 'uk', '1.1.2027'), named = buildDrawingSVG(c7, 'uk', '1.1.2027', 'WS-7 <b>');
  ok(named.replace('<tspan font-weight="bold" fill="#172033">WS-7 &lt;b&gt;</tspan> · ', '').replace(' · WS-7 &lt;b&gt;</text>', '</text>') === plain && !plain.includes('WS-7'), 'Аркуш креслення: назва моделі вгорі й у штампі, решта без змін');
}

// Українська панель без англійських слів і літер. Лишаються тільки назви, однакові в усіх мовах: файли, норми, моделі, CO, T.
{
  const page = readApp('index.html');
  const same = new Set('Stovewright Claude WS CSV SVG DXF JSON PDF GLTF glTF STL WebGL CO CFD ISO mK BF EN UA T'.split(' ')), seven = new Proxy({}, { get: (o, k) => (k === 'square' ? undefined : 7) }), bad = [];
  const look = (where, s) => { for (const w of String(s).replace(/<[^>]*>|\$\{\w+\}|woodstove2ConfigV1\.corrupt|&\w+;|3D|°C/g, ' ').match(/[A-Za-z]+/g) || []) if (!same.has(w)) bad.push(`${where}: ${w}`); };
  const walk = (where, o, arg) => { for (const [k, v] of Object.entries(o)) look(`${where}.${k}`, typeof v === 'function' ? v(arg) : v); };
  walk('STR', STR.uk); walk('TOUR', TOUR.uk); walk('TB_TXT', TB_TXT.uk, seven); walk('WARN_TXT', WARN_TXT.uk, 7); walk('VALIDATION_TXT', VALIDATION_TXT.uk, seven); walk('OUTLET_TXT', OUTLET_TXT.uk, seven); look('VALIDATION_TXT.square', VALIDATION_TXT.uk.BOTTOM_INTAKE_CHOKED({ square: true, area: 7, need: 7 }));
  look('index.html', page.replace(/<!--[\s\S]*?-->|<(script|style)[\s\S]*?<\/\1>/g, ' ')); for (const [, v] of page.replace(/<script[\s\S]*?<\/script>/g, ' ').matchAll(/ (?:title|aria-label|placeholder)="([^"]*)"/g)) look('index.html @', v);
  ok(bad.length === 0, 'Українська панель: англійських слів немає', bad.slice(0, 12).join('; '));
  // Перевірка конфігурації відсилає до «Проблеми»: над списком зауважень стоїть саме такий заголовок.
  ok(/<h3 data-i18n="problemsTitle">[^<]+<\/h3>\n +<ul id="warnings">/.test(page) && [['uk', '«Проблеми»'], ['en', '"Issues"']].every(([l, name]) => name.includes(STR[l].problemsTitle) && STR[l].validConfigNotes.includes(name) && STR[l].validConfigDanger.includes(name)), '«Проблеми»: заголовок над списком той самий, на який посилається перевірка');
  // Режими й вигляди мають назви обома мовами: рядок режиму, кімната, журнал і калібрування беруть їх зі списку на панелі.
  const list = (id) => [...page.match(new RegExp(`<select id="${id}"[\\s\\S]*?</select>`))[0].matchAll(/<option value="([^"]+)" data-i18n="(\w+)">/g)].map((m) => ({ value: m[1], key: m[2] })), modes = list('operationMode');
  const names = modes.map((m) => STR.uk[m.key]);
  ok(modes.map((m) => m.value).join() === OPERATION_MODES.join() && new Set(names).size === 5 && list('viewMode').length === 4 && ['uk', 'en'].every((l) => [...modes, ...list('viewMode')].every((o) => STR[l][o.key])), 'Режими й вигляди: назви обома мовами', names.join('; '));
  ok(!/\$\{(\w+\.)?(mode|species|code)\}/.test(UI.replace('data-code="${w.code}"', '')) && !/cm²|m\/s|`[A-Z]: \$\{/.test(UI), 'код екрана: режим, порода, код попередження й одиниці не потрапляють на екран сирими');
}

// Телефон (фаза 5): розмітка й стилі. Шторку, «Поділитися» й ширину сторінки перевіряє браузер.
{
  const css = readApp('css/styles.css'), page = readApp('index.html'), { modelOf } = await import('../js/filenames.js');
  // Список моделей після F5, файлу, «Скасувати» й «Скинути» показує модель відкритої печі.
  const listed = Object.keys(MODEL_PRESETS).map((id) => { const c = applyModelPreset(clone(defaultConfig), id); applyModePreset(c, c.operation.mode); return modelOf(designInternals(c))?.id; }).join(' ');
  ok(listed === Object.keys(MODEL_PRESETS).join(' '), 'Кожну готову модель упізнано за самою піччю', listed);
  // 3D над шторкою, цілі 44 px, «Скасувати» вгорі, розмір 3D з контейнера.
  const menu = page.slice(page.indexOf('<div id="moreMenu">'), page.indexOf('<aside id="panel">'));
  ok(['screenshot', 'exportGltf', 'exportStl', 'showTour'].every((id) => menu.includes(`id="${id}"`)) && /@media \(max-width:760px\),\(pointer:coarse\)\{\n {2}button,select[^{]*\{min-height:44px/.test(css) && /#canvas-container,#drawing-overlay\{bottom:calc\(var\(--sheet\)/.test(css)
    && /#stack\{top:60px;bottom:auto/.test(css) && !/setSize\(innerWidth|aspect = innerWidth/.test(UI), 'Телефон: меню «⋯», цілі 44 px, 3D над шторкою, повідомлення вгорі');
}

// Панель (фаза 6): поля описано в index.html (data-path, data-unit, data-then, data-own), частини екрана малюють painter() у js/ui/. Чи справді
// кожне поле щось міняє, перевіряє браузер; тут - що в самих описах немає помилки.
{
  const { getByPath } = await import('../js/config.js'), page = readApp('index.html'), attr = (s, name) => (s.match(new RegExp(` ${name}="([^"]*)"`)) || [])[1];
  const fields = [...page.matchAll(/<(?:input|select)\b([^>]*)>/g)].map(([, s]) => ({ id: attr(s, 'id'), path: attr(s, 'data-path'), unit: attr(s, 'data-unit'), then: attr(s, 'data-then'), own: / data-own\b/.test(s) }));
  const painters = new Set([...UI.matchAll(/\bpainter\('([\w-]+)'|for \(const name of \[([^\]]+)\]\) painter\(name/g)].flatMap((m) => (m[1] || m[2]).match(/[\w-]+/g)));
  const wrong = fields.filter((x) => x.path).flatMap(({ id, path, unit, then = '', own }) => [
    ...path.split(' ').filter((p) => getByPath(base, p) === undefined).map((p) => `${id}: у config немає ${p}`),
    ...(unit === undefined || ['%', '°', '°C'].includes(unit) || (STR.uk[unit] && STR.en[unit]) ? [] : [`${id}: одиниця ${unit}`]),
    ...then.split(' ').filter((name) => name && !painters.has(name)).map((name) => `${id}: ніхто не малює ${name}`),
    ...(own && !readApp('js/ui/model.js').includes(`'${id}'`) ? [`${id}: немає обробника`] : []),
  ]);
  ok(fields.length > 60 && painters.size > 14 && wrong.length === 0, 'Кожне поле панелі: місце в config, одиниця, хто перемальовує, обробник', wrong.join('; '));
  const free = fields.filter((x) => !x.path).map((x) => x.id), buttons = [...page.matchAll(/<button\b([^>]*)>/g)].map(([, s]) => attr(s, 'id')), dead = [...free, ...buttons].filter((id) => !new RegExp(`(onClick|byId)\\('${id}'`).test(UI));
  ok(free.length === 2 && buttons.length > 25 && dead.length === 0, 'Кожна кнопка, список моделей і вибір файлу мають обробник', dead.join());

  // Модулі екрана не залежать один від одного по колу, розрахунки не залежать від екрана, а піч міняє лише change().
  const uses = Object.fromEntries(JS_FILES.map((f) => [f, [...readApp(f).matchAll(/^(?:import|export)\b[^;]*?'(\.\.?\/[^']+)';/gm)].map((m) => new URL(m[1], `file:///${f}`).pathname.slice(1))]));
  const loop = (f, way = []) => (way.includes(f) ? [...way, f].join(' -> ') : uses[f].reduce((found, x) => found || loop(x, [...way, f]), null));
  const loops = UI_FILES.map((f) => loop(f)).filter(Boolean), up = JS_FILES.filter((f) => !UI_FILES.includes(f) && uses[f].some((x) => UI_FILES.includes(x)));
  // Модуль, до якого від app.js не дійти, зайвий; модуль, якого немає серед modulepreload, вантажився б окремою чергою.
  const reach = new Set(), go = (f) => { if (!reach.has(f)) { reach.add(f); uses[f].forEach(go); } }; go('js/app.js');
  const early = [...page.matchAll(/<link rel="modulepreload" href="\.\/([^"]+)">/g)].map((m) => m[1]), late = JS_FILES.filter((f) => !early.includes(f)).concat(early.filter((f) => !JS_FILES.includes(f)), JS_FILES.filter((f) => !reach.has(f)));
  ok(late.length === 0 && early.length === JS_FILES.length, 'Усі модулі js/ потрібні застосунку і вантажаться одразу (modulepreload в index.html)', late.join());
  ok(UI_FILES.length > 12 && uses['js/app.js'].length > 10 && loops.length === 0 && up.length === 0, 'Модулі: без кола, розрахунки не знають про екран', JSON.stringify([loops[0], up]));
  ok(!/\bconfig(\.\w+)+ [-+*/]?= /.test(UI) && UI.split(/\bconfig = /).length === 3, 'Піч міняє лише change() (js/ui/state.js)');
}
