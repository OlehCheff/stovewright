// Дані людини: зіпсовані файли й посилання, збереження, коротке посилання, назви файлів.
// Лише цей файл: node tests/data.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, readApp, JS_FILES } from './helper.mjs';
import { PhysicsModel } from '../js/physics-model.js';
import { MODEL_VERSION } from '../js/estimates.js';
import {
  STORAGE_KEY, MODEL_PRESETS, defaultConfig, SCHEMA_VERSION, OPERATION_MODES, CONFIG_SCHEMA, deepMerge, normalizeConfig, applyModelPreset, encodeConfig,
  decodeConfig, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { emptyCalibration, isCalibrationCurrent, calibrateFromLog } from '../js/calibration.js';
import { parseConfigText, parseShareValue, applyImported } from '../js/sanitize.js';
import { bootState } from '../js/persist.js';
import { STR } from '../js/i18n.js';

// 77. Безпека даних: недовірений JSON (share-лінк, файл, localStorage) проходить
// sanitize -> merge -> normalize без винятків, без підміни прототипів, зі скінченним
// результатом; чуже калібрування не застосовується; калібрування іншої версії моделі
// вимкнене; збережений конфіг без версій завантажується. Часу годинником не міряємо
// (AGENTS.md): «обмежений час» тут = обмежені входи (ліміти LIMITS відхиляють величезне
// ДО парсингу/обходу, що видно з reason).
{
  const hostileTexts = {
    nullSections: JSON.stringify({ dimensions: null, materials: null, chimney: null, baffle: null, door: null, calibration: null, colors: null }),
    numbersInObjectSlots: JSON.stringify({ dimensions: 5, materials: 'x', chimney: true, combustion: 7, thermal: [1, 2], testBurn: 'abc', room: 1e9 }),
    arrays: JSON.stringify({ dimensions: [70, 55], chimney: { diameterCm: [15], heightCm: {} }, operation: { mode: ['medium'] } }),
    protoDirect: '{"__proto__":{"polluted":1},"dimensions":{"widthCm":50,"__proto__":{"polluted2":1}},"constructor":{"prototype":{"polluted3":1}}}',
    ctorPath: JSON.stringify({ constructor: { prototype: { polluted4: 1 } }, prototype: { x: 1 }, dimensions: { constructor: 'x', widthCm: 60 } }),
    huge1e9: JSON.stringify({ dimensions: { widthCm: 1e9, depthCm: -1e9, heightCm: 1e308 }, chimney: { diameterCm: 1e9, totalHeightM: -1e9, bends: 1e9 } }),
    stringsInNumbers: JSON.stringify({ dimensions: { widthCm: '70', depthCm: 'abc', heightCm: '' }, chimney: { outlet: 'x'.repeat(1000) } }),
    longString: JSON.stringify({ chimney: { outlet: 'a'.repeat(2 * 1024 * 1024) } }),
    hugeArray: JSON.stringify({ dimensions: { widthCm: 60 }, junk: new Array(300000).fill(1) }),
    deep5000: '{"dimensions":' + '['.repeat(5000) + ']'.repeat(5000) + '}',
    deepObj5000: '{"a":'.repeat(5000) + '1' + '}'.repeat(5000),
    xssModeScale: JSON.stringify({ dimensions: { widthCm: 60 }, calibration: { enabled: true, globalScale: 1.5, samples: 3, modeScale: { '<img src=x onerror=alert(1)>': 1.1, medium: 1.1 } } }),
    notStoveObject: JSON.stringify({ name: 'x', items: [1, 2, 3] }),
    topArray: '[1,2,3]', topNull: 'null', topNumber: '42', topString: '"abc"',
  };
  const allFinite = (o) => Object.values(o).every((v) => (v !== null && typeof v === 'object') ? allFinite(v) : (typeof v !== 'number' || Number.isFinite(v)));
  const hostileBad = [];
  const outcomes = {};
  for (const [name, text] of Object.entries(hostileTexts)) {
    try {
      const r = parseConfigText(text, { calibration: 'drop' });
      outcomes[name] = r.ok ? 'ok' : r.reason;
      if (r.ok) {
        const c = applyImported(normalizeConfig(clone(defaultConfig)), r.patch);
        if (!allFinite(c)) hostileBad.push(`${name}:nonFinite`);
        if (Object.getPrototypeOf(c) !== Object.prototype || Object.getPrototypeOf(c.dimensions) !== Object.prototype) hostileBad.push(`${name}:proto`);
        if (!PhysicsModel.evaluate(c).metrics || !allFinite(PhysicsModel.evaluate(c).metrics)) hostileBad.push(`${name}:metrics`);
        if (c.calibration.enabled) hostileBad.push(`${name}:calibrationApplied`);
      }
      // той самий сирий JSON напряму в normalizeConfig (шлях без sanitize, напр. старі збережені дані)
      let raw; try { raw = JSON.parse(text); } catch { raw = null; }
      const n = normalizeConfig(deepMerge(clone(defaultConfig), raw));
      if (!allFinite(n)) hostileBad.push(`${name}:rawNonFinite`);
      if (typeof raw === 'object' && raw !== null) normalizeConfig(raw); // сирий об'єкт: лише «не кидає»
    } catch (e) { hostileBad.push(`${name}:threw ${e.message}`); }
  }
  ok(hostileBad.length === 0, 'hostile payloads (null/number/string sections, arrays, __proto__, constructor, 1e9, 2 MB string, huge array, 5000-deep, XSS keys): sanitize+normalize never throw, stay finite, keep prototypes, never enable calibration', JSON.stringify({ hostileBad, outcomes }));
  ok(Object.keys(Object.prototype).length === 0 && ({}).polluted === undefined && ({}).polluted2 === undefined && ({}).polluted3 === undefined && ({}).polluted4 === undefined, 'Object.prototype is untouched after all hostile payloads');
  ok(outcomes.longString === 'tooLarge' && outcomes.hugeArray === 'tooLarge', 'oversized payloads (> 200 KB) are rejected by size before parsing/walking', JSON.stringify(outcomes));
  ok(outcomes.deep5000 === 'tooComplex' && outcomes.deepObj5000 === 'tooComplex', '5000-deep nesting is rejected as too complex (no recursion)', JSON.stringify(outcomes));
  ok(['notStoveObject', 'topArray', 'topNull', 'topNumber', 'topString', 'nullSections', 'numbersInObjectSlots', 'arrays'].every((k) => outcomes[k] === 'notStove'), 'JSON with no recognisable stove field is rejected as notStove (design stays, nothing imported)', JSON.stringify(outcomes));
  ok(parseConfigText('{ not json', {}).reason === 'parse' && parseConfigText('', {}).reason === 'parse', 'malformed JSON is reported as a parse error');
  ok(outcomes.protoDirect === 'ok' && outcomes.huge1e9 === 'ok', 'partially valid payloads still import their valid part', JSON.stringify(outcomes));

  // 1e9 -> клемп normalizeConfig; рядки в числових слотах відкинуті санітайзером
  const big = applyImported(null, parseConfigText(hostileTexts.huge1e9).patch);
  ok(big.dimensions.widthCm === 140 && big.dimensions.depthCm === 30 && big.chimney.totalHeightM === 2 && big.chimney.bends === 4, 'extreme numbers are clamped by normalizeConfig bounds', JSON.stringify([big.dimensions, big.chimney.totalHeightM, big.chimney.bends]));
  const strs = parseConfigText(hostileTexts.stringsInNumbers);
  ok(strs.ok === false && strs.reason === 'notStove', 'numeric strings / over-long strings are not accepted into number/enum slots', JSON.stringify(strs));

  // DOM-XSS: ключі modeScale — лише відомі режими, і в нормалізації теж
  const xssRaw = JSON.parse(hostileTexts.xssModeScale);
  const xssNorm = normalizeConfig(deepMerge(clone(defaultConfig), xssRaw));
  ok(Object.keys(xssNorm.calibration.modeScale).every((k) => OPERATION_MODES.includes(k)) && !JSON.stringify(xssNorm).includes('<img'), 'normalizeConfig keeps only known modes as calibration.modeScale keys (no markup can reach innerHTML)', JSON.stringify(xssNorm.calibration.modeScale));
  const xssStore = parseConfigText(hostileTexts.xssModeScale, { calibration: 'keep' });
  ok(xssStore.ok && !JSON.stringify(xssStore.patch).includes('<img'), 'stored-config sanitizer also drops unknown modeScale keys');
  const xssShare = parseShareValue(btoa(hostileTexts.xssModeScale).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  ok(xssShare.ok && xssShare.droppedCalibration === true && !('calibration' in xssShare.patch), 'a shared link that carries calibration: it is dropped from the patch and reported', JSON.stringify(xssShare.patch));

  // deepMerge не міняє прототип
  const dm = deepMerge({ a: 1 }, JSON.parse('{"__proto__":{"evil":1},"b":{"__proto__":{"evil2":1}},"constructor":5}'));
  ok(Object.getPrototypeOf(dm) === Object.prototype && dm.evil === undefined && dm.b.evil2 === undefined && dm.constructor === Object && ({}).evil === undefined, 'deepMerge ignores __proto__/constructor keys: no prototype swap, no pollution');
  ok(JSON.stringify(deepMerge({ x: { y: 1 } }, 'abc')) === '{"x":{"y":1}}' && JSON.stringify(deepMerge({ x: 1 }, [9, 9])) === '{"x":1}' && JSON.stringify(deepMerge({ s: 'ab' }, { s: { t: 1 } })) === '{"s":{"t":1}}', 'deepMerge: non-object patches change nothing; a string base is never spread into indices');

  // normalizeConfig сам по собі стійкий до null / не-об'єктів
  const weird = [null, undefined, 5, 'x', [], { dimensions: null, door: 3, combustion: 'x' }, { combustion: { tertiary: null, catalyst: 5 }, thermal: [] }];
  const weirdBad = weird.filter((w) => { try { const n = normalizeConfig(w); return !allFinite(n); } catch { return true; } });
  ok(weirdBad.length === 0, 'normalizeConfig accepts null / number / string / array / null sections without throwing and yields finite defaults', JSON.stringify(weirdBad));
  ok(normalizeConfig({ colors: { steel: 'url(javascript:1)', floor: '#12345' } }).colors.steel === defaultConfig.colors.steel, 'colors that are not #rrggbb fall back to defaults');

  // Share round-trip без калібрування автора
  const author = normalizeConfig(clone(defaultConfig));
  author.dimensions.widthCm = 64; author.chimney.outlet = 'rear'; author.door.hingeSide = 'right';
  author.calibration = { enabled: true, damping: 0.75, globalScale: 1.5, modeScale: { medium: 1.1 }, samples: 4, updated: 'x', excludeStartUp: true, modelVersion: MODEL_VERSION };
  const decoded = decodeConfig(encodeConfig(author));
  ok(decoded && !('calibration' in decoded), 'encodeConfig no longer carries the author\'s calibration');
  const recvCal = { ...emptyCalibration(), enabled: false };
  const recipient = normalizeConfig(clone(defaultConfig)); recipient.calibration = recvCal;
  const rt = parseShareValue(encodeConfig(author));
  const received = rt.ok ? applyImported(recipient, rt.patch) : null;
  ok(rt.ok && rt.droppedCalibration === false && received.dimensions.widthCm === 64 && received.chimney.outlet === 'rear' && received.door.hingeSide === 'right', 'share round-trip preserves the geometry', JSON.stringify(rt));
  ok(received.calibration.enabled === false && received.calibration.globalScale === 1, 'received design does not inherit the author\'s calibration');
  const oldStyle = parseShareValue(btoa(JSON.stringify(author)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  const oldRecv = applyImported(recipient, oldStyle.patch);
  const kwOf = (cfg) => PhysicsModel.evaluate(cfg).metrics.heatOutputKw;
  ok(oldStyle.ok && oldStyle.droppedCalibration === true && oldRecv.calibration.enabled === false, 'an OLD link with enabled calibration is reported as ignored and not applied', JSON.stringify({ dropped: oldStyle.droppedCalibration, cal: oldRecv.calibration }));
  const sameGeom = clone(oldRecv); sameGeom.calibration = { ...oldRecv.calibration, enabled: false };
  ok(kwOf(oldRecv) === kwOf(sameGeom) && kwOf({ ...oldRecv, calibration: author.calibration }) > kwOf(oldRecv) * 1.3, 'the power of a received design is NOT multiplied by the author\'s ×1.5', JSON.stringify({ recv: kwOf(oldRecv), withAuthorCal: kwOf({ ...oldRecv, calibration: author.calibration }) }));
  ok(received.calibration !== recipient.calibration && JSON.stringify(received.calibration) === JSON.stringify(recipient.calibration), 'recipient keeps their own calibration (a copy, not an alias)');

  // Версії: калібрування записує modelVersion; чужа версія / без версії - не застосовується
  const calNew = calibrateFromLog([{ mode: 'medium', predictedKw: 5, measuredKw: 4 }]);
  ok(calNew.modelVersion === MODEL_VERSION && isCalibrationCurrent(calNew) && !isCalibrationCurrent({ ...calNew, modelVersion: MODEL_VERSION - 1 }) && !isCalibrationCurrent({ ...calNew, modelVersion: null }), 'calibrateFromLog stamps MODEL_VERSION; other / missing version is not current');
  class FakeStorage {
    constructor(init = {}) { this.m = new Map(Object.entries(init)); this.writes = 0; }
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { this.writes++; this.m.set(k, String(v)); }
    removeItem(k) { this.m.delete(k); }
  }
  const stored = (mv) => { const c = normalizeConfig(clone(defaultConfig)); c.calibration = { enabled: true, damping: 0.75, globalScale: 1.4, modeScale: { medium: 1.05 }, samples: 3, updated: '2026-01-01', excludeStartUp: true, modelVersion: mv }; return JSON.stringify(c); };
  const sOld = new FakeStorage({ [STORAGE_KEY]: stored(5) });
  const bOld = bootState({ hash: '', storage: sOld });
  ok(bOld.config.calibration.enabled === false && bOld.notices.includes('calStaleNotice') && JSON.parse(sOld.getItem(STORAGE_KEY)).calibration.enabled === false && bOld.config.calibration.globalScale === 1.4, 'calibration made against model 5 is NOT applied on boot, notice raised once, disabled state persisted, record kept for re-calibration', JSON.stringify(bOld.notices));
  const bOld2 = bootState({ hash: '', storage: sOld });
  ok(!bOld2.notices.includes('calStaleNotice'), 'the stale-calibration notice is one-time (second boot is quiet)');
  const bNone = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: stored(null) }) });
  ok(bNone.config.calibration.enabled === false && bNone.notices.includes('calStaleNotice'), 'unversioned (pre-versioning) enabled calibration is treated as stale');
  const bCur = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: stored(MODEL_VERSION) }) });
  ok(bCur.config.calibration.enabled === true && bCur.config.calibration.globalScale === 1.4 && bCur.notices.length === 0, 'calibration of the current model version stays enabled');

  // Існуючий користувач: збережений конфіг без schemaVersion / calibration.modelVersion
  const legacyStored = clone(defaultConfig); legacyStored.dimensions.widthCm = 66;
  delete legacyStored.calibration.modelVersion;
  const bLegacy = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: JSON.stringify(legacyStored) }) });
  ok(bLegacy.savedDesign === true && bLegacy.config.dimensions.widthCm === 66 && bLegacy.config.schemaVersion === SCHEMA_VERSION && bLegacy.notices.length === 0, 'an unversioned stored config loads without error, keeps the design and gets schemaVersion', JSON.stringify(bLegacy.notices));
  const bFuture = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...legacyStored, schemaVersion: 99, brandNew: { x: 1 } }) }) });
  ok(bFuture.config.dimensions.widthCm === 66 && !('brandNew' in bFuture.config) && bFuture.config.schemaVersion === SCHEMA_VERSION, 'a stored config from a NEWER schema is read by the known shape, unknown keys ignored');

  // Пошкоджене сховище / лінк: не падаємо, видаляємо ключ, повідомляємо
  for (const bad of ['{ broken', '[]', '"x"', 'null', '{"dimensions":5}', JSON.stringify({ chimney: { outlet: 'a'.repeat(3e5) } })]) {
    const st = new FakeStorage({ [STORAGE_KEY]: bad });
    const b = bootState({ hash: '', storage: st });
    ok(b.config.dimensions.widthCm >= 30 && b.notices.includes('bootCorrupt') && st.getItem(STORAGE_KEY) === null && b.savedDesign === false, `corrupt stored value ${bad.slice(0, 24)} falls back to defaults, key removed, notice raised`);
  }
  const stGood = new FakeStorage({ [STORAGE_KEY]: JSON.stringify(legacyStored) });
  const bBadLink = bootState({ hash: '#config=' + btoa('{"a":1}'), storage: stGood });
  ok(bBadLink.config.dimensions.widthCm === 66 && bBadLink.notices.includes('importErr_notStove') && bBadLink.clearHash === true && stGood.writes === 0, 'a non-stove share link keeps the current design, shows a message, clears the hash and writes nothing to storage');
  const bGarbage = bootState({ hash: '#config=!!!not-base64!!!', storage: stGood });
  ok(bGarbage.notices.includes('shareErr_parse') && !bGarbage.notices.includes('importErr_parse') && bGarbage.clearHash && bGarbage.config.dimensions.widthCm === 66, 'an undecodable link reports a parse error and keeps the design');
  const bHuge = bootState({ hash: '#config=' + 'A'.repeat(300000), storage: stGood });
  ok(bHuge.notices.includes('importErr_tooLarge') && bHuge.clearHash, 'an oversized link is rejected as too large');
  const bOk = bootState({ hash: '#config=' + encodeConfig(author), storage: new FakeStorage() });
  ok(bOk.config.dimensions.widthCm === 64 && bOk.savedDesign === true && bOk.clearHash && bOk.config.calibration.enabled === false && bOk.notices.length === 0, 'a valid new-style link loads the design, no calibration, no noise');
  // Відкритий лінк зберігається одразу (F5 його не губить), попередній проєкт віддається для «Скасувати»
  const stPrev = new FakeStorage({ [STORAGE_KEY]: JSON.stringify(legacyStored) });
  const bSaved = bootState({ hash: '#config=' + encodeConfig(author), storage: stPrev });
  const afterReload = bootState({ hash: '', storage: stPrev });
  ok(bSaved.previous && bSaved.previous.dimensions.widthCm === 66 && bSaved.config.dimensions.widthCm === 64 && afterReload.config.dimensions.widthCm === 64 && afterReload.notices.length === 0, 'an opened share link is saved at once (reload keeps it) and the previous project is returned for Undo', String(afterReload.config.dimensions.widthCm));
  ok(bBadLink.previous === null && bGarbage.previous === null && bootState({ hash: '', storage: stPrev }).previous === null, 'previous is null when no link was opened');
  // Пошкоджений проєкт: сирий текст зберігається в резервному ключі
  const stBad = new FakeStorage({ [STORAGE_KEY]: '{"dimensions": [1,2' });
  bootState({ hash: '', storage: stBad });
  ok(stBad.getItem(STORAGE_KEY) === null && stBad.getItem(STORAGE_KEY + '.corrupt') === '{"dimensions": [1,2', 'a corrupt stored project is removed but its raw text is kept under <key>.corrupt');
  const bOldLink = bootState({ hash: '#config=' + btoa(JSON.stringify(author)), storage: new FakeStorage() });
  ok(bOldLink.notices.includes('calibrationIgnored') && bOldLink.config.calibration.enabled === false, 'an old-style link with calibration tells the user once that it was ignored');
  const bNoStore = bootState({ hash: '', storage: null });
  ok(bNoStore.config.dimensions.widthCm > 0 && bNoStore.notices.length === 0, 'boot works with no localStorage at all');

  // Усі ключі повідомлень існують в обох мовах
  const noticeKeys = ['calStale', 'calStaleNotice', 'calibrationIgnored', 'calibrationIgnoredFile', 'bootCorrupt', 'bootFailed', 'noticeClose', 'importErr_parse', 'importErr_notStove', 'importErr_tooLarge', 'importErr_tooComplex', 'shareErr_parse', 'shareOpened', 'exportLoadFailed'];
  ok(noticeKeys.every((k) => STR.uk[k] && STR.en[k]), 'every new notice key exists in uk and en');
  ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(STR.en.importErr_notStove + STR.en.calStaleNotice + STR.en.bootCorrupt + STR.en.shareErr_parse + STR.en.shareOpened + STR.en.exportLoadFailed), 'English notices contain no Cyrillic');
}

// Коротке посилання (js/link.js).
{
  const { LINK_FIELDS } = await import('../js/config.js'), { encodeLink, decodeLink } = await import('../js/link.js'), store = { getItem: () => null, setItem() {}, removeItem() {} }, { createHash } = await import('node:crypto');
  const leaves = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (['calibration', 'schemaVersion'].includes(p + k) ? [] : v && typeof v === 'object' ? leaves(v, `${p}${k}.`) : [`${p}${k}`]));
  const paths = LINK_FIELDS.map((x) => x[0]), missing = leaves(CONFIG_SCHEMA).filter((p) => !paths.includes(p));
  ok(missing.length === 0 && new Set(paths).size === paths.length, 'Посилання: кожне поле печі є в LINK_FIELDS', missing.join(' '));
  const sum = createHash('sha256').update(JSON.stringify(LINK_FIELDS.slice(0, 99))).digest('hex').slice(0, 16);
  ok(sum === '8a0fcc6275f71548', 'Посилання: перші 99 рядків LINK_FIELDS незмінні (інакше надіслані посилання відкриють іншу піч)', sum);
  // Та сама піч через коротке посилання, що й через старе довге: усі моделі, режими й випадкові зміни.
  const mk = (id, mode) => { const c = applyModelPreset(clone(defaultConfig), id); applyModePreset(c, mode); return designInternals(c); };
  const list = Object.keys(MODEL_PRESETS).flatMap((id) => ['medium', 'start-up', 'overnight'].map((m) => mk(id, m)));
  const odd = clone(list[0]); Object.assign(odd.door, { glass: false, hingeSide: 'right', type: 'tube', isOpen: true }); odd.colors.steel = '#a1b2c3'; odd.chimney.outlet = 'rear'; odd.combustion.tertiary.enabled = true; odd.visibility.grid = false; odd.room.purpose = 'sauna'; odd.dimensions.heightCm = 66.25; odd.viewMode = 'drawing-top';
  list.push(designInternals(normalizeConfig(odd), { keepBaffle: true }));
  const open = (hash) => { const b = bootState({ hash, storage: store }); return JSON.stringify([b.config, b.notices, b.previous !== null, b.clearHash]); };
  let longest = 0; const bad = list.filter((c) => { const s = encodeLink(c); longest = Math.max(longest, s.length); return !/^[\w.~-]+$/.test(s) || open(`#s=${s}`) !== open(`#config=${encodeConfig(c)}`); }).length;
  ok(bad === 0 && longest < 420, 'Посилання: коротке відкриває ту саму піч, що й довге, і вкладається в 420 знаків', `різних ${bad}, найдовше ${longest}, WS-6 ${encodeLink(mk('ws6', 'medium')).length}, довге ${encodeConfig(list[0]).length}`);
  ok(encodeLink({ ...list[0], calibration: { enabled: true, globalScale: 3 } }) === encodeLink(list[0]), 'Посилання: калібрування автора не передається');
  // Зіпсоване чи чуже: типова піч і повідомлення, не збій; значення поза межами затискаються.
  const broken = ['', '2~0060', '1~zz5', '1~00', '1~00abc', '1~00%E0%A4', 'x'.repeat(9000)].map((s) => bootState({ hash: `#s=${s}`, storage: store }));
  ok(broken.every((b) => b.previous === null && b.clearHash && b.notices.length === 1 && /^(shareErr_|importErr_)/.test(b.notices[0]) && b.config.dimensions.widthCm === 70), 'Посилання: зіпсований короткий запис дає повідомлення й типову піч', broken.map((b) => b.notices).join(' '));
  const wild = bootState({ hash: '#s=1~0099999~2o<img onerror=1>', storage: store }).config;
  ok(wild.dimensions.widthCm <= 140 && !JSON.stringify(wild).includes('<img') && decodeLink('1').dimensions.widthCm === 70, 'Посилання: значення поза межами й сторонній текст не проходять');
}

// Назви файлів (js/filenames.js): модель, вид документа, дата. Готову модель файл називає лише тоді, коли це справді вона.
{
  const { fileName, modelOf } = await import('../js/filenames.js');
  const night = { getFullYear: () => 2026, getMonth: () => 0, getDate: () => 5, toISOString: () => '2026-01-04T22:30:00.000Z' }; // 00:30 у Києві, а за UTC ще вчора
  const design = (c) => designInternals(normalizeConfig(c)), first = design(clone(defaultConfig)), none = () => {};
  // Те саме робить кнопка «Застосувати» (js/ui/model.js).
  const apply = (c, id) => { const next = applyModelPreset(clone(c), id); return designInternals(applyModePreset(next, next.operation.mode)); };
  const stove = (c, lang = 'uk') => fileName(c, lang, 'project', 'json', night).replace(/-(проєкт|project)-2026-01-05\.json$/, ''), stoves = (list, lang) => list.map((c) => stove(c, lang)).join(' ');
  const untouched = JSON.stringify([defaultConfig, MODEL_PRESETS]), ids = Object.keys(MODEL_PRESETS), ws3 = apply(first, 'ws3'), proto = apply(first, 'ws3p'), change = (c, f) => { const q = clone(c); f(q); return q; };

  // Дев'ять файлів двома мовами. Слова затверджує власник: змінені спершу показати йому. Що кнопка віддає саме такий файл, перевіряє браузер.
  const files = [['log', 'csv'], ['parts', 'csv'], ['drawing', 'svg'], ['cut', 'dxf'], ['shot', 'png'], ['report'], ['project', 'json'], ['model', 'gltf'], ['model', 'stl']];
  const namesOf = (c, lang) => files.map(([what, ext]) => fileName(what === 'log' ? null : c, lang, what, ext, night));
  const want = {
    uk: 'журнал-тестів-2026-01-05.csv WS-3-деталі-2026-01-05.csv WS-3-креслення-2026-01-05.svg WS-3-cut-2026-01-05.dxf WS-3-знімок-2026-01-05.png WS-3-звіт-2026-01-05 WS-3-проєкт-2026-01-05.json WS-3-model-2026-01-05.gltf WS-3-model-2026-01-05.stl',
    en: 'test-log-2026-01-05.csv WS-3-parts-2026-01-05.csv WS-3-drawing-2026-01-05.svg WS-3-cut-2026-01-05.dxf WS-3-screenshot-2026-01-05.png WS-3-report-2026-01-05 WS-3-project-2026-01-05.json WS-3-model-2026-01-05.gltf WS-3-model-2026-01-05.stl',
  };
  for (const lang of ['uk', 'en']) {
    const names = namesOf(ws3, lang).join(' ');
    ok(names === want[lang], `Дев'ять файлів (${lang}): кожен має модель, вид документа й місцеву дату; журнал тестів - без моделі`, names);
    const more = [...namesOf(proto, lang), ...namesOf(design(change(ws3, (c) => { c.dimensions.widthCm = 60; })), lang)], odd = more.filter((n) => !/^[\p{L}\d.-]+$/u.test(n) || (/\.(dxf|gltf|stl)$/.test(n) || lang === 'en') && /[^\w.-]/.test(n));
    ok(more.length === 18 && odd.length === 0, `Назви файлів (${lang}): лише букви, цифри, дефіс і крапка; DXF, GLTF і STL латиницею`, odd.join(' '));
  }
  // Новий експорт теж має брати ім'я з fileName: ні свого рядка в .download, ні в download().
  const lines = JS_FILES.flatMap((f) => readApp(f).split('\n').map((l) => [f, l.trim()])), stray = lines.filter(([f, l]) => (f === 'js/exporters.js' ? /\bdownload\(|\.download = /.test(l) && !/, filename\)|\.download = filename;/.test(l) : /\bdownload\(|\.download = |\bsave3d\(export|\bexport(GLTF|STL)\(/.test(l) && !/fileName\((config|null), lang, (what|'\w+'), (ext|'\w+')\)/.test(l) && !/save3d\(export(GLTF|STL), '\w+'\)/.test(l)));
  ok(stray.length === 0 && lines.filter(([, l]) => /\bdownload\(/.test(l)).length === 5, 'Імена файлів дає лише js/filenames.js', stray.join('; '));
  // Дату кнопки не передають: 00:30 за Києвом, коли за UTC ще вчора. І сама північ посеред роботи не робить піч «зміненою».
  const RealDate = Date, tz = process.env.TZ; let today, ticks = 0;
  try {
    process.env.TZ = 'Europe/Kyiv';
    globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.UTC(2026, 0, 4, 22, 30)])); } toLocaleDateString() { return `день ${ticks++}`; } };
    today = fileName(ws3, 'uk', 'drawing', 'svg');
  } finally { globalThis.Date = RealDate; if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  ok(today === 'WS-3-креслення-2026-01-05.svg', 'Дата в імені файлу - сьогоднішня місцева; зміна дати посеред роботи назви моделі не міняє', today);

  // Модель у назві: кожна готова (і після нічного прототипу теж) зветься собою, а перша піч - це WS-6.
  const series = 'WS-1 WS-2 WS-3 WS-4 WS-5 WS-6 WS-7 WS-8 WS-9 WS-10 ', inMode = (c, m) => designInternals(applyModePreset(clone(c), m));
  ok(stoves(ids.map((id) => apply(first, id))) === `${series}WS-3-прототип` && stoves(ids.map((id) => apply(inMode(proto, 'overnight'), id)), 'en') === `${series}WS-3-prototype` && stove(first) === 'WS-6', 'Назви файлів: кожну готову модель названо правильно', stoves(ids.map((id) => apply(inMode(proto, 'overnight'), id))));
  // Те, що піч не міняє: заслінки, відчинені дверцята, вигляд, кімната, дрова, дах, режим (доки бафль той самий); збереження в JSON, посилання й F5.
  const sameStove = [
    (c) => { c.primaryAir.openPct = 5; c.operation.secondaryAirPct = 95; c.airWash.intakePct = 5; c.airWash.gapCm = 2.4; }, (c) => { c.door.isOpen = c.explode.enabled = c.flow.visible = c.visibility.section = true; c.visibility.baffle = c.visibility.chimney = false; },
    (c) => { c.viewMode = 'drawing-side'; c.colors.steel = '#112233'; c.camera.fov = 80; }, (c) => { c.room.volumeM3 = 300; c.testBurn.woodMoisturePct = 30; c.chimney.totalHeightM = 9; c.chimney.bends = 3; },
  ].map((f) => change(ws3, f)).concat(['high', 'overnight'].map((m) => applyModePreset(clone(ws3), m)));
  const opened = designInternals(applyImported(first, parseConfigText(JSON.stringify(ws3)).patch), { keepBaffle: true }), store = { getItem: (k) => (k === STORAGE_KEY ? JSON.stringify(proto) : null), setItem: none, removeItem: none };
  const linked = bootState({ hash: `#config=${encodeConfig(ws3)}`, storage: store }).config, f5 = bootState({ storage: store }).config;
  ok(stoves([...sameStove, opened, linked, f5]) === `${'WS-3 '.repeat(8)}WS-3-прототип`, 'Назви файлів: заслінки, вигляд, режим і кімната, файл JSON, посилання й F5 назви моделі не міняють', stoves([...sameStove, opened, linked, f5]));
  // Те, що міняє саму піч при тому ж корпусі: файл чесно каже «зі змінами». Бафль міняємо самі: чи вибере модель на ніч інший, залежить від її оцінок.
  const edits = [
    (c) => { c.materials.steelThicknessMm = 5; }, (c) => { c.materials.firebrickThicknessCm = 3.5; }, (c) => { c.dimensions.legHeightCm = 20; }, (c) => { c.door.preferredWidthCm = 30; }, (c) => { c.door.glass = false; }, (c) => { c.door.hingeSide = 'right'; }, (c) => { c.door.type = 'tube'; },
    (c) => { c.chimney.outlet = 'rear'; }, (c) => { c.chimney.route = 'wall'; }, (c) => { c.visibility.shields = true; }, (c) => { c.combustion.tertiary.enabled = true; }, (c) => { c.combustion.catalyst.enabled = true; }, (c) => { c.secondaryAir.bottomIntake = false; },
  ];
  const changed = edits.map((f) => stove(design(change(ws3, f))));
  ok(changed.every((n) => n === 'WS-3-зі-змінами') && stove(change(apply(first, 'ws4'), (c) => { c.baffle.heightCm += 6; })) === 'WS-4-зі-змінами', 'Назви файлів: сталь, шамот, ніжки, дверцята, вихід труби, додаткові деталі й інший бафль дають «зі змінами»', changed.join(' '));
  const frame = design(change(ws3, (c) => { c.baffle.type = 'frame'; })), both = design(change(ws3, (c) => { c.baffle.type = 'frame'; c.door.type = 'tube'; })), noGlass = design(change(proto, (c) => { c.door.glass = false; }));
  ok(stoves([frame, both, noGlass]) === 'WS-3-прототип-зі-змінами WS-3-прототип WS-3-прототип-зі-змінами' && stove(noGlass, 'en') === 'WS-3-prototype-modified', 'Назви файлів: WS-3 і прототип з одним корпусом розрізняє бафль', stoves([frame, both, noGlass]));
  // Інший корпус - розміри: ширина, глибина, висота в см. Піч, з якої креслення не вийшло, теж зберігається.
  const own = [[54, 46, 65], [53, 47, 65], [53, 46, 66.25]].map(([widthCm, depthCm, heightCm]) => design(change(ws3, (c) => { Object.assign(c.dimensions, { widthCm, depthCm, heightCm }); })));
  ok(stoves(own) === 'піч-54x46x65 піч-53x47x65 піч-53x46x66.3' && stoves(own, 'en') === 'stove-54x46x65 stove-53x47x65 stove-53x46x66.3' && own.every((c) => modelOf(c) === null), 'Назви файлів: у печі власного розміру - її розміри', stoves(own));
  const { error } = console; let told = 0; console.error = () => { told++; }; let broken; try { broken = stove({ dimensions: ws3.dimensions }); } finally { console.error = error; }
  ok(broken === 'піч-53x46x65' && told === 1, 'Назви файлів: збій у визначенні моделі не зриває збереження', broken);
  ok(JSON.stringify([defaultConfig, MODEL_PRESETS]) === untouched, 'Назви файлів: типова піч і готові моделі від цього не міняються');
}
