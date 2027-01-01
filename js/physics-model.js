// Оціночна модель печі («фізика v5»): не CFD і не сертифікація. Тут лише формули. Кожне число - в estimates.js, пороги
// попереджень - у thresholds.js, пояснення, перевірки й межі - REPORT §4 і §7.
//
// PhysicsModel.evaluate() іде кроками, і кожен бачить лише числа попередніх:
//   readStove    - один раз читає конфіг; далі його ніхто не чіпає;
//   airSupply    - відкриті входи повітря → надлишок λ і повітря ложа, яке задає потужність;
//   flueAndDraft - скільки газу йде в трубу → як він остигає → тяга;
//   fireZone     - підігрів повітря, утримання тепла, час газу в топці → температура зони горіння;
//   efficiency   - ККД згоряння мінус недопал і втрати в трубу;
//   output       - потужність, закладка, час горіння, тепло корпусу;
//   findWarnings - попередження; metricsOf - усе, що показує екран.
import {
  BAFFLE_GAP_MAX_CM, CONNECTOR_MAX_CM, CREOSOTE_DANGER_C, CREOSOTE_WARN_C, DRAFT_WEAK_OVERNIGHT_PA, DRAFT_WEAK_PA, EFFICIENCY_LOW_PCT,
  GLASS_FLAME, GLASS_GAP_CM, OVERHEAT_KW, PHI_LEAN_INFO, PHI_RICH_WARN, SECONDARY_COLD_C, SECONDARY_COVER_MIN, SMOKE_PRIMARY_PCT,
  SMOKE_SECONDARY_PCT, STARTUP_LONG_H, STEEL_HOT_C, STEEL_THIN_MM, WASH_COVER_MIN, WASH_JETS_MS, WASH_JETS_WIDTH_PCT, WET_WOOD_PCT,
} from './thresholds.js';
import { AIR, BAFFLE, BED, BODY, DRAFT, EFF, FLUE, KEEP, LOSS, MODE, PATH, PICK, PREHEAT, SECONDARY, SPEED, TIME, WOOD, ZONE } from './estimates.js';
import {
  rearOutletLayout, bottomIntakeGeometry, hasDoorGlass, INTAKE_MIN_STOP_PCT, intakeSlotRatio, collarRCm,
  isFrameBaffle, isTubeDoor, baffleEffectiveHeightCm, frameBaffleDesign, sizeFrameHoles, tubeDoorMaxCm, flueAxisZ,
} from './config.js';

const PI = Math.PI, GRAVITY = 9.81, KELVIN = 273; // м/с²; 0 °C у кельвінах
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const safeMode = (m) => (Object.hasOwn(MODE, m) ? m : 'medium');
// Сире значення повзунка → число. NaN, undefined, null, '' і не-число дають запасне, тож модель скінченна й на зіпсованому конфігу.
const numOr = (v, d) => (v == null || v === '' || !Number.isFinite(+v) ? d : +v);
// Лише захист від нісенітниці, а не робочий діапазон: ні мала, ні велика піч тут не обрізається.
const saneKw = (v) => (Number.isFinite(v) ? clamp(v, 0, BED.maxKw) : 0);
const circleArea = (diameterCm) => PI * (diameterCm / 2) ** 2;

// ---- Читання печі. Числа в цій частині - запасні, для конфігу без такого поля, і найменші внутрішні розміри -----------------
const connectorCm = (config) => clamp(+config?.chimney?.connectorLengthCm || 30, 15, 150);
const flueDiaCm = (config) => +config?.chimney?.diameterCm || 15;
const bodyHeightCm = (config) => (Number.isFinite(+config?.dimensions?.heightCm) ? +config.dimensions.heightCm : 95);

function readStove(config) {
  const { dimensions, materials, chimney, door, baffle, primaryAir, secondaryAir, airWash, operation, thermal, combustion, testBurn, calibration } = config || {};
  const mode = safeMode(operation?.mode), frame = isFrameBaffle(config), hasWash = hasDoorGlass(config);
  const w = +dimensions?.widthCm || 70, d = +dimensions?.depthCm || 55;
  const steelMm = +materials?.steelThicknessMm || 5, steelCm = steelMm / 10;
  const insulationCm = thermal?.insulationThicknessCm == null ? 3 : +thermal.insulationThicknessCm;
  const refractoryCm = thermal?.baffleRefractoryThicknessCm == null ? 3 : +thermal.baffleRefractoryThicknessCm;
  const linerCm = (+materials?.firebrickThicknessCm || 4) + insulationCm;
  // Рама з труби: висота топки - середня під нахиленим бафлем.
  const baffleHeightCm = frame ? baffleEffectiveHeightCm(config) : numOr(baffle?.heightCm, 58), baffleAngleDeg = numOr(baffle?.angleDeg, 6);
  const innerW = Math.max(10, w - steelCm * 2 - linerCm * 2), innerD = Math.max(10, d - steelCm * 2 - linerCm * 2);
  const innerH = Math.max(10, baffleHeightCm - steelCm - linerCm);
  const doorWidthCm = Math.max(20, Math.min(+door?.widthCm || 42, isTubeDoor(config) ? tubeDoorMaxCm(config).w : w - steelCm * 4));
  const washWidthPct = numOr(airWash?.slotWidthPct, 94), tertiary = combustion?.tertiary;
  const moisturePct = clamp(+testBurn?.woodMoisturePct || 15, 8, 35);
  const outlet = chimney?.outlet === 'rear' ? 'rear' : 'top', route = chimney?.route === 'wall' ? 'wall' : 'up';
  const connectorM = connectorCm(config) / 100, flueBends = +chimney?.bends || 0;
  return {
    mode, frame, steelMm, insulationCm, refractoryCm, innerD, liters: (innerW * innerD * innerH) / 1000,
    passes: Math.max(1, Math.round(+thermal?.heatExchangePasses || 2)), targetC: +thermal?.targetCombustionTempC || 850,
    flame: numOr(operation?.flameIntensity, 0.62),
    baffleHeightCm, baffleAngleDeg, baffleGapCm: numOr(baffle?.frontGapCm, 6),
    baffleHigh: clamp((baffleHeightCm - BAFFLE.lowCm) / BAFFLE.spanCm, 0, 1), baffleTilt: clamp(baffleAngleDeg / BAFFLE.angleDeg, -1, 1), // 0…1 і −1…1
    // Повітря. Дверцята без скла: повітря на скло немає, і все, що від нього залежить, дорівнює нулю.
    primaryPct: numOr(primaryAir?.openPct, 52), secondaryPct: numOr(operation?.secondaryAirPct, 55),
    primaryFullCm2: circleArea(+primaryAir?.holeDiameterCm || 1.2) * (+primaryAir?.holeCount || 8),
    holesCm2: circleArea(+secondaryAir?.holeDiameterCm || 0.7) * (+secondaryAir?.holeCount || 10),
    tertiaryCm2: tertiary?.enabled ? circleArea(+tertiary.holeDiameterCm || 0.5) * (+tertiary.holeCount || 8) : 0,
    hasWash, washGapCm: numOr(airWash?.gapCm, 1.4), washIntakePct: hasWash ? numOr(airWash?.intakePct, 60) : 0, washWidthPct,
    doorWidthCm, slotWidthCm: hasWash ? doorWidthCm * washWidthPct / 100 : 0, washAsSecondary: combustion?.washAsSecondary !== false,
    channelCm: +secondaryAir?.preheatLengthCm || 55, washChannelCm: +airWash?.preheatLengthCm || 45,
    intake: bottomIntakeGeometry(config), slotRatio: intakeSlotRatio(config),
    // Труба: повороти з повзунка разом із власними поворотами виходу; roomPipeM - відкрита труба в кімнаті понад базову («над піччю», вгору).
    flueDiaCm: flueDiaCm(config), flueM: +chimney?.totalHeightM || 5, flueBends, outlet, route, connectorM,
    turns: flueBends + FLUE.turns[route][outlet],
    roomPipeM: route === 'wall' ? connectorM + (outlet === 'top' ? (d / 2 + flueAxisZ(config)) / 100 + FLUE.riseM : 0) : (outlet === 'rear' ? connectorM : 0),
    // Дрова, каталізатор, калібрування за журналом.
    moisturePct, wetPct: Math.max(0, moisturePct - WOOD.dryPct), loadKgL: WOOD.loadKgL[testBurn?.woodSpecies] || WOOD.loadKgL.birch,
    woodKwhKg: (WOOD.kwhKg[testBurn?.woodSpecies] || WOOD.kwhKg.birch) * (1 - moisturePct * WOOD.kwhLossPerPct),
    catalyst: Boolean(combustion?.catalyst?.enabled), catalystC: +combustion?.catalyst?.lightoffC || 260,
    calibrationFactor: calibration?.enabled && calibration.globalScale ? calibration.globalScale * (calibration.modeScale?.[mode] || 1) : 1,
  };
}

// ---- Розрахунок. Чисел тут немає: лише формули (тест) -----------------------------------------------------------------------
// Входи повітря відкриті в ту саму топку: перепад тиску спільний, тож витрата крізь кожен ∝ його відкритій площі.
function airSupply(s) {
  const primaryCm2 = s.primaryFullCm2 * s.primaryPct / 100, washCm2 = s.slotWidthCm * s.washGapCm * s.washIntakePct / 100;
  // Отвори бафля й щілина повзуна стоять послідовно, тож додаються опори 1/A². Канал під днищем сюди не входить: λ він не міняє.
  const baffleCm2 = (share) => (share > 0 ? s.holesCm2 / Math.sqrt(1 + 1 / (s.slotRatio * share) ** 2) : 0);
  const openCm2 = primaryCm2 + baffleCm2(clamp(s.secondaryPct, 0, 100) / 100) + washCm2 + s.tertiaryCm2;
  const fullCm2 = s.primaryFullCm2 + baffleCm2(1) + s.slotWidthCm * AIR.washGapMaxCm + s.tertiaryCm2;
  const airMix = openCm2 / fullCm2 / AIR.openRef;
  const primaryOpen = clamp(s.primaryPct, 0, 100) / 100, washOpen = clamp(s.washGapCm / AIR.washGapMaxCm, 0, 1) * clamp(s.washIntakePct, 0, 100) / 100;
  const fuelBedAir = BED.primary * primaryOpen + BED.wash * washOpen + BED.leak;
  return {
    primaryCm2, washCm2, airMix, fuelBedAir, lambda: clamp(AIR.lambda0 + airMix * AIR.lambdaPerMix, AIR.lambdaMin, AIR.lambdaMax),
    burnRateKw: s.liters * BED.kwPerL * fuelBedAir, // ще без тяги: вона залежить від витрати газу, тобто від цієї потужності
    secondaryCm2: s.holesCm2 + washCm2 * (s.washAsSecondary ? AIR.washShare : 0) + s.tertiaryCm2 * AIR.tertiaryShare,
  };
}

// Витрата газу береться від потужності на плато тяги, а не від справжньої: та сама множиться на тягу, і вийшло б замкнене коло.
function flueAndDraft(s, a) {
  const gasKgS = Math.max(saneKw(a.burnRateKw * DRAFT.factorMax), FLUE.minKw) / 3600 * (1 / s.woodKwhKg + FLUE.airPerKwh * a.lambda);
  const coolingScale = (s.flueDiaCm / FLUE.refDiaCm) * (FLUE.refGasKgS / gasKgS) ** FLUE.flowExp, coolingPerM = FLUE.coolPerM * coolingScale;
  // Патрубок у кімнаті - той самий газ і той самий Ø. Без нього множник рівно 1: числа звичайної печі не зсуваються й на останній знак.
  const pipeKeep = s.roomPipeM > 0 ? Math.exp(-FLUE.pipePerM * coolingScale * s.roomPipeM) : 1;
  const inC = clamp(FLUE.inC + s.flame * FLUE.inFlameC + (s.mode === 'high' ? FLUE.inHighC : 0), FLUE.inMinC, FLUE.inMaxC);
  const gasC = s.roomPipeM > 0 ? FLUE.roomC + (inC - FLUE.roomC) * pipeKeep : inC;
  const topC = FLUE.roomC + (gasC - FLUE.roomC) * Math.exp(-coolingPerM * s.flueM);
  // Плавучість стовпа, в якому T(z) спадає за експонентою, інтегрується точно: Δp = (g·ρ/k)·ln(T внизу / T вгорі), у кельвінах.
  const buoyancyPa = (GRAVITY * DRAFT.airKgM3 / coolingPerM) * Math.log((gasC + KELVIN) / (topC + KELVIN)) * DRAFT.practical;
  const turnsKeep = 1 / (1 + DRAFT.bend * s.turns), widthKeep = clamp((s.flueDiaCm / DRAFT.diaRefCm) ** DRAFT.diaExp, DRAFT.diaMin, DRAFT.diaMax);
  const draftPa = clamp(buoyancyPa * turnsKeep * widthKeep - s.baffleHigh * DRAFT.bafflePa, DRAFT.minPa, DRAFT.maxPa);
  const oldPa = draftPa * SPEED.oldScale, areaCm2 = circleArea(s.flueDiaCm); // швидкості підігнано на старій шкалі тяги
  const gasMs = clamp(SPEED.gas * Math.sqrt(Math.max(oldPa, SPEED.gasMinPa)), SPEED.gasMin, SPEED.gasMax);
  return {
    gasKgS, coolingPerM, pipeKeep, gasC, draftPa, areaCm2, gasMs, exitC: clamp(topC - s.turns * FLUE.bendC, FLUE.roomC, FLUE.outMaxC),
    draftFactor: clamp(draftPa / DRAFT.refPa, DRAFT.factorMin, DRAFT.factorMax), flowM3s: clamp((areaCm2 / 10000) * gasMs, SPEED.flowMin, SPEED.flowMax),
    baffleMs: clamp((oldPa * SPEED.baffle) / Math.max(s.holesCm2, SPEED.baffleMinCm2), SPEED.baffleMin, SPEED.baffleMax),
    washMs: s.hasWash ? clamp((oldPa * SPEED.wash) / Math.max(a.washCm2 / SPEED.washAreaDiv, SPEED.washMinArea), SPEED.washMin, SPEED.washMax) : 0,
  };
}

function fireZone(s, a, f) {
  const needCm2 = clamp(s.liters * SECONDARY.needCm2PerL, SECONDARY.needMinCm2, SECONDARY.needMaxCm2);
  const fromBaffle = s.baffleHigh * PREHEAT.heightC + (s.frame ? 0 : s.baffleTilt * PREHEAT.angleC);
  const preheatC = clamp(PREHEAT.startC + s.channelCm * PREHEAT.perCm + s.flame * PREHEAT.flameC + fromBaffle, PREHEAT.minC, PREHEAT.maxC);
  const keep = clamp(KEEP.base + s.insulationCm * KEEP.perCm + s.refractoryCm * KEEP.platePerCm, KEEP.base, KEEP.max);
  const pathCm = Math.max(PATH.minCm, s.baffleHeightCm * PATH.up + Math.max(PATH.alongMinCm, s.innerD - s.baffleGapCm) * PATH.along + s.passes * s.innerD * PATH.pass)
    * (1 / Math.max(Math.cos(s.baffleAngleDeg * PI / 180), PATH.cosMin));
  const seconds = clamp((pathCm / 100) / Math.max(f.gasMs, PATH.msMin), PATH.secondsMin, PATH.secondsMax);
  const tempC = clamp(ZONE.base + s.flame * ZONE.flame + preheatC * ZONE.preheat + keep * ZONE.keep + seconds * ZONE.second - s.wetPct * WOOD.zoneLossC, ZONE.minC, ZONE.maxC);
  const igniteC = s.catalyst ? Math.min(SECONDARY.igniteC, s.catalystC) : SECONDARY.igniteC;
  return {
    preheatC, keep, pathCm, seconds, tempC, igniteC, active: tempC >= igniteC, catalystActive: s.catalyst && tempC >= s.catalystC,
    washPreheatC: s.hasWash ? clamp(PREHEAT.startC + s.washChannelCm * PREHEAT.washPerCm + s.flame * PREHEAT.washFlameC, PREHEAT.washMinC, PREHEAT.washMaxC) : 0,
    coverage: clamp(a.secondaryCm2 / needCm2, 0, SECONDARY.coverMax),
    washCoverage: clamp(a.washCm2 / Math.max(s.doorWidthCm * SECONDARY.washDoorShare, 1), 0, SECONDARY.coverMax),
  };
}

const siegert = (lambda) => LOSS.siegertA * lambda + LOSS.siegertB;
function efficiency(s, a, f, z) {
  const quality = clamp((z.coverage - EFF.coverAt) * EFF.coverGain + (z.preheatC - EFF.preheatAtC) / EFF.preheatPerC, EFF.qualityMin, EFF.qualityMax);
  const staging = clamp((s.secondaryPct - EFF.baffleAtPct) * EFF.bafflePerPct, EFF.baffleMin, EFF.baffleMax);
  const tallFlue = (clamp(s.flueM / EFF.flueAtM, EFF.flueMin, EFF.flueMax) - 1) * EFF.flueGain;
  const onTarget = clamp(EFF.targetPct - Math.abs(z.tempC - s.targetC) / EFF.targetPerC, -EFF.targetPct, EFF.targetPct);
  const burnPct = clamp(
    EFF.base + (z.tempC - EFF.atC) * EFF.perC + quality * EFF.quality + z.keep * EFF.keep + z.seconds + a.airMix * EFF.mix + staging
      + tallFlue * EFF.flueShare + onTarget - s.wetPct * WOOD.burnLossPct + (z.active ? EFF.lit : EFF.unlit) + MODE[s.mode].eff,
    EFF.min, EFF.max,
  );
  // Газ після ходів печі. Зайве повітря нагрівається й несе тепло в трубу (втрати ∝ λ), а втрати від вологи від λ не залежать.
  const gasC = clamp(z.tempC - s.passes * LOSS.passC - s.insulationCm * LOSS.insulationC - s.refractoryCm * LOSS.plateC, LOSS.gasMinC, LOSS.gasMaxC);
  const excessAir = siegert(a.lambda) / siegert(LOSS.lambdaRef);
  const sensiblePct = Math.max(0, LOSS.base + (gasC - LOSS.atC) * LOSS.perC + (1 - z.keep) * LOSS.keep - s.passes * LOSS.pass);
  const fluePct = clamp(sensiblePct * excessAir + s.wetPct * WOOD.flueLossPct, LOSS.min, LOSS.max);
  // Недопал і каталізатор - після стелі ККД згоряння: інакше вона їх поглинула б.
  const richPct = clamp((LOSS.richLambda - a.lambda) * LOSS.richPct, 0, LOSS.richMax);
  return {
    staging, burnPct, gasC, excessAir, fluePct, richPct, pct: clamp(burnPct - richPct - fluePct + (z.catalystActive ? EFF.catalyst : 0), EFF.totalMin, EFF.totalMax),
    afterBaffleC: clamp(gasC + (z.tempC - gasC) * BODY.afterBaffle, BODY.afterMinC, BODY.afterMaxC),
    pipeGainPct: sensiblePct * excessAir * (1 - f.pipeKeep), // тепло зайвої труби в кімнаті: властивість монтажу, у ККД печі не входить
  };
}

// Час горіння = енергія закладки / потужність. І закладка, і потужність ∝ об'єму топки, тож від розміру печі він не залежить.
function output(s, a, f, z, e) {
  const grossKw = saneKw(a.burnRateKw * f.draftFactor), heatKw = saneKw(grossKw * e.pct / 100 * s.calibrationFactor);
  const maxLoadKg = s.liters * s.loadKgL * WOOD.loadShare, loadKg = maxLoadKg * MODE[s.mode].fill;
  const inputKwh = loadKg * s.woodKwhKg, usefulKwh = inputKwh * e.pct / 100, hours = usefulKwh / Math.max(heatKw, TIME.minKw);
  return {
    grossKw, heatKw, maxLoadKg, loadKg, inputKwh, usefulKwh, hours: Number.isFinite(hours) ? clamp(hours, 0, TIME.maxHours) : 0,
    bodyC: clamp(BODY.base + (1 - z.keep) * BODY.keep + s.flame * BODY.flame - (s.steelMm - BODY.steelRefMm) * BODY.perMmC, BODY.minC, BODY.maxC),
    bodySharePct: clamp((1 - z.keep) * BODY.shareKeep + BODY.shareBase, BODY.shareBase, BODY.shareMax),
  };
}

// Тягу й креозот порівнюємо тим самим округленим числом, що стоїть у тексті: інакше виходило б «Слабка тяга (8 Па)» при порозі 8.
// Тексти дзеркалять WARN_TXT.uk (i18n.js), збіг перевіряє тест.
function findWarnings(s, a, f, z, e, p, phi2) {
  const list = [], add = (level, code, message) => list.push({ level, code, message });
  const night = s.mode === 'overnight', thin = s.steelMm <= STEEL_THIN_MM, draftPa = round(f.draftPa, 1), exitC = round(f.exitC, 0);
  if (s.primaryPct < SMOKE_PRIMARY_PCT && s.secondaryPct < SMOKE_SECONDARY_PCT) add('warn', 'SMOKE_RISK', 'Ризик димлення: замало первинного і вторинного повітря.');
  if (p.heatKw > OVERHEAT_KW && thin) add('danger', 'OVERHEAT_RISK', `Перегрів: висока потужність при сталі ≤${STEEL_THIN_MM} мм.`);
  if (e.pct < EFFICIENCY_LOW_PCT && !night) add('warn', 'INEFFICIENT_MODE', `Неефективний режим: ККД < ${EFFICIENCY_LOW_PCT}%.`);
  if (s.hasWash && s.washGapCm < GLASS_GAP_CM && s.flame > GLASS_FLAME) add('warn', 'DIRTY_GLASS', 'Закопчення скла: вузька щілина повітря на скло при сильному полум’ї.');
  if (draftPa < (night ? DRAFT_WEAK_OVERNIGHT_PA : DRAFT_WEAK_PA)) add('warn', 'DRAFT_WEAK', `Слабка тяга (${draftPa} Па): збільште висоту/Ø димоходу або інтенсивність.`);
  if (!s.frame && s.baffleGapCm > BAFFLE_GAP_MAX_CM) add('info', 'BAFFLE_GAP', 'Великий передній зазор бафля — гази йдуть повз догорання.');
  if (z.coverage < SECONDARY_COVER_MIN[s.frame ? 'frame' : 'plate'] && !night) add('warn', 'SECONDARY_RESTRICTED', 'Замала площа отворів бафля для обʼєму топки.');
  if (z.preheatC < SECONDARY_COLD_C) add('warn', 'SECONDARY_COLD', 'Повітря бафля недостатньо підігрівається перед догоранням.');
  if (f.washMs > WASH_JETS_MS && s.washWidthPct < WASH_JETS_WIDTH_PCT) add('warn', 'AIRWASH_JETS', 'Повітря на скло може йти струменями: розширте його щілину або прикрийте його заслінку.');
  if (s.hasWash && z.washCoverage < WASH_COVER_MIN && !night) add('warn', 'AIRWASH_LOW', 'Недостатнє покриття скла повітряною завісою.');
  if (s.mode === 'start-up' && p.hours > STARTUP_LONG_H) add('info', 'STARTUP_LONG', 'Розпал із довгим горінням — перевірте подачу повітря.');
  if (p.bodyC > STEEL_HOT_C && thin) add('danger', 'STEEL_OVERHEAT', `Корпус ~${round(p.bodyC, 0)}°C при сталі ≤${STEEL_THIN_MM} мм: збільште ізоляцію або товщину сталі.`);
  // Друге речення - рішення власника: на ризик креозоту модель вологість не переносить і каже про це прямо.
  if (s.moisturePct > WET_WOOD_PCT) add('warn', 'WET_WOOD', `Вологість ${round(s.moisturePct, 0)}% знижує температуру допалювання та ККД. Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.`);
  if (!z.active) add('warn', 'SECONDARY_INACTIVE', `Вторинне горіння не запалюється: зона ${round(z.tempC, 0)}°C < ${round(z.igniteC, 0)}°C.`);
  // На ніч повітря мало навмисно, на розпалі багато навмисно: там це не помилка.
  if (phi2 > PHI_RICH_WARN && !night) add('warn', 'MIX_RICH', 'Замало повітря: дим, сажа, чадний газ. Додайте його в блоці «Повітря для горіння».');
  if (phi2 < PHI_LEAN_INFO && s.mode !== 'start-up') add('info', 'MIX_LEAN', 'Забагато повітря: тепло летить у трубу. Зменште його в блоці «Повітря для горіння».');
  if (exitC < CREOSOTE_WARN_C) add(exitC < CREOSOTE_DANGER_C ? 'danger' : 'warn', 'CREOSOTE_RISK', `Димові гази на виході ${exitC}°C < ${CREOSOTE_WARN_C}°C: конденсат і креозот.`);
  // Засувка повітря бафля (рама) механічного упору не має, лише позначки, тож і порада інша.
  if (s.intake.buildable && s.secondaryPct < INTAKE_MIN_STOP_PCT) {
    const pct = round(s.secondaryPct, 0);
    if (s.intake.square) add('warn', 'SECONDARY_SLIDE_LOW', `Засувку повітря бафля відкрито на ${pct} % (менше ${INTAKE_MIN_STOP_PCT} %): вторинне горіння задихається (дим, креозот). Відкрийте її більше.`);
    else add('warn', 'SECONDARY_INTAKE_LOW', `Повітря бафля відкрито на ${pct} % (менше ${INTAKE_MIN_STOP_PCT} %): вторинне горіння задихається (дим, креозот). На печі поставте механічний упор ${INTAKE_MIN_STOP_PCT} %.`);
  }
  if (s.catalyst && !z.catalystActive) add('info', 'CATALYST_COLD', `Каталізатор не прогрітий (${round(z.tempC, 0)}°C < ${round(s.catalystC, 0)}°C) — байпас відкрито.`);
  // 40 см - практична порада, а не вимога. Відступів до горючого модель не рахує.
  if (s.roomPipeM > 0 && s.connectorM > CONNECTOR_MAX_CM / 100) add('warn', 'CONNECTOR_LONG', `Горизонтальний патрубок ${round(s.connectorM * 100, 0)} см довший за практичну рекомендацію ~${CONNECTOR_MAX_CM} см: гірша тяга, більше сажі. Відступи до горючого — за чинними пожежними та будівельними нормами.`);
  return list;
}

function metricsOf(s, a, f, z, e, p, phi2) {
  const intakeFullCm2 = s.intake.slotAreaCm2, intakeOpenCm2 = intakeFullCm2 * clamp(s.secondaryPct, 0, 100) / 100;
  // Увесь шлях повітря бафля разом із каналом під днищем, послідовно. Лише для довідки: у λ канал не входить.
  const fixed = s.intake.fixedPathCm2 > 0 ? 1 / s.intake.fixedPathCm2 ** 2 : 0;
  const pathCm2 = intakeOpenCm2 > 0 ? 1 / Math.sqrt(1 / s.holesCm2 ** 2 + 1 / intakeOpenCm2 ** 2 + fixed) : (s.intake.buildable ? 0 : s.holesCm2);
  return {
    efficiencyPct: round(e.pct, 1), heatOutputKw: round(p.heatKw, 2), burnTimeHours: round(p.hours, 1), draftPa: round(f.draftPa, 1), fireboxLiters: round(s.liters, 1),
    primaryOpeningAreaCm2: round(a.primaryCm2, 2), secondaryOpeningAreaCm2: round(s.holesCm2, 2), airWashOpeningAreaCm2: round(a.washCm2, 2), chimneyAreaCm2: round(f.areaCm2, 2),
    stackVelocityMs: round(f.gasMs, 2), secondaryVelocityMs: round(f.baffleMs, 2), airWashVelocityMs: round(f.washMs, 2),
    secondaryPreheatC: round(z.preheatC, 0), airWashPreheatC: round(z.washPreheatC, 0), draftFlowM3s: round(f.flowM3s, 3),
    combustionTempC: round(z.tempC, 0), modeledFlueTempC: round(e.gasC, 0), baffleExitTempC: round(e.afterBaffleC, 0),
    bodyTempC: round(p.bodyC, 0), bodyHeatSharePct: round(p.bodySharePct, 1),
    woodEnergyKwhKg: round(s.woodKwhKg, 2), moisturePenaltyC: round(s.wetPct * WOOD.zoneLossC, 0), moisturePct: s.moisturePct,
    combustionEfficiencyPct: round(e.burnPct, 1), flueLossPct: round(e.fluePct, 1), incompleteCombustionLossPct: round(e.richPct, 1), excessAirLossFactor: round(e.excessAir, 3),
    thermalRetentionPct: round(z.keep * 100, 1), gasPathCm: round(z.pathCm, 1), gasResidenceSeconds: round(z.seconds, 2),
    grossHeatOutputKw: round(p.grossKw, 2), inputEnergyKwh: round(p.inputKwh, 1), usefulEnergyKwh: round(p.usefulKwh, 1),
    recommendedLoadKg: round(p.loadKg, 1), maxLoadKg: round(p.maxLoadKg, 1), loadingVolumePct: round(MODE[s.mode].fill * 100, 0),
    calibrationFactor: round(s.calibrationFactor, 3), secondaryActive: z.active, catalystActive: z.catalystActive,
    equivalenceRatio: round(1 / a.lambda, 3), equivalenceRatio2: phi2, lambda: round(a.lambda, 2), exitFlueTempC: round(f.exitC, 0),
    secondaryTotalAreaCm2: round(a.secondaryCm2, 2), tertiaryAreaCm2: round(s.tertiaryCm2, 2), secondaryAirPct: round(s.secondaryPct, 0),
    secondaryIntakeFullCm2: round(intakeFullCm2, 2), secondaryIntakeOpenCm2: round(intakeOpenCm2, 2), secondaryPathAreaCm2: round(pathCm2, 2), bottomIntakeBuildable: s.intake.buildable,
    secondaryIgnitionC: round(z.igniteC, 0), flueH: s.flueM, flueBends: s.flueBends, outlet: s.outlet, route: s.route, routeBends: s.turns,
    connectorCm: Math.round(s.connectorM * 100), roomPipeM: round(s.roomPipeM, 2), roomPipeGainPct: round(e.pipeGainPct, 1),
    efficiencyWithPipePct: round(e.pct + e.pipeGainPct, 1), // довідково, НЕ ККД печі: базова труба в кімнаті теж гріє, але сюди не входить
    stackGasC: round(f.gasC, 0), flueCoolingPerM: round(f.coolingPerM, 4), flueGasKgS: round(f.gasKgS, 5),
  };
}

export const PhysicsModel = {
  evaluate(config) {
    const s = readStove(config), a = airSupply(s), f = flueAndDraft(s, a), z = fireZone(s, a, f), e = efficiency(s, a, f, z), p = output(s, a, f, z, e);
    const phi2 = round(1 / a.lambda, 2); // Φ округлюється один раз: те саме число бачать пороги, їхні тексти й шкала повітря
    return {
      mode: s.mode,
      metrics: metricsOf(s, a, f, z, e, p, phi2),
      breakdown: {
        airMix: round(a.airMix, 3), fuelBedAir: round(a.fuelBedAir, 3), draftFactor: round(f.draftFactor, 3), staging: round(e.staging, 2), loadKg: round(p.loadKg, 1),
        secondaryCoverage: round(z.coverage, 2), airWashCoverage: round(z.washCoverage, 2), effectiveIntakeAreaCm2: round(a.primaryCm2 + s.holesCm2 + a.washCm2 + s.tertiaryCm2, 2),
      },
      warnings: findWarnings(s, a, f, z, e, p, phi2),
    };
  },
};

// Верхній чи задній вихід труби для цієї печі. Вирішує маршрут: «над піччю» верхній іде прямо, а задній платить поворотом і
// охолодженням патрубка; «у стінний димохід позаду» все навпаки. ККД печі від виходу не залежить (його задає внутрішній шлях
// газів), тож values - числа для екрана, а не доводи рішення.
export function compareOutlets(config) {
  const at = (outlet) => PhysicsModel.evaluate({ ...config, chimney: { ...(config?.chimney || {}), outlet } }).metrics;
  const top = at('top'), rear = at('rear'), route = config?.chimney?.route === 'wall' ? 'wall' : 'up';
  // Комір перевіряємо не лише над поточним бафлем (його підібрано під верхній вихід), а й над найкращим для заднього: інакше
  // відповідь залежала б від порядку дій людини.
  let fits = rearOutletLayout(config).fits, rearNeedsRedesign = false;
  if (!fits && config?.dimensions) {
    const alt = optimizeConfig({ ...structuredClone(config), chimney: { ...(config.chimney || {}), outlet: 'rear' } });
    fits = Boolean(alt && rearOutletLayout(alt.config).fits);
    rearNeedsRedesign = fits;
  }
  const winner = !fits ? 'top' : (route === 'wall' ? 'rear' : 'top');
  const code = !fits ? 'REAR_NO_ROOM' : (route === 'wall' ? 'ROUTE_WALL' : 'ROUTE_UP');
  const pct = (a, b) => (b > 0 ? round((a - b) / b * 100, 1) : 0);
  return {
    winner, code, route, fits, rearNeedsRedesign,
    values: {
      dEff: round(rear.efficiencyPct - top.efficiencyPct, 1),
      draftTop: top.draftPa, draftRear: rear.draftPa, dDraftPct: pct(rear.draftPa, top.draftPa),
      exitTop: top.exitFlueTempC, exitRear: rear.exitFlueTempC, dExitC: round(rear.exitFlueTempC - top.exitFlueTempC, 0),
      pipeGainPct: round(rear.roomPipeGainPct - top.roomPipeGainPct, 1),
      pipeCm: Math.round(connectorCm(config)),
      dKwPct: pct(rear.heatOutputKw, top.heatOutputKw),
      turnsTop: FLUE.turns[route].top, turnsRear: FLUE.turns[route].rear, // лише власні повороти виходу, без повзунка «Вигинів»
    },
    top, rear,
  };
}

// ---- Вибір бафля -----------------------------------------------------------------------------------------------------------
// Оцінка майже не залежить від висоти бафля: ККД згоряння впирається в стелю, а ККД на екрані округлено до 0,1. Тому всі, хто
// відстав не більше ніж на PICK.tie, рівні, а серед рівних - найкраще покриття повітрям, далі нижчий бафль, далі порядок перебору.
// Так вибір не стрибає від округлень і не залежить від бафля, який був до того.
//
// Попередження про димохід і режим у штраф не входять: інакше підбір «рятував» би піч від креозоту більшою топкою.
const MODE_FLUE_WARNINGS = new Set(['CREOSOTE_RISK', 'DRAFT_WEAK', 'SECONDARY_COLD']);
// pool - масив { score, coverage, config, result }; експортовано для тестів правила.
export function pickBaffleCandidate(pool) {
  if (!pool.length) return null;
  const top = Math.max(...pool.map((c) => c.score));
  let win = null;
  for (const c of pool) {
    if (c.score < top - PICK.tie - 1e-9) continue;
    if (!win || c.coverage > win.coverage || (c.coverage === win.coverage && c.config.baffle.heightCm < win.config.baffle.heightCm)) win = c;
  }
  return { score: win.score, config: win.config, result: win.result };
}

// Рама з труби: форму задає конструкція, а не перебір, тож кандидат один. Задній вихід: спершу рахуємо піч без нього
// (звідти найбільший можливий Ø труби), потім опускаємо раму під комір саме цього Ø - результат не залежить від Ø,
// що був у конфігу раніше.
function designFrame(config, prepare) {
  const candidate = structuredClone(config);
  const place = (collarR) => {
    Object.assign(candidate.baffle, frameBaffleDesign(candidate, collarR));
    Object.assign(candidate.secondaryAir, sizeFrameHoles(candidate));
    if (prepare) prepare(candidate);
  };
  place(0);
  if (candidate.chimney?.outlet === 'rear') place(collarRCm(flueDiaCm(candidate)));
  const result = PhysicsModel.evaluate(candidate);
  return { score: result.metrics.efficiencyPct, config: candidate, result };
}

// Перебір висоти, нахилу й проходу пластини. prepare(candidate) - хук, що доводить залежні від бафля поля (Ø труби в
// autodesign.js) до узгодженого стану перед оцінкою. Дверцята й бафль підбираються незалежно: чому - REPORT §21.
export function optimizeConfig(config, prepare) {
  if (isFrameBaffle(config)) return designFrame(config, prepare);
  const h = bodyHeightCm(config), low = PICK.lowBody, heights = [];
  const last = Math.min(h - PICK.underLidCm, Math.round(h * PICK.highShare), PICK.maxCm);
  for (let value = Math.max(PICK.minCm, Math.round(h * PICK.lowShare)); value <= last; value += PICK.stepCm) heights.push(value);
  // Для найнижчих корпусів список порожній: беремо одну безпечну висоту. Кандидат має бути завжди, інакше лишився б бафль попередньої печі.
  if (!heights.length) heights.push(clamp(Math.round(h * low.share), low.minCm, Math.max(low.minCm, Math.round(h - low.underLidCm))));

  const pool = [], wantRear = config?.chimney?.outlet === 'rear';
  for (const heightCm of heights) for (const angleDeg of PICK.anglesDeg) for (const frontGapCm of PICK.gapsCm) {
    const candidate = structuredClone(config);
    Object.assign(candidate.baffle, { heightCm, angleDeg, frontGapCm });
    if (prepare) prepare(candidate);
    const result = PhysicsModel.evaluate(candidate), { secondaryCoverage, airWashCoverage } = result.breakdown;
    const penalty = result.warnings.reduce((total, { code, level }) => total + (MODE_FLUE_WARNINGS.has(code) ? 0 : PICK.penalty[level]), 0);
    const score = result.metrics.efficiencyPct + secondaryCoverage * PICK.cover + airWashCoverage - penalty;
    // Чи влазить задній комір, видно лише після prepare: він залежить від Ø труби, який там і рахується.
    pool.push({ score, coverage: secondaryCoverage, fits: wantRear && rearOutletLayout(candidate).fits, config: candidate, result });
  }
  // Комір не влазить у жодного кандидата - беремо найкращого без цієї умови, а про неможливий вихід каже REAR_OUTLET_NO_ROOM.
  return pickBaffleCandidate(pool.filter((c) => c.fits)) || pickBaffleCandidate(pool);
}
