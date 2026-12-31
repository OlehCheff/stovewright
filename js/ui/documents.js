// Усе, що застосунок віддає й приймає: файли (деталі, креслення, розкладка, 3D, знімок, проєкт), друк, посилання, відкриття проєкту.
import { applyImported, LIMITS, parseConfigText } from '../sanitize.js';
import { designInternals } from '../autodesign.js';
import { bomToCsv, buildBOM, buildDrawingSVG, buildDXF } from '../bom.js';
import { download, exportGLTF, exportSTL } from '../exporters.js';
import { fileName, stoveName } from '../filenames.js';
import { encodeLink } from '../link.js';
import { SAFETY_IMPORT_NOTICE_KEY, safetyPrintHtml, safetyShortPrintHtml } from '../safety.js';
import { html, raw, writeHtml } from '../html.js';
import { byId, change, config, EVERYTHING, lang, onClick, t, takeSnapshot } from './state.js';
import { hasNotice, offerUndo, showNotice } from './notices.js';
import { exportModel, snapshotUrl } from './scene.js';
import { mainFigures } from './compare.js';
import { assess, fitText, geometryText, roomProblem, VERDICT, warningText } from './results.js';

// ---------- файли ----------
const save = (what, ext, type, text) => download(new Blob([text], { type }), fileName(config, lang, what, ext));
// Модуль експорту 3D береться з мережі лише тепер, тож може й не прийти (немає мережі, CDN, SRI не збігся): кажемо про це.
const save3d = (write, ext) => write(exportModel(), fileName(config, lang, 'model', ext)).catch((e) => { console.error('export failed:', e); showNotice('exportLoadFailed', 'error'); });
function savePicture() {
  const a = document.createElement('a');
  a.href = snapshotUrl(); a.download = fileName(config, lang, 'shot', 'png'); a.click();
}
// Без калібрування: імпорт його однаково відкидає (воно особисте, див. sanitize.js), тож файл
// не обіцяє більше, ніж відновить. Калібрування відновлюється з журналу.
function saveProject() {
  const { calibration: _cal, ...stove } = config;
  save('project', 'json', 'application/json', JSON.stringify(stove, null, 2));
}
async function openProject({ target }) {
  const [file] = target.files;
  if (!file) return;
  target.value = '';
  // Невалідний/завеликий/чужий файл НЕ замінює поточну піч і нічого не пише в localStorage.
  const reject = (reason) => showNotice(`importErr_${reason}`, 'error');
  if (file.size > LIMITS.maxBytes) { reject('tooLarge'); return; }
  let text, stove;
  try { text = await file.text(); } catch { reject('parse'); return; }
  const r = parseConfigText(text, { calibration: 'drop' });
  if (!r.ok) { reject(r.reason); return; }
  // Файл, збережений користувачем, - теж готова геометрія: бафль лишаємо.
  // Калібрування з файлу відкинуто, власне калібрування користувача лишається.
  try { stove = designInternals(applyImported(config, r.patch), { keepBaffle: true }); } catch (e) { console.error('import failed', e); reject('notStove'); return; }
  const snap = takeSnapshot(); // імпорт замінює поточний проєкт: даємо «Скасувати»
  change(() => stove, `${EVERYTHING} model`);
  if (r.droppedCalibration) showNotice('calibrationIgnoredFile');
  // Конфіг із чужого файлу так само не перевірений, як із чужого посилання: те саме закривне застереження (js/safety.js).
  // Воно подієве: лишається до закриття ×, а також після «Скинути» й пресета (після F5 зникає: піч із файлу лишається
  // збереженою, а повідомлення - ні; чи знімати його раніше - рішення власника, REPORT §10). «Скасувати» повертає попередню
  // піч і знімає повідомлення лише тоді, коли воно з'явилось саме від цього імпорту: від попереднього воно лишається.
  if (!hasNotice(SAFETY_IMPORT_NOTICE_KEY)) snap.dropNotice = SAFETY_IMPORT_NOTICE_KEY;
  showNotice(SAFETY_IMPORT_NOTICE_KEY, 'warn');
  offerUndo('undoImport', snap);
}

// ---------- посилання ----------
async function share() {
  const url = new URL(location.href), button = byId('shareConfig');
  url.hash = `s=${encodeLink(config)}`;
  // На телефоні - системне вікно (месенджери, пошта). Закрили його самі - нічого більше не робимо.
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: t('title'), url: url.href }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url.href);
    button.textContent = t('copied'); setTimeout(() => { button.textContent = t('share'); }, 1600);
  } catch { window.prompt(t('share'), url.href); } // буфер обміну недоступний
}

// ---------- друк ----------
// Вердикт і перелік зауважень: документ не має мовчати про те, що видно на екрані, тож оцінка та сама (assess, results.js).
function printProblems() {
  const { physics: { warnings, metrics }, validation, bom, room, verdict: { level } } = assess(), [, , key] = VERDICT[level];
  const items = [
    ...validation.errors.map((i) => `✕ ${geometryText(i)}`),
    ...validation.warnings.map((i) => `! ${geometryText(i)}`),
    ...warnings.filter((w) => w.level !== 'info').map((w) => `${w.level === 'danger' ? '✕' : '!'} ${warningText(w, metrics)}`),
    ...(bom?.fitIssues ? [`! ${fitText(bom)}`] : []),
    ...roomProblem(room),
  ];
  return html`<h2 style="font-size:16px;margin:16px 0 6px">${t('secValidation')}: ${level === 'ok' ? '✓ ' : ''}${t(key)}</h2><ul style="font-size:13px;margin:0 0 8px">${items.map((x) => html`<li>${x}</li>`)}</ul>`;
}
function printReport() {
  try {
    const picture = snapshotUrl(), report = window.open('', '_blank'); // без WebGL друкуємо звіт без знімка
    if (!report) return;
    try { report.opener = null; } catch { /* ignore */ }
    const rows = mainFigures(config).map(([name, value]) => html`<tr><td>${name}</td><td>${value}</td></tr>`);
    // Безпека (js/safety.js): короткий рядок «оцінка, не сертифікація» - угорі звіту, під датою; повна інструкція -
    // окремою сторінкою після звіту (розрив сторінки в самому елементі) і до скрипта друку, щоб потрапити в документ.
    // Статичний <script> і <style> - константи з коду (raw); усе динамічне екранується в html``.
    const img = picture ? html`<img id="repImg" src="${picture}">` : '';
    const printJs = picture ? raw(`<script>document.getElementById('repImg').onload=function(){window.print()}<\/script>`) : raw('<script>window.print()<\/script>');
    writeHtml(report.document, html`<!doctype html><html lang="${lang}"><head><title>${fileName(config, lang, 'report')}</title><style>body{font:14px Arial;color:#172033;padding:24px}h1{font-size:22px}img{max-width:100%;max-height:340px;background:#101318;border-radius:10px}table{border-collapse:collapse;margin-top:14px}td{border-bottom:1px solid #ddd;padding:7px 14px 7px 0}.safety-print h2{font-size:18px;margin:0 0 10px}.safety-print p,.safety-print ol{font-size:13px;line-height:1.45;max-width:760px}.safety-print p{margin:0 0 12px}.safety-print ol{padding-left:22px}.safety-print li{margin:0 0 8px;break-inside:avoid;page-break-inside:avoid}</style></head><body><h1>🔥 Stovewright</h1><p>${stoveName(config, lang, t('unitCm'))} · ${new Date().toLocaleString()}</p>${safetyShortPrintHtml(lang)}${img}${printProblems()}<table>${rows}</table><p style="font-size:11px;color:#555;font-style:italic;margin:6px 0 0">${t('calcNote')}</p><p style="font-size:12px;color:#8a4b00;max-width:760px">${t('transitionDisclaimer')}</p><p style="font-size:12px;color:#555">${t('bomProdNote')}</p>${safetyPrintHtml(lang)}${printJs}</body></html>`);
    report.document.close();
  } catch (e) { console.error('Print report failed:', e); alert(t('printFailed')); }
}

export function startDocuments() {
  onClick('exportBom', () => save('parts', 'csv', 'text/csv;charset=utf-8', '\ufeff' + bomToCsv(buildBOM(config, null, lang), lang)));
  onClick('exportDrawing', () => save('drawing', 'svg', 'image/svg+xml', buildDrawingSVG(config, lang, undefined, stoveName(config, lang, t('unitCm')))));
  onClick('exportDxf', () => save('cut', 'dxf', 'application/dxf', buildDXF(config, lang)));
  onClick('exportGltf', () => save3d(exportGLTF, 'gltf'));
  onClick('exportStl', () => save3d(exportSTL, 'stl'));
  onClick('screenshot', savePicture);
  onClick('printPdf', printReport);
  onClick('shareConfig', share);
  onClick('saveJson', saveProject);
  onClick('loadJson', () => byId('fileJson').click());
  byId('fileJson').addEventListener('change', openProject);
}
