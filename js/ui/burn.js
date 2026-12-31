// Тестове горіння: підсумок вашого виміру, журнал тестів і калібрування моделі за журналом.
import { defaultConfig, hasDoorGlass, normalizeConfig } from '../config.js';
import { MODEL_VERSION, PhysicsModel } from '../physics-model.js';
import { checkTestBurnPlausibility, computeTestBurnCore } from '../test-burn.js';
import { calibrateFromLog, configSnapshot, detectJournalDesync, emptyCalibration, evaluateCalibration, isCalibrationCurrent, mergeCalibration, refreshLogPredictions } from '../calibration.js';
import { appendEntry, csvDate, csvField, JOURNAL_KEY, JOURNAL_MAX, parseJournal } from '../journal.js';
import { USER_TEMPS } from '../temperatures.js';
import { TB_TXT } from '../i18n.js';
import { html, setHtml } from '../html.js';
import { download } from '../exporters.js';
import { fileName } from '../filenames.js';
import { byId, change, config, keeper, lang, modeText, onClick, optionText, paint, painter, t, takeSnapshot } from './state.js';
import { confirmThen, offerUndo, toaster, withUndo } from './notices.js';
import { showValue } from './panel.js';

// ---------- вимір ----------
const measure = () => computeTestBurnCore(PhysicsModel.evaluate(config), config.testBurn);
// «Авто від топки»: повзунок показує масу, з якою рахує модель, а вписана руками чекає в config на «Ручне значення».
function showLoad() {
  const slider = byId('loadKg'), { loadKg } = measure();
  slider.value = loadKg; showValue(slider, loadKg);
  slider.disabled = byId('loadKg-v').disabled = config.testBurn.loadMode === 'auto';
}
function showTest() {
  const r = measure(), { predicted: { metrics: m }, test } = r;
  byId('loadRecommendation').textContent = `${t('recommendedLoad')}: ${m.recommendedLoadKg} ${t('unitKg')} · ${t('maxLoad')}: ${m.maxLoadKg} ${t('unitKg')}`;
  // Три температури - ВАШІ виміри (у модель не входять): кожна з назвою, а не голі числа. Дверцята без скла: T скла немає.
  // Дим - не вимір, а 3D-налаштування, тому відокремлений крапкою з комою й позначений (3D).
  const glass = hasDoorGlass(config), temps = USER_TEMPS.filter((row) => row.key !== 'glass' || glass);
  // Повзунки мають початкові значення; доки їх не змінили, це приклад, а не «ваші виміри».
  const isExample = temps.every(({ field }) => test[field] === defaultConfig.testBurn[field]);
  const readings = `${t(isExample ? 'tbExampleReadings' : 'tbYourReadings')}: ${temps.map((row) => `${t(row.short)} ${test[row.field]}°C`).join(' · ')}; ${t('smokeShort')} (3D) ${test.smokeOpacityPct}%`;
  const doubts = checkTestBurnPlausibility(r, { hasGlass: glass });
  setHtml(byId('testBurnResult'), html`<div><b>${t('predicted')}:</b> ${m.heatOutputKw} ${t('unitKw')} · ${m.efficiencyPct}% (${t('modelBurnHours')} ${m.burnTimeHours} ${t('unitH')})</div>
    ${r.hasMeasurement ? html`<div><b>${t('measured')}:</b> ${r.measuredPower.toFixed(2)} ${t('unitKw')} · ${r.measuredEfficiency == null ? '—' : `${r.measuredEfficiency.toFixed(1)}%`}</div>
    <div>${readings}</div>
    <div class="${Math.abs(r.errorPct) <= 15 ? '' : 'bad'}"><b>${t('error')}:</b> ${r.errorPct >= 0 ? '+' : ''}${r.errorPct.toFixed(1)}%</div>`
    : html`<div><b>${t('fuelInput')}:</b> ${r.fuelInputPowerKw.toFixed(2)} ${t('unitKw')} · ${r.fuelEnergyKwh.toFixed(1)} ${t('unitKwh')}</div>
    <div class="sub">${t('needUsefulHeat')} · ${readings}</div>`}${doubts.length ? html`<ul class="tb-warn">${doubts.map((i) => html`<li class="${i.severity}">${TB_TXT[lang][i.code](i.values)}</li>`)}</ul>` : ''}`);
}
for (const name of ['controls', 'numbers', 'burn']) painter(name, showLoad);
for (const name of ['numbers', 'burn']) painter(name, showTest);

// ---------- журнал ----------
const readRaw = () => { try { return localStorage.getItem(JOURNAL_KEY); } catch { return null; } };
const writeRaw = (raw) => { try { if (raw === null) localStorage.removeItem(JOURNAL_KEY); else localStorage.setItem(JOURNAL_KEY, raw); } catch { /* сховище недоступне */ } };
keeper(readRaw, writeRaw);
const readLog = () => parseJournal(readRaw());

// Записи журналу - недовірені дані (localStorage), усе йде через html`` (екранування).
painter('journal', () => {
  const rows = readLog().slice(-8).reverse().map((e) => {
    // Підозрілі записи (підтверджені користувачем або старі з ККД, заклампованим до 100 %) - з позначкою; дані не змінюємо.
    const mark = e.suspect === true || +e.measuredEffPct >= 100 ? html`<span class="bad" title="${t('tbSuspectMark')}">⚠ </span>` : '';
    return html`<li>${mark}<b>${new Date(e.ts).toLocaleDateString()}</b> · ${modeText(e.mode)} · ${optionText('woodSpecies', e.species)} · ${e.moisturePct}%<br>
      ${t('predicted')}: ${e.predictedKw} ${t('unitKw')} → ${t('measured')}: ${e.measuredKw} ${t('unitKw')} <span class="${Math.abs(e.deviationPct) <= 15 ? '' : 'bad'}">(${e.deviationPct >= 0 ? '+' : ''}${e.deviationPct}%)</span></li>`;
  });
  setHtml(byId('testLog'), rows.length ? html`${rows}` : html`<li class="sub">${t('noTestsYet')}</li>`);
});

function saveTest(confirmed = false) {
  const r = measure();
  if (!r.hasMeasurement) return;
  if (r.overUnity) { toaster.show({ message: () => t('testSaveBlocked'), kind: 'warn', autoMs: 8000 }); return; }
  // Підозрілий вимір (ККД вище стелі, нереальна витрата/час/потужність) - лише з підтвердженням:
  // інакше такий запис тихо тягне калібрування.
  const suspect = checkTestBurnPlausibility(r).some((i) => i.suspect);
  if (suspect && !confirmed) { confirmThen('tbConfirmSaveMsg', 'tbConfirmSaveYes', () => saveTest(true)); return; }
  const before = readRaw(); // «Скасувати» повертає лише журнал: піч за ці 14 секунд могли вже змінити
  // Прогноз без калібрування: калібрування рахується саме з його відхилень.
  const { metrics } = PhysicsModel.evaluate({ ...config, calibration: { ...config.calibration, enabled: false } });
  const { log, dropped, all } = appendEntry(readLog(), {
    ts: Date.now(), mode: r.predicted.mode, species: r.test.woodSpecies,
    moisturePct: r.test.woodMoisturePct, loadKg: r.loadKg, burnHours: r.test.measuredBurnHours,
    usefulHeatKwh: r.measuredHeatKwh, predictedKw: +metrics.heatOutputKw.toFixed(2),
    predictedEffPct: r.predicted.metrics.efficiencyPct, measuredKw: +r.measuredPower.toFixed(2),
    measuredEffPct: +r.measuredEfficiency.toFixed(1), deviationPct: +r.errorPct.toFixed(1),
    config: configSnapshot(config), modelVersion: MODEL_VERSION,
    ...(suspect ? { suspect: true } : {}),
  }, JOURNAL_MAX);
  writeRaw(JSON.stringify(log)); paint('journal');
  // Обрізання журналу не мовчазне: кажемо, скільки відкинуто, і даємо вивантажити повний CSV
  // (до обрізання) або скасувати збереження.
  if (dropped.length) {
    toaster.show({
      message: () => t('journalTruncated', { max: JOURNAL_MAX }), kind: 'warn', autoMs: 14000,
      actions: [
        { label: () => t('undoBtn'), primary: true, onClick: () => { writeRaw(before); paint('journal'); toaster.show({ message: () => t('undoRestored'), autoMs: 3500 }); } },
        { label: () => t('csvBtn'), keepOpen: true, onClick: () => saveCsv(all) },
      ],
    });
  }
}
const COLUMNS = ['mode', 'species', 'moisturePct', 'loadKg', 'burnHours', 'usefulHeatKwh', 'predictedKw', 'predictedEffPct', 'measuredKw', 'measuredEffPct', 'deviationPct'];
function saveCsv(log) {
  if (!log.length) return;
  const rows = log.map((e) => [csvDate(e.ts), ...COLUMNS.map((k) => e[k])].map(csvField).join(','));
  download(new Blob([[['date', ...COLUMNS].join(','), ...rows].join('\n')], { type: 'text/csv' }), fileName(null, lang, 'log', 'csv'));
}

// ---------- калібрування ----------
painter('journal', () => {
  const cal = config.calibration, log = readLog(), target = byId('calibrationResult');
  const bad = (text) => html`<span class="bad">${text}</span>`;
  // Прогнози записів - за ПОТОЧНОЮ моделлю (збережені застаріли після оновлення фізики).
  const stats = evaluateCalibration(refreshLogPredictions(log), cal), { count } = detectJournalDesync(log);
  const desync = count ? bad(t('calDesync', { count })) : null;
  if (!cal.enabled || !stats) {
    setHtml(target, cal.samples > 0
      ? html`<span class="sub">${t('calibrationSaved')} (${cal.samples})</span>${isCalibrationCurrent(cal) ? '' : html` · ${bad(t('calStale'))}`}${desync ? html` · ${desync}` : ''}`
      : html`<span class="sub">${t('calibrationNeedsLog')}</span>`);
    return;
  }
  const modes = Object.entries(cal.modeScale), clamped = modes.filter(([, v]) => v <= 0.8001 || v >= 1.1999).map(([m]) => m);
  const scales = modes.filter(([, v]) => Math.abs(v - 1) > 0.001).map(([m, v]) => ` · ${modeText(m)} ×${v}${clamped.includes(m) ? ` (${t('calClamped')})` : ''}`);
  setHtml(target, html`<b>${t('calibrationApplied')}</b> · ${stats.samples} ${t('calibrationSamples')}${cal.excludeStartUp ? ` (${t('calExcludeStartUp')})` : ''}<br>
    ${t('calibrationGlobal')}: ×${cal.globalScale}${scales}${clamped.length ? html`<br><span class="sub">${t('calClampedNote')} ${clamped.map(modeText).join(', ')}</span>` : ''}<br>
    ${t('calibrationDev')}: ${stats.beforeMaxAbsPct}% → <b>${stats.afterMaxAbsPct}%</b> ${t('calibrationMax')} · ${stats.beforeMeanAbsPct}% → <b>${stats.afterMeanAbsPct}%</b> ${t('calibrationMean')}${desync ? html`<br>${desync}` : ''}`);
});
// Калібрування міняє лише числа: 3D і камера ті самі.
function calibrate() {
  const cal = calibrateFromLog(refreshLogPredictions(readLog()), { excludeStartUp: config.calibration.excludeStartUp });
  if (cal) change((cfg) => { cfg.calibration = mergeCalibration(cal, cfg.calibration); normalizeConfig(cfg); }, 'controls numbers journal');
  return !!cal;
}

export function startBurn() {
  onClick('saveTestBurn', () => saveTest());
  onClick('exportTestCsv', () => saveCsv(readLog()));
  onClick('calibrateModel', () => { const snap = takeSnapshot(); if (calibrate()) offerUndo('undoCalibrate', snap); });
  byId('excludeStartUp').addEventListener('change', calibrate); // сам прапорець уже поставила панель
  // Калібрування відновлюється з журналу, тож без підтвердження, але зі «Скасувати».
  onClick('resetCalibration', () => withUndo('undoCalReset', () => change((cfg) => { cfg.calibration = mergeCalibration(emptyCalibration(), cfg.calibration); }, 'numbers journal')));
  // Очищення журналу незворотне без знімка: підтвердження + «Скасувати» (повертає сирий журнал).
  onClick('clearTestLog', () => {
    if (readLog().length) confirmThen('confirmClearLogMsg', 'confirmClearLogYes', () => withUndo('undoClearLog', () => { writeRaw(null); paint('journal'); }));
  });
}
