// Автопроєкт: бафль, труба, дверцята, готові моделі, підбір печі під приміщення.
// Лише цей файл: node tests/design.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, base, uiCell } from './helper.mjs';
import { PhysicsModel, pickBaffleCandidate, optimizeConfig } from '../js/physics-model.js';
import { PICK } from '../js/estimates.js';
import {
  MODEL_PRESETS, defaultConfig, deepMerge, normalizeConfig, DOOR_OVERLAP_CM, doorOpening, applyModelPreset, validateConfig, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { PURPOSES, requiredPowerKw, sizeStoveForPower, evaluateRoom } from '../js/room.js';
import { buildBOM } from '../js/bom.js';

// 10. optimizer returns a valid candidate and does not mutate the source
const beforeOptimization = JSON.stringify(base.baffle);
const optimized = optimizeConfig(base);
ok(optimized?.result?.metrics?.efficiencyPct >= 52, 'optimizer returns candidate', JSON.stringify(optimized?.result?.metrics));
ok(validateConfig(optimized.config).valid, 'optimized geometry valid', JSON.stringify(validateConfig(optimized.config).errors));
ok(JSON.stringify(base.baffle) === beforeOptimization, 'optimizer keeps source immutable');

// 13. Колізій-валідація шарів на крайніх значеннях
const overfill = normalizeConfig(clone(defaultConfig));
overfill.thermal.insulationThicknessCm = 8;
overfill.materials.firebrickThicknessCm = 8;
overfill.dimensions.widthCm = 40; overfill.dimensions.depthCm = 35;
ok(validateConfig(overfill).errors.some(e => e.code === 'LINER_OVERFILL'), 'liner overfill error', JSON.stringify(validateConfig(overfill).errors.map(e => e.code)));

const tallBaffle = normalizeConfig(clone(defaultConfig));
tallBaffle.baffle.heightCm = 120; tallBaffle.thermal.baffleRefractoryThicknessCm = 8;
ok(validateConfig(tallBaffle).errors.some(e => e.code === 'BAFFLE_REFRACTORY_HIGH' || e.code === 'BAFFLE_TOO_HIGH'), 'baffle+refractory height error', JSON.stringify(validateConfig(tallBaffle).errors.map(e => e.code)));

const wideSec = normalizeConfig(clone(defaultConfig));
wideSec.secondaryAir.channelWidthCm = 12;
ok(validateConfig(wideSec).warnings.some(w => w.code === 'SECONDARY_CHANNEL_WIDE') || validateConfig(wideSec).valid, 'secondary channel wide warning or valid', JSON.stringify(validateConfig(wideSec).warnings.map(w => w.code)));

// 14. Автопроєктування внутрішньої геометрії
const tiny = normalizeConfig(clone(defaultConfig));
tiny.dimensions = { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 };
const designed = designInternals(tiny);
ok(validateConfig(designed).valid, 'autodesign min dims valid', JSON.stringify(validateConfig(designed).errors));
ok(designed.door.widthCm <= 30 && designed.door.heightCm <= 40, 'autodesign door fits body', JSON.stringify({ w: designed.door.widthCm, h: designed.door.heightCm }));
const dm = PhysicsModel.evaluate(designed).metrics;
ok(Number.isFinite(dm.efficiencyPct) && Number.isFinite(dm.heatOutputKw), 'autodesign finite', JSON.stringify({ eff: dm.efficiencyPct, kw: dm.heatOutputKw }));
for (const name of Object.keys(MODEL_PRESETS)) {
  const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
  const dd = designInternals(c);
  ok(validateConfig(dd).valid, `autodesign ${name} valid`, JSON.stringify(validateConfig(dd).errors));
}
// толстий шамот на мінімальній печі не має робити конфіг невалідним
const fatBrick = normalizeConfig(clone(defaultConfig));
fatBrick.dimensions = { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 };
fatBrick.materials.firebrickThicknessCm = 8;
ok(validateConfig(designInternals(fatBrick)).valid, 'autodesign caps thick firebrick on small stove', JSON.stringify(validateConfig(designInternals(fatBrick)).errors));

// 15. Підбір печі під приміщення
ok(requiredPowerKw('room', 140) > 0 && requiredPowerKw('sauna', 10) > requiredPowerKw('room', 10), 'room power scaling', JSON.stringify({ room140: requiredPowerKw('room', 140), sauna10: requiredPowerKw('sauna', 10) }));
const sized = sizeStoveForPower(6, normalizeConfig(clone(defaultConfig)));
ok(sized && validateConfig(sized.config).valid, 'sizeStoveForPower valid', JSON.stringify(validateConfig(sized?.config || {}).errors));
ok(Math.abs(sized.kw - 6) < 6, 'sizeStoveForPower near target', JSON.stringify({ target: 6, got: sized.kw }));
const roomCfg = normalizeConfig(clone(defaultConfig));
roomCfg.room = { purpose: 'room', inputMode: 'volume', volumeM3: 60, areaM2: 30, ceilingM: 2.7 };
const rc = evaluateRoom(roomCfg);
ok(rc.volume === 60 && rc.targetKw > 0 && Number.isFinite(rc.actualKw), 'evaluateRoom', JSON.stringify(rc));
for (const p of Object.keys(PURPOSES)) ok(PURPOSES[p].kwPerM3 > 0 && PURPOSES[p].mode, `purpose ${p} defined`);

// 21. Major #5: перемикання режиму в сесії дає ту саму піч, що й
// завантаження/поділитися-посилання з тим самим збереженим режимом
// (зміна режиму перепроєктовує, а завантаження зберігає готову геометрію).
{
  for (const m of ['low', 'high', 'overnight']) {
    const live = designInternals(normalizeConfig(clone(defaultConfig)));
    applyModePreset(live, m); designInternals(live); // те, що робить js/ui/model.js, коли міняють режим
    const reloaded = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), clone(live))), { keepBaffle: true }); // те, що робить js/persist.js при завантаженні
    const a = PhysicsModel.evaluate(live).metrics, b = PhysicsModel.evaluate(reloaded).metrics;
    ok(a.efficiencyPct === b.efficiencyPct && a.heatOutputKw === b.heatOutputKw && live.baffle.heightCm === reloaded.baffle.heightCm,
      `mode switch matches reload for ${m}`, JSON.stringify({ live: { eff: a.efficiencyPct, kw: a.heatOutputKw, baffle: live.baffle.heightCm }, reloaded: { eff: b.efficiencyPct, kw: b.heatOutputKw, baffle: reloaded.baffle.heightCm } }));
  }
}

// 22. Major #8: автопідібраний діаметр труби ніколи не суперечить
// власному коридору валідатора (раніше — 634/1350 у свипі верифікації).
{
  let n = 0, bad = 0;
  for (let w = 50; w <= 110; w += 10) for (let d = 45; d <= 90; d += 10) for (let h = 70; h <= 140; h += 20) {
    const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h }); designInternals(c); n++;
    if (validateConfig(c).warnings.some((x) => x.code.startsWith('CHIMNEY'))) bad++;
  }
  ok(bad === 0, 'auto chimney diameter never conflicts with its own validator', JSON.stringify({ cases: n, conflicts: bad }));
}

// 26. Minor #13: підбір печі під приміщення лишається в межах ±20% на
// сценарії, що раніше промахувався на 31% (майстерня 30 м³).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  applyModePreset(c, PURPOSES.workshop.mode); designInternals(c);
  const target = requiredPowerKw('workshop', 30);
  // Детермінована «швидкість»: рахуємо виклики PhysicsModel.evaluate, а не мілісекунди
  // (годинник на завантаженій машині робив тест флакі). Час міряє `npm run bench`.
  const origEvaluate = PhysicsModel.evaluate;
  let evalCalls = 0;
  PhysicsModel.evaluate = function (...args) { evalCalls++; return origEvaluate.apply(this, args); };
  let best;
  try { best = sizeStoveForPower(target, c); } finally { PhysicsModel.evaluate = origEvaluate; }
  const ratio = best.kw / target;
  ok(ratio >= 0.8 && ratio <= 1.2, 'workshop 30m3 room-fit within +-20%', JSON.stringify({ target, got: best.kw, ratio }));
  // Зараз ~7300 викликів; межа з запасом ловить регрес «потроєний скан», не залежить від CPU.
  ok(evalCalls > 0 && evalCalls < 12000, 'room-fit click does a bounded amount of work', JSON.stringify({ evalCalls }));
}

// 28. Minor #16: дверцята повертаються до бажаного розміру після
// зменшення й повернення печі до попереднього розміру.
{
  let c = designInternals(normalizeConfig(clone(defaultConfig)));
  ok(c.door.widthCm === 42 && c.door.heightCm === 38, 'default door size', JSON.stringify({ w: c.door.widthCm, h: c.door.heightCm }));
  Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40 }); c = designInternals(c);
  ok(c.door.widthCm < 42, 'door shrinks on a tiny stove', JSON.stringify({ w: c.door.widthCm }));
  Object.assign(c.dimensions, { widthCm: 70, depthCm: 55, heightCm: 95 }); c = designInternals(c);
  ok(c.door.widthCm === 42 && c.door.heightCm === 38, 'door regrows back to its preferred size', JSON.stringify({ w: c.door.widthCm, h: c.door.heightCm }));
  // ручний вибір користувача (симуляція слайдера) не відкочується назад
  let c2 = designInternals(normalizeConfig(clone(defaultConfig)));
  c2.door.widthCm = 25; c2.door.preferredWidthCm = 25; c2 = designInternals(c2);
  Object.assign(c2.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180 }); c2 = designInternals(c2);
  ok(c2.door.widthCm === 25, 'manual door choice survives growing the stove', JSON.stringify({ w: c2.door.widthCm }));
}

// 30. Автопроєктування ідемпотентне для всіх пресетів і режимів: повторний
// виклик не змінює бафль/трубу (раніше залежало від діаметра з минулого виклику).
for (const name of Object.keys(MODEL_PRESETS)) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
  const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
  applyModePreset(c, m);
  const once = designInternals(c);
  const twice = designInternals(clone(once));
  const key = (c) => JSON.stringify([c.baffle, c.chimney.diameterCm]);
  ok(key(once) === key(twice), `autodesign idempotent ${name}/${m}`, key(once) === key(twice) ? '' : JSON.stringify({ once: key(once), twice: key(twice) }));
}

// 32. optimizeConfig завжди повертає кандидата, а designInternals ніколи не
// лишає бафль поза корпусом. Раніше корпус нижче 36 см давав порожній список
// висот → null → мовчки зберігався бафль попередньої печі (58 см у 40-см печі).
{
  for (const h of [30, 34, 35, 36, 40, 95]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.dimensions.heightCm = h; // повз normalizeConfig: саме такий конфіг ловив null
    const best = optimizeConfig(c);
    ok(best && Number.isFinite(best.result.metrics.efficiencyPct), `optimizeConfig returns a candidate for h=${h}`, JSON.stringify(best?.config?.baffle));
  }
  const nanCfg = normalizeConfig(clone(defaultConfig));
  nanCfg.dimensions.heightCm = NaN;
  ok(optimizeConfig(nanCfg), 'optimizeConfig survives a non-numeric body height');
  for (const dims of [[30, 30, 40], [40, 40, 50]]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.baffle.heightCm = 58; // бафль від попередньої, великої печі
    Object.assign(c.dimensions, { widthCm: dims[0], depthCm: dims[1], heightCm: dims[2] });
    designInternals(c);
    const v = validateConfig(c);
    ok(v.valid, `small stove ${dims.join('x')} designs into a valid geometry`, JSON.stringify(v.errors.map((e) => e.code)));
    ok(c.baffle.heightCm < c.dimensions.heightCm, `small stove ${dims.join('x')} baffle stays inside the body`, JSON.stringify({ baffle: c.baffle.heightCm, h: c.dimensions.heightCm }));
    const fb = PhysicsModel.evaluate(c).metrics.fireboxLiters;
    ok(fb > 0 && fb < dims[0] * dims[1] * dims[2] / 1000, `small stove ${dims.join('x')} firebox volume is physical`, JSON.stringify({ fb }));
  }
}

// 33. Дверцята перекривають отвір, а не провалюються в нього: інакше
// ущільнювальному шнуру по периметру отвору нема до чого притискатись.
// Раніше отвір був на 4 мм БІЛЬШИЙ за стулку з кожного боку.
{
  for (const dims of [[70, 55, 95], [30, 30, 40], [140, 120, 180]]) {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: dims[0], depthCm: dims[1], heightCm: dims[2] });
    designInternals(c);
    const steelCm = c.materials.steelThicknessMm / 10;
    const o = doorOpening(c, steelCm);
    ok(Math.abs((o.doorW - o.openingW) / 2 - DOOR_OVERLAP_CM) < 1e-9 && Math.abs((o.doorH - o.openingH) / 2 - DOOR_OVERLAP_CM) < 1e-9,
      `door overlaps the opening by ${DOOR_OVERLAP_CM} cm per side on ${dims.join('x')}`, JSON.stringify(o));
    ok(o.openingW > 0 && o.openingH > 0 && o.openingW <= dims[0] - steelCm * 2 && o.openingTop <= dims[2], `opening fits the front face on ${dims.join('x')}`, JSON.stringify(o));
    // BOM будує передню стінку з тих самих чисел: смуги + отвір = ширина печі.
    const bom = buildBOM(c);
    const below = bom.parts.find((p) => p.name === 'Передня панель — під дверима');
    const side = bom.parts.find((p) => p.name === 'Передня панель — бічна (Л/П)');
    ok(Math.abs(below.wCm - o.openingW) < 0.05, `BOM front panel matches the opening on ${dims.join('x')}`, JSON.stringify({ bom: below.wCm, opening: o.openingW }));
    // Передня стінка стоїть між боковими: разом із двома товщинами листа це ширина печі.
    ok(Math.abs(side.wCm * 2 + o.openingW + 2 * steelCm - dims[0]) < 0.11, `BOM front strips + opening equal the inner width on ${dims.join('x')}`, JSON.stringify({ side: side.wCm, opening: o.openingW, w: dims[0] }));
  }
}

// 34. Та сама піч у сесії й після F5. Слайдери повітря/вологості/димоходу
// не перепроєктовують внутрішню геометрію, тож і завантаження збереженого
// конфігу не має її перепроєктовувати (keepBaffle). Раніше 212 з 1152
// перевірених значень давали після перезавантаження інший бафль, інший
// діаметр труби й інші кВт/ККД, хоча користувач нічого не міняв.
{
  const FIELDS = [];
  for (const v of [0, 15, 28, 52, 82, 100]) FIELDS.push(['primaryAir.openPct', v]);
  for (const v of [0, 24, 55, 78, 100]) FIELDS.push(['operation.secondaryAirPct', v]);
  for (const v of [8, 15, 22, 28, 35]) FIELDS.push(['testBurn.woodMoisturePct', v]);
  for (const v of [2, 5, 9, 12]) FIELDS.push(['chimney.totalHeightM', v]);
  for (const v of [0, 1, 3, 4]) FIELDS.push(['chimney.bends', v]);
  const setPath = (o, p, v) => { const k = p.split('.'); const last = k.pop(); k.reduce((a, x) => a[x], o)[last] = v; };
  let diverged = 0; const sample = [];
  for (const preset of Object.keys(MODEL_PRESETS)) for (const mode of ['low', 'medium', 'high']) {
    const seed = applyModelPreset(normalizeConfig(clone(defaultConfig)), preset);
    applyModePreset(seed, mode); designInternals(seed);
    for (const [path, v] of FIELDS) {
      const live = clone(seed);
      setPath(live, path, v); normalizeConfig(live); // рух повзунка (js/ui/panel.js)
      const reloaded = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), clone(live))), { keepBaffle: true });
      const a = PhysicsModel.evaluate(live).metrics, b = PhysicsModel.evaluate(reloaded).metrics;
      if (a.heatOutputKw !== b.heatOutputKw || a.efficiencyPct !== b.efficiencyPct
        || live.baffle.heightCm !== reloaded.baffle.heightCm || live.chimney.diameterCm !== reloaded.chimney.diameterCm) {
        diverged++; if (sample.length < 3) sample.push({ preset, mode, path, v, live: [a.heatOutputKw, live.baffle.heightCm], reloaded: [b.heatOutputKw, reloaded.baffle.heightCm] });
      }
    }
  }
  ok(diverged === 0, 'session and reload agree on every physics-relevant field', JSON.stringify({ diverged, sample }));
  // А бафль, що не влазить у корпус (пошкоджене посилання), все одно перераховується.
  const stale = normalizeConfig(clone(defaultConfig));
  Object.assign(stale.dimensions, { widthCm: 40, depthCm: 40, heightCm: 45 });
  stale.baffle.heightCm = 58;
  designInternals(stale, { keepBaffle: true });
  ok(validateConfig(stale).valid && stale.baffle.heightCm < 45, 'keepBaffle still repairs a baffle taller than the body', JSON.stringify({ baffle: stale.baffle.heightCm, errors: validateConfig(stale).errors.map((e) => e.code) }));
}

// 66. Серія WS-1…WS-10 (STAGE 3): кожна модель тримає заявлену потужність
// (nominalKw) на medium у межах ±5%, крок до наступної моделі — +25…45%
// (рішення власника: 30-40%, ціль серії ≈1.35×, тест дає технічний запас), і кожен
// пресет × кожен режим дає валідну геометрію без 'danger'-попереджень (крім
// CREOSOTE_RISK, див. нижче). Геометрію й 'danger' перевіряємо на САМОМУ patch
// (без designInternals), бо саме так пресет має працювати одразу після
// applyModelPreset — designInternals лише ПІДТВЕРДЖУЄ бафль/димохід, зашиті у
// patch, а не рятує невалідний пресет.
// Потужність — на двох шляхах: голий patch (±5 %) і те, що показує UI після
// «Застосувати» (patch + режим + designInternals, ±2 %): підпис пресета
// називає саме другу цифру, а вона відрізняється від першої на −1.5…+0.8 %.
{
  const WS_NAMES = Object.keys(MODEL_PRESETS).filter((n) => /^ws\d+$/.test(n)).sort((a, b) => +a.slice(2) - +b.slice(2));
  ok(WS_NAMES.length === 10, 'MODEL_PRESETS has exactly the WS-1..WS-10 series', JSON.stringify(WS_NAMES));

  const nominal = [];
  let dangerBad = 0, invalidBad = 0, dangerCases = 0;
  // CREOSOTE_RISK за режимом: масив по пресетах WS-1…WS-10 (від малої до великої).
  const creosoteBy = { 'start-up': [], low: [], medium: [], high: [], overnight: [] };
  for (const name of WS_NAMES) {
    const preset = MODEL_PRESETS[name];
    ok(Number.isFinite(preset.nominalKw) && preset.nominalKw > 0, `${name}: has a nominalKw`, JSON.stringify(preset.nominalKw));
    for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
      const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
      applyModePreset(c, mode);
      const rr = PhysicsModel.evaluate(c);
      dangerCases++;
      // CREOSOTE_RISK — це про холодний ВИХІД труби, а не про геометрію пресета:
      // газ на 5 м одностінної труби остигає нижче 150 °C (тяга й вихід рахуються
      // від одного профілю T(z), охолодження зростає з Ø і падає з витратою газу, REPORT §7), і це
      // чесне попередження. Решта 'danger' (перегрів, сталь) має бути відсутня.
      creosoteBy[mode].push(rr.warnings.some((w) => w.code === 'CREOSOTE_RISK'));
      if (rr.warnings.some((w) => w.level === 'danger' && w.code !== 'CREOSOTE_RISK')) dangerBad++;
      if (!validateConfig(c).valid) invalidBad++;
      // UI після «Застосувати» = patch + режим + designInternals (без keepBaffle):
      // саме цю потужність називає підпис пресета.
      if (mode === 'medium') { const ui = uiCell(name, 'medium').e.metrics; nominal.push({ name, kw: rr.metrics.heatOutputKw, uiKw: ui.heatOutputKw, uiL: ui.fireboxLiters, target: preset.nominalKw }); }
    }
  }
  ok(dangerBad === 0, 'every WS preset x mode is free of danger warnings except CREOSOTE_RISK (patch alone, no designInternals)', JSON.stringify({ cases: dangerCases, dangerBad }));
  // Креозот на 5 м: НІКОЛИ в start-up/high; у medium — лише на найменших печах (мала витрата
  // газу → швидко остигає; питання власнику в REPORT §7); у low/overnight — на малих і середніх. Чим більша піч, тим гарячіший
  // вихід, тож множина клітинок з креозотом — префікс серії.
  const crShape = Object.fromEntries(Object.entries(creosoteBy).map(([m, f]) => [m, f.map((x) => (x ? 'C' : '.')).join('')]));
  ok(!creosoteBy['start-up'].some(Boolean) && !creosoteBy.high.some(Boolean), 'CREOSOTE_RISK on a 5 m chimney never fires in start-up/high on any WS preset', JSON.stringify(crShape));
  ok(Object.values(creosoteBy).every((f) => f.every((x, i) => i === 0 || !x || f[i - 1])), 'CREOSOTE_RISK follows stove size: a smaller WS model in the same mode is never safer than a larger one', JSON.stringify(crShape));
  ok(creosoteBy.medium.slice(4).every((x) => !x), 'medium: CREOSOTE_RISK never fires from WS-5 up (only the smallest stoves cool the bare 5 m flue that much, REPORT §7)', JSON.stringify(crShape));
  ok(creosoteBy.low.slice(0, 6).every(Boolean) && creosoteBy.overnight.slice(0, 6).every(Boolean), 'low/overnight fire CREOSOTE_RISK on WS-1…WS-6 on a bare 5 m flue', JSON.stringify(crShape));
  ok(invalidBad === 0, 'every WS preset x mode is valid geometry (patch alone, no designInternals)', JSON.stringify({ cases: dangerCases, invalidBad }));

  for (const { name, kw, uiKw, target } of nominal) {
    const dev = Math.abs(kw / uiKw - 1) * 100;
    ok(dev <= 5, `${name}: medium kW of the bare patch (${kw}) stays within ±5% of what Apply gives (${uiKw})`, JSON.stringify({ kw, uiKw, devPct: +dev.toFixed(1) }));
    const uiDev = Math.abs(uiKw / target - 1) * 100;
    ok(uiDev <= 2, `${name}: medium kW after Apply (${uiKw}) matches the labelled nominalKw (${target}) within ±2%`, JSON.stringify({ uiKw, target, devPct: +uiDev.toFixed(1) }));
  }
  const ratios = [];
  for (let i = 1; i < nominal.length; i++) ratios.push(nominal[i].uiKw / nominal[i - 1].uiKw);
  // Потужність ∝ об'єму топки (без geometryFactor), тож габарити WS-1…WS-9 підібрані
  // під ладдер ≈1.35× від WS-6 (= defaultConfig, 5.52 кВт): кроки 1.25–1.45 з технічним
  // запасом, а середній крок (геометричне середнє) ≈1.35.
  ok(ratios.every((r) => r >= 1.25 && r <= 1.45), 'consecutive WS steps stay within a 1.25x-1.45x power ratio', JSON.stringify(ratios.map((r) => +r.toFixed(3))));
  const meanStep = Math.pow(nominal[nominal.length - 1].uiKw / nominal[0].uiKw, 1 / (nominal.length - 1));
  ok(meanStep >= 1.30 && meanStep <= 1.40, 'the geometric-mean step of the series is the ≈1.35x target (owner: +30…40 % per model)', JSON.stringify({ meanStep: +meanStep.toFixed(3) }));
  // Серія — це ЗРОСТАННЯ: габарити, об'єм топки й потужність не спадають від моделі до моделі
  // (інакше пресет «більша піч» опинився б меншим за попередній).
  const dimsOf = (name) => { const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name); return { w: c.dimensions.widthCm, d: c.dimensions.depthCm, h: c.dimensions.heightCm, L: PhysicsModel.evaluate(c).metrics.fireboxLiters }; };
  const grid = WS_NAMES.map(dimsOf);
  const shrinks = [];
  for (let i = 1; i < grid.length; i++) for (const key of ['w', 'd', 'h', 'L']) if (grid[i][key] < grid[i - 1][key]) shrinks.push(`${WS_NAMES[i]}:${key}`);
  ok(shrinks.length === 0, 'width, depth, height and firebox volume never shrink along WS-1…WS-10', JSON.stringify(shrinks));
  // Потужність medium на літр топки однакова по всій серії (ККД від розміру майже не
  // залежить), тому серія й виходить геометричною саме за об'ємом топки.
  const kwPerL = nominal.map((n) => n.uiKw / n.uiL);
  ok(Math.max(...kwPerL) / Math.min(...kwPerL) < 1.04, 'medium kW per litre of firebox is the same across the series (±2 %): the steps come from the volume, not from a size clamp', JSON.stringify(kwPerL.map((v) => +v.toFixed(4))));

  // Свіп 5 режимів × верх/зад × вгору/в стіну на кожній моделі (бафль збережено — швидко):
  // валідна геометрія й жодного 'danger', окрім CREOSOTE_RISK, який є чесним наслідком
  // охолодження труби (REPORT §7). Що задній комір влазить у кожну модель після
  // «Застосувати», перевіряє блок 41.
  const sweepDanger = [], sweepInvalid = [];
  let sweepCells = 0;
  for (const name of WS_NAMES) {
    for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
      const seed = designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode), { keepBaffle: true });
      for (const outlet of ['top', 'rear']) for (const route of ['up', 'wall']) {
        const c = clone(seed); c.chimney.outlet = outlet; c.chimney.route = route;
        sweepCells++;
        if (!validateConfig(c).valid) sweepInvalid.push(`${name}/${mode}/${outlet}/${route}`);
        if (PhysicsModel.evaluate(c).warnings.some((w) => w.level === 'danger' && w.code !== 'CREOSOTE_RISK')) sweepDanger.push(`${name}/${mode}/${outlet}/${route}`);
      }
    }
  }
  ok(sweepInvalid.length === 0 && sweepDanger.length === 0, 'WS × 5 modes × top/rear × up/wall (200 cells): valid geometry and no danger warning except CREOSOTE_RISK', JSON.stringify({ sweepCells, sweepInvalid: sweepInvalid.slice(0, 5), sweepDanger: sweepDanger.slice(0, 5) }));

  // ws6 (= defaultConfig, колишній 'standard') зберігає ті самі габарити.
  const ws6 = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws6');
  const def = normalizeConfig(clone(defaultConfig));
  ok(ws6.dimensions.widthCm === def.dimensions.widthCm && ws6.dimensions.depthCm === def.dimensions.depthCm
    && ws6.dimensions.heightCm === def.dimensions.heightCm && ws6.door.widthCm === def.door.widthCm
    && ws6.door.heightCm === def.door.heightCm, 'ws6 matches defaultConfig dimensions/door (the old "standard")',
    JSON.stringify({ ws6: ws6.dimensions, def: def.dimensions }));
}

// 61. Крок 1: «Перепроєктувати» (= designInternals без keepBaffle) повертає
// застарілу збережену піч до свіжого розрахунку; MIX_LEAN досяжний; час
// горіння більше не упирається в штучні 2…14 год.
{
  const fresh = designInternals(normalizeConfig(clone(defaultConfig)));
  const stale = clone(fresh);
  stale.baffle.heightCm = 30; stale.baffle.angleDeg = 10; stale.chimney.diameterCm = 12;
  const kept = designInternals(clone(stale), { keepBaffle: true });
  ok(kept.baffle.heightCm === 30, 'keepBaffle leaves a saved (stale) baffle alone', JSON.stringify(kept.baffle));
  const redone = designInternals(clone(stale));
  ok(redone.baffle.heightCm === fresh.baffle.heightCm && redone.chimney.diameterCm === fresh.chimney.diameterCm, 'redesign restores the fresh-design baffle and chimney diameter', JSON.stringify({ redone: [redone.baffle.heightCm, redone.chimney.diameterCm], fresh: [fresh.baffle.heightCm, fresh.chimney.diameterCm] }));
  const open = designInternals(normalizeConfig(clone(defaultConfig)));
  // «Навстіж» = усі входи на максимум, включно з щілиною air-wash (3 см): вона
  // ≈78 % відкритої площі, тож без неї λ лишається в межах цільової зони.
  open.primaryAir.openPct = 100; open.operation.secondaryAirPct = 100; open.airWash.intakePct = 100; open.airWash.gapCm = 3;
  ok(PhysicsModel.evaluate(open).warnings.some((wn) => wn.code === 'MIX_LEAN'), 'MIX_LEAN is reachable with every air inlet wide open', JSON.stringify({ phi: PhysicsModel.evaluate(open).metrics.equivalenceRatio }));
  ok(!PhysicsModel.evaluate(fresh).warnings.some((wn) => wn.code === 'MIX_LEAN'), 'MIX_LEAN does not fire on the default stove');
  const big = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws10');
  applyModePreset(big, 'high');
  const bh = PhysicsModel.evaluate(designInternals(big)).metrics.burnTimeHours;
  ok(Number.isFinite(bh) && bh >= 0 && bh < 200, 'burn time stays finite without the old 2..14 h clamp', JSON.stringify({ bh }));
}

// 74. Вибір бафля: детермінований тайбрейк (крок E). Оцінка кандидата майже не залежить від
// висоти бафля (стеля ККД 92 + округлення 0.1), тож нічиї реальні. Правило: усі в межах
// PICK.tie від найкращого — рівні; серед рівних максимум secondaryCoverage, далі
// найнижчий бафль, далі порядок перебору. CREOSOTE_RISK/DRAFT_WEAK не штрафуються (вони про
// димохід, а не про геометрію). Тести: правило на синтетичному пулі + поведінка оптимізатора.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const mkBare = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const cand = (score, coverage, heightCm, tag = '') => ({ score, coverage, config: { baffle: { heightCm } }, result: { tag } });
  const permutations = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));

  // (а) Правило. Смуга: 90 − PICK.tie. У смузі — висоти 40, 34, 28, 46 (на 0, 0.4, 0.8 і 0
  // ширини від найкращого); кандидат h=22 з найвищим покриттям (на 1.2 ширини нижче) у смугу не потрапляє.
  // Серед чотирьох найбільше покриття 1.3 мають 34, 28, 46, з них найнижчий бафль — 28. Результат не
  // залежить від порядку в пулі (усі 120 перестановок). Зсуви виражено через саму смугу, а не числами.
  ok(PICK.tie > 0 && PICK.tie < 1, 'the indifference band is positive and smaller than one score point', String(PICK.tie));
  const SI = PICK.tie;
  const pool = [cand(90, 1.2, 40), cand(90 - 0.4 * SI, 1.3, 34), cand(90 - 0.8 * SI, 1.3, 28), cand(90 - 1.2 * SI, 1.5, 22), cand(90, 1.3, 46)];
  const winners = new Set(permutations(pool).map((p) => pickBaffleCandidate(p).config.baffle.heightCm));
  ok(winners.size === 1 && winners.has(28), 'tie rule: within the band take the best secondary coverage, then the lowest baffle; a candidate outside the band loses; any pool order gives the same winner', JSON.stringify([...winners]));
  ok(pickBaffleCandidate([cand(90, 1.3, 46), cand(90, 1.3, 34), cand(90, 1.3, 40)]).config.baffle.heightCm === 34, 'exact tie with equal coverage: the lowest baffle wins');
  ok(pickBaffleCandidate([cand(90, 1.3, 34, 'first'), cand(90, 1.3, 34, 'second')]).result.tag === 'first', 'a complete tie falls back to the enumeration order (the first candidate)');
  ok(pickBaffleCandidate([cand(88, 1.5, 22), cand(90, 1.0, 50)]).config.baffle.heightCm === 50, 'a clearly better score wins even against a higher coverage (the band is narrow)');
  ok(pickBaffleCandidate([]) === null, 'an empty pool gives null');

  // (б) Детермінізм оптимізатора: ту саму піч designInternals дає той самий бафль незалежно від
  // того, який бафль був у конфігу до цього (стара/чужа геометрія, інший режим перед цим).
  const stoves = [['ws1', 'overnight'], ['ws4', 'low'], ['ws6', 'medium'], ['ws9', 'high']];
  const sig = (c) => JSON.stringify([c.baffle.heightCm, c.baffle.angleDeg, c.baffle.frontGapCm, c.chimney.diameterCm]);
  const dependent = [];
  for (const [name, mode] of stoves) {
    const fresh = sig(designInternals(mkBare(name, mode)));
    for (const [h, a] of [[30, 10], [80, -2], [52, 6]]) {
      const seeded = mkBare(name, mode); Object.assign(seeded.baffle, { heightCm: h, angleDeg: a });
      if (sig(designInternals(seeded)) !== fresh) dependent.push(`${name}/${mode} from baffle ${h}/${a}`);
    }
    if (sig(designInternals(mkBare(name, mode))) !== fresh) dependent.push(`${name}/${mode} repeat`);
  }
  ok(dependent.length === 0, 'the same stove always gets the same baffle and flue diameter, whatever baffle the config held before', JSON.stringify(dependent));

  // (в) Бафль більше не «кодує» режим: на шляху UI (усі 10 моделей) висота бафля в усіх режимах
  // однієї печі в межах одного кроку сітки (6 см) від medium, а потужність без впливу тяги в
  // overnight — 25–40 % від medium (раніше low/overnight отримували бафль на 10–20 см вищий, топку
  // на 40–50 % більшу, і overnight/medium на UI був 0.43–0.49 замість ≈0.31 на однаковій топці;
  // з вужчою смугою 0.25 і показником охолодження 1 WS-3/WS-6/WS-7 overnight знову піднімали бафль на 6–12 см).
  const spread = [], ratio = [], ratioOff = [];
  for (const name of Object.keys(MODEL_PRESETS)) {
    const ui = Object.fromEntries(MODES.map((m) => [m, uiCell(name, m)]));
    const heights = MODES.map((m) => ui[m].cfg.baffle.heightCm);
    if (Math.max(...heights) - ui.medium.cfg.baffle.heightCm > 6 || ui.medium.cfg.baffle.heightCm - Math.min(...heights) > 6) spread.push(`${name}:${heights}`);
    const free = (e) => e.metrics.heatOutputKw / e.breakdown.draftFactor;
    const q = free(ui.overnight.e) / free(ui.medium.e);
    ratio.push(+q.toFixed(2));
    if (q < 0.25 || q > 0.40) ratioOff.push(`${name}:${q.toFixed(2)}`);
  }
  ok(spread.length === 0, 'after Apply every mode of EVERY WS model keeps its baffle within one grid step (6 cm) of medium', JSON.stringify(spread));
  ok(ratioOff.length === 0, 'after Apply overnight/medium (draft-free power) stays 0.25–0.40 on all ten models — the baffle no longer re-encodes the mode', JSON.stringify({ ratio, ratioOff }));

  // (в2) Неперервність: крок висоти корпусу на 1 см не має змінювати потужність low/overnight стрибком.
  // Раніше штраф 6 балів за SECONDARY_COLD перемикав бафль 30 → 43 см (ws2/low, висота 55 → 56 см:
  // 0.76 → 1.54 кВт, ×2.03), а після зміни охолодження труби кроків > 15 % було ще більше.
  const jumps = [];
  let steps = 0, maxJump = 1;
  for (const [name, mode] of [['ws2', 'low'], ['ws2', 'overnight'], ['ws4', 'low'], ['ws6', 'overnight']]) {
    const seed = mkBare(name, mode);
    let prev = null;
    for (let dh = -8; dh <= 8; dh++) {
      const c = clone(seed); c.dimensions.heightCm = seed.dimensions.heightCm + dh;
      const kw = evalOf(designInternals(c)).metrics.heatOutputKw;
      if (prev) { steps++; const q = Math.max(kw / prev, prev / kw); maxJump = Math.max(maxJump, q); if (q > 1.15) jumps.push(`${name}/${mode}@h${c.dimensions.heightCm}:${prev}->${kw}`); }
      prev = kw;
    }
  }
  ok(jumps.length === 0, 'power of low/overnight is continuous in the body height: no 1 cm step moves it by more than 15 % (no baffle cliffs)', JSON.stringify({ steps, maxJump: +maxJump.toFixed(2), jumps: jumps.slice(0, 4) }));

  // (г) Попередження про димохід не керують геометрією: бафль (а отже й топка) не залежить від
  // висоти димоходу, хоча на 2 м спрацьовує DRAFT_WEAK, а на 5–12 м у малої печі — CREOSOTE_RISK.
  // Раніше оптимізатор «рятував» піч від креозоту більшою топкою (ws4 medium +33 % кВт).
  const flueDriven = [];
  for (const [name, mode] of [['ws1', 'low'], ['ws3', 'medium'], ['ws4', 'medium'], ['ws6', 'overnight']]) {
    const hs = [2, 5, 12].map((H) => { const c = mkBare(name, mode); c.chimney.totalHeightM = H; return designInternals(c).baffle.heightCm; });
    if (new Set(hs).size !== 1) flueDriven.push(`${name}/${mode}:${hs}`);
  }
  ok(flueDriven.length === 0, 'the baffle (firebox size) does not depend on chimney height: flue warnings no longer drive the geometry', JSON.stringify(flueDriven));
}
