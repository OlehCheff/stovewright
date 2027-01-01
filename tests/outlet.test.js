// Вихід труби: зверху чи ззаду, димохід над піччю чи в стіні.
// Лише цей файл: node tests/outlet.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone } from './helper.mjs';
import { PhysicsModel, compareOutlets } from '../js/physics-model.js';
import {
  MODEL_PRESETS, defaultConfig, deepMerge, normalizeConfig, rearOutletLayout, flueAxisZ, applyModelPreset, validateConfig, encodeConfig, decodeConfig,
  applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { buildBOM, bomToCsv, buildDXF, buildDrawingSVG } from '../js/bom.js';
import { STR, WARN_TXT, VALIDATION_TXT, OUTLET_TXT } from '../js/i18n.js';

// ---------------------------------------------------------------------
// 36–45. Вихід труби: верхній / задній × маршрут «над піччю» / «у стінний
// димохід». Ключові інваріанти — сумісність назад (top/up рахується точно
// як до появи полів), «нічия» за ККД печі, і головне: задній вихід НІКОЛИ
// не лишає невалідного бафля, навіть коли комір фізично не влазить.
// ---------------------------------------------------------------------

// 36. Сумісність назад: конфіг БЕЗ нових полів і конфіг з явними 'top'/'up'
// дають побітово ті самі метрики. Охорона roomPipeM > 0 у physics-model.js
// існує саме для цього — інакше exp(0) зсунув би округлені числа й журнали.
{
  let diff = 0, n = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    // Проєктуємо ОДИН раз на пресет×режим, далі лише крутимо слайдери труби:
    // це той самий сценарій, що й у сесії (висота/вигини бафль не рухають).
    const seed = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(seed, mode); designInternals(seed);
    for (const H of [2, 5, 12]) for (const b of [0, 2, 4]) {
      const c = clone(seed); c.chimney.totalHeightM = H; c.chimney.bends = b;
      const legacy = clone(c);
      delete legacy.chimney.outlet; delete legacy.chimney.route; delete legacy.chimney.connectorLengthCm;
      const a = PhysicsModel.evaluate(c).metrics, l = PhysicsModel.evaluate(legacy).metrics;
      n++;
      if (a.efficiencyPct !== l.efficiencyPct || a.draftPa !== l.draftPa || a.exitFlueTempC !== l.exitFlueTempC || a.heatOutputKw !== l.heatOutputKw) diff++;
      if (a.roomPipeGainPct !== 0 || a.routeBends !== b) diff++;
    }
  }
  ok(diff === 0, 'top/up is bit-for-bit what it was before the outlet fields existed', JSON.stringify({ cases: n, diff }));
}

// 37. ККД ПЕЧІ від місця виходу не залежить — його задає внутрішній шлях
// газів (бафль, полиця, перепускна стінка), а не напрямок коміра. Задній
// платить тягою і температурою на виході, а не ККД.
{
  let bad = 0, n = 0, worst = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const seed = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(seed, mode); designInternals(seed);
    for (const H of [2, 3, 5, 8, 12]) {
    const top = clone(seed); top.chimney.totalHeightM = H;
    const rear = clone(top); rear.chimney.outlet = 'rear';
    const a = PhysicsModel.evaluate(top).metrics, b = PhysicsModel.evaluate(rear).metrics;
    n++; worst = Math.max(worst, Math.abs(b.efficiencyPct - a.efficiencyPct));
    if (Math.abs(b.efficiencyPct - a.efficiencyPct) >= 0.5) bad++;
    // Задній ніколи не дає БІЛЬШЕ тяги за верхній (тут «не більше», а не «менше»:
    // на дуже слабкій тязі обидва можуть впертись у нижню межу 1 Па).
    if (b.draftPa > a.draftPa || b.exitFlueTempC > a.exitFlueTempC) bad++;
    }
  }
  ok(bad === 0, 'rear outlet is an efficiency tie, and never beats top on draft/exit T with route=up', JSON.stringify({ cases: n, bad, worstDeltaEff: +worst.toFixed(2) }));
}

// 38. Монотонність патрубка (задній / «над піччю»): довший патрубок віддає
// більше тепла в кімнату, але сильніше охолоджує газ і гасить тягу.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.chimney.outlet = 'rear';
  const at = (L) => { const x = clone(c); x.chimney.connectorLengthCm = L; return PhysicsModel.evaluate(x).metrics; };
  const seq = [20, 60, 120].map(at);
  ok(seq.every((m, i) => i === 0 || m.roomPipeGainPct > seq[i - 1].roomPipeGainPct), 'longer connector gives strictly more pipe heat to the room', JSON.stringify(seq.map((m) => m.roomPipeGainPct)));
  ok(seq.every((m, i) => i === 0 || m.exitFlueTempC < seq[i - 1].exitFlueTempC), 'longer connector strictly cools the exit gas', JSON.stringify(seq.map((m) => m.exitFlueTempC)));
  ok(seq.every((m, i) => i === 0 || m.draftPa <= seq[i - 1].draftPa), 'longer connector never increases draft', JSON.stringify(seq.map((m) => m.draftPa)));
  // Патрубок не забирає тепло в ККД ПЕЧІ (це roomPipeGainPct), але трохи міняє
  // тягу → час перебування газу → T зони: це другий порядок, який раніше
  // ховало округлення до 0.1 (76.3 у всіх трьох), а не втрата тепла патрубка.
  ok(seq.every((m) => Math.abs(m.efficiencyPct - seq[0].efficiencyPct) <= 0.2), 'connector length does not change STOVE efficiency (≤ 0.2 п.п., лише через тягу)', JSON.stringify(seq.map((m) => m.efficiencyPct)));
  const longRun = clone(c); longRun.chimney.connectorLengthCm = 150;
  ok(PhysicsModel.evaluate(longRun).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'connector over 40 cm raises CONNECTOR_LONG');
  ok(!validateConfig(longRun).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'CONNECTOR_LONG is shown once (physics), not duplicated by validateConfig');
  ok(!PhysicsModel.evaluate(c).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'default 30 cm connector is within the practical recommendation (no CONNECTOR_LONG)', JSON.stringify({ L: c.chimney.connectorLengthCm }));
  // Верхній вихід прямо вгору взагалі не має горизонталі — попередження не буде.
  const topLong = clone(longRun); topLong.chimney.outlet = 'top'; topLong.chimney.route = 'up';
  ok(!PhysicsModel.evaluate(topLong).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'top/up ignores connector length entirely');
}

// 39. Маршрут дзеркальний: у стінному димоході зайві повороти й зайва труба
// в кімнаті дістаються ВЕРХНЬОМУ виходу. Тягу порівнюємо через ≤/≥: на дуже
// слабкій тязі обидва можуть впертись у нижню межу draftPa (1 Па).
{
  let bad = 0, n = 0, strict = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['low', 'medium', 'high']) {
    const base2 = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(base2, mode); designInternals(base2);
    for (const H of [2, 3, 5, 8, 12]) {
      const seed = clone(base2); seed.chimney.totalHeightM = H;
      const mk = (outlet, route) => { const x = clone(seed); x.chimney.outlet = outlet; x.chimney.route = route; return PhysicsModel.evaluate(x).metrics; };
      const tW = mk('top', 'wall'), rW = mk('rear', 'wall');
      const tU = mk('top', 'up'), rU = mk('rear', 'up');
      n++;
      // Той, кому дісталась зайва труба, виходить холодніше — хіба що обидва вже впали до
      // температури довкілля (20 °C: газ не може вийти холоднішим за кімнату).
      const colder = (a, b) => a < b || (a === 20 && b === 20);
      if (tW.draftPa > rW.draftPa || !colder(tW.exitFlueTempC, rW.exitFlueTempC) || tW.roomPipeGainPct <= rW.roomPipeGainPct) bad++;
      if (rU.draftPa > tU.draftPa || !colder(rU.exitFlueTempC, tU.exitFlueTempC) || rU.roomPipeGainPct <= tU.roomPipeGainPct) bad++;
      if (tW.draftPa < rW.draftPa && rU.draftPa < tU.draftPa) strict++;
    }
  }
  ok(bad === 0, 'wall route mirrors up route: whoever needs more turns loses draft and exit T, gains pipe heat', JSON.stringify({ cases: n, bad, strictOnDraft: strict }));
}

// 40. compareOutlets: за замовчуванням постачається саме переможець, а
// причина — маршрут, не вигаданий «виграш за ККД» (його не буває).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const up = compareOutlets(c);
  ok(up.winner === defaultConfig.chimney.outlet, 'shipped default outlet equals compareOutlets winner on the default stove', JSON.stringify({ shipped: defaultConfig.chimney.outlet, winner: up.winner, code: up.code }));
  ok(up.code === 'ROUTE_UP' && up.values.dEff === 0, 'route=up verdict is decided by the route, with a zero efficiency delta', JSON.stringify(up.values));
  const wall = clone(c); wall.chimney.route = 'wall';
  const w2 = compareOutlets(wall);
  ok(w2.winner === 'rear' && w2.code === 'ROUTE_WALL', 'wall chimney behind the stove flips the winner to rear', JSON.stringify(w2.values));
  ok(w2.values.draftRear > w2.values.draftTop && w2.values.dExitC > 0, 'rear really wins on draft and exit T with a wall chimney', JSON.stringify(w2.values));
  const tiny = normalizeConfig(clone(defaultConfig));
  Object.assign(tiny.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40 });
  tiny.chimney.outlet = 'rear'; designInternals(tiny);
  const t3 = compareOutlets(tiny);
  ok(t3.winner === 'top' && t3.code === 'REAR_NO_ROOM', '30x30x40 has no room for a rear collar', JSON.stringify({ winner: t3.winner, code: t3.code, fits: t3.fits }));
  // Переможець детермінований і не залежить від розміру печі — тільки від
  // маршруту (і від того, чи влазить комір).
  let mismatch = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['low', 'medium', 'high']) for (const route of ['up', 'wall']) {
    const x = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name));
    applyModePreset(x, mode); x.chimney.route = route;
    const v = compareOutlets(x);
    if (v.winner !== (route === 'wall' ? 'rear' : 'top')) mismatch++;
  }
  ok(mismatch === 0, 'compareOutlets winner follows the route on every preset x mode', JSON.stringify({ mismatch }));
}

// 41. ГОЛОВНЕ (виправлення до специфікації): задній вихід НІКОЛИ не лишає
// невалідного бафля. Фільтр «комір влазить» у optimizeConfig не має права
// повернути null — інакше на 204 з 1800 печей бафль лишався б від попередньої
// геометрії (58 см у корпусі 40 см: BAFFLE_TOO_HIGH, топка 10 л замість 3.7).
{
  for (const dims of [[30, 30, 40], [40, 40, 50], [58, 46, 60]]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.baffle.heightCm = 58; // бафль від попередньої, великої печі
    Object.assign(c.dimensions, { widthCm: dims[0], depthCm: dims[1], heightCm: dims[2] });
    c.chimney.outlet = 'rear';
    designInternals(c);
    const steelCm = c.materials.steelThicknessMm / 10;
    const v = validateConfig(c);
    ok(c.baffle.heightCm < dims[2] - steelCm * 3, `rear ${dims.join('x')}: baffle stays inside the body`, JSON.stringify({ baffle: c.baffle.heightCm, h: dims[2] }));
    ok(!v.errors.some((e) => e.code === 'BAFFLE_TOO_HIGH' || e.code === 'BAFFLE_REFRACTORY_HIGH'), `rear ${dims.join('x')}: no stale-baffle errors`, JSON.stringify(v.errors.map((e) => e.code)));
    const fb = PhysicsModel.evaluate(c).metrics.fireboxLiters;
    ok(fb > 0 && fb < dims[0] * dims[1] * dims[2] / 1000, `rear ${dims.join('x')}: firebox volume is physical`, JSON.stringify({ fb }));
    // Якщо комір не влазить — це має бути ЯВНА помилка, а не мовчазна поломка.
    ok(rearOutletLayout(c).fits === v.errors.every((e) => e.code !== 'REAR_OUTLET_NO_ROOM'), `rear ${dims.join('x')}: REAR_OUTLET_NO_ROOM matches the fit test`, JSON.stringify({ fits: rearOutletLayout(c).fits, errors: v.errors.map((e) => e.code) }));
  }
  // Свип: бафль лишається валідним для ЗАДНЬОГО виходу на будь-якій печі.
  let invalid = 0, nofit = 0, n = 0;
  for (let w = 30; w <= 110; w += 40) for (let d = 30; d <= 90; d += 30) for (let h = 40; h <= 140; h += 20) {
    const c = normalizeConfig(clone(defaultConfig));
    c.baffle.heightCm = 58;
    Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h });
    c.chimney.outlet = 'rear'; designInternals(c); n++;
    if (validateConfig(c).errors.some((e) => e.code === 'BAFFLE_TOO_HIGH' || e.code === 'BAFFLE_REFRACTORY_HIGH')) invalid++;
    if (!rearOutletLayout(c).fits) nofit++;
  }
  ok(invalid === 0, 'rear outlet never leaves an invalid baffle anywhere in the size grid', JSON.stringify({ cases: n, invalid, noRoomForCollar: nofit }));
  // На всіх готових моделях × режимах задній вихід влазить і конфіг валідний.
  let presetBad = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(c, m); c.chimney.outlet = 'rear'; designInternals(c);
    if (!rearOutletLayout(c).fits || !validateConfig(c).valid) presetBad++;
  }
  ok(presetBad === 0, 'every model preset x mode fits a rear collar and stays valid', JSON.stringify({ presetBad }));
}

// 42. normalizeConfig не пропускає сміття в нових полях (share-лінк або
// вручну відредагований JSON).
{
  const c = normalizeConfig(deepMerge(clone(defaultConfig), { chimney: { outlet: 'abc', route: 5, connectorLengthCm: 'abc' } }));
  ok(c.chimney.outlet === 'top' && c.chimney.route === 'up', 'garbage outlet/route fall back to top/up', JSON.stringify(c.chimney));
  ok(Number.isFinite(c.chimney.connectorLengthCm) && c.chimney.connectorLengthCm >= 15 && c.chimney.connectorLengthCm <= 150, 'garbage connector length becomes a finite number in bounds', JSON.stringify(c.chimney));
  const edge = normalizeConfig(deepMerge(clone(defaultConfig), { chimney: { connectorLengthCm: 9999 } }));
  ok(edge.chimney.connectorLengthCm === 150, 'connector length is clamped at 150 cm', JSON.stringify(edge.chimney));
  const broken = clone(defaultConfig); broken.chimney.outlet = 'rear'; broken.chimney.connectorLengthCm = 'abc';
  const fromLink = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), decodeConfig(encodeConfig(broken)))));
  ok(Number.isFinite(PhysicsModel.evaluate(fromLink).metrics.draftPa), 'shared link with a corrupted outlet field still evaluates');
}

// 43. BOM заднього виходу: кришка суцільна (немає flue bell), зʼявились
// патрубок і трійник з ревізією, CSV лишається з 12 колонками, EN — без кирилиці.
{
  const parseCsv = (text) => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    row.push(f); rows.push(row); return rows;
  };
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  for (const name of Object.keys(MODEL_PRESETS)) {
    const top = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name));
    const rear = clone(top); rear.chimney.outlet = 'rear'; designInternals(rear);
    const bt = buildBOM(top, null, 'uk'), br = buildBOM(rear, null, 'uk');
    const names = br.parts.map((p) => p.name);
    ok(!names.some((s) => /flue bell/.test(s)), `BOM rear ${name}: no internal flue bell (the lid is solid)`, JSON.stringify(names.filter((s) => /bell/.test(s))));
    ok(names.includes('Горизонтальний патрубок') && names.includes('Трійник 90° з ревізією'), `BOM rear ${name}: connector and cleanout tee are listed`);
    // Плюс трійник; якщо люк чистки не вміщується поруч із виходом, зникають і він, і його кріплення.
    const hatchGone = bt.parts.some((p) => p.name === 'Люк чистки + кришка') && !names.includes('Люк чистки + кришка') ? 2 : 0;
    ok(br.totals.purchasedCount === bt.totals.purchasedCount + 1 - hatchGone, `BOM rear ${name}: exactly one more purchased part (the tee)`, JSON.stringify({ top: bt.totals.purchasedCount, rear: br.totals.purchasedCount }));
    const bad = br.parts.filter((p) => !Number.isFinite(p.massKg) || !Number.isFinite(p.weldCm) || !Number.isFinite(p.areaCm2) || p.wCm <= 0 || p.hCm <= 0 || p.tCm <= 0);
    ok(bad.length === 0, `BOM rear ${name}: every part is finite and positive`, JSON.stringify(bad.slice(0, 2)));
    for (const l of ['uk', 'en']) {
      const rows = parseCsv(bomToCsv(buildBOM(rear, null, l), l));
      ok(rows.every((row) => row.length === 12), `BOM rear ${name} CSV ${l}: every row has 12 columns`, JSON.stringify({ bad: rows.filter((row) => row.length !== 12).length }));
    }
    const enCsv = bomToCsv(buildBOM(rear, null, 'en'), 'en');
    ok(!enCsv.split('\n').some((l) => cyr.test(l)), `BOM rear ${name}: EN CSV has no Cyrillic`, JSON.stringify(enCsv.split('\n').filter((l) => cyr.test(l)).slice(0, 2)));
  }
}

// 44. Креслення заднього виходу: валідний SVG, підпис довжини патрубка,
// жодного кола виходу на кришці (вид зверху), і полотно, що вміщує патрубок
// навіть на 150 см — раніше він наїхав би на фронтальний вид.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const rear = clone(c); rear.chimney.outlet = 'rear';
  const box = (svg) => svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  for (const l of ['uk', 'en']) {
    const svg = buildDrawingSVG(rear, l);
    ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && !/NaN|undefined/.test(svg), `rear drawing svg valid (${l})`);
    ok(svg.includes(l === 'en' ? 'connector 300' : 'патрубок 300'), `rear drawing labels the connector length (${l})`);
  }
  const topSvg = buildDrawingSVG(c, 'uk'), rearSvg = buildDrawingSVG(rear, 'uk');
  const [tw, th] = box(topSvg), [rw, rh] = box(rearSvg);
  ok(rw > tw && rh > th, 'rear drawing canvas grows to fit the connector', JSON.stringify({ top: [tw, th], rear: [rw, rh] }));
  const long = clone(rear); long.chimney.connectorLengthCm = 150;
  const [lw, lh] = box(buildDrawingSVG(long, 'uk'));
  const drawS = +rearSvg.match(/data-scale="([\d.]+)"/)[1];
  ok(Math.abs(lw - rw - 120 * drawS) < 0.21 && Math.abs(lh - rh - 120 * drawS) < 0.21, 'canvas grows exactly with the connector (both axes, view scale)', JSON.stringify({ rear: [rw, rh], long: [lw, lh] }));
  // Вид зверху: у заднього виходу кришка суцільна, тож підпису коміра
  // й отвору на ній немає (розмір отвору - окремим рядком під розрізом).
  const lidLabel = 'data-dim="holeD"';
  ok(topSvg.includes(lidLabel), 'top outlet drawing labels the collar on the lid (top view)');
  ok(!rearSvg.includes(lidLabel), 'rear outlet drawing has no collar on the lid', rearSvg.includes(lidLabel) ? 'found' : '');
  ok(/задній вихід: труба Ø\d+, отвір у панелі Ø\d+/.test(rearSvg), 'rear outlet hole is given under the side section instead');
  ok(topSvg.includes(`data-dim="flueZ">${Math.round((flueAxisZ(c) + c.dimensions.depthCm / 2) * 10)}<`), 'top view gives the flue axis distance from the back panel, same as in 3D');
  ok(buildDXF(rear).includes('LINE') && buildDXF(rear).endsWith('EOF'), 'rear DXF still valid');
}

// 45. i18n-паритет для нових ключів і текстів вердикту: кожен код, який може
// повернути compareOutlets, має функцію в обох словниках.
{
  const ukKeys = Object.keys(STR.uk).sort(), enKeys = Object.keys(STR.en).sort();
  ok(JSON.stringify(ukKeys) === JSON.stringify(enKeys), 'STR.uk and STR.en have identical key sets', JSON.stringify({ onlyUk: ukKeys.filter((k) => !enKeys.includes(k)), onlyEn: enKeys.filter((k) => !ukKeys.includes(k)) }));
  for (const k of ['flueOutlet', 'outletTop', 'outletRear', 'flueRoute', 'routeUp', 'routeWall', 'connectorLength', 'outletRecommended', 'roomPipeGain']) {
    ok(STR.uk[k] && STR.en[k], `new UI key ${k} exists in both dictionaries`);
  }
  for (const dict of [WARN_TXT, VALIDATION_TXT, OUTLET_TXT]) {
    ok(JSON.stringify(Object.keys(dict.uk).sort()) === JSON.stringify(Object.keys(dict.en).sort()), 'message dictionary keys match across languages', JSON.stringify(Object.keys(dict.uk).sort()));
  }
  // Кожен код вердикту рендериться без винятків і без 'undefined' у тексті.
  const codes = new Set();
  for (const route of ['up', 'wall']) {
    const c = designInternals(normalizeConfig(clone(defaultConfig))); c.chimney.route = route;
    codes.add(compareOutlets(c).code);
  }
  const tiny = normalizeConfig(clone(defaultConfig));
  Object.assign(tiny.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40 });
  tiny.chimney.outlet = 'rear'; designInternals(tiny);
  codes.add(compareOutlets(tiny).code);
  ok(codes.size === 3, 'compareOutlets can return all three documented codes', JSON.stringify([...codes]));
  const probe = compareOutlets(designInternals(normalizeConfig(clone(defaultConfig))));
  for (const code of codes) for (const l of ['uk', 'en']) {
    const fn = OUTLET_TXT[l][code];
    ok(typeof fn === 'function', `OUTLET_TXT.${l} has ${code}`);
    const text = fn(probe.values);
    ok(typeof text === 'string' && text.length > 10 && !/undefined|NaN/.test(text), `OUTLET_TXT.${l}.${code} renders cleanly`, text.slice(0, 60));
  }
  for (const l of ['uk', 'en']) {
    ok(typeof VALIDATION_TXT[l].REAR_OUTLET_NO_ROOM === 'function' && !/undefined/.test(VALIDATION_TXT[l].REAR_OUTLET_NO_ROOM({ height: 40, need: 55 })), `REAR_OUTLET_NO_ROOM text renders in ${l}`);
    ok(typeof WARN_TXT[l].CONNECTOR_LONG === 'function' && !/undefined/.test(WARN_TXT[l].CONNECTOR_LONG(100)), `CONNECTOR_LONG text renders in ${l}`);
  }
}
