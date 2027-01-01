// Журнал випробувань, калібрування моделі за ним і Test Burn.
// Лише цей файл: node tests/calibration.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, base, readApp } from './helper.mjs';
import { PhysicsModel } from '../js/physics-model.js';
import { defaultConfig, normalizeConfig } from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { OVERSIZE_RATIO, evaluateRoom } from '../js/room.js';
import {
  emptyCalibration, calibrateFromLog, mergeCalibration, configSnapshot, detectJournalDesync, refreshLogPredictions, evaluateCalibration,
} from '../js/calibration.js';
import { computeTestBurnCore, checkTestBurnPlausibility } from '../js/test-burn.js';
import { STR, TB_TXT } from '../js/i18n.js';

// 11. Калібрування на реальному журналі Test Burn зменшує відхилення
const realLog = [
  { mode: 'medium', predictedKw: 4.10, measuredKw: 4.11 },
  { mode: 'low', predictedKw: 2.89, measuredKw: 3.10 },
  { mode: 'high', predictedKw: 5.65, measuredKw: 5.37 },
];
const cal = calibrateFromLog(realLog);
ok(cal && cal.samples === 3, 'calibration fit from log', JSON.stringify(cal));
const stats = evaluateCalibration(realLog, cal);
ok(stats && stats.afterMaxAbsPct < stats.beforeMaxAbsPct, 'calibration reduces max deviation', JSON.stringify(stats));
ok(stats.afterMeanAbsPct < stats.beforeMeanAbsPct, 'calibration reduces mean deviation', JSON.stringify(stats));

// 11b. Застосування калібрування у PhysicsModel змінює потужність, але лишається finite
const calCfg = normalizeConfig(clone(defaultConfig));
calCfg.operation.mode = 'low';
calCfg.calibration = cal;
const lowNoCal = normalizeConfig(clone(defaultConfig)); lowNoCal.operation.mode = 'low';
const kwCal = PhysicsModel.evaluate(calCfg).metrics.heatOutputKw;
const kwNoCal = PhysicsModel.evaluate(lowNoCal).metrics.heatOutputKw;
ok(Number.isFinite(kwCal) && Math.abs(kwCal - kwNoCal) > 0.01, 'calibration changes output', JSON.stringify({ kwCal, kwNoCal }));

// 11c. excludeStartUp: start-up не входить у калібрування
const withStartup = [
  { mode: 'start-up', predictedKw: 6.0, measuredKw: 4.0 },
  { mode: 'medium', predictedKw: 4.0, measuredKw: 4.0 },
];
const calNoExcl = calibrateFromLog(withStartup);
const calExcl = calibrateFromLog(withStartup, { excludeStartUp: true });
ok(calExcl && calExcl.samples === 1, 'excludeStartUp drops start-up entry', JSON.stringify({ calNoExcl, calExcl }));
ok(calExcl.modeScale['start-up'] === 1, 'start-up modeScale untouched', JSON.stringify(calExcl.modeScale));

// 11d. clamped modes виявлено коли глобальний масштаб сильно відрізняється
const extreme = [
  { mode: 'medium', predictedKw: 4.0, measuredKw: 7.0 },
  { mode: 'low', predictedKw: 1.5, measuredKw: 7.0 },
  { mode: 'high', predictedKw: 8.0, measuredKw: 7.0 },
];
const calExt = calibrateFromLog(extreme);
ok(calExt, 'clamped modes computed');
const statsExt = evaluateCalibration(extreme, calExt);
ok(statsExt && Array.isArray(statsExt.clamped) && statsExt.clamped.length === 3, 'clamped mode list', JSON.stringify(statsExt.clamped));

// 11e. detectJournalDesync: синхронний журнал → 0, підміна → count
const livePredicted = PhysicsModel.evaluate({ ...base, calibration: { ...(base.calibration || {}), enabled: false } }).metrics.heatOutputKw;
const syncLog = [
  { mode: 'medium', predictedKw: +livePredicted.toFixed(2), measuredKw: +livePredicted.toFixed(2), config: JSON.parse(JSON.stringify(base)) },
];
ok(detectJournalDesync(syncLog).count === 0, 'sync journal detected as 0', JSON.stringify(detectJournalDesync(syncLog)));
const staleLog = [
  { mode: 'medium', predictedKw: +(livePredicted * 0.5).toFixed(2), measuredKw: +livePredicted.toFixed(2), config: JSON.parse(JSON.stringify(base)) },
];
const desyncResult = detectJournalDesync(staleLog);
ok(desyncResult.count === 1 && desyncResult.samples === 1, 'desynced journal detected', JSON.stringify(desyncResult));

// 11g. Minor #2: знімок журналу повний — прогноз по ньому = прогнозу по живому
// конфігу навіть із нестандартною вологістю; старий знімок без вологості
// і зсув моделі на ~3% (нижче старого порогу 5%) — ловляться.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.testBurn.woodMoisturePct = 25;
  const kwOf = (x) => PhysicsModel.evaluate({ ...x, calibration: { ...(x.calibration || {}), enabled: false } }).metrics.heatOutputKw;
  const snap = configSnapshot(c);
  const live = kwOf(c);
  ok(snap.testBurn.woodMoisturePct === 25 && !('camera' in snap) && !('calibration' in snap), 'snapshot keeps physics fields, drops UI ones', JSON.stringify(snap.testBurn));
  ok(Math.abs(kwOf(snap) - live) < 1e-9, 'snapshot prediction equals live prediction', JSON.stringify({ live, snap: kwOf(snap) }));
  const entry = (p, cfg) => ({ mode: 'medium', predictedKw: +p.toFixed(2), measuredKw: 5, config: cfg });
  ok(detectJournalDesync([entry(live, snap)]).count === 0, 'fresh full snapshot is in sync');
  ok(detectJournalDesync([entry(live * 1.03, snap)]).count === 1, '3% model drift is detected');
  const legacy = clone(snap); delete legacy.testBurn.woodMoisturePct;
  ok(detectJournalDesync([entry(live, legacy)]).count === 1, 'legacy snapshot without moisture is flagged');
}

// 11h. Після оновлення фізики журнал зі старими прогнозами не має калібрувати нову
// модель за старими цифрами: refreshLogPredictions перераховує predictedKw за
// знімком конфігу, тож масштаб (виміряне / прогноз) і відсотки «до/після»
// рахуються відносно ПОТОЧНОЇ моделі. Записи без знімка лишаються як були.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const kwOf = (x) => PhysicsModel.evaluate({ ...x, calibration: { ...(x.calibration || {}), enabled: false } }).metrics.heatOutputKw;
  const live = kwOf(c);
  const measured = +(live * 0.9).toFixed(2);
  // Запис, зроблений моделлю, що прогнозувала на 25 % менше (стара модель).
  const stale = { mode: 'medium', predictedKw: +(live * 0.75).toFixed(2), measuredKw: measured, config: configSnapshot(c) };
  const noSnap = { mode: 'low', predictedKw: 2, measuredKw: 1.8 };
  ok(detectJournalDesync([stale]).count === 1, 'the stale record is flagged as desynced');
  const fresh = refreshLogPredictions([stale, noSnap]);
  ok(Math.abs(fresh[0].predictedKw - live) <= 0.006 && fresh[1] === noSnap && stale.predictedKw !== fresh[0].predictedKw, 'refreshLogPredictions re-predicts snapshot records with the current model and leaves the others alone', JSON.stringify({ live, fresh: fresh[0].predictedKw, stale: stale.predictedKw }));
  const calStale = calibrateFromLog([stale]), calFresh = calibrateFromLog(fresh.slice(0, 1));
  ok(Math.abs(calFresh.globalScale - measured / live) < 0.01 && Math.abs(calStale.globalScale - measured / live) > 0.1, 'calibration from the refreshed log scales the CURRENT model (≈0.9), the stale log would give ≈1.2', JSON.stringify({ stale: calStale.globalScale, fresh: calFresh.globalScale }));
  // Збережений (застарілий) масштаб, застосований до свіжих прогнозів, більше не
  // маскується: «після» показує реальне відхилення (≈ −25 %), а не майже ідеальний збіг.
  const afterFresh = evaluateCalibration(fresh.slice(0, 1), calFresh).afterMaxAbsPct;
  const afterStaleScale = evaluateCalibration(fresh.slice(0, 1), calStale).afterMaxAbsPct;
  ok(afterFresh < 1.5 && afterStaleScale > 10, 'the "after" deviation is measured against the current model: a stale stored scale shows up instead of looking perfect', JSON.stringify({ afterFresh, afterStaleScale }));
  ok(refreshLogPredictions(undefined).length === 0 && refreshLogPredictions([null])[0] === null, 'refreshLogPredictions tolerates an empty or broken journal');
}

// 11f. Major #1: шлях UI (calibrateModel) — повторне калібрування зі знятим
// excludeStartUp дає ті самі фактори, прапорець не злітає назад у true.
{
  let c = normalizeConfig(clone(defaultConfig));
  c.calibration.excludeStartUp = false;
  const uiCalibrate = () => {
    const r = calibrateFromLog(withStartup, { excludeStartUp: !!c.calibration.excludeStartUp });
    c = normalizeConfig({ ...c, calibration: mergeCalibration(r, c.calibration) });
    return c.calibration;
  };
  const first = uiCalibrate();
  const second = uiCalibrate();
  ok(first.excludeStartUp === false && second.excludeStartUp === false, 'UI calibration keeps excludeStartUp=false', JSON.stringify({ first: first.excludeStartUp, second: second.excludeStartUp }));
  ok(first.globalScale === second.globalScale && first.samples === second.samples && first.samples === 2, 'UI calibration is idempotent', JSON.stringify({ first, second }));
  c = normalizeConfig({ ...c, calibration: mergeCalibration(emptyCalibration(), c.calibration) });
  ok(c.calibration.excludeStartUp === false && c.calibration.enabled === false, 'reset keeps excludeStartUp', JSON.stringify(c.calibration));
}

// --- Кластер A: Test Burn і стан кімнати ---
{
  const pred = PhysicsModel.evaluate(base);
  const tb = (o) => ({ ...base.testBurn, loadMode: 'manual', loadKg: 7.8, measuredBurnHours: 7.5, ...o });
  const over = computeTestBurnCore(pred, tb({ measuredUsefulHeatKwh: 100 }));
  ok(over.overUnity && over.measuredEfficiency === null && over.measuredEfficiencyRawPct > 100, 'Test Burn: віддача > палива -> overUnity, ККД не клампиться до 100');
  ok(checkTestBurnPlausibility(over).some((i) => i.code === 'TB_OVER_UNITY' && i.severity === 'error'), 'Test Burn: TB_OVER_UNITY (error)');
  const fuel = 7.8 * pred.metrics.woodEnergyKwhKg;
  const good = computeTestBurnCore(pred, tb({ measuredUsefulHeatKwh: fuel * 0.7 }));
  ok(!good.overUnity && Math.abs(good.measuredEfficiency - 70) < 0.5 && checkTestBurnPlausibility(good).length === 0, 'Test Burn: нормальний ввід без попереджень');
  ok(checkTestBurnPlausibility(computeTestBurnCore(pred, tb({ measuredUsefulHeatKwh: fuel * 0.95 }))).some((i) => i.code === 'TB_EFF_HIGH'), 'Test Burn: ККД вище стелі моделі -> TB_EFF_HIGH');
  ok(checkTestBurnPlausibility(computeTestBurnCore(pred, tb({ loadKg: pred.metrics.maxLoadKg + 5, measuredUsefulHeatKwh: 0 }))).some((i) => i.code === 'TB_LOAD_OVER_MAX'), 'Test Burn: закладка > max топки -> TB_LOAD_OVER_MAX');
  ok(checkTestBurnPlausibility(computeTestBurnCore(pred, tb({ glassTempC: 400, stoveTopTempC: 300, measuredUsefulHeatKwh: 0 }))).some((i) => i.code === 'TB_TEMP_ORDER'), 'Test Burn: скло гарячіше за верх -> TB_TEMP_ORDER');
  const auto = computeTestBurnCore(pred, { ...tb({ measuredUsefulHeatKwh: 10 }), loadMode: 'auto' });
  ok(auto.fuelBasis === 'recommended' && checkTestBurnPlausibility(auto).some((i) => i.code === 'TB_FUEL_AUTO'), 'Test Burn: auto-режим підписує паливо як модельну закладку');
  const codes = ['TB_OVER_UNITY', 'TB_EFF_HIGH', 'TB_FUEL_AUTO', 'TB_LOAD_OVER_MAX', 'TB_TEMP_ORDER'];
  ok(codes.every((c) => typeof TB_TXT.uk[c] === 'function' && typeof TB_TXT.en[c] === 'function'), 'TB_TXT має всі коди в uk і en');
  ok(STR.uk.roomOversized && STR.en.roomOversized && STR.uk.moistureHint && STR.en.moistureHint && STR.uk.modelBurnHours && STR.en.modelBurnHours && STR.uk.testSaveBlocked && STR.en.testSaveBlocked, 'нові ключі кластера A є в обох мовах');
  // Вологість впливає на модель, тож її повзунок мусить перерахувати всі показники (не лише підсумок тестового горіння).
  const dry = PhysicsModel.evaluate({ ...base, testBurn: { ...base.testBurn, woodMoisturePct: 8 } }).metrics;
  const wet = PhysicsModel.evaluate({ ...base, testBurn: { ...base.testBurn, woodMoisturePct: 35 } }).metrics;
  ok(dry.efficiencyPct > wet.efficiencyPct && dry.burnTimeHours > wet.burnTimeHours, 'вологість змінює ККД і час горіння моделі');
  ok(/id="woodMoisturePct"[^>]* data-then="numbers"/.test(readApp('index.html')), 'повзунок вологості перераховує всі показники');
  // Кімната
  const bigStove = evaluateRoom({ ...base, room: { ...base.room, inputMode: 'volume', volumeM3: 20, purpose: 'room' } });
  ok(bigStove.status === 'oversized' && bigStove.ratio > OVERSIZE_RATIO && bigStove.enough, 'evaluateRoom: велика піч у малій кімнаті -> oversized');
  const lowRoom = evaluateRoom({ ...base, room: { ...base.room, inputMode: 'volume', volumeM3: 500, purpose: 'room' } });
  ok(lowRoom.status === 'low' && !lowRoom.enough, 'evaluateRoom: мала піч у великій кімнаті -> low');
  const okRoom = evaluateRoom({ ...base, room: { ...base.room, inputMode: 'volume', volumeM3: Math.round(bigStove.actualKw * 14 / 1.2), purpose: 'room' } });
  ok(okRoom.status === 'ok', 'evaluateRoom: підібраний обʼєм -> ok', JSON.stringify(okRoom));
}
