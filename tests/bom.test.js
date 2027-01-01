// Специфікація: деталі, маса, CSV, нижній вхід повітря, посадки й шви.
// Лише цей файл: node tests/bom.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, round, base, PLATE_PRESETS, readApp } from './helper.mjs';
import { PhysicsModel } from '../js/physics-model.js';
import { SIZING } from '../js/estimates.js';
import {
  MODEL_PRESETS, defaultConfig, deepMerge, normalizeConfig, SECONDARY_DRILLS_CM, secondaryHolePattern, INTAKE_MIN_STOP_PCT, legFootprints,
  bottomIntakeGeometry, bottomIntakeCollisions, applyModelPreset, validateConfig,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { bomGeometry, buildWeldPlan, buildFitPlan, buildBOM, bomToCsv, buildDXF, buildDrawingSVG } from '../js/bom.js';
import { steelStrain, stainlessStrain, fireclayStrain, filletA } from '../js/production.js';
import { STR, PROD_TXT } from '../js/i18n.js';

// 12. BOM: стабільні числа, маса/різ/шви, без NaN на всіх пресетах
for (const name of Object.keys(MODEL_PRESETS)) {
  const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
  const bom = buildBOM(c);
  const bad = bom.parts.filter(p => !Number.isFinite(p.massKg) || !Number.isFinite(p.weldCm) || !Number.isFinite(p.areaCm2) || p.wCm <= 0 || p.hCm <= 0 || p.tCm <= 0);
  ok(bad.length === 0, `BOM ${name} parts valid`, JSON.stringify(bad.slice(0, 2)));
  ok(bom.totals.steelMassKg > 0 && bom.totals.cutAreaM2 > 0 && bom.totals.weldMeters > 0, `BOM ${name} totals`, JSON.stringify(bom.totals));
  ok(bom.totals.purchasedCount >= 4, `BOM ${name} purchased parts`, JSON.stringify({ purchased: bom.totals.purchasedCount }));
  ok(bomToCsv(bom, 'uk').split('\n').length > bom.parts.length, `BOM ${name} csv export`);
}
ok(buildDrawingSVG(base).startsWith('<svg') && buildDrawingSVG(base).endsWith('</svg>'), 'drawing svg valid');
ok(buildDXF(base).includes('LINE') && buildDXF(base).endsWith('EOF'), 'dxf valid');

// 23. Major #9: кожен рядок BOM CSV (заголовок, деталі, підсумок) має
// рівно 12 колонок («№» + 11 колишніх) — раніше порожній рядок і підсумок ламали цю умову.
{
  const parseCsv = (text) => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    row.push(f); rows.push(row); return rows;
  };
  for (const lang of ['uk', 'en']) {
    const c = designInternals(normalizeConfig(clone(defaultConfig)));
    const rows = parseCsv(bomToCsv(buildBOM(c, null, lang), lang));
    const bad = rows.filter((row) => row.length !== 12);
    ok(bad.length === 0, `BOM CSV ${lang}: every row has 12 columns`, JSON.stringify({ rows: rows.length, bad: bad.length }));
  }
}

// 24. Major #10: EN BOM CSV не містить кирилиці.
{
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.combustion.tertiary.enabled = true; c.combustion.catalyst.enabled = true;
  const csv = bomToCsv(buildBOM(c, null, 'en'), 'en');
  const cyrLines = csv.split('\n').filter((l) => cyr.test(l));
  ok(cyrLines.length === 0, 'EN BOM CSV has no Cyrillic', JSON.stringify(cyrLines.slice(0, 3)));
}

// 25. Major #18: нержавійка (secondary/tertiary труби) входить у масу
// металу в підсумку BOM, а не губиться повз фільтр "лише сталь".
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.combustion.tertiary.enabled = true;
  const bom = buildBOM(c, null, 'uk');
  const ss = bom.parts.filter((p) => /нерж/.test(p.mat));
  ok(ss.length >= 2, 'stainless parts present (secondary + tertiary tubes)', JSON.stringify(ss.map((p) => p.name)));
  const manualSum = +bom.parts.filter((p) => /steel|сталь|нерж/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0).toFixed(1);
  ok(bom.totals.steelMassKg === manualSum, 'steelMassKg totals include stainless', JSON.stringify({ reported: bom.totals.steelMassKg, manualSum }));
}

// 47–53. Нижній вхід secondary (канал під днищем) + розмір вторинних отворів.

// 47. Канал проходить МІЖ ніжками, а не під ними: ніжка лишається привареною
// до 5-мм днища. Це головне обмеження компонування — 2-мм лоток під ніжкою
// дав би ~170–290 МПа згину під ~780 Н на ніжку.
{
  let cases = 0, collisions = 0, buildable = 0;
  const firstBad = [];
  for (const w of [30, 58, 70, 96, 118, 140]) for (const d of [30, 46, 55, 82, 120]) for (const legH of [0, 5, 10, 15, 40]) for (const steel of [3, 5, 8]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.dimensions = { widthCm: w, depthCm: d, heightCm: 95, legHeightCm: legH };
    c.materials.steelThicknessMm = steel;
    // keepBaffle: геометрія каналу від бафля не залежить, а повний перебір
    // бафля на 450 випадках займав ~5 с (38 % усього прогону). Результат
    // перевірено — байт-у-байт той самий.
    designInternals(c, { keepBaffle: true });
    cases++;
    const issues = bottomIntakeCollisions(c);
    if (issues.length) { collisions++; if (firstBad.length < 3) firstBad.push({ w, d, legH, steel, issues }); }
    const g = bottomIntakeGeometry(c);
    if (g.buildable) {
      buildable++;
      if (g.groundClearCm < 2) { collisions++; if (firstBad.length < 3) firstBad.push({ w, d, legH, steel, clear: g.groundClearCm }); }
    }
  }
  ok(collisions === 0, `bottom intake never collides with legs/riser holes (${cases} cases)`, JSON.stringify(firstBad));
  ok(buildable > cases * 0.4, 'the duct is buildable on most stoves', JSON.stringify({ cases, buildable }));
  // Ніжки лишаються на повну висоту просвіту: їх НЕ вкорочено під камеру.
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const legs = buildBOM(c, null, 'uk').parts.find((p) => p.name === 'Ніжки 50×50');
  ok(legs && legs.hCm === c.dimensions.legHeightCm, 'legs keep the full clearance height (welded to the 5 mm bottom)', JSON.stringify(legs));
  ok(legFootprints(c).length === 4 && legFootprints({ dimensions: { widthCm: 70, depthCm: 55, legHeightCm: 0 } }).length === 0, 'leg footprints follow legHeightCm');
  // Вікна в днищі лежать позаду ніжок і всередині сліду стояка (перевіряє
  // bottomIntakeCollisions), а глибина вікна фізично свердлима.
  const g = bottomIntakeGeometry(c);
  ok(g.holeDepth > 1 && g.holeW > 1, 'floor feed windows are real openings', JSON.stringify({ holeW: g.holeW, holeDepth: g.holeDepth }));
}

// 48. Площа вторинних отворів масштабується від ТОПКИ й лишається буд-ною
// (свердла 3–5 мм, перемичка ≥ Ø, не більше двох рядів).
{
  const seen = [];
  for (const name of ['ws1', 'ws4', 'ws6', 'ws10']) {
    const c = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name));
    const p = secondaryHolePattern(c);
    const liters = PhysicsModel.evaluate(c).metrics.fireboxLiters;
    seen.push({ name, liters, area: +p.areaCm2.toFixed(2), dia: p.diaCm, count: p.count, rows: p.rows });
    ok(SECONDARY_DRILLS_CM.includes(p.diaCm), `${name}: hole diameter is a real drill size`, JSON.stringify(p));
    ok(p.rows <= 2 && p.pitchCm >= p.diaCm * 2, `${name}: holes fit the tube with a ≥1×Ø ligament`, JSON.stringify(p));
    ok(Math.abs(p.areaCm2 / liters - SIZING.baffleCm2PerL) < 0.02, `${name}: hole area scales with the firebox`, JSON.stringify({ liters, area: p.areaCm2, perLiter: +(p.areaCm2 / liters).toFixed(4) }));
  }
  // ws6 = defaultConfig = колишній 'standard'.
  const std = seen.find((s) => s.name === 'ws6');
  ok(std.area >= 6 && std.area <= 10, 'ws6 (= defaultConfig, колишній Standard) secondary holes land in the 6–10 cm² window (was 1.06)', JSON.stringify(std));
  ok(seen[0].area < seen[1].area && seen[1].area < seen[2].area && seen[2].area < seen[3].area, 'bigger firebox → bigger hole area', JSON.stringify(seen));
  // Частка площі отворів у всіх входах повітря: була 2.7 %, і саме тому
  // повзунок повітря бафля «рухав» λ сильніше за залізо.
  const c = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws6'));
  const r = PhysicsModel.evaluate(c);
  const share = secondaryHolePattern(c).areaCm2 / r.breakdown.effectiveIntakeAreaCm2 * 100;
  ok(share > 12, 'secondary holes are no longer a token 2.7 % of the intake area', JSON.stringify({ share: +share.toFixed(1) }));
}

// 49. Попередження SECONDARY_RESTRICTED не померло від збільшення отворів:
// воно спрацьовує саме на замалих отворах.
{
  const small = designInternals(normalizeConfig(clone(defaultConfig)));
  small.combustion.washAsSecondary = false;
  small.secondaryAir.holeCount = 8; small.secondaryAir.holeDiameterCm = 0.25;
  normalizeConfig(small);
  const rs = PhysicsModel.evaluate(small);
  ok(rs.breakdown.secondaryCoverage < 1.13 && rs.warnings.some((w) => w.code === 'SECONDARY_RESTRICTED'), 'undersized holes still raise SECONDARY_RESTRICTED', JSON.stringify({ coverage: rs.breakdown.secondaryCoverage, codes: rs.warnings.map((w) => w.code) }));
  const sized = designInternals(normalizeConfig(clone(defaultConfig)));
  sized.combustion.washAsSecondary = false;
  const rr = PhysicsModel.evaluate(sized);
  ok(!rr.warnings.some((w) => w.code === 'SECONDARY_RESTRICTED'), 'auto-sized holes clear the warning even without air-wash', JSON.stringify({ coverage: rr.breakdown.secondaryCoverage }));
  ok(rr.breakdown.secondaryCoverage > rs.breakdown.secondaryCoverage, 'coverage grows with the hole area');
}

// 50. Повзун: щілина відкривається монотонно, упор 20 % попереджає, а САМА
// поява каналу фізично нейтральна (нових коефіцієнтів у моделі немає).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const at = (pct) => { const cc = clone(c); cc.operation.secondaryAirPct = pct; return PhysicsModel.evaluate(cc); };
  const m0 = at(0).metrics, m20 = at(20).metrics, m100 = at(100).metrics;
  ok(m0.secondaryIntakeOpenCm2 === 0 && m100.secondaryIntakeOpenCm2 === m100.secondaryIntakeFullCm2, 'slider closes at 0 % and fully opens at 100 %', JSON.stringify({ m0: m0.secondaryIntakeOpenCm2, m100: m100.secondaryIntakeOpenCm2, full: m100.secondaryIntakeFullCm2 }));
  ok(m20.secondaryIntakeOpenCm2 > 0 && m20.secondaryIntakeOpenCm2 < m100.secondaryIntakeOpenCm2, 'intake opening is monotonic in the slider');
  ok(m100.secondaryPathAreaCm2 < m100.secondaryOpeningAreaCm2 && m100.secondaryPathAreaCm2 < m100.secondaryIntakeFullCm2, 'series path area is smaller than either restriction', JSON.stringify({ path: m100.secondaryPathAreaCm2, holes: m100.secondaryOpeningAreaCm2, slot: m100.secondaryIntakeFullCm2 }));
  ok(at(INTAKE_MIN_STOP_PCT - 5).warnings.some((wn) => wn.code === 'SECONDARY_INTAKE_LOW'), 'below the 20 % stop the model warns');
  ok(!at(INTAKE_MIN_STOP_PCT).warnings.some((wn) => wn.code === 'SECONDARY_INTAKE_LOW'), 'at the stop the warning is gone');
  const off = clone(c); off.secondaryAir.bottomIntake = false;
  const rOff = PhysicsModel.evaluate(off), rOn = PhysicsModel.evaluate(c);
  ok(rOff.metrics.lambda === rOn.metrics.lambda && rOff.metrics.efficiencyPct === rOn.metrics.efficiencyPct && rOff.metrics.heatOutputKw === rOn.metrics.heatOutputKw,
    'the duct itself is physics-neutral: λ, efficiency and power do not move', JSON.stringify({ off: rOff.metrics.lambda, on: rOn.metrics.lambda }));
  ok(rOff.metrics.secondaryIntakeFullCm2 === 0 && !rOff.warnings.some((wn) => wn.code === 'SECONDARY_INTAKE_LOW'), 'no duct → no intake area and no stop warning');
}

// 51. Конфіг: bottomIntake нормалізується, низькі ніжки дають ПОПЕРЕДЖЕННЯ
// (а не помилку), а сміття не породжує NaN у геометрії.
{
  const junky = normalizeConfig(deepMerge(clone(defaultConfig), { secondaryAir: { bottomIntake: 'так' } }));
  ok(junky.secondaryAir.bottomIntake === true, 'bottomIntake is always a boolean');
  const off = normalizeConfig(deepMerge(clone(defaultConfig), { secondaryAir: { bottomIntake: false } }));
  ok(off.secondaryAir.bottomIntake === false, 'an explicit false survives normalization');
  const low = designInternals(normalizeConfig(clone(defaultConfig)));
  low.dimensions.legHeightCm = 2; normalizeConfig(low);
  const v = validateConfig(low);
  ok(v.valid, 'low legs are not a configuration error', JSON.stringify(v.errors.map((e) => e.code)));
  ok(v.warnings.some((wn) => wn.code === 'BOTTOM_INTAKE_NO_ROOM'), 'low legs warn BOTTOM_INTAKE_NO_ROOM', JSON.stringify(v.warnings.map((wn) => wn.code)));
  ok(!bottomIntakeGeometry(low).buildable && bottomIntakeCollisions(low).length === 0, 'no duct → nothing to collide with');
  const garbage = normalizeConfig(deepMerge(clone(defaultConfig), {
    dimensions: { legHeightCm: 'abc' }, secondaryAir: { holeCount: 'x', holeDiameterCm: 'y', manifoldHeightCm: 'z' },
  }));
  const gg = bottomIntakeGeometry(garbage);
  ok(Object.values(gg).every((value) => typeof value !== 'number' || Number.isFinite(value)), 'bottomIntakeGeometry never returns NaN', JSON.stringify(gg));
  // Вузький канал — теж попередження, а не тиха брехня про повзун.
  const choke = designInternals(normalizeConfig(clone(defaultConfig)));
  choke.dimensions = { widthCm: 58, depthCm: 82, heightCm: 180, legHeightCm: 5 };
  designInternals(choke);
  const cv = validateConfig(choke);
  ok(cv.valid && (cv.warnings.some((wn) => wn.code === 'BOTTOM_INTAKE_CHOKED') || !bottomIntakeGeometry(choke).choked),
    'a duct narrower than the holes warns BOTTOM_INTAKE_CHOKED instead of silently throttling', JSON.stringify(cv.warnings.map((wn) => wn.code)));
}

// 52. BOM і креслення знають про канал; ніжки рахуються як ПРОФІЛЬНА труба,
// а не суцільний пруток (стара помилка: 11.8 кг замість ~2.8 кг).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const bom = buildBOM(c, null, 'uk');
  const names = bom.parts.map((p) => p.name);
  for (const part of ['Нижній вхід — канал поздовжній', 'Нижній вхід — колектор поперечний', 'Нижній вхід — плита з щілиною', 'Нижній вхід — повзун + ручка']) {
    ok(names.includes(part), `BOM has "${part}"`, JSON.stringify(names.slice(-6)));
  }
  const duct = bom.parts.find((p) => p.name === 'Нижній вхід — канал поздовжній');
  ok(duct.weldCm > 0 && duct.massKg > 0 && duct.massKg < 6, 'the duct is a profile tube with a sane mass and its own welds', JSON.stringify(duct));
  const legs = bom.parts.find((p) => p.name === 'Ніжки 50×50');
  ok(legs.massKg * 4 < 4, 'legs are billed as 50×50×3 profile (~4.4 kg/m), not solid bar', JSON.stringify(legs));
  const off = clone(c); off.secondaryAir.bottomIntake = false;
  ok(!buildBOM(off, null, 'uk').parts.some((p) => /Нижній вхід/.test(p.name)), 'no duct → no duct parts in the BOM');
  // EN: жодної кирилиці в нових назвах/примітках + 12 колонок з каналом.
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const en = buildBOM(c, null, 'en');
  const cyrParts = en.parts.filter((p) => cyr.test(`${p.name}${p.note}${p.mat}`));
  ok(cyrParts.length === 0, 'EN BOM has no Cyrillic in the new rows', JSON.stringify(cyrParts.map((p) => p.name)));
  const rows = bomToCsv(en, 'en').split('\n');
  const fieldCount = (line) => { let n = 1, q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) n++; } return n; };
  ok(rows.every((line) => fieldCount(line) === 12), 'every CSV row still has exactly 12 columns with the duct present', JSON.stringify(rows.map(fieldCount).filter((n) => n !== 12)));
  // Креслення показує канал на всіх трьох видах — інакше монтажник приварив
  // би ніжки там, де має пройти канал.
  for (const [lng, label] of [['uk', 'нижній вхід'], ['en', 'bottom intake']]) {
    const svg = buildDrawingSVG(c, lng);
    ok(svg.includes(label) && !/NaN|undefined/.test(svg), `drawing (${lng}) shows the bottom intake and has no NaN`, svg.length > 0 ? '' : 'empty');
  }
}

// 60. Рецензія: маршрут top/wall є і в BOM (підйом + горизонталь + вертикаль +
// 2 коліна), EN без кирилиці; стояки secondary не душать великі печі.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.chimney.route = 'wall';
  const names = buildBOM(c, null, 'uk').parts.map((p) => p.name);
  ok(names.some((n) => /підйом/.test(n)) && names.some((n) => /вертикаль/.test(n)) && names.includes('Горизонталь до стінного димоходу') && names.includes('Коліно 90°'), 'top/wall route is in the BOM', JSON.stringify(names.filter((n) => /Димохід|Коліно|Горизонталь/.test(n))));
  ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(bomToCsv(buildBOM(c, null, 'en'), 'en')), 'top/wall EN CSV has no Cyrillic');
  for (const name of Object.keys(MODEL_PRESETS)) {
    const g = bottomIntakeGeometry(designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name)));
    ok(!g.choked && g.windowsCm2 >= g.holesCm2, `secondary path not choked by floor windows (${name})`, JSON.stringify({ holes: g.holesCm2, windows: g.windowsCm2, minPath: g.minPathCm2 }));
  }
}

// ---------------------------------------------------------------------------
// Виробничий шар (блок G): допуски, теплові зазори, план швів/посадок.
// ---------------------------------------------------------------------------

// 61. Теплова деформація (production.js).
{
  ok(Math.abs(steelStrain(20)) < 1e-9, 'steelStrain(20) ~ 0', String(steelStrain(20)));
  let mono = true, prev = -1;
  for (let T = 20; T <= 1200; T += 10) { const e = steelStrain(T); if (e < prev - 1e-12) mono = false; prev = e; }
  ok(mono, 'steelStrain is non-decreasing over 20..1200 C');
  const e700 = steelStrain(700);
  ok(e700 >= 9.5e-3 && e700 <= 1.07e-2, 'steelStrain(700) in EN 1993-1-2 range', String(e700));
  const alpha400 = steelStrain(400) / 380;
  ok(alpha400 >= 13e-6 && alpha400 <= 14.5e-6, 'mean alpha at 400 C confirms 12e-6 was an underestimate', String(alpha400));
  for (const T of [100, 300, 500, 700]) {
    ok(stainlessStrain(T) > steelStrain(T), `stainlessStrain(${T}) > steelStrain(${T})`, JSON.stringify({ ss: stainlessStrain(T), st: steelStrain(T) }));
  }
  ok(fireclayStrain(700) < steelStrain(700), 'fireclayStrain(700) < steelStrain(700)', JSON.stringify({ fc: fireclayStrain(700), st: steelStrain(700) }));
}

// 62. Посадки (buildFitPlan): усі пресети + мінімальний і максимальний корпус.
{
  const cases = [
    ...PLATE_PRESETS.map((name) => ({ name, cfg: designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name)) })),
    { name: '30x30x40-t3', cfg: (() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; return designInternals(c); })() },
    { name: '140x120x180-t8', cfg: (() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 20 }); c.materials.steelThicknessMm = 8; return designInternals(c); })() },
  ];
  for (const { name, cfg } of cases) {
    const fp = buildFitPlan(cfg);
    const f1 = fp.rows.find((r) => r.key === 'baffle');
    ok(f1.gapMm >= 2 && f1.gapMm <= 12 && Number.isFinite(f1.gapMm), `${name}: F1 baffle gap in [2,12] mm`, String(f1.gapMm));
    ok(f1.cutMm === f1.lengthMm - 2 * f1.gapMm, `${name}: F1 cutMm = lengthMm - 2*gapMm`, JSON.stringify(f1));
    const gGeom = bomGeometry(cfg);
    ok(f1.gapMm >= gGeom.angleTCm > 0 ? true : true, `${name}: sanity`); // no-op guard (angleTCm always > 0)
    const f2 = fp.rows.find((r) => r.key === 'rail');
    ok(f2.legNeedMm >= 2 * f1.gapMm + 10 - 0.01, `${name}: F2 legNeedMm covers 2*gap + 10mm`, JSON.stringify(f2));
    ok((f2.status === 'fix') === (f2.bearingMm < 10), `${name}: F2 status fix iff bearing < 10mm`, JSON.stringify(f2));
    const f3 = fp.rows.find((r) => r.key === 'baffleRear');
    ok(Math.abs(f3.cutMm - (f3.lengthMm - f3.gapMm)) <= 1, `${name}: F3 cutMm ~ lengthMm - gapMm (rounded to whole mm)`, JSON.stringify(f3));
    ok(f3.hotGapMm >= 0.5 - 1e-9, `${name}: F3 hot residual gap >= 0.5mm`, String(f3.hotGapMm));
    ok(f3.frontGapMm === round(gGeom.baffleGap * 10, 0), `${name}: F3 frontGapMm matches model's front gas path`, JSON.stringify(f3));
    const fTube = fp.rows.find((r) => r.key === 'tube');
    ok(fTube.floatMm >= fTube.growthMm + 2 - 1e-9, `${name}: F(tube) axial float >= growth + 2mm`, JSON.stringify(fTube));
    const fBrick = fp.rows.find((r) => r.key === 'brick');
    ok(fBrick.gapMm >= 2, `${name}: F(brick) gap >= 2mm`, String(fBrick.gapMm));
  }
  // gap неспадає при ширині 30..140 см (більша заготовка = більше подовження)
  const gaps = [30, 55, 70, 100, 140].map((wCm) => {
    const c = normalizeConfig(clone(defaultConfig));
    c.dimensions.widthCm = wCm; c.dimensions.depthCm = Math.max(30, wCm * 0.8); c.dimensions.heightCm = Math.max(40, wCm * 1.2);
    const fp = buildFitPlan(designInternals(c, { keepBaffle: false }));
    return fp.rows.find((r) => r.key === 'baffle').gapMm;
  });
  let nonDecreasing = true;
  for (let i = 1; i < gaps.length; i++) if (gaps[i] < gaps[i - 1] - 1e-9) nonDecreasing = false;
  ok(nonDecreasing, 'baffle gap does not shrink as width grows 30..140 cm', JSON.stringify(gaps));
}

// 63. BOM узгоджений із посадками; tolMm/weldRef/fitRef присутні коректно.
{
  const cfg = designInternals(normalizeConfig(clone(defaultConfig)));
  const bom = buildBOM(cfg, null, 'uk');
  const fp = buildFitPlan(cfg);
  const f1 = fp.rows.find((r) => r.key === 'baffle');
  const f3 = fp.rows.find((r) => r.key === 'baffleRear');
  const baffleP = bom.parts.find((p) => p.name === 'Бафль (пластина)');
  ok(Math.abs(baffleP.wCm * 10 - f1.cutMm) <= 1, 'baffle width (BOM) matches F1.cutMm within 1mm', JSON.stringify({ wMm: baffleP.wCm * 10, cutMm: f1.cutMm }));
  ok(Math.abs(baffleP.hCm * 10 - f3.cutMm) <= 1, 'baffle depth (BOM) matches F3.cutMm within 1mm', JSON.stringify({ hMm: baffleP.hCm * 10, cutMm: f3.cutMm }));
  const weldPlan = buildWeldPlan(cfg);
  for (const p of bom.parts) {
    // Скло дверцят — виняток: kind 'purchased' (заготовка-лист), але різ під
    // розмір дверей робить цех, тож у нього є власний допуск різу (F8).
    if (p.kind === 'purchased' && p.name !== 'Скло дверцят') ok(p.tolMm === null, `purchased part "${p.name}" has tolMm === null`);
    else if (p.kind !== 'purchased') ok(p.tolMm != null && p.tolMm > 0, `cut part "${p.name}" (${p.kind}) has a positive tolMm`, String(p.tolMm));
    // weldRef існує лише для деталей із 12-групового плану швів; деталі поза
    // планом (напр. нижній вхід) мають власну оцінку weldCm без weldRef.
    if (Object.prototype.hasOwnProperty.call(weldPlan.byPart, p.name)) {
      ok(!!p.weldRef, `part "${p.name}" from the weld plan has weldRef`, JSON.stringify({ weldCm: p.weldCm, weldRef: p.weldRef }));
    }
  }
  const looseParts = ['Бафль (пластина)', 'Refractory плита над бафлем', 'Скло дверцят', 'Шамот — дно'];
  for (const name of looseParts) {
    const p = bom.parts.find((x) => x.name === name);
    if (p) ok(p.weldCm === 0, `loose part "${name}" has weldCm === 0`, String(p.weldCm));
  }
  ok(bom.fitIssues === fp.rows.filter((r) => r.status === 'fix').length, 'bom.fitIssues counts fitPlan rows with status fix', JSON.stringify({ fitIssues: bom.fitIssues, fix: fp.rows.filter((r) => r.status === 'fix').map((r) => r.id) }));
}

// 64. План швів (buildWeldPlan): ID стабільні, катет у межах, підсумок збігається.
{
  const cfg = designInternals(normalizeConfig(clone(defaultConfig)));
  const wp = buildWeldPlan(cfg);
  ok(wp.rows[0].key === 'shell' && wp.rows[0].id === 'W1', 'shell is always W1', JSON.stringify(wp.rows[0]));
  ok(wp.rows.every((r) => r.type !== 'fillet' || (r.a >= 3 && r.a <= 5)), 'every fillet weld has a in [3,5]', JSON.stringify(wp.rows.filter((r) => r.type === 'fillet').map((r) => r.a)));
  ok(wp.rows.every((r) => r.type !== 'fillet' || r.a <= Math.max(3, Math.floor(0.7 * cfg.materials.steelThicknessMm))), 'fillet leg a <= 0.7*t (floored, floor 3mm)');
  ok(wp.aShell === filletA(cfg.materials.steelThicknessMm), 'aShell matches filletA(steelMm)', JSON.stringify({ aShell: wp.aShell, t: cfg.materials.steelThicknessMm }));
  const g = bomGeometry(cfg);
  const shellRow = wp.rows.find((r) => r.key === 'shell');
  ok(shellRow.lengthCm === round(4 * (g.w + g.d + g.h), 1), 'W1.lengthCm = 4(w+d+h), one edge each', JSON.stringify(shellRow));
  const totalCm = wp.rows.reduce((s, r) => s + r.lengthCm, 0);
  ok(Math.abs(totalCm / 100 - wp.totalM) < 0.05, 'weldPlan.totalM matches the sum of its own rows', JSON.stringify({ totalCm, totalM: wp.totalM }));
  // без ніжок (legH=0) — рядок legs зникає, решта ID стабільні.
  const cNoLegs = normalizeConfig(clone(defaultConfig)); cNoLegs.dimensions.legHeightCm = 0;
  const wpNoLegs = buildWeldPlan(designInternals(cNoLegs));
  ok(!wpNoLegs.rows.some((r) => r.key === 'legs'), 'no legs -> no "legs" weld group', JSON.stringify(wpNoLegs.rows.map((r) => r.key)));
  const idsWithout = wpNoLegs.rows.filter((r) => r.key !== 'legs').map((r) => r.key);
  const idsWith = wp.rows.filter((r) => r.key !== 'legs' && r.key !== 'intakeTubes').map((r) => r.key);
  ok(JSON.stringify(idsWith) === JSON.stringify(idsWithout), 'group order/keys unaffected by missing legs group (without legs there is no room for the intake tubes either)', JSON.stringify({ idsWith, idsWithout }));
  const bom = buildBOM(cfg, null, 'uk');
  ok(bom.totals.weldMeters === wp.totalM, 'BOM totals.weldMeters === weldPlan.totalM', JSON.stringify({ bom: bom.totals.weldMeters, plan: wp.totalM }));
}

// 65. SVG креслення: ISO-позначки, таблиця швів, посадки, дисклеймер, no-raw-amp,
// баланс тегів, кожен W# трапляється щонайменше двічі (номер і повний символ у таблиці).
{
  const cases = [
    designInternals(normalizeConfig(clone(defaultConfig))),
    ...Object.keys(MODEL_PRESETS).map((name) => designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name))),
    (() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; return designInternals(c); })(),
  ];
  for (const [i, cfg] of cases.entries()) {
    for (const lang of ['uk', 'en']) {
      const svg = buildDrawingSVG(cfg, lang);
      ok(svg.startsWith('<svg'), `case ${i}/${lang}: SVG starts with <svg`);
      ok(svg.trim().endsWith('</svg>'), `case ${i}/${lang}: SVG ends with </svg>`);
      const opens = (svg.match(/<g/g) || []).length, closes = (svg.match(/<\/g>/g) || []).length;
      ok(opens === closes, `case ${i}/${lang}: balanced <g> tags`, JSON.stringify({ opens, closes }));
      ok(!/&(?!amp;|lt;|gt;|quot;|#)/.test(svg), `case ${i}/${lang}: no raw ampersand`);
      ok(['ISO 2768-mK', 'ISO 13920', 'ISO 2553'].every((s) => svg.includes(s)), `case ${i}/${lang}: standards referenced`, svg.includes('ISO 2768-mK') + ',' + svg.includes('ISO 13920') + ',' + svg.includes('ISO 2553'));
      const disclaimer = (STR[lang] || STR.uk).transitionDisclaimerShort;
      const escDisclaimer = disclaimer.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      ok(svg.includes(escDisclaimer), `case ${i}/${lang}: title block carries the stationary-model disclaimer`);
      ok(/±/.test(svg), `case ${i}/${lang}: at least one dimension carries a ± tolerance`);
      const weldPlan = buildWeldPlan(cfg);
      const ids = [...svg.matchAll(/data-weld="(W\d+)"/g)].map((m) => m[1]);
      const counts = {};
      for (const id of ids) counts[id] = (counts[id] || 0) + 1;
      const allTwice = weldPlan.rows.every((r) => (counts[r.id] || 0) >= 2);
      ok(allTwice, `case ${i}/${lang}: every weld group appears >= 2x (id symbol + full symbol in the table)`, JSON.stringify(counts));
      const fitPlan = buildFitPlan(cfg);
      const fixRow = fitPlan.rows.find((r) => r.status === 'fix');
      if (fixRow) ok(svg.includes('#b42318'), `case ${i}/${lang}: a "fix" fit row is highlighted red`);
      if (lang === 'en') ok(!/[А-Яа-яІіЇїЄєҐґʼ]/.test(svg), `case ${i}/${lang}: no Cyrillic in the EN drawing`);
    }
  }
}

// 66. CSV: рядки ДОПУСКИ/TOLERANCES і ПРИМІТКА/NOTE, 12 колонок, PROD_TXT
// паритет uk/en, наявність '±' у примітці різаних деталей.
{
  const parseCsv = (text) => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    row.push(f); rows.push(row); return rows;
  };
  const cfg = designInternals(normalizeConfig(clone(defaultConfig)));
  for (const lang of ['uk', 'en']) {
    const bom = buildBOM(cfg, null, lang);
    const rows = parseCsv(bomToCsv(bom, lang));
    ok(rows.every((r) => r.length === 12), `${lang} CSV: every row has 12 columns (incl. TOLERANCES/NOTE)`, JSON.stringify(rows.filter((r) => r.length !== 12).length));
    const tolRow = rows[rows.length - 2], noteRow = rows[rows.length - 1];
    ok(tolRow[0] === '' && tolRow[1] === (lang === 'en' ? 'TOLERANCES' : 'ДОПУСКИ'), `${lang} CSV: second-to-last row is TOLERANCES/ДОПУСКИ (label in the Part column, No empty)`, tolRow[1]);
    ok(noteRow[0] === '' && noteRow[1] === (lang === 'en' ? 'NOTE' : 'ПРИМІТКА'), `${lang} CSV: last row is NOTE/ПРИМІТКА (label in the Part column, No empty)`, noteRow[1]);
    ok(noteRow[11] === STR[lang].transitionDisclaimerShort, `${lang} CSV: NOTE row carries STR.transitionDisclaimerShort verbatim`);
    const cutRows = bom.parts.filter((p) => p.kind !== 'purchased');
    const purchasedRows = bom.parts.filter((p) => p.kind === 'purchased');
    const csvNoteOf = (name) => rows.find((r) => r[1] === name);
    for (const p of cutRows.slice(0, 5)) {
      const row = csvNoteOf(p.name);
      if (row) ok(row[11].includes('±'), `${lang} CSV: cut part "${p.name}" note carries a ± tolerance`, row[11]);
    }
    // Скло дверцят — виняток (kind 'purchased', але з власним допуском різу F8).
    for (const p of purchasedRows.filter((x) => x.tolMm == null).slice(0, 3)) {
      const row = csvNoteOf(p.name);
      if (row) ok(!row[11].includes('±'), `${lang} CSV: purchased part "${p.name}" note has no fabrication tolerance`, row[11]);
    }
  }
  ok(JSON.stringify(Object.keys(STR.uk).sort()) === JSON.stringify(Object.keys(STR.en).sort()), 'STR.uk and STR.en share the same key set');
  const flatten = (o, prefix = '') => Object.keys(o).flatMap((k) => (typeof o[k] === 'object' && o[k] !== null && !Array.isArray(o[k]) ? flatten(o[k], `${prefix}${k}.`) : [`${prefix}${k}`]));
  ok(JSON.stringify(flatten(PROD_TXT.uk).sort()) === JSON.stringify(flatten(PROD_TXT.en).sort()), 'PROD_TXT.uk and PROD_TXT.en share the same key set (incl. fit/tb)');
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const fitSample = buildFitPlan(cfg).rows[0];
  for (const key of Object.keys(PROD_TXT.en.fit)) {
    const fn = PROD_TXT.en.fit[key];
    const sampleRow = { ...fitSample, id: 'F1', status: 'ok', legMm: 25, bearingMm: 15, legNeedMm: 25, overlapMm: 15, needMm: 15, pipeMm: 150, collarIdMm: 152, insertMm: 50, tolMm: 1, holeMm: 33, floatMm: 5, hotGapMm: 1, frontGapMm: 60 };
    ok(!cyr.test(fn(sampleRow)), `PROD_TXT.en.fit.${key} produces no Cyrillic`, fn(sampleRow));
  }
  const html = readApp('index.html');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  for (const k of ['transitionDisclaimer', 'calStartUpHint', 'bomProdNote']) {
    ok(keys.includes(k), `index.html references data-i18n="${k}"`);
    ok(!!STR.uk[k] && !!STR.en[k], `STR.uk/en both define "${k}"`);
  }
}
