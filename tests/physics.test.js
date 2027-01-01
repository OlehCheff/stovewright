// Модель печі: повітря, тяга, потужність, ККД, час горіння, температури, попередження.
// Лише цей файл: node tests/physics.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, round, base, PLATE_PRESETS, uiCell, readApp, UI } from './helper.mjs';
import { PhysicsModel, compareOutlets } from '../js/physics-model.js';
import {
  MODEL_PRESETS, defaultConfig, deepMerge, normalizeConfig, applyModelPreset, validateConfig, encodeConfig, decodeConfig, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { DRAFT, FLUE } from '../js/estimates.js';
import { STR } from '../js/i18n.js';
import { CREOSOTE_WARN_C, PHI_BAND_MAX, PHI_RICH_WARN } from '../js/thresholds.js';

// 1. medium в адекватних межах
let r = PhysicsModel.evaluate(base);
ok(r.metrics.efficiencyPct >= 65 && r.metrics.efficiencyPct <= 84, 'medium eff', JSON.stringify(r.metrics));
ok(r.metrics.heatOutputKw >= 4 && r.metrics.heatOutputKw <= 12, 'medium kW', JSON.stringify(r.metrics));
ok(r.metrics.burnTimeHours >= 3 && r.metrics.burnTimeHours <= 4.5, 'medium burn (full load ≈3–4.5 h)', JSON.stringify(r.metrics));
ok(r.metrics.draftPa > 0 && r.metrics.fireboxLiters > 20, 'draft+firebox', JSON.stringify(r.metrics));
ok(r.metrics.secondaryOpeningAreaCm2 > 0 && r.metrics.airWashOpeningAreaCm2 > 0, 'airflow areas', JSON.stringify(r.metrics));
ok(r.metrics.secondaryPreheatC > 100 && r.metrics.airWashPreheatC > 80, 'airflow preheat', JSON.stringify(r.metrics));
ok(r.metrics.recommendedLoadKg > 0 && r.metrics.maxLoadKg > r.metrics.recommendedLoadKg, 'load from firebox volume', JSON.stringify(r.metrics));
ok(r.metrics.combustionTempC > r.metrics.modeledFlueTempC && r.metrics.flueLossPct > 0, 'thermal zones and flue loss', JSON.stringify(r.metrics));
ok(r.metrics.usefulEnergyKwh > 0 && r.metrics.usefulEnergyKwh < r.metrics.inputEnergyKwh, 'energy balance', JSON.stringify(r.metrics));
ok(base.secondaryAir.preheatLengthCm > 0 && base.airWash.slotWidthPct >= 40, 'airflow config normalized', JSON.stringify({ secondary: base.secondaryAir, airWash: base.airWash }));

// 1b. insulated firebox retains more heat than an uninsulated shell
const bareThermal = normalizeConfig(clone(defaultConfig));
bareThermal.thermal.insulationThicknessCm = 0;
bareThermal.thermal.baffleRefractoryThicknessCm = 0;
const insulatedThermal = normalizeConfig(clone(defaultConfig));
insulatedThermal.thermal.insulationThicknessCm = 8;
insulatedThermal.thermal.baffleRefractoryThicknessCm = 8;
const bareResult = PhysicsModel.evaluate(bareThermal);
const insulatedResult = PhysicsModel.evaluate(insulatedThermal);
ok(insulatedResult.metrics.thermalRetentionPct > bareResult.metrics.thermalRetentionPct, 'insulation retention', JSON.stringify({ bare: bareResult.metrics.thermalRetentionPct, insulated: insulatedResult.metrics.thermalRetentionPct }));
ok(insulatedResult.metrics.fireboxLiters < bareResult.metrics.fireboxLiters, 'insulation reduces firebox volume', JSON.stringify({ bare: bareResult.metrics.fireboxLiters, insulated: insulatedResult.metrics.fireboxLiters }));

// 2. overnight: мала потужність, довге горіння + SMOKE_RISK можливий
let night = normalizeConfig(clone(defaultConfig));
applyModePreset(night, 'overnight');
r = PhysicsModel.evaluate(night);
ok(r.metrics.heatOutputKw < PhysicsModel.evaluate(base).metrics.heatOutputKw, 'overnight < medium power', JSON.stringify(r.metrics));
// Смуга 8–12 год — для здорової тяги (плато draftFactor); на холодній 5-метровій трубі
// повільний режим має тягу ≈6–7 Па (охолодження ∝ 1/витрата газу, REPORT §7), потужність
// нижча, а горіння довше за плато — тому вікно «повільна, але не стара 16–26 год» ширше.
ok(r.metrics.burnTimeHours >= 8 && r.metrics.burnTimeHours <= 14, 'overnight long burn (≈8–14 h on a 5 m chimney, not the old 16–26 h)', JSON.stringify(r.metrics));
const nightPlateau = r.metrics.burnTimeHours * r.breakdown.draftFactor / DRAFT.factorMax;
ok(nightPlateau >= 8 && nightPlateau <= 12, 'overnight burn without the draft throttle sits inside 8–12 h', JSON.stringify({ nightPlateau: +nightPlateau.toFixed(1), draftFactor: r.breakdown.draftFactor }));

// 3. high + тонка сталь = OVERHEAT_RISK
let hot = normalizeConfig(clone(defaultConfig));
applyModePreset(hot, 'high');
hot.materials.steelThicknessMm = 3;
r = PhysicsModel.evaluate(hot);
ok(r.warnings.some(w => w.code === 'OVERHEAT_RISK'), 'overheat warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 4. задушений режим = SMOKE_RISK
let choked = normalizeConfig(clone(defaultConfig));
choked.primaryAir.openPct = 10; choked.operation.secondaryAirPct = 15;
r = PhysicsModel.evaluate(choked);
ok(r.warnings.some(w => w.code === 'SMOKE_RISK'), 'smoke warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 5. малий secondary manifold та вузький air-wash дають окремі технічні warnings
let restricted = normalizeConfig(clone(defaultConfig));
restricted.combustion.washAsSecondary = false;
restricted.secondaryAir.holeCount = 4;
restricted.secondaryAir.holeDiameterCm = 0.4;
restricted.airWash.slotWidthPct = 50;
restricted.airWash.gapCm = 0.5;
restricted.airWash.intakePct = 100;
r = PhysicsModel.evaluate(restricted);
ok(r.warnings.some(w => w.code === 'SECONDARY_RESTRICTED'), 'secondary restriction warning', JSON.stringify(r.warnings.map(w=>w.code)));
ok(r.warnings.some(w => w.code === 'AIRWASH_LOW' || w.code === 'AIRWASH_JETS'), 'airwash geometry warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 6. низький димохід = слабка тяга
let lowStack = normalizeConfig(clone(defaultConfig));
lowStack.chimney.heightCm = 100; lowStack.chimney.diameterCm = 10; lowStack.chimney.totalHeightM = 2; lowStack.chimney.bends = 3; lowStack.operation.flameIntensity = 0.2;
r = PhysicsModel.evaluate(lowStack);
ok(r.metrics.draftPa < 10, 'weak draft value', JSON.stringify(r.metrics));
ok(r.warnings.some(w => w.code === 'DRAFT_WEAK'), 'draft warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 7. всі пресети без NaN
for (const m of ['start-up','low','medium','high','overnight']) {
  const c = normalizeConfig(clone(defaultConfig)); applyModePreset(c, m);
  const rr = PhysicsModel.evaluate(c);
  ok(Number.isFinite(rr.metrics.efficiencyPct) && Number.isFinite(rr.metrics.heatOutputKw), `preset ${m} finite`, JSON.stringify(rr.metrics));
}

// 8. модельні пресети дають валідну геометрію
for (const name of Object.keys(MODEL_PRESETS)) {
  let c = normalizeConfig(clone(defaultConfig));
  c = applyModelPreset(c, name);
  const validation = validateConfig(c);
  ok(validation.valid, `model preset ${name} valid`, JSON.stringify(validation.errors));
  ok(c.dimensions.widthCm >= 40 && c.dimensions.widthCm <= 140, `model preset ${name} dimensions`, JSON.stringify(c.dimensions));
}

// 9. некоректна геометрія повертає зрозумілий код, а не ламає сцену
const invalid = normalizeConfig(clone(defaultConfig));
invalid.door.widthCm = 70;
invalid.dimensions.widthCm = 40;
const invalidResult = validateConfig(invalid);
ok(!invalidResult.valid, 'invalid door geometry detected', JSON.stringify(invalidResult.errors));
ok(invalidResult.errors.some((item) => item.code === 'DOOR_TOO_WIDE'), 'invalid geometry has stable code');

// 16. Major #1: ККД не має зростати з вологістю дров: більше пари несе тепло в
// димохід (саме випаровування вже відняте від теплоти дров, REPORT §22).
{
  let anyRise = 0, n = 0;
  for (const w of [40, 70, 100, 130]) for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const c = normalizeConfig(clone(defaultConfig)); c.dimensions.widthCm = w; applyModePreset(c, mode); designInternals(c);
    let prevEff = -1, rose = false;
    for (const mo of [8, 15, 22, 28, 35]) {
      const cc = clone(c); cc.testBurn.woodMoisturePct = mo;
      const e = PhysicsModel.evaluate(cc).metrics.efficiencyPct;
      if (prevEff >= 0 && e > prevEff + 1e-9) rose = true;
      prevEff = e;
    }
    n++; if (rose) anyRise++;
  }
  ok(anyRise === 0, 'efficiency never rises with moisture', JSON.stringify({ cases: n, rose: anyRise }));
}

// 17. Major #2: бонус каталізатора видно навіть коли combustionEff уже на
// стелі 92 (типовий випадок для Standard/medium) — рахується ПІСЛЯ стелі.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const off = PhysicsModel.evaluate(c).metrics;
  const on = clone(c); on.combustion.catalyst.enabled = true;
  const onM = PhysicsModel.evaluate(on).metrics;
  ok(onM.catalystActive === true, 'catalyst active on default stove', JSON.stringify({ combustionTempC: onM.combustionTempC }));
  ok(onM.efficiencyPct > off.efficiencyPct, 'catalyst bonus visible in efficiencyPct', JSON.stringify({ off: off.efficiencyPct, on: onM.efficiencyPct }));
  ok(onM.heatOutputKw > off.heatOutputKw, 'catalyst bonus visible in heatOutputKw', JSON.stringify({ off: off.heatOutputKw, on: onM.heatOutputKw }));
}

// 18. SECONDARY_INACTIVE спрацьовує рівно тоді, коли зона горіння холодніша за температуру запалювання: на холодній вологій
// печі прибираємо полум'я від повного до нуля й бачимо обидва боки межі.
{
  const c = normalizeConfig(clone(defaultConfig));
  Object.assign(c.dimensions, { widthCm: 40, depthCm: 45, heightCm: 40 });
  c.materials.steelThicknessMm = 8; c.materials.firebrickThicknessCm = 2;
  applyModePreset(c, 'overnight'); designInternals(c);
  c.testBurn.woodMoisturePct = 35;
  const off = [], sides = { cold: 0, hot: 0 };
  for (let flame = 0; flame <= 1; flame += 0.02) {
    c.operation.flameIntensity = flame;
    const { metrics: m, warnings } = PhysicsModel.evaluate(c), warned = warnings.some((w) => w.code === 'SECONDARY_INACTIVE');
    if (m.combustionTempC === m.secondaryIgnitionC) continue; // округлені числа рівні: межа десь тут, і правий будь-який бік
    const cold = m.combustionTempC < m.secondaryIgnitionC;
    sides[cold ? 'cold' : 'hot']++;
    if (m.secondaryActive === cold || warned !== cold) off.push(`${flame.toFixed(2)}: ${m.combustionTempC} °C`);
  }
  ok(off.length === 0 && sides.cold > 3 && sides.hot > 3, 'SECONDARY_INACTIVE fires exactly when the burning zone is colder than the ignition temperature', JSON.stringify({ sides, off: off.slice(0, 5) }));
}

// 19. Major #4: DRAFT_WEAK спрацьовує на задокументованому сценарії
// (2 м димоходу + 3 вигини, medium). Поріг 8 Па на шкалі тяги кроку 2 (було 9 Па
// на старій шкалі, що завищувала тягу ≈2.1×).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.chimney.totalHeightM = 2; c.chimney.bends = 3;
  const r = PhysicsModel.evaluate(c);
  ok(r.metrics.draftPa < 8, 'weak-chimney scenario draft below the DRAFT_WEAK threshold (8 Pa)', JSON.stringify({ draftPa: r.metrics.draftPa }));
  ok(r.warnings.some((w) => w.code === 'DRAFT_WEAK'), 'DRAFT_WEAK fires on medium, 2m+3 bends', JSON.stringify(r.warnings.map((w) => w.code)));
}

// 20. Major #6: вихідна температура димоходу — гладка монотонна крива, а
// не лінійна формула, що впиралась у ту саму підлогу (40°C) для будь-якої
// печі на довгих трубах.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const exits = [2, 5, 9, 12].map((H) => { const cc = clone(c); cc.chimney.totalHeightM = H; return PhysicsModel.evaluate(cc).metrics.exitFlueTempC; });
  ok(exits.every((v, i) => i === 0 || v < exits[i - 1]), 'exitFlueTempC strictly decreases with flue height', JSON.stringify(exits));
  const hot = clone(c); hot.chimney.totalHeightM = 9; applyModePreset(hot, 'high'); designInternals(hot);
  const cold = clone(c); cold.chimney.totalHeightM = 9; applyModePreset(cold, 'overnight'); designInternals(cold);
  const hotExit = PhysicsModel.evaluate(hot).metrics.exitFlueTempC, coldExit = PhysicsModel.evaluate(cold).metrics.exitFlueTempC;
  ok(hotExit !== coldExit, 'exitFlueTempC does not collapse to one floor value at H=9', JSON.stringify({ hotExit, coldExit }));
}

// 27. Minor #14: normalizeConfig не дає NaN на нечислових значеннях
// (share-посилання чи вручну відредагований JSON з рядком замість числа).
{
  const fields = ['primaryAir.openPct', 'airWash.intakePct', 'operation.secondaryAirPct', 'operation.flameIntensity', 'thermal.insulationThicknessCm', 'thermal.baffleRefractoryThicknessCm', 'calibration.damping'];
  let bad = [];
  for (const path of fields) {
    const patch = {}; let t = patch; const parts = path.split('.'); parts.slice(0, -1).forEach((k) => { t = t[k] = {}; }); t[parts.at(-1)] = 'abc';
    const cfg = normalizeConfig(deepMerge(clone(defaultConfig), patch));
    const v = parts.reduce((a, k) => a?.[k], cfg);
    if (!Number.isFinite(v)) bad.push(path);
  }
  ok(bad.length === 0, 'normalizeConfig never leaves NaN from a non-numeric field', JSON.stringify(bad));
  const linkCfg = clone(defaultConfig); linkCfg.primaryAir.openPct = 'abc';
  const fromLink = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), decodeConfig(encodeConfig(linkCfg)))));
  ok(Number.isFinite(PhysicsModel.evaluate(fromLink).metrics.efficiencyPct), 'shared link with a corrupted field still evaluates to a finite result');
}

// 29. ККД залежить від надлишку повітря: зайве повітря → втрати в трубі
// (Зігерт, ∝ λ), нестача → недопал. Пік — біля Φ ≈ 0.5, спад в обидва боки.
{
  const at = (p, s, wash) => {
    const c = designInternals(normalizeConfig(clone(defaultConfig)));
    c.primaryAir.openPct = p; c.operation.secondaryAirPct = s; c.airWash.intakePct = wash;
    return PhysicsModel.evaluate(c).metrics;
  };
  const starved = at(0, 0, 0), peak = at(0, 100, 60), std = at(52, 55, 60), open = at(100, 100, 100);
  ok(open.flueLossPct > std.flueLossPct && std.flueLossPct > peak.flueLossPct, 'flue loss grows with excess air', JSON.stringify([peak.flueLossPct, std.flueLossPct, open.flueLossPct]));
  ok(open.efficiencyPct < std.efficiencyPct && std.efficiencyPct < peak.efficiencyPct, 'lean side: efficiency falls with excess air', JSON.stringify([peak.efficiencyPct, std.efficiencyPct, open.efficiencyPct]));
  ok(starved.incompleteCombustionLossPct > 0 && starved.efficiencyPct < peak.efficiencyPct, 'rich side: starved air loses efficiency to unburnt gas', JSON.stringify({ starved: starved.efficiencyPct, peak: peak.efficiencyPct }));
  ok(std.incompleteCombustionLossPct === 0, 'no unburnt loss inside target band Φ 0.4–0.5', JSON.stringify({ phi: std.equivalenceRatio }));
  // Пік ККД шукаємо свіпом (усі три входи разом 0…100 %), а не зашиваємо
  // точку: він має припадати на Φ ≈ 0.5 (межа недопалу λ = 2.0) в усіх режимах.
  for (const mode of ['low', 'medium', 'high']) {
    const sweep = [];
    for (let t = 0; t <= 100; t += 2) {
      const c = designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), mode), { keepBaffle: true });
      c.primaryAir.openPct = t; c.operation.secondaryAirPct = t; c.airWash.intakePct = t;
      const m = PhysicsModel.evaluate(c).metrics;
      sweep.push({ t, phi: m.equivalenceRatio, eff: m.efficiencyPct });
    }
    const top = sweep.reduce((a, b) => (b.eff > a.eff ? b : a));
    ok(top.phi >= 0.47 && top.phi <= 0.53, `${mode}: efficiency peaks near Φ 0.5 when all inlets open together`, JSON.stringify(top));
    ok(sweep[0].eff < top.eff && sweep[sweep.length - 1].eff < top.eff, `${mode}: efficiency falls on both the rich and the lean side of the peak`, JSON.stringify({ closed: sweep[0].eff, peak: top.eff, open: sweep[sweep.length - 1].eff }));
  }
}

// 31. Штучні межі потужності прибрано: модель показує те, що рахує.
// Раніше gross затискався в 1.5–24 кВт, а net — у 1.0–20 кВт, тож будь-яка
// мала піч «видавала» 1.15 кВт, а майстерня — 18.05 кВт, причому її high
// (16.88) був СЛАБШИЙ за medium. Тест поведінковий: перевіряємо напрямки
// й співвідношення, а не конкретні числа.
{
  const kwOf = (w, d, h, mode = 'medium') => {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h });
    applyModePreset(c, mode); designInternals(c);
    return PhysicsModel.evaluate(c).metrics;
  };
  const tiny = kwOf(30, 30, 40);
  ok(tiny.heatOutputKw > 0 && tiny.heatOutputKw < 0.5, 'tiny stove reports its honest sub-kW output', JSON.stringify({ kw: tiny.heatOutputKw, firebox: tiny.fireboxLiters }));
  const sizes = [[30, 30, 40], [50, 45, 70], [70, 55, 95], [100, 70, 120], [140, 120, 180]].map((s) => kwOf(...s).heatOutputKw);
  ok(sizes.every((v, i) => i === 0 || v > sizes[i - 1]), 'power grows monotonically with stove size', JSON.stringify(sizes));
  const big = normalizeConfig(clone(defaultConfig));
  Object.assign(big.dimensions, { widthCm: 118, depthCm: 82, heightCm: 128 });
  const modes = {};
  for (const m of ['low', 'medium', 'high']) { const c = clone(big); applyModePreset(c, m); designInternals(c); modes[m] = PhysicsModel.evaluate(c).metrics.heatOutputKw; }
  ok(modes.low < modes.medium && modes.medium < modes.high, 'big stove: high > medium > low (no ceiling inversion)', JSON.stringify(modes));
  ok(modes.medium > 20, 'big stove is no longer truncated at the old 20 kW net ceiling', JSON.stringify(modes));
  // Санітарний захист лишається: пошкоджений конфіг дає 0, а не NaN/Infinity.
  const broken = normalizeConfig(clone(defaultConfig));
  broken.dimensions.widthCm = Infinity;
  const bm = PhysicsModel.evaluate(broken).metrics;
  ok(Number.isFinite(bm.heatOutputKw) && Number.isFinite(bm.grossHeatOutputKw), 'corrupted geometry never yields NaN/Infinity power', JSON.stringify({ gross: bm.grossHeatOutputKw, net: bm.heatOutputKw }));
}

// 35. Поради блоку «Повітря для горіння» відповідають фізиці: Φ = 1/λ, високе Φ — багата
// суміш, тобто повітря МАЛО. Раніше тексти phiRich/phiLean були переставлені
// в обох словниках і радили рівно протилежне.
{
  const dir = (s) => (/Додайте|Add/.test(s) ? 'more' : /Зменште|Reduce/.test(s) ? 'less' : '?');
  for (const l of ['uk', 'en']) {
    ok(STR[l].phiRich && STR[l].phiLean && STR[l].phiInBand, `phi hints exist in ${l}`);
    ok(dir(STR[l].phiRich) === 'more', `phiRich (Φ>0.5) tells the user to add air in ${l}`, STR[l].phiRich);
    ok(dir(STR[l].phiLean) === 'less', `phiLean (Φ<0.4) tells the user to cut air in ${l}`, STR[l].phiLean);
  }
  // Та сама семантика в моделі: більше повітря → менше Φ; Φ>0.55 → MIX_RICH.
  // λ тепер із ПЛОЩ: air-wash — ≈78 % відкритої площі medium, тож «закрите»
  // чи «навстіж» має означати ВСІ три входи, а не лише primary/secondary.
  const at = (p, s, wash) => {
    const c = designInternals(normalizeConfig(clone(defaultConfig)));
    c.primaryAir.openPct = p; c.operation.secondaryAirPct = s; c.airWash.intakePct = wash;
    return PhysicsModel.evaluate(c);
  };
  const rich = at(0, 0, 0), lean = at(100, 100, 100);
  ok(rich.metrics.equivalenceRatio > lean.metrics.equivalenceRatio, 'more air lowers Φ', JSON.stringify({ rich: rich.metrics.equivalenceRatio, lean: lean.metrics.equivalenceRatio }));
  ok(rich.warnings.some((w) => w.code === 'MIX_RICH'), 'closed air gives MIX_RICH (too little air)', JSON.stringify(rich.warnings.map((w) => w.code)));
  // Порада phiLean (зменшити повітря) має сенс лише якщо відкрите повітря
  // справді жене Φ до нижнього краю зони, а MIX_RICH там уже не спрацьовує.
  ok(lean.metrics.equivalenceRatio < 0.4 && !lean.warnings.some((w) => w.code === 'MIX_RICH'), 'wide open air lands below the target band, not in the rich zone', JSON.stringify({ phi: lean.metrics.equivalenceRatio }));
}

// 67. λ із ПЛОЩ відкритих входів (крок 1 із 4: λ → тяга → час горіння → перепін).
// Повітря задають відкриті площі (primary, вторинний шлях із заслінкою, щілина
// air-wash, tertiary), а не відсотки слайдерів з умовними вагами.
{
  const mkStove = (name, mode) => designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode), { keepBaffle: true });
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const presetNames = Object.keys(MODEL_PRESETS);

  // (а) Розмір печі на λ не впливає: частка відкритої площі однакова для всієї
  // серії (медіум), а не абсолютні см² — WS-1 і WS-10 мають ту саму Φ.
  const mediumPhis = presetNames.map((n) => evalOf(mkStove(n, 'medium')).metrics.equivalenceRatio);
  ok(Math.max(...mediumPhis) - Math.min(...mediumPhis) < 0.03, 'medium Φ is size-independent across WS-1…WS-10', JSON.stringify(mediumPhis));
  ok(mediumPhis.every((p) => p >= 0.4 && p <= 0.5), 'medium Φ of every WS model sits inside the 0.4–0.5 band', JSON.stringify(mediumPhis));

  // (б) λ монотонно росте від ВІДКРИТОЇ площі кожного входу.
  const c0 = mkStove('ws6', 'medium');
  const lamAt = (mut) => { const c = clone(c0); mut(c); return evalOf(c).metrics.lambda; };
  const levers = {
    'primary opening': (v) => (c) => { c.primaryAir.openPct = v; },
    'secondary slider': (v) => (c) => { c.operation.secondaryAirPct = v; },
    'air-wash intake': (v) => (c) => { c.airWash.intakePct = v; },
    'air-wash gap': (v) => (c) => { c.airWash.gapCm = v; },
  };
  const ranges = { 'primary opening': [0, 25, 50, 75, 100], 'secondary slider': [0, 25, 50, 75, 100], 'air-wash intake': [0, 25, 50, 75, 100], 'air-wash gap': [0.5, 1, 1.5, 2, 3] };
  for (const [name, make] of Object.entries(levers)) {
    const seq = ranges[name].map((v) => lamAt(make(v)));
    ok(seq.every((x, i) => i === 0 || x >= seq[i - 1]) && seq[seq.length - 1] > seq[0], `λ grows monotonically with ${name}`, JSON.stringify(seq));
  }
  const withTertiary = clone(c0); withTertiary.combustion.tertiary.enabled = true;
  ok(evalOf(withTertiary).metrics.lambda > evalOf(c0).metrics.lambda, 'tertiary holes add air');

  // (в) Вага слайдера = його реальна частка площі. Розкладаємо повний хід λ
  // (усе закрито → усе навстіж) на внески трьох входів; внески лінійні по
  // площах, тож їх сума дає повний хід. Secondary — малий (труба з ~10 отворами
  // послідовно з заслінкою), air-wash — домінує (щілина на всю ширину скла).
  const closed = clone(c0);
  closed.primaryAir.openPct = 0; closed.operation.secondaryAirPct = 0; closed.airWash.intakePct = 0;
  closed.airWash.gapCm = 3;
  const lamClosed = evalOf(closed).metrics.lambda;
  const only = (mut) => { const c = clone(closed); mut(c); return evalOf(c).metrics.lambda - lamClosed; };
  const swing = { primary: only((c) => { c.primaryAir.openPct = 100; }), secondary: only((c) => { c.operation.secondaryAirPct = 100; }), wash: only((c) => { c.airWash.intakePct = 100; }) };
  const total = swing.primary + swing.secondary + swing.wash;
  const share = Object.fromEntries(Object.entries(swing).map(([k, v]) => [k, +(v / total).toFixed(3)]));
  ok(share.secondary >= 0.03 && share.secondary <= 0.12, 'secondary slider carries only its real area share of the λ swing (3–12 %, was 35 % of a weight)', JSON.stringify(share));
  ok(share.wash >= 0.7 && share.wash <= 0.92 && share.wash > 5 * share.primary, 'air-wash dominates the λ swing, then primary, then secondary', JSON.stringify(share));
  const dSec = lamAt((c) => { c.operation.secondaryAirPct = 100; }) - lamAt((c) => { c.operation.secondaryAirPct = 20; });
  ok(dSec > 0 && dSec < 0.1, 'secondary slider 20→100 % moves λ by < 0.1 (was 0.45)', JSON.stringify({ dSec }));

  // (г) λ — властивість відкритих площ, а не тяги: висота димоходу її не міняє
  // (тяга впливає на потужність і швидкості, але не на відношення площ).
  const tall = clone(c0); tall.chimney.totalHeightM = 10;
  ok(evalOf(tall).metrics.lambda === evalOf(c0).metrics.lambda, 'λ does not depend on chimney height / draft');

  // (д) Не спамимо попередженнями: у жодному режимі жодної моделі серії
  // (50 клітинок) немає MIX_RICH/MIX_LEAN — start-up навмисно відкритий навстіж
  // (Φ ≈ 0.32 там норма), overnight навмисно багатий. Але обидва досяжні.
  let spam = [];
  for (const n of presetNames) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const codes = evalOf(mkStove(n, m)).warnings.map((w) => w.code).filter((code) => code === 'MIX_RICH' || code === 'MIX_LEAN');
    if (codes.length) spam.push(`${n}/${m}:${codes}`);
  }
  ok(spam.length === 0, 'MIX_RICH/MIX_LEAN do not fire in any WS preset × mode (50 cases)', JSON.stringify(spam));
  const su = evalOf(mkStove('ws6', 'start-up'));
  ok(su.metrics.equivalenceRatio < 0.35 && !su.warnings.some((w) => w.code === 'MIX_LEAN'), 'start-up is deliberately lean and exempt from MIX_LEAN', JSON.stringify({ phi: su.metrics.equivalenceRatio }));
  const starved = clone(c0); starved.primaryAir.openPct = 0; starved.operation.secondaryAirPct = 0; starved.airWash.intakePct = 0;
  ok(evalOf(starved).warnings.some((w) => w.code === 'MIX_RICH'), 'MIX_RICH stays reachable in medium when every inlet is closed');

  // (е) Порада під шкалою веде до того повзунка, який справді виправляє повітря: зі склом - «на скло», без скла - «під дрова» й «бафля».
  {
    const phiAt = (glass, p, s, w) => { const c = clone(c0); c.door.glass = glass; c.primaryAir.openPct = p; c.operation.secondaryAirPct = s; c.airWash.intakePct = w; return evalOf(c).metrics.equivalenceRatio2; };
    ok(phiAt(true, 52, 55, 10) > PHI_RICH_WARN && phiAt(true, 95, 95, 10) > PHI_BAND_MAX && phiAt(true, 52, 55, 60) <= PHI_BAND_MAX, 'мало повітря зі склом виправляє лише повзунок «на скло»: решта, навіть відкриті майже повністю, до зеленої зони не доводять', JSON.stringify([phiAt(true, 52, 55, 10), phiAt(true, 95, 95, 10), phiAt(true, 52, 55, 60)]));
    const all = phiAt(false, 95, 95, 0), wood = phiAt(false, 40, 95, 0), baffle = phiAt(false, 95, 20, 0), both = phiAt(false, 40, 20, 0);
    ok(all < 0.35 && wood - all >= 0.05 && baffle - all >= 0.05 && both >= 0.38 && both <= 0.5, 'забагато повітря без скла виправляють повзунки «під дрова» й «бафля»', JSON.stringify([all, wood, baffle, both]));
  }
}

// 68. Тяга (крок 2 із 4: λ → тяга → час горіння → перепін). Середня температура
// стовпа з експоненційного профілю охолодження + один підписаний коефіцієнт
// «робоча/теоретична» (ОЦІНКА) замість старої завищеної в 2–3 рази тяги.
// Перевіряємо ПОВЕДІНКУ (реалістичне вікно, монотонність, поріг слабкої тяги,
// незмінність потужності), а не точні константи. Усе через keepBaffle.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const mk = (mode = 'medium') => designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), mode), { keepBaffle: true });
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const c0 = mk();
  const at = (mut, base = c0) => { const c = clone(base); mut(c); return evalOf(c); };
  const drafts = (mut, values, base = c0) => values.map((v) => at((c) => mut(c, v), base).metrics.draftPa);
  const setH = (c, H) => { c.chimney.totalHeightM = H; };

  // (а) Реалістичне вікно: типова експлуатаційна тяга 10–20 Па на 4–5 м (паспорти
  // 0.04–0.08 in wc), а не 30 Па. Усі п'ять режимів на 4–6 м, medium на 5 м.
  const win = {};
  for (const m of MODES) win[m] = [4, 5, 6].map((H) => at((c) => setH(c, H), mk(m)).metrics.draftPa);
  // Повільний режим на холодній трубі тягне слабше (газ остигає: витрата мала, k велике;
  // 8-Па поріг DRAFT_WEAK для overnight не діє, там він 4 Па) — його нижня межа ≈4 Па, решти режимів — 8 Па.
  // Гарячі режими з великою витратою газу (start-up/high) тягнуть сильніше за medium,
  // бо їх газ остигає менше: верх вікна 25 Па (було 22, коли охолодження не залежало від витрати).
  const working = Object.entries(win).filter(([m]) => m !== 'overnight').flatMap(([, v]) => v);
  ok(working.every((v) => v >= 8 && v <= 25) && win.overnight.every((v) => v >= 4 && v <= 25), 'draft sits in a realistic 8–25 Pa band on 4–6 m in start-up/low/medium/high (overnight: 4–25 Pa)', JSON.stringify(win));
  const d5 = at((c) => setH(c, 5)).metrics.draftPa;
  ok(d5 >= 10 && d5 <= 18, 'default stove, medium, 5 m: draft 10–18 Pa (was ≈30)', JSON.stringify({ d5 }));
  ok(Math.abs(evalOf(c0).metrics.draftPa - d5) < 1e-9 && c0.chimney.totalHeightM === 5, 'the default stove has a 5 m chimney');
  const d3to9 = drafts(setH, [3, 4, 5, 6, 7, 8, 9]);
  ok(d3to9.every((v) => v >= 8 && v <= 25), 'medium draft stays in 8–25 Pa for 3–9 m', JSON.stringify(d3to9));

  // (б) Монотонність: зростає з висотою (стелі 40 Па більше немає), падає з
  // вигинами, росте з діаметром труби; ні NaN, ні виходу за запобіжник.
  const byH = drafts(setH, [2, 3, 5, 7, 9, 12]);
  ok(byH.every((v, i) => i === 0 || v > byH[i - 1]), 'draft rises strictly with chimney height up to 12 m (no 40 Pa ceiling)', JSON.stringify(byH));
  const byBends = drafts((c, b) => { c.chimney.bends = b; }, [0, 1, 2, 3, 4]);
  ok(byBends.every((v, i) => i === 0 || v < byBends[i - 1]), 'draft falls strictly with bends', JSON.stringify(byBends));
  const byDia = drafts((c, D) => { c.chimney.diameterCm = D; }, [10, 14, 18, 25]);
  ok(byDia.every((v, i) => i === 0 || v > byDia[i - 1]), 'draft rises with chimney diameter (a narrower flue draws worse)', JSON.stringify(byDia));
  // Гази остигають вздовж труби, тож середня температура стовпа падає з висотою:
  // удвічі вищий димохід дає МЕНШЕ ніж удвічі більшу тягу (стара модель була лінійна).
  const d10 = drafts(setH, [10])[0];
  ok(d10 > d5 && d10 < 2 * d5, 'doubling the height gives less than double the draft (the gas cools along the stack)', JSON.stringify({ d5, d10 }));
  // Гарячіший режим тягне сильніше за холодніший на тій самій висоті.
  const byMode = MODES.map((m) => at((c) => setH(c, 5), mk(m)).metrics.draftPa);
  ok(byMode[4] < byMode[1] && byMode[1] < byMode[2] && byMode[2] < byMode[3], 'hotter burn draws harder at the same height (overnight < low < medium < high)', JSON.stringify(byMode));
  let sane = 0, cells = 0;
  for (const H of [2, 12]) for (const b of [0, 4]) for (const D of [10, 25]) for (const m of MODES) {
    const v = at((c) => { setH(c, H); c.chimney.bends = b; c.chimney.diameterCm = D; }, mk(m)).metrics.draftPa;
    cells++; if (Number.isFinite(v) && v >= 1 && v < 100) sane++;
  }
  ok(sane === cells, 'draft is finite and inside [1, 100) Pa at the UI corners', JSON.stringify({ cells, sane }));
  // Стару стелю 40 Па знято: у найсприятливішому куті UI тяга > 30 Па і ще росте з висотою.
  const hi = mk('high');
  const hiTall = drafts((c, H) => { setH(c, H); c.chimney.diameterCm = 25; }, [9, 12], hi);
  ok(hiTall[0] > 30 && hiTall[1] > hiTall[0] && hiTall[1] < 100, 'high, Ø25: draft passes 30 Pa and is not flattened at the old 40 Pa ceiling', JSON.stringify(hiTall));

  // (в) DRAFT_WEAK: спрацьовує на короткому й на звивистому димоході, не на
  // типовому (5 м, ≤1 вигин, будь-який режим крім overnight, який вільний від нього).
  const weak = (mut, base = c0) => at(mut, base).warnings.some((w) => w.code === 'DRAFT_WEAK');
  ok(!weak(() => {}), 'DRAFT_WEAK does not fire on the default stove');
  ok(weak((c) => setH(c, 2)), 'DRAFT_WEAK fires on a 2 m chimney');
  ok(weak((c) => { setH(c, 2); c.chimney.bends = 3; }), 'DRAFT_WEAK fires on a 2 m chimney with 3 bends');
  ok(!weak((c) => setH(c, 3)), 'DRAFT_WEAK stays quiet on a 3 m chimney in medium');
  const quietModes = MODES.filter((m) => m !== 'overnight' && weak((c) => { setH(c, 5); c.chimney.bends = 1; }, mk(m)));
  ok(quietModes.length === 0, 'DRAFT_WEAK never fires on 5 m + 1 bend in start-up/low/medium/high', JSON.stringify(quietModes));
  // Overnight тягне природно слабше (≈6–10 Па на 5 м), тож 8-Па поріг для нього не діє, але
  // найслабша тяга серії не лишається без попередження: нижче 4 Па DRAFT_WEAK є в КОЖНОМУ режимі
  // (раніше виняток для overnight ховав і тягу 1.8 Па). Сітка висота × вигини × режим.
  const hidden = [], noisy = [];
  let weakCells = 0;
  for (const m of MODES) for (const H of [2, 3, 4, 5, 6, 8]) for (const b of [0, 1, 2, 3]) {
    const r = at((c) => { setH(c, H); c.chimney.bends = b; }, mk(m));
    const has = r.warnings.some((w) => w.code === 'DRAFT_WEAK');
    if (r.metrics.draftPa < 4 - 1e-9) { weakCells++; if (!has) hidden.push(`${m}/${H}m/${b}b:${r.metrics.draftPa}`); }
    if (m === 'overnight' && r.metrics.draftPa >= 4 && has) noisy.push(`${H}m/${b}b:${r.metrics.draftPa}`);
  }
  ok(weakCells > 0 && hidden.length === 0, 'any cell with a draft below 4 Pa carries DRAFT_WEAK, overnight included (nothing weak is hidden)', JSON.stringify({ weakCells, hidden: hidden.slice(0, 5) }));
  ok(noisy.length === 0, 'overnight keeps its relaxed threshold: a 4–8 Pa draft in overnight does not warn', JSON.stringify(noisy.slice(0, 5)));

  // (г) Потужність не стрибнула від переякорення: draftFactor тепер обмежує її
  // лише на слабкій тязі (нижче ≈8 Па), а на звичайному димоході лежить на плато.
  const ws6 = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws6'), 'medium');
  const kw6 = evalOf(ws6).metrics.heatOutputKw;
  ok(Math.abs(kw6 / MODEL_PRESETS.ws6.nominalKw - 1) <= 0.05, 'default (ws6) medium power stays within ±5 % of its pinned nominalKw', JSON.stringify({ kw6 }));
  const kwAt = (H, mode = 'medium') => at((c) => setH(c, H), mk(mode)).metrics.heatOutputKw;
  // Overnight виключено: його потужність обмежена тягою навіть на 5 м (тяга ≈6 Па < 7.8),
  // тож вища труба її піднімає — але ніколи не знижує.
  const plateauModes = MODES.filter((m) => m !== 'overnight');
  ok(plateauModes.every((m) => Math.abs(kwAt(5, m) / kwAt(8, m) - 1) < 0.02), 'power is on the draft plateau at 5 m and 8 m (same kW, ±2 %) in start-up/low/medium/high', JSON.stringify(plateauModes.map((m) => [kwAt(5, m), kwAt(8, m)])));
  ok(kwAt(8, 'overnight') >= kwAt(5, 'overnight') - 1e-9, 'overnight: a taller chimney never lowers the draft-limited power', JSON.stringify({ h5: kwAt(5, 'overnight'), h8: kwAt(8, 'overnight') }));
  const kw2 = kwAt(2), kw5 = kwAt(5);
  ok(kw2 < kw5 && kw2 >= kw5 * DRAFT.factorMin / DRAFT.factorMax - 1e-9, 'a weak 2 m draft throttles power, but never below the floor of the draft factor', JSON.stringify({ kw2, kw5 }));

  // (д) Швидкісні евристики лишились на своїй шкалі (від них залежать час
  // перебування, T зони й поріг AIRWASH_JETS): 1–7 м/с у димоході, не лякаючий
  // AIRWASH_JETS на типовій печі, і зростання з висотою.
  const m5 = evalOf(c0).metrics;
  ok(m5.stackVelocityMs >= 3 && m5.stackVelocityMs <= 5.5 && !evalOf(c0).warnings.some((w) => w.code === 'AIRWASH_JETS'), 'velocity heuristics stay on their fitted scale for the default stove', JSON.stringify({ stack: m5.stackVelocityMs, sec: m5.secondaryVelocityMs, wash: m5.airWashVelocityMs }));
  const sv = [2, 5, 9].map((H) => at((c) => setH(c, H)).metrics.stackVelocityMs);
  ok(sv.every((v, i) => i === 0 || v > sv[i - 1]), 'stack velocity rises with height', JSON.stringify(sv));

  // (е) Маршрут виходу: верхній вихід над піччю тягне краще за задній, для
  // стінного димоходу навпаки; різниця тяги десятки відсотків, не кратна.
  const up = compareOutlets(c0).values;
  ok(up.draftTop > up.draftRear && up.dDraftPct < -8 && up.dDraftPct > -30, 'route=up: rear gives 8–30 % less draft than top', JSON.stringify(up));
  const wallCfg = clone(c0); wallCfg.chimney.route = 'wall';
  const wall = compareOutlets(wallCfg).values;
  ok(wall.draftRear > wall.draftTop && wall.dDraftPct > 8 && wall.dDraftPct < 45, 'route=wall: rear gives 8–45 % more draft than top', JSON.stringify(wall));

  // (ж) Тяга й температура на ВИХОДІ рахуються від одного профілю T(z): газ
  // не виходить із труби гарячішим, ніж увійшов (раніше exit стартував від
  // modeledFlueTempC і на low/overnight виходив гарячішим за T на патрубку),
  // а кожен метр труби його остуджує. Усі 50 пресет × режим на 3 висотах.
  const hotter = [], notCooling = [];
  for (const name of Object.keys(MODEL_PRESETS)) for (const m of MODES) {
    const base = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), m);
    let prevExit = Infinity;
    for (const H of [3, 5, 9]) {
      const cc = clone(base); setH(cc, H);
      const mm = evalOf(cc).metrics;
      if (mm.exitFlueTempC > mm.stackGasC) hotter.push(`${name}/${m}/H${H}:${mm.exitFlueTempC}>${mm.stackGasC}`);
      // Строге остигання — доки газ вище температури довкілля (20 °C): нижче він не
      // охолоджується, і два сусідні H можуть обидва лежати на цій підлозі.
      if (!(mm.exitFlueTempC < prevExit) && !(mm.exitFlueTempC <= 20 && prevExit <= 20)) notCooling.push(`${name}/${m}/H${H}`);
      prevExit = mm.exitFlueTempC;
    }
  }
  ok(hotter.length === 0, 'the exit gas is never hotter than the gas that entered the chimney (one T(z) profile for draft and exit)', JSON.stringify(hotter.slice(0, 5)));
  ok(notCooling.length === 0, 'the exit gas cools with every extra metre of chimney', JSON.stringify(notCooling.slice(0, 5)));
  // Наслідок єдиного профілю: повільні режими на типовій 5-метровій одностінній
  // трубі остигають нижче 150 °C (CREOSOTE_RISK), робочі — ні.
  const creosote = Object.fromEntries(MODES.map((m) => [m, at((c) => setH(c, 5), mk(m)).warnings.some((w) => w.code === 'CREOSOTE_RISK')]));
  ok(creosote.low && creosote.overnight && !creosote['start-up'] && !creosote.medium && !creosote.high, 'CREOSOTE_RISK on a 5 m chimney: low and overnight fire, start-up/medium/high do not', JSON.stringify(creosote));
}

// 69. Час горіння (крок 3 із 4: λ → тяга → час горіння → перепін). burn = енергія
// закладки / потужність, БЕЗ множників режиму й сталі: колишні burnFactor
// 0.72…1.75 і (1+0.015·сталь) лічили двічі (heat·burn давало 74–196 % енергії
// дров, overnight 16–26 год). Режими розрізняє розмір закладки (fillFactor) і
// потужність. Перевіряємо ПОВЕДІНКУ: баланс енергії, порядок режимів, смуги
// повної закладки, вплив калібрування/тяги/сталі, поріг STARTUP_LONG. Без свіпів.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  // Типові межі часу горіння повної закладки (год): ОЦІНКА, REPORT §7.
  const BANDS = { 'start-up': [0.7, 1.2], low: [5, 7], medium: [3, 4.5], high: [1.5, 2.5], overnight: [8, 12] };
  const mkPreset = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const metricsOf = (c) => PhysicsModel.evaluate(c).metrics;
  const names = Object.keys(MODEL_PRESETS);
  // Смуги — для ЗДОРОВОЇ тяги (плато draftFactor 1.3, тяга ≥ ≈7.8 Па). Мала піч або повільний
  // режим на холодній 5-метровій трубі має слабшу тягу, потужність нижча, горіння довше
  // (охолодження труби ∝ 1/витрата газу, REPORT §7): це чесний наслідок, а не збій смуги.
  // Тому смуги перевіряємо на «часі без впливу тяги» = burn·draftFactor/1.3 (потужність
  // там та сама, що на плато), а реальний час — окремо: поза смугою він лише довший і лише
  // там, де тяга справді слабка.
  const DRAFT_MAX = DRAFT.factorMax;
  const plateauHours = (c) => { const e = PhysicsModel.evaluate(c); return e.metrics.burnTimeHours * e.breakdown.draftFactor / DRAFT_MAX; };

  // (а) Баланс енергії: heat × burn = корисна енергія закладки (η скорочується).
  // Допуск — лише округлення метрик (потужність до 0.01 кВт, час до 0.1 год, енергія до 0.1 кВт·год):
  // прихований множник дав би ≥ 25 % розбіжності.
  const balanceBad = [];
  for (const name of names) for (const mode of MODES) {
    const m = metricsOf(mkPreset(name, mode));
    const gap = Math.abs(m.heatOutputKw * m.burnTimeHours - m.usefulEnergyKwh);
    const rounding = 0.05 * m.heatOutputKw + 0.005 * m.burnTimeHours + 0.06 + 0.01 * m.usefulEnergyKwh;
    if (gap > rounding) balanceBad.push(`${name}/${mode}:${(m.heatOutputKw * m.burnTimeHours / m.usefulEnergyKwh).toFixed(2)}`);
  }
  ok(balanceBad.length === 0, 'burn conserves energy: heat × burn equals the useful energy of the load (no hidden multipliers)', JSON.stringify({ cases: names.length * MODES.length, balanceBad }));
  // Те саме на крихітній топці (30×30×40 см, overnight): потужність там < 0.1 кВт,
  // і колишній нижній поріг знаменника 0.1 кВт занижував час (≈9.6 замість ≈14 год).
  // 30×30×40 см — найменший корпус, який лишає normalizeConfig; сталь 5 мм і шамот
  // 4 см дають топку ≈3.7 л і потужність ≈0.06 кВт (з 3 мм/2.5 см було 0.11 кВт —
  // після переходу на fuelBedAir це вже не «sub-0.1 kW»).
  const tinyCfg = mkPreset('ws1', 'overnight');
  Object.assign(tinyCfg.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 });
  tinyCfg.materials.steelThicknessMm = 5;
  tinyCfg.materials.firebrickThicknessCm = 4;
  const tiny = metricsOf(designInternals(normalizeConfig(tinyCfg)));
  const tinyRatio = tiny.heatOutputKw * tiny.burnTimeHours / tiny.usefulEnergyKwh;
  ok(tiny.heatOutputKw > 0 && tiny.heatOutputKw < 0.1 && tinyRatio > 0.8 && tinyRatio < 1.2, 'burn conserves energy on a sub-0.1 kW firebox too (no floor on the denominator)', JSON.stringify({ kw: tiny.heatOutputKw, useful: tiny.usefulEnergyKwh, burn: tiny.burnTimeHours, ratio: +tinyRatio.toFixed(2) }));

  // (б) Порядок режимів на кожному пресеті: розпал < high < medium < low < overnight.
  const orderBad = names.filter((name) => {
    const b = Object.fromEntries(MODES.map((m) => [m, metricsOf(mkPreset(name, m)).burnTimeHours]));
    return !(b['start-up'] < b.high && b.high < b.medium && b.medium < b.low && b.low < b.overnight);
  });
  ok(orderBad.length === 0, 'burn time orders start-up < high < medium < low < overnight on every preset', JSON.stringify(orderBad));

  // (в) Смуги повної закладки: defaultConfig (як його показує UI, після
  // designInternals) і середній пресет WS-5 — усі п'ять режимів СТРОГО в смузі.
  const inBand = (mode, h) => h >= BANDS[mode][0] && h <= BANDS[mode][1];
  const stoves = {
    default: (mode) => designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), mode), { keepBaffle: true }),
    ws5: (mode) => designInternals(mkPreset('ws5', mode), { keepBaffle: true }),
  };
  for (const [label, mk] of Object.entries(stoves)) {
    const hours = Object.fromEntries(MODES.map((mode) => [mode, +plateauHours(mk(mode)).toFixed(2)]));
    ok(MODES.every((mode) => inBand(mode, hours[mode])), `${label} stove: every mode burns a full load inside its band (0.7–1.2 / 5–7 / 3–4.5 / 1.5–2.5 / 8–12 h) without the draft throttle`, JSON.stringify(hours));
    const real = Object.fromEntries(MODES.map((mode) => [mode, metricsOf(mk(mode)).burnTimeHours]));
    ok(MODES.every((mode) => inBand(mode, real[mode])), `${label} stove: all five modes, overnight included, stay in their bands at the REAL 5 m draft (not only without the throttle)`, JSON.stringify(real));
  }

  // (г) Час горіння повної закладки НЕ залежить від розміру печі: і закладка, і
  // потужність ∝ об'єму топки (колишній geometryFactor 0.75…1.25 на краях серії
  // давав розкид 1.67× і 22 з 50 клітинок поза смугами). Тепер усі 50 клітинок
  // (голі patch-и) СТРОГО в смугах, а розкид по 10 моделях в кожному режимі — не
  // більше 5 % або одного кроку округлення метрики (0.1 год; на start-up ≈0.9 год
  // це 11 %).
  const cellsBy = Object.fromEntries(MODES.map((mode) => [mode, names.map((name) => PhysicsModel.evaluate(mkPreset(name, mode)))]));
  const burnsBy = Object.fromEntries(MODES.map((mode) => [mode, cellsBy[mode].map((e) => e.metrics.burnTimeHours)]));
  const platBy = Object.fromEntries(MODES.map((mode) => [mode, cellsBy[mode].map((e) => e.metrics.burnTimeHours * e.breakdown.draftFactor / DRAFT_MAX)]));
  const off = [];
  for (const mode of MODES) names.forEach((name, i) => { if (!inBand(mode, platBy[mode][i])) off.push(`${name}/${mode}:${platBy[mode][i].toFixed(2)}`); });
  ok(off.length === 0, 'all 50 preset × mode burn times lie strictly inside their bands without the draft throttle (series edges included)', JSON.stringify(off));
  const sizeFlat = (hours) => Math.max(...hours) - Math.min(...hours) <= Math.max(0.05 * Math.min(...hours), 0.1 + 1e-9);
  ok(MODES.every((mode) => sizeFlat(platBy[mode])), 'burn time of a full load is size-independent: max/min across WS-1…WS-10 within 5 % (or 0.1 h) in every mode, without the draft throttle', JSON.stringify(Object.fromEntries(MODES.map((mode) => [mode, [+Math.min(...platBy[mode]).toFixed(2), +Math.max(...platBy[mode]).toFixed(2)]]))));
  ok(['start-up', 'medium', 'high'].every((mode) => sizeFlat(burnsBy[mode])), 'start-up/medium/high are never draft-limited: their real burn time is size-independent too', JSON.stringify(Object.fromEntries(['start-up', 'medium', 'high'].map((mode) => [mode, burnsBy[mode]]))));
  // Реальний час поза смугою — лише ДОВШИЙ і лише там, де тяга слабка (draftFactor < 1.3):
  // повільний режим малої печі на холодній трубі. Робочі режими цього не торкається.
  const offReal = [], throttledModes = new Set();
  for (const mode of MODES) cellsBy[mode].forEach((e, i) => {
    const hrs = e.metrics.burnTimeHours, thr = e.breakdown.draftFactor < DRAFT_MAX - 1e-9;
    if (thr) throttledModes.add(mode);
    if (!inBand(mode, hrs) && !(thr && hrs > BANDS[mode][1])) offReal.push(`${names[i]}/${mode}:${hrs}`);
    if (thr && hrs < platBy[mode][i] - 0.1) offReal.push(`${names[i]}/${mode}:shorter-than-plateau`);
  });
  ok(offReal.length === 0, 'a burn time outside its band is only ever LONGER than the band and only on a draft-throttled cell (draft < 7.8 Pa); a throttle never shortens the burn', JSON.stringify(offReal));
  ok([...throttledModes].every((m) => m === 'low' || m === 'overnight'), 'only the slow modes (low/overnight) are ever draft-throttled on the WS series', JSON.stringify([...throttledModes]));
  // Те саме на шляху UI («Застосувати» = patch + режим + designInternals): бафль
  // оптимізатор підбирає під режим, топка стає іншою, але закладка йде за нею. Усі 50
  // клітинок (спільний кеш uiCell): саме цю таблицю бачить користувач. РЕАЛЬНІ (з тягою)
  // часи цієї таблиці перевіряє блок 75.
  const uiNames = names;
  const uiBurn = Object.fromEntries(MODES.map((mode) => [mode, uiNames.map((name) => { const e = uiCell(name, mode).e; return +(e.metrics.burnTimeHours * e.breakdown.draftFactor / DRAFT_MAX).toFixed(2); })]));
  const offUi = [];
  for (const mode of MODES) uiBurn[mode].forEach((h, i) => { if (!inBand(mode, h)) offUi.push(`${uiNames[i]}/${mode}:${h}`); });
  ok(offUi.length === 0, 'the same strict burn bands hold after Apply on all 50 cells (patch + mode + designInternals), without the draft throttle', JSON.stringify(offUi));
  ok(MODES.every((mode) => sizeFlat(uiBurn[mode])), 'burn time is size-independent after Apply too (all 10 models, within 5 % or 0.1 h per mode, without the draft throttle)', JSON.stringify(uiBurn));

  // (д) Без множника сталі: товща сталь не подовжує горіння. Вона зменшує об'єм
  // топки, а закладка й потужність масштабуються разом з ним.
  const steel = (mm) => { const c = mkPreset('ws6', 'medium'); c.materials.steelThicknessMm = mm; return metricsOf(c).burnTimeHours; };
  ok(Math.abs(steel(8) - steel(3)) <= 0.11, 'steel thickness does not scale burn time (the old 1 + 0.015·mm multiplier is gone)', JSON.stringify({ t3: steel(3), t8: steel(8) }));

  // (е) Калібрування потужності ×1.25 скорочує час горіння тієї самої закладки
  // рівно на стільки ж (≈ −20 %; беремо overnight — довгий час менше страждає від
  // округлення); слабка тяга (2 м) знижує потужність і подовжує його.
  const plain = mkPreset('ws6', 'overnight');
  const cal = clone(plain); cal.calibration = { enabled: true, globalScale: 1.25, modeScale: {} };
  const tPlain = metricsOf(plain).burnTimeHours, tCal = metricsOf(cal).burnTimeHours;
  ok(Math.abs(tCal / tPlain - 0.8) < 0.02, 'power calibration ×1.25 shortens the burn of the same load by ≈20 %', JSON.stringify({ tPlain, tCal }));
  const medium = mkPreset('ws6', 'medium');
  const weak = clone(medium); weak.chimney.totalHeightM = 2;
  const tMedium = metricsOf(medium).burnTimeHours, tWeak = metricsOf(weak).burnTimeHours;
  ok(tWeak > tMedium, 'a weak 2 m draft cuts power and lengthens the burn', JSON.stringify({ tMedium, tWeak }));

  // (ж) STARTUP_LONG: поріг лежить над смугою розпалу — не спрацьовує на жодному
  // із 10 пресетів у start-up, але спрацьовує, коли розпал задушено (мінімум
  // повітря на всіх входах).
  const longOn = names.filter((name) => PhysicsModel.evaluate(mkPreset(name, 'start-up')).warnings.some((w) => w.code === 'STARTUP_LONG'));
  ok(longOn.length === 0, 'STARTUP_LONG stays quiet for a normal start-up on every WS preset', JSON.stringify(longOn));
  const starved = mkPreset('ws6', 'start-up');
  starved.primaryAir.openPct = 15; starved.operation.secondaryAirPct = 20; starved.airWash.intakePct = 10;
  const rs = PhysicsModel.evaluate(starved);
  ok(rs.warnings.some((w) => w.code === 'STARTUP_LONG'), 'STARTUP_LONG fires when the start-up air is choked and the load drags on', JSON.stringify({ burn: rs.metrics.burnTimeHours }));
}

// 70. Перепін серії WS (крок 4 із 4: λ → тяга → час горіння → перепін) і свіп
// екстремальної геометрії. Після зміни λ/тяги/часу горіння усі метрики на межах
// UI мають лишатись скінченними й у розумних межах — жодних NaN/Infinity,
// від'ємної потужності чи часу, тяги поза [1, 100) Па. Лише evaluate (швидко);
// дорогий designInternals — на малій вибірці з keepBaffle.
{
  const WS_NAMES = Object.keys(MODEL_PRESETS).filter((n) => /^ws\d+$/.test(n)).sort((a, b) => +a.slice(2) - +b.slice(2));
  const MODES5 = ['start-up', 'low', 'medium', 'high', 'overnight'];

  // (а) Підпис пресета в селекті (uk/en) називає ту саму потужність, що й
  // nominalKw: до 10 кВт — один знак після коми, від 10 — ціле. Інакше після
  // перепіну чисел підписи тихо застарівають; англійський підпис без кирилиці.
  const fmtKw = (kw) => (kw < 10 ? kw.toFixed(1) : String(Math.round(kw)));
  const staleLabels = [];
  for (const name of WS_NAMES) {
    for (const lng of ['uk', 'en']) {
      const label = STR[lng][MODEL_PRESETS[name].labelKey] || '';
      const want = `~${fmtKw(MODEL_PRESETS[name].nominalKw)} `;
      if (!label.startsWith(`WS-${name.slice(2)} `) || !label.includes(want) || (lng === 'en' && /[А-Яа-яІіЇїЄє]/.test(label))) staleLabels.push(`${lng}:${name}:${label}`);
    }
  }
  ok(staleLabels.length === 0, 'WS labels (uk/en) quote the rounded nominalKw of their preset', JSON.stringify(staleLabels));

  // (б) Практична нижня межа серії зберігається на найменшій моделі: поліно 25 см
  // влазить у топку (внутрішні ширина й глибина — як у physics-model.js: мінус
  // сталь і футеровка шамот+ізоляція з обох боків), зона горіння під бафлем ≥ 15 см,
  // дверцята ≥ 20×20 см, а «чесна» потужність medium ≥ 1 кВт.
  const ws1 = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws1');
  const steelCm = ws1.materials.steelThicknessMm / 10, linerCm = ws1.materials.firebrickThicknessCm + ws1.thermal.insulationThicknessCm;
  const inW = ws1.dimensions.widthCm - 2 * steelCm - 2 * linerCm, inD = ws1.dimensions.depthCm - 2 * steelCm - 2 * linerCm;
  const burnZone = ws1.baffle.heightCm - steelCm - linerCm;
  const ws1kw = PhysicsModel.evaluate(ws1).metrics.heatOutputKw;
  ok(Math.min(inW, inD) >= 25 && burnZone >= 15 && ws1.door.widthCm >= 20 && ws1.door.heightCm >= 20 && ws1kw >= 1,
    'WS-1 keeps the practical floor (25 cm log fits, burn zone >= 15 cm, door >= 20x20 cm, power >= 1 kW)',
    JSON.stringify({ inW: round(inW, 1), inD: round(inD, 1), burnZone: round(burnZone, 1), door: [ws1.door.widthCm, ws1.door.heightCm], kw: ws1kw }));

  // (в) Свіп: випадкова геометрія й повітря на межах normalizeConfig (кути й
  // середина діапазону) × усі п'ять режимів. Детермінований генератор, щоб
  // збій відтворювався.
  let seed = 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const ext = (lo, hi) => { const q = rnd(); return q < 0.35 ? lo : q < 0.7 ? hi : lo + rnd() * (hi - lo); };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const randomStove = () => {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: ext(30, 140), depthCm: ext(30, 120), heightCm: ext(40, 180), legHeightCm: ext(0, 40) });
    Object.assign(c.materials, { steelThicknessMm: Math.round(ext(3, 8)), firebrickThicknessCm: ext(2, 8) });
    Object.assign(c.chimney, { diameterCm: ext(10, 25), heightCm: ext(100, 150), totalHeightM: ext(2, 12), bends: Math.round(ext(0, 4)), outlet: pick(['top', 'rear']), route: pick(['up', 'wall']), connectorLengthCm: Math.round(ext(15, 150)) });
    Object.assign(c.door, { widthCm: ext(20, 70), heightCm: ext(20, 70) });
    Object.assign(c.baffle, { heightCm: ext(20, 120), angleDeg: ext(-20, 30), frontGapCm: ext(2, 15) });
    Object.assign(c.primaryAir, { openPct: ext(0, 100), holeCount: Math.round(ext(3, 14)), holeDiameterCm: ext(0.6, 2.5) });
    Object.assign(c.secondaryAir, { holeCount: Math.round(ext(8, 240)), holeDiameterCm: ext(0.25, 5), bottomIntake: rnd() < 0.5 });
    Object.assign(c.airWash, { gapCm: ext(0.5, 3), intakePct: ext(0, 100), slotWidthPct: ext(40, 100) });
    c.operation.secondaryAirPct = ext(0, 100);
    c.combustion.tertiary.enabled = rnd() < 0.5; c.combustion.catalyst.enabled = rnd() < 0.5;
    c.thermal.heatExchangePasses = Math.round(ext(1, 4));
    c.testBurn.woodMoisturePct = ext(8, 35);
    return normalizeConfig(c);
  };
  const bad = [];
  let cases = 0, minDraft = Infinity, maxDraft = 0, maxKw = 0, maxBurn = 0;
  const check = (c, tag) => {
    const m = PhysicsModel.evaluate(c).metrics;
    cases++;
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${tag} ${k}=${v}`);
    if (!(m.heatOutputKw >= 0 && m.heatOutputKw < 1000)) bad.push(`${tag} kW=${m.heatOutputKw}`);
    if (!(m.burnTimeHours >= 0 && m.burnTimeHours <= 200)) bad.push(`${tag} burn=${m.burnTimeHours}`);
    if (!(m.efficiencyPct >= 0 && m.efficiencyPct <= 100)) bad.push(`${tag} eff=${m.efficiencyPct}`);
    if (!(m.draftPa >= 1 && m.draftPa < 100)) bad.push(`${tag} draft=${m.draftPa}`);
    if (!(m.lambda >= 1.1 && m.lambda <= 4)) bad.push(`${tag} lambda=${m.lambda}`);
    minDraft = Math.min(minDraft, m.draftPa); maxDraft = Math.max(maxDraft, m.draftPa); maxKw = Math.max(maxKw, m.heatOutputKw); maxBurn = Math.max(maxBurn, m.burnTimeHours);
  };
  for (let i = 0; i < 300; i++) {
    const s = randomStove();
    for (const mode of MODES5) check(applyModePreset(clone(s), mode), `raw#${i}/${mode}`);
  }
  for (let i = 0; i < 12; i++) {
    const s = randomStove();
    for (const mode of MODES5) check(designInternals(applyModePreset(clone(s), mode), { keepBaffle: true }), `designed#${i}/${mode}`);
  }
  ok(bad.length === 0, 'extreme geometry x all modes: every metric is finite and inside sane bounds (kW, burn, efficiency, draft, lambda)',
    JSON.stringify({ cases, bad: bad.slice(0, 5), draft: [round(minDraft, 1), round(maxDraft, 1)], maxKw: round(maxKw, 1), maxBurn: round(maxBurn, 1) }));
}

// 71. Шкала повітря: «добре» стоїть там, де позначка показує λ 2…2.5 (Φ 0.5…0.4), і додане повітря веде позначку праворуч
// (раніше шкала йшла за Φ, і позначка рухалась назустріч повзунку).
{
  const css = readApp('css/styles.css');
  const band = css.match(/\.phi-band\{[^}]*left:([\d.]+)%;right:([\d.]+)%/);
  const pos = (lambda) => (lambda - 1) / 2.5 * 100;
  ok(UI.includes('marker.style.left = `${Math.max(0, Math.min(1, (metrics.lambda - 1) / 2.5)) * 100}%`;'), 'позначка шкали повітря стоїть за λ');
  ok(band && Math.abs(+band[1] - pos(1 / 0.5)) < 0.05 && Math.abs(100 - +band[2] - pos(1 / 0.4)) < 0.05, 'зелена смуга шкали = Φ 0.4–0.5', JSON.stringify(band && [band[1], band[2]]));
  const at = (w) => { const c = designInternals(normalizeConfig(clone(defaultConfig))); c.airWash.intakePct = w; return pos(PhysicsModel.evaluate(c).metrics.lambda); };
  ok(at(0) < 40 && at(60) > 40 && at(60) < 60 && at(100) > 60 && at(100) < 100, 'більше повітря - позначка правіше: мало, добре, забагато', JSON.stringify([at(0), at(60), at(100)]));
}

// 72. Потужність (швидкість горіння) = повітря, що доходить до ложа палива
// (breakdown.fuelBedAir = 0.65·primary + 0.30·air-wash + 0.05 нещільності; ваги —
// ОЦІНКИ, REPORT §7), а не частка ВСІЄЇ відкритої площі, як було через airMix:
// air-wash (≈78 % площі) тоді забирав керування в primary. λ, ККД і Φ лишаються
// площовими (блок 67). Суворість режиму у ВАЛОВІЙ потужності (швидкості горіння) береться
// ЛИШЕ з положень слайдерів режиму; окремого powerFactor немає. Єдиний інший канал — слабка
// тяга (flameIntensity режиму → T на патрубку → draftFactor < 1.3), він окремо виміряний
// у пункті (г) і діє лише на найменших печах. Перевіряємо ПОВЕДІНКУ (напрям,
// порядок, діапазони відношень), а не точні константи; усе через голі patch-и або
// designInternals з keepBaffle.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const names = PLATE_PRESETS;
  const mkBare = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const kwOf = (c) => evalOf(c).metrics.heatOutputKw;
  // Потужність без впливу тяги (кВт / draftFactor): саме її задають положення слайдерів
  // режиму. Фактична потужність повільних режимів на холодній трубі ще й урізається слабкою
  // тягою (охолодження труби ∝ 1/витрата газу), тому співвідношення режимів, які мають
  // відображати лише суворість положень, міряємо без неї.
  const kwFreeOf = (c) => { const e = evalOf(c); return e.metrics.heatOutputKw / e.breakdown.draftFactor; };
  const c0 = designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), 'medium'), { keepBaffle: true });
  const kwAt = (mut) => { const c = clone(c0); mut(c); return kwOf(c); };
  const strictlyUp = (seq) => seq.every((x, i) => i === 0 || x > seq[i - 1]);

  // (а) Primary — головний регулятор: повне закриття лишає невелику частку
  // потужності («піч, закрита по primary, горить повільно»), хід 10→95 % — кратний.
  const prim = [10, 25, 50, 75, 95].map((v) => kwAt((c) => { c.primaryAir.openPct = v; }));
  ok(strictlyUp(prim), 'power rises strictly with the primary opening', JSON.stringify(prim));
  ok(prim[4] / prim[0] >= 2.5, 'primary 10→95 % multiplies the power by at least 2.5 (it was ×1.08 when power followed the open-area share)', JSON.stringify({ lo: prim[0], hi: prim[4], x: +(prim[4] / prim[0]).toFixed(2) }));
  ok(prim[0] / kwAt(() => {}) < 0.6, 'a stove closed down on primary (10 %) burns far slower than at the medium setting (52 %)', JSON.stringify({ closed: prim[0], medium: kwAt(() => {}) }));
  // (б) Air-wash — помірний вплив; secondary — майже нуль (заходить над ложем).
  const wash = [10, 40, 70, 100].map((v) => kwAt((c) => { c.airWash.intakePct = v; }));
  const sec = [20, 40, 60, 80, 95].map((v) => kwAt((c) => { c.operation.secondaryAirPct = v; }));
  ok(strictlyUp(wash) && wash[3] / wash[0] >= 1.1 && wash[3] / wash[0] <= 2.0, 'air-wash 10→100 % raises power moderately (×1.1…×2.0)', JSON.stringify({ wash, x: +(wash[3] / wash[0]).toFixed(2) }));
  ok(Math.abs(sec[4] / sec[0] - 1) < 0.1 && Math.max(...sec) / Math.min(...sec) < 1.1, 'secondary 20→95 % changes power by less than 10 % (secondary air only completes the combustion)', JSON.stringify(sec));
  ok(prim[4] / prim[0] > 1.5 * (wash[3] / wash[0]) && wash[3] / wash[0] > sec[4] / sec[0], 'influence on power: primary > air-wash > secondary', JSON.stringify({ primary: +(prim[4] / prim[0]).toFixed(2), wash: +(wash[3] / wash[0]).toFixed(2), secondary: +(sec[4] / sec[0]).toFixed(2) }));
  // (в) fuelBedAir: у (0, 1], рухається лише primary і air-wash (не secondary, не заслінка).
  const bed = (mut) => { const c = clone(c0); mut(c); return evalOf(c).breakdown.fuelBedAir; };
  const b0 = bed(() => {});
  const bClosed = bed((c) => { c.primaryAir.openPct = 0; c.airWash.intakePct = 0; });
  const bOpen = bed((c) => { c.primaryAir.openPct = 100; c.airWash.intakePct = 100; c.airWash.gapCm = 3; });
  ok(b0 > 0 && b0 < 1 && bClosed > 0 && bClosed < b0 && Math.abs(bOpen - 1) < 1e-9, 'fuelBedAir: a fully closed stove still leaks (>0), a fully open one is 1', JSON.stringify({ bClosed, b0, bOpen }));
  ok(bed((c) => { c.operation.secondaryAirPct = 95; }) === b0, 'fuelBedAir ignores the secondary slider');
  ok(bed((c) => { c.primaryAir.openPct = 90; }) > b0 && bed((c) => { c.airWash.intakePct = 90; }) > b0, 'fuelBedAir grows with primary and air-wash');

  // (г) Суворість режиму береться з ОДНОГО місця — положень слайдерів. Та сама піч з
  // положеннями medium і лише іншою позначкою режиму дає ту саму валову потужність
  // (раніше powerFactor режиму множив її ще раз, разом ×2.9 для overnight).
  const grossByLabel = MODES.map((m) => { const c = clone(c0); c.operation.mode = m; return evalOf(c).metrics.grossHeatOutputKw; });
  ok(Math.max(...grossByLabel) / Math.min(...grossByLabel) < 1.01, 'the mode label alone does not scale power (no powerFactor): mode severity comes only from the slider positions', JSON.stringify(grossByLabel));
  // Те саме для flameIntensity режиму: швидкість горіння (валова потужність без тяги) від неї не
  // залежить ні в якій клітинці, а фактична потужність — лише там, де тяга нижча за плато
  // (слабка тяга малих печей у повільних режимах; на плато лише ККД, ≤ 7 %).
  const flameBad = [], flameChan = [];
  for (const name of ['ws1', 'ws3', 'ws6', 'ws10']) for (const m of ['low', 'overnight']) {
    const cell = uiCell(name, m);
    const hot = clone(cell.cfg); hot.operation.flameIntensity = 0.62; // як у medium
    const eh = evalOf(hot), ec = cell.e;
    const free = (e) => e.metrics.grossHeatOutputKw / e.breakdown.draftFactor;
    if (Math.abs(free(eh) / free(ec) - 1) > 0.002 + 0.01 / ec.metrics.grossHeatOutputKw) flameBad.push(`${name}/${m}`); // допуск - округлення до 0.01 кВт
    const plateau = ec.breakdown.draftFactor >= DRAFT.factorMax - 1e-9;
    const q = eh.metrics.heatOutputKw / ec.metrics.heatOutputKw;
    flameChan.push(`${name}/${m}:${q.toFixed(2)}`);
    if (plateau && q > 1.07) flameBad.push(`${name}/${m}:plateau-but-x${q.toFixed(2)}`);
  }
  ok(flameBad.length === 0, 'flameIntensity does not scale the burn rate (draft-free power) anywhere; on the draft plateau it moves net power only through efficiency (≤ 7 %)', JSON.stringify({ flameBad, flameChan }));

  // (д) Порядок і співвідношення режимів на ОДНАКОВІЙ топці (голий patch: той самий
  // бафль і об'єм): start-up і high вище medium > low > overnight; overnight 25–40 %
  // від medium, high 1.4–1.9× (потужність без впливу тяги). Не залежить від розміру печі.
  const badRatios = [];
  for (const name of ['ws1', 'ws6', 'ws10']) {
    const k = Object.fromEntries(MODES.map((m) => [m, kwFreeOf(mkBare(name, m))]));
    const q = Object.fromEntries(MODES.map((m) => [m, k[m] / k.medium]));
    const orderOk = k['start-up'] > k.high && k.high > k.medium && k.medium > k.low && k.low > k.overnight;
    const inR = q.overnight >= 0.25 && q.overnight <= 0.40 && q.high >= 1.4 && q.high <= 1.9 && q.low >= 0.5 && q.low <= 0.8 && q['start-up'] >= 1.3 && q['start-up'] <= 2.0;
    if (!orderOk || !inR) badRatios.push(`${name}:${MODES.map((m) => q[m].toFixed(2)).join('/')}`);
  }
  ok(badRatios.length === 0, 'on the same firebox: start-up > high > medium > low > overnight, overnight 0.25–0.40, high 1.4–1.9, low 0.5–0.8, start-up 1.3–2.0 of medium (draft-free power)', JSON.stringify(badRatios));
  // Фактична потужність (з тягою) на тій самій топці: порядок режимів лишається, а
  // слабка тяга повільних режимів малих печей лише ПОГЛИБЛЮЄ їх відставання від medium.
  const actualRatioBad = ['ws1', 'ws6', 'ws10'].filter((name) => {
    const k = Object.fromEntries(MODES.map((m) => [m, kwOf(mkBare(name, m))]));
    const kf = Object.fromEntries(MODES.map((m) => [m, kwFreeOf(mkBare(name, m))]));
    return !(k['start-up'] > k.high && k.high > k.medium && k.medium > k.low && k.low > k.overnight
      && k.overnight / k.medium <= kf.overnight / kf.medium + 1e-9 && k.low / k.medium <= kf.low / kf.medium + 1e-9);
  });
  ok(actualRatioBad.length === 0, 'with the real draft the mode order holds and slow modes fall further behind medium, never ahead', JSON.stringify(actualRatioBad));
  // На шляху UI бафль вибирає оптимізатор. Тайбрейк (PICK.tie) більше не
  // «роздуває» бафль під повільні режими, тож суворість режиму тут теж лише з положень
  // слайдерів (див. нижче «спільний бафль режимів»). Порядок режимів лишається.
  const uiOrderBad = ['ws1', 'ws6', 'ws10'].filter((name) => {
    const k = Object.fromEntries(MODES.map((m) => [m, uiCell(name, m).e.metrics.heatOutputKw]));
    return !(k['start-up'] > k.high && k.high > k.medium && k.medium > k.low && k.low > k.overnight && k.overnight / k.medium <= 0.5);
  });
  ok(uiOrderBad.length === 0, 'after Apply (designInternals) the mode order holds and overnight stays at or below 50 % of medium', JSON.stringify(uiOrderBad));

  // (е) Потужність ∝ об'єму топки без обрізання (geometryFactor прибрано): кВт на
  // літр у medium однаковий для всієї серії (розбіг лише через ККД ≈ 1.5 %).
  const perL = names.map((n) => { const m = evalOf(mkBare(n, 'medium')).metrics; return m.heatOutputKw / m.fireboxLiters; });
  ok(Math.max(...perL) / Math.min(...perL) < 1.03, 'medium kW per litre of firebox is the same for WS-1…WS-10 (no size clamp)', JSON.stringify(perL.map((v) => +v.toFixed(4))));

  // (ж) Закладка за наміром неспадна: start-up (розпалювання) найменша, overnight
  // не менша за medium (її не «підгонять» під потужність, як було з 0.60 < 0.65).
  const fill = MODES.map((m) => evalOf(applyModePreset(normalizeConfig(clone(defaultConfig)), m)).metrics.loadingVolumePct);
  ok(fill[0] < fill[1] && fill[1] <= fill[2] && fill[2] <= fill[3] && fill[3] <= fill[4], 'load fraction is monotone by intent: start-up < low <= medium <= high <= overnight', JSON.stringify(fill));
  ok(fill[4] >= fill[2], 'overnight is loaded at least as full as medium', JSON.stringify({ overnight: fill[4], medium: fill[2] }));
}

// 73. Охолодження труби залежить від витрати газу й Ø. k ∝ D·ṁ^−α (NTU на метр U·π·D/(ṁ·cp) дає α = 1, але це верхня
// межа): мала піч або повільний режим (мала ṁ) остигає швидше, ширша труба при тій самій витраті - теж. Самі числа - у
// таблиці estimates.test.js; тут ПОВЕДІНКА: масштабування й єдиний профіль T(z).
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const names = PLATE_PRESETS;
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const mkBare = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const def = designInternals(normalizeConfig(clone(defaultConfig))); // як його показує UI
  const dm = evalOf(def).metrics;
  const strictlyUp = (seq) => seq.every((x, i) => i === 0 || x > seq[i - 1]);
  const strictlyDown = (seq) => seq.every((x, i) => i === 0 || x < seq[i - 1]);

  // (а) Патрубок заднього виходу остуджує газ за тим самим законом, що й труба, лише зі своїм k: газ входить у вертикаль
  // холоднішим і холоднішим виходить (допуск - округлення температур до градуса).
  const rearDef = clone(def); rearDef.chimney.outlet = 'rear';
  const rdm = evalOf(rearDef).metrics;
  const pipeK = Math.log((dm.stackGasC - FLUE.roomC) / (rdm.stackGasC - FLUE.roomC)) / (rearDef.chimney.connectorLengthCm / 100);
  ok(Math.abs(pipeK / (FLUE.pipePerM * dm.flueCoolingPerM / FLUE.coolPerM) - 1) < 0.06 && rdm.exitFlueTempC < dm.exitFlueTempC,
    'default stove with a rear connector: the pipe in the room cools the gas by the same law as the flue, with its own k', JSON.stringify({ pipeK: +pipeK.toFixed(3), stackGasC: [dm.stackGasC, rdm.stackGasC], exit: [dm.exitFlueTempC, rdm.exitFlueTempC] }));

  // (б) k = C·D·ṁ^−α з ОДНИМ показником α на всіх 50 клітинках: ln(k/D) лежить на прямій за ln ṁ.
  // Сам α — ОЦІНКА (REPORT §7), тест вимагає лише фізичного діапазону 0.2…1 (турбулентна течія …
  // чистий NTU зі сталим U) і щільного збігу з прямою, тобто що Ø і витрата справді множать k.
  // Допуск — округлення метрик (ṁ до 5 знаків, k до 4).
  const xs = [], ys = [];
  for (const name of names) for (const mode of MODES) { const c = mkBare(name, mode), m = evalOf(c).metrics; xs.push(Math.log(m.flueGasKgS)); ys.push(Math.log(m.flueCoolingPerM / c.chimney.diameterCm)); }
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const resid = Math.max(...xs.map((x, i) => Math.abs(ys[i] - my - slope * (x - mx))));
  ok(slope <= -0.2 && slope >= -1.0 && resid < 0.03, 'k ∝ Ø·ṁ^−α on all 50 preset × mode cells with one exponent α in the physical range 0.2…1 (cooling per metre grows with pipe diameter and falls with gas flow)', JSON.stringify({ alpha: +(-slope).toFixed(3), maxResid: +resid.toFixed(4) }));

  // (в) Менша витрата газу → швидше остигання. Серія WS у medium: більша піч — більша ṁ,
  // менше k, гарячіший вихід. Те саме на ОДНІЙ печі, коли primary міняє витрату.
  const med = names.map((n) => evalOf(mkBare(n, 'medium')).metrics);
  ok(strictlyUp(med.map((m) => m.flueGasKgS)) && strictlyDown(med.map((m) => m.flueCoolingPerM)) && strictlyUp(med.map((m) => m.exitFlueTempC)),
    'WS-1…WS-10 in medium: bigger stove — more gas, less cooling per metre, hotter exit', JSON.stringify({ mdot: med.map((m) => m.flueGasKgS), k: med.map((m) => m.flueCoolingPerM), exit: med.map((m) => m.exitFlueTempC) }));
  const byPrimary = [95, 52, 10].map((p) => { const c = clone(def); c.primaryAir.openPct = p; return evalOf(c).metrics; });
  ok(strictlyDown(byPrimary.map((m) => m.flueGasKgS)) && strictlyUp(byPrimary.map((m) => m.flueCoolingPerM)) && strictlyDown(byPrimary.map((m) => m.exitFlueTempC)),
    'one stove, primary 95 → 52 → 10 %: less gas flow, faster cooling, colder exit', JSON.stringify(byPrimary.map((m) => [m.flueGasKgS, m.flueCoolingPerM, m.exitFlueTempC])));
  // Повільні режими тієї самої печі остигають швидше за робочі (менше повітря ложа → менша ṁ).
  const wsCool = (name) => MODES.map((mode) => evalOf(mkBare(name, mode)).metrics.flueCoolingPerM);
  ok(['ws1', 'ws6', 'ws10'].every((n) => { const k = wsCool(n); return k[4] > k[1] && k[1] > k[2] && k[2] > k[3] && k[3] > k[0]; }),
    'on one stove the slow modes cool faster per metre: overnight > low > medium > high > start-up', JSON.stringify(['ws1', 'ws6', 'ws10'].map(wsCool)));

  // (г) Ширша труба при тій самій витраті: k росте з Ø (k/Ø стале), вихід холодніший.
  const byDia = [10, 14, 18, 25].map((D) => { const c = clone(def); c.chimney.diameterCm = D; return { D, m: evalOf(c).metrics }; });
  const perCm = byDia.map(({ D, m }) => m.flueCoolingPerM / D);
  ok(strictlyUp(byDia.map(({ m }) => m.flueCoolingPerM)) && strictlyDown(byDia.map(({ m }) => m.exitFlueTempC)) && Math.max(...perCm) / Math.min(...perCm) < 1.01,
    'a wider pipe at the same gas flow cools faster (k ∝ Ø) and exits colder', JSON.stringify(byDia.map(({ D, m }) => [D, m.flueCoolingPerM, m.exitFlueTempC])));

  // (д) Вихід WS-1 реалістичний: мала піч на 5 м одностінної труби має вихід ВІДЧУТНО
  // холодніший за еталон (а не однаковий для всієї серії), але не «кімнатний» (раніше
  // ≈44–52 °C — з показником 1); вихід росте з розміром печі, велика піч гарячіша за еталон.
  const ws1m = med[0], ws10m = med[med.length - 1];
  ok(ws1m.exitFlueTempC >= 90 && ws1m.exitFlueTempC < dm.exitFlueTempC - 30 && ws10m.exitFlueTempC > dm.exitFlueTempC,
    'WS-1 medium on 5 m: exit clearly below the default stove but well above room temperature (not the old ≈50 °C); WS-10 hotter than the default', JSON.stringify({ ws1: ws1m.exitFlueTempC, def: dm.exitFlueTempC, ws10: ws10m.exitFlueTempC }));
  ok(ws1m.draftPa < ws10m.draftPa && ws1m.draftPa > 5, 'WS-1 draws less than WS-10 on the same 5 m flue (a small stove cools its flue), but still draws', JSON.stringify({ ws1: ws1m.draftPa, ws10: ws10m.draftPa }));

  // (е) ОДИН профіль T(z) для тяги, виходу і CREOSOTE_RISK: exit = T кімнати + (T патрубка − T кімнати)·e^(−k·H) − поправка на
  // повороти (в межах округлення метрик), а CREOSOTE_RISK спрацьовує рівно тоді, коли exit нижчий за поріг, -
  // на всіх 50 клітинках × 3 висоти. Підлога exit — кімнатна температура.
  const profileBad = [], crBad = [];
  let floorHit = 0;
  for (const name of names) for (const mode of MODES) for (const H of [3, 5, 9]) {
    const c = mkBare(name, mode); c.chimney.totalHeightM = H;
    const r = evalOf(c), m = r.metrics;
    const pred = FLUE.roomC + (m.stackGasC - FLUE.roomC) * Math.exp(-m.flueCoolingPerM * H) - FLUE.bendC * m.routeBends;
    if (m.exitFlueTempC > FLUE.roomC + 2 && Math.abs(pred - m.exitFlueTempC) > 1.5) profileBad.push(`${name}/${mode}/${H}:${pred.toFixed(1)}vs${m.exitFlueTempC}`);
    if (m.exitFlueTempC < FLUE.roomC) profileBad.push(`${name}/${mode}/${H}:below-ambient`);
    if (m.exitFlueTempC <= FLUE.roomC) floorHit++;
    if (r.warnings.some((w) => w.code === 'CREOSOTE_RISK') !== (m.exitFlueTempC < CREOSOTE_WARN_C)) crBad.push(`${name}/${mode}/${H}:${m.exitFlueTempC}`);
  }
  ok(profileBad.length === 0, 'exit temperature follows the same exponential profile as the draft (k from gas flow and Ø, ±1.5 °C) and never drops below room temperature', JSON.stringify({ profileBad: profileBad.slice(0, 5), floorHit }));
  ok(crBad.length === 0, 'CREOSOTE_RISK fires exactly when the exit gas is below its threshold (same profile) on 150 cells', JSON.stringify(crBad.slice(0, 5)));

  // (ж) Патрубок масштабується тим самим множником: на малій печі він віддає в кімнату
  // більшу частку тепла, ніж на великій (газу менше, тож труба остуджує його сильніше); top/up патрубка не має.
  const gain = (name) => { const c = mkBare(name, 'medium'); c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 30; return evalOf(c).metrics.roomPipeGainPct; };
  ok(gain('ws1') > gain('ws6') && gain('ws6') > gain('ws10') && gain('ws10') > 0, 'rear connector: the smaller the stove, the larger the share of heat the bare pipe gives to the room', JSON.stringify({ ws1: gain('ws1'), ws6: gain('ws6'), ws10: gain('ws10') }));
  ok(evalOf(mkBare('ws1', 'medium')).metrics.roomPipeGainPct === 0, 'top/up has no connector heat (cooling scale does not leak into it)');

  // (з) Межа UI: піч, що ледь горить (топка ≈3.7 л, 0.06 кВт), дає скінченне k, у кілька разів
  // більше за еталонне, і вихід майже кімнатної температури; тяга не нижче підлоги 1 Па.
  const tinyCfg = mkBare('ws1', 'overnight');
  Object.assign(tinyCfg.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 });
  tinyCfg.materials.steelThicknessMm = 5; tinyCfg.materials.firebrickThicknessCm = 4;
  const tinyM = evalOf(designInternals(normalizeConfig(tinyCfg))).metrics;
  ok(Number.isFinite(tinyM.flueCoolingPerM) && tinyM.flueCoolingPerM > 4 * FLUE.coolPerM && tinyM.exitFlueTempC >= FLUE.roomC && tinyM.exitFlueTempC <= FLUE.roomC + 20 && tinyM.draftPa >= DRAFT.minPa, 'a near-dead tiny stove: k is several times the reference but finite, exit is near room temperature, draft stays above its floor', JSON.stringify({ k: tinyM.flueCoolingPerM, exit: tinyM.exitFlueTempC, draft: tinyM.draftPa }));
}

// 75. РЕАЛЬНІ цифри шляху UI: те, що бачить користувач після «Застосувати» (patch + режим + designInternals), 5 м одностінної
// труби, верхній вихід «над піччю». Самі числа закріплює таблиця в estimates.test.js. Тут - правила, яких вони мають триматися за
// будь-яких оцінок: де тяга здорова, час у смузі режиму; слабка тяга лише подовжує горіння; мала піч у всьому холодніша за велику.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const BANDS = { 'start-up': [0.7, 1.2], low: [5, 7], medium: [3, 4.5], high: [1.5, 2.5], overnight: [8, 12] };
  const names = Object.keys(MODEL_PRESETS).filter((n) => /^ws\d+$/.test(n)).sort((a, b) => +a.slice(2) - +b.slice(2));
  const cell = (n, m) => uiCell(n, m).e;
  const kw = (n, m) => cell(n, m).metrics.heatOutputKw;

  // (а) Час горіння повної закладки. Здорова тяга - у смузі. Слабка буває лише на ніч у найменших печей: вона урізає потужність, тож
  // закладка горить довше за смугу, але не вдвічі (з показником охолодження 1 тут було 19.6 год).
  const off = [];
  for (const n of names) for (const m of MODES) {
    const { metrics: { burnTimeHours: h }, breakdown: { draftFactor } } = cell(n, m), [min, max] = BANDS[m], weak = draftFactor < DRAFT.factorMax;
    if (h < min || h > (weak ? max * 1.4 : max) || (weak && m !== 'overnight')) off.push(`${n}/${m}:${h}`);
  }
  ok(off.length === 0, 'REAL burn times after Apply: inside the band of the mode wherever the draft is healthy; a weak draft (overnight only) makes them longer, never shorter', JSON.stringify(off));

  // (б) Відношення потужностей режимів (фактичних, з тягою) до medium. На ніч 0.2–0.4, і в меншої печі не більше, ніж у більшої: у неї
  // слабша тяга. Решта режимів однакова для всієї серії.
  const q = (n, m) => kw(n, m) / kw(n, 'medium');
  const night = names.map((n) => q(n, 'overnight'));
  ok(night.every((v, i) => v >= 0.2 && v <= 0.4 && (i === 0 || v >= night[i - 1] - 0.01)), 'REAL overnight/medium power is 0.2–0.4 and does not fall as the stove grows (a small stove draws weaker at night)', JSON.stringify(night.map((v) => +v.toFixed(2))));
  ok(names.every((n) => q(n, 'low') >= 0.55 && q(n, 'low') <= 0.75 && q(n, 'high') >= 1.35 && q(n, 'high') <= 1.6 && q(n, 'start-up') >= 1.5 && q(n, 'start-up') <= 1.8),
    'REAL low / high / start-up power relative to medium is the same on every model (0.55–0.75 / 1.35–1.6 / 1.5–1.8)', JSON.stringify(names.map((n) => [+q(n, 'low').toFixed(2), +q(n, 'high').toFixed(2), +q(n, 'start-up').toFixed(2)])));

  // (в) Розкид часу горіння по серії (max/min) у кожному режимі на реальній тязі: робочі режими
  // практично не залежать від розміру, overnight - трохи (слабка тяга найменших). Раніше low 1.77×, overnight 1.85×.
  const spreadOf = (m) => { const b = names.map((n) => cell(n, m).metrics.burnTimeHours); return Math.max(...b) / Math.min(...b); };
  const spreads = Object.fromEntries(MODES.map((m) => [m, +spreadOf(m).toFixed(2)]));
  ok(['start-up', 'low', 'medium', 'high'].every((m) => spreads[m] <= 1.05) && spreads.overnight <= 1.5, 'REAL burn-time spread across WS-1…WS-10 (max/min): ≤ 1.05 in start-up/low/medium/high, ≤ 1.5 in overnight (was 1.77 / 1.85 in low / overnight)', JSON.stringify(spreads));

  // (г) Тяга: про слабку тягу не попереджає жодна з 50 клітинок, а на ніч та сама піч тягне слабше, ніж у будь-якому іншому режимі.
  const draft = (n, m) => cell(n, m).metrics.draftPa;
  const weakCells = names.flatMap((n) => MODES.filter((m) => cell(n, m).warnings.some((w) => w.code === 'DRAFT_WEAK')).map((m) => `${n}/${m}:${draft(n, m)}`));
  ok(weakCells.length === 0 && names.every((n) => MODES.every((m) => m === 'overnight' || draft(n, m) > draft(n, 'overnight'))),
    'REAL draft after Apply on 5 m: no DRAFT_WEAK on any cell; overnight draws weakest on every stove', JSON.stringify({ weakCells, night: names.map((n) => draft(n, 'overnight')) }));

  // (д) CREOSOTE_RISK: на розпалі й high - ніколи; medium - лише найменші печі (мала витрата газу на голій 5-метровій трубі, питання
  // власнику в REPORT §7); low і на ніч - більшість серії. Більша піч - гарячіший вихід, тож попередження має завжди лише початок серії.
  const risky = Object.fromEntries(MODES.map((m) => [m, names.map((n) => cell(n, m).warnings.some((w) => w.code === 'CREOSOTE_RISK'))]));
  const count = (m) => risky[m].filter(Boolean).length;
  ok(MODES.every((m) => risky[m].lastIndexOf(true) === count(m) - 1) && !count('start-up') && !count('high') && count('medium') <= 4 && count('low') > 5 && count('overnight') > 5,
    'REAL CREOSOTE_RISK on 5 m: never in start-up/high, in medium only on the smallest stoves, in low/overnight on most; always on the small end of the series', JSON.stringify(Object.fromEntries(MODES.map((m) => [m, count(m)]))));
  const dangerOther = names.flatMap((n) => MODES.filter((m) => cell(n, m).warnings.some((w) => w.level === 'danger' && w.code !== 'CREOSOTE_RISK')).map((m) => `${n}/${m}`));
  ok(dangerOther.length === 0, 'after Apply no WS cell has any danger warning except CREOSOTE_RISK', JSON.stringify(dangerOther));

  // (е) WS-6 після «Застосувати» — це defaultConfig до останньої цифри (патч більше не ставить 1 вигин), а жоден пресет не чіпає висоту й вигини труби (вони — властивість монтажу).
  const w6 = cell('ws6', 'medium').metrics, dm = PhysicsModel.evaluate(designInternals(normalizeConfig(clone(defaultConfig)))).metrics;
  ok(w6.draftPa === dm.draftPa && w6.exitFlueTempC === dm.exitFlueTempC && w6.heatOutputKw === dm.heatOutputKw, 'ws6 medium after Apply equals the default stove (draft, exit temperature, power)', JSON.stringify({ ws6: [w6.draftPa, w6.exitFlueTempC, w6.heatOutputKw], def: [dm.draftPa, dm.exitFlueTempC, dm.heatOutputKw] }));
  const touched = names.filter((n) => { const c = normalizeConfig(clone(defaultConfig)); c.chimney.totalHeightM = 8; c.chimney.bends = 2; applyModelPreset(c, n); return c.chimney.totalHeightM !== 8 || c.chimney.bends !== 2; });
  ok(touched.length === 0, 'no WS preset resets chimney height or bends (installation properties): the result does not depend on what was applied before', JSON.stringify(touched));

  // (ж) Маршрут і вихід: потужність у medium майже не залежить від них (підпис пресета чесний для всіх
  // чотирьох варіантів: ≥ 0.85 від top/up), а повільні режими малих печей на довшій холодній трубі
  // (top/wall: +2 повороти і зайва труба в кімнаті) втрачають тягу й потужність — до −45 %. Це наслідок
  // охолодження труби (REPORT §7), а не збій; межа 0.5 ловить нову деградацію.
  const worst = { medium: 9, slow: 9 };
  const bad = [];
  for (const n of names) for (const m of ['medium', 'low', 'overnight']) {
    const base = cell(n, m).metrics.heatOutputKw;
    for (const outlet of ['top', 'rear']) for (const route of ['up', 'wall']) {
      const c = clone(uiCell(n, m).cfg); c.chimney.outlet = outlet; c.chimney.route = route;
      const ratio = PhysicsModel.evaluate(c).metrics.heatOutputKw / base;
      if (m === 'medium') worst.medium = Math.min(worst.medium, ratio); else worst.slow = Math.min(worst.slow, ratio);
      if ((m === 'medium' && ratio < 0.85) || ratio < 0.5) bad.push(`${n}/${m}/${outlet}/${route}:${ratio.toFixed(2)}`);
    }
  }
  ok(bad.length === 0, 'power vs outlet/route: medium keeps ≥ 0.85 of top/up on every model and variant; low/overnight lose at most half', JSON.stringify({ worstMedium: +worst.medium.toFixed(2), worstSlow: +worst.slow.toFixed(2), bad: bad.slice(0, 5) }));
  // Вихід більше не впирається в кімнатну температуру при ненульовій тязі: жодна з 150 клітинок
  // «10 пресетів × 5 режимів × висоти 3, 5, 9 м» (раніше 8 клітинок із виходом 20 °C).
  let floorHit = 0, cells150 = 0;
  for (const n of names) for (const m of MODES) for (const H of [3, 5, 9]) { const c = clone(uiCell(n, m).cfg); c.chimney.totalHeightM = H; cells150++; if (PhysicsModel.evaluate(c).metrics.exitFlueTempC <= FLUE.roomC) floorHit++; }
  ok(floorHit === 0, 'the exit temperature never sits on the room-temperature floor on any of the 150 cells (preset × mode × 3/5/9 m)', JSON.stringify({ floorHit, cells150 }));

  // (з) Підпис попередження збігається з метрикою: CREOSOTE_RISK порівнює вже ЗАОКРУГЛЕНИЙ вихід
  // (раніше при 149.6 °C писало «150°C < 150°C»). Скануємо висоту труби дрібним кроком на default-печі
  // (вихід перетинає 150 °C) і на WS-4 medium.
  const msgBad = [];
  let crossed = 0;
  for (const seed of [designInternals(normalizeConfig(clone(defaultConfig))), clone(uiCell('ws4', 'medium').cfg)]) {
    for (let H = 2; H <= 12; H += 0.01) {
      const c = clone(seed); c.chimney.totalHeightM = +H.toFixed(2);
      const e = PhysicsModel.evaluate(c), cr = e.warnings.find((w) => w.code === 'CREOSOTE_RISK');
      if (!!cr !== (e.metrics.exitFlueTempC < CREOSOTE_WARN_C)) msgBad.push(`H${c.chimney.totalHeightM}:${e.metrics.exitFlueTempC}`);
      if (cr && !(+cr.message.match(/на виході (\d+)°C/)[1] < CREOSOTE_WARN_C)) msgBad.push(`H${c.chimney.totalHeightM}:msg`);
      if (e.metrics.exitFlueTempC === CREOSOTE_WARN_C) crossed++;
    }
  }
  ok(msgBad.length === 0 && crossed > 0, 'CREOSOTE_RISK never reads "150°C < 150°C": it fires exactly when the displayed exit temperature is below 150 (scan of 2000 chimney heights)', JSON.stringify({ msgBad: msgBad.slice(0, 5), crossed }));

  // (и) Не-нормалізований конфіг: NaN / рядок / undefined / null / '' у слайдерах дають скінченні метрики
  // (раніше NaN доходив до λ, тяги й k), а −5 і 1e9 — теж скінченні.
  const sliders = [['primaryAir', 'openPct'], ['operation', 'secondaryAirPct'], ['operation', 'flameIntensity'], ['airWash', 'gapCm'], ['airWash', 'intakePct'], ['airWash', 'slotWidthPct'], ['baffle', 'frontGapCm'], ['baffle', 'heightCm'], ['baffle', 'angleDeg']];
  const nonFinite = [];
  let rawCells = 0;
  for (const [sec, key] of sliders) for (const junk of [NaN, 'abc', undefined, null, '', -5, 1e9]) {
    const c = normalizeConfig(clone(defaultConfig)); c[sec][key] = junk;
    const m = PhysicsModel.evaluate(c).metrics;
    rawCells++;
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number' && !Number.isFinite(v)) nonFinite.push(`${sec}.${key}=${String(junk)}:${k}`);
  }
  ok(nonFinite.length === 0, 'evaluate on a RAW (not normalised) config with NaN / "abc" / undefined / null / "" / −5 / 1e9 in any slider keeps every metric finite', JSON.stringify({ rawCells, nonFinite: nonFinite.slice(0, 5) }));

  // (к) Стан під шкалою береться з того самого округленого Φ, що й MIX_RICH/MIX_LEAN.
  ok(/phiGaugeState\(metrics\.equivalenceRatio2, mode\)/.test(UI), 'стан шкали повітря рахується з округленого Φ моделі');
}

// 76. Рівень CREOSOTE_RISK: < 100 °C — danger, 100…150 °C — warn (код той самий і
// спрацьовує рівно при виході < 150 °C). Medium на найменших пресетах (124/136 °C)
// більше не дає червоного danger; холодні режими малих печей (44 °C) лишаються danger.
{
  const crLevel = (name, mode) => {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(c, mode);
    designInternals(c);
    const r = PhysicsModel.evaluate(c);
    const w = r.warnings.find((x) => x.code === 'CREOSOTE_RISK');
    return { level: w ? w.level : null, exit: r.metrics.exitFlueTempC };
  };
  const m1 = crLevel('ws1', 'medium'), o1 = crLevel('ws1', 'overnight'), m6 = crLevel('ws6', 'medium');
  ok(m1.level === 'warn' && m1.exit >= 100 && m1.exit < 150, 'WS-1 medium (exit 100…150 °C): CREOSOTE_RISK is a warn, not danger', JSON.stringify(m1));
  ok(o1.level === 'danger' && o1.exit < 100, 'WS-1 overnight (exit < 100 °C): CREOSOTE_RISK stays danger', JSON.stringify(o1));
  ok(m6.level === null && m6.exit >= 150, 'WS-6 medium: no CREOSOTE_RISK', JSON.stringify(m6));
}
