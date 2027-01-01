// Повітря на скло (air-wash) і повітря до дров: 3D, специфікація й різ беруть ті самі розміри, заслінки ходять, козирок нічого не чіпляє.
// Лише цей файл: node tests/airwash.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, round, PLATE_PRESETS, stoveCases, stoveMatrix, gateStoves, readApp, threeStub, find, boxes, steel3d } from './helper.mjs';
import { PhysicsModel } from '../js/physics-model.js';
import {
  STORAGE_KEY, MODEL_PRESETS, defaultConfig, OPERATION_MODES, normalizeConfig, doorOpening, hasDoorGlass, doorGlassSize, shellLipCm, AIR_WASH_SLOT_H_CM,
  primaryOvalLayout, airWashLayout, applyModelPreset, validateConfig, encodeConfig, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { configSnapshot } from '../js/calibration.js';
import { computeTestBurnCore, checkTestBurnPlausibility } from '../js/test-burn.js';
import { buildWeldPlan, buildFitPlan, buildBOM, buildDXFExport } from '../js/bom.js';
import { parseConfigText, parseShareValue, applyImported } from '../js/sanitize.js';
import { bootState } from '../js/persist.js';
import { STR, PROD_TXT, VALIDATION_TXT } from '../js/i18n.js';

// Числа вузла, які потім звіряємо з текстом REPORT.
const facts = {}, cases = stoveCases(), matrixCfgs = stoveMatrix(), gateCfgs = gateStoves();
const { buildStove, Box, Arrow } = await threeStub();

// (в), (д) 3D = BOM для перероблених вузлів (заслінка primary з напрямними, стояки, air-wash). BOM округлює до 1 мм.
const near1 = (a, b) => Math.abs(a - b) <= 0.0501;
// Козирок air-wash у 3D: полиця й стінка (група 'airWashHood') та боковинки зліва направо (усередині профілю).
const hood3d = (g) => {
  const hoodBoxes = boxes(find(g, 'airWashHood')), sides = boxes(find(g, 'airWashChannel')).filter((b) => b.name === 'airWashHoodSide').sort((a, b) => a.x - b.x);
  return { hoodBoxes, shelf: hoodBoxes.find((b) => b.name === 'airWashHoodShelf'), wall: hoodBoxes.find((b) => b.name === 'airWashHoodWall'), sides, sl: sides[0], sr: sides[1], all: [...hoodBoxes, ...sides] };
};
// Чи перетинає козирок (3D) плиту бафля чи вогнетривку плиту над ним: точки сітки 41 x 41 кожної деталі в системі нахиленої плити
// (поворот навколо X); заглиблення менше 0,2 мм перетином не вважається, як і у валідаторі.
const hitsBaffle3d = (c) => {
  const g = buildStove(c).group, hoodB = hood3d(g).all, slabs = [find(g, 'bafflePlate'), find(g, 'refractoryRoof')].filter(Boolean);
  return slabs.some((m) => {
    const [, th, dd] = m.geometry.args, a = m.rotation.x;
    return hoodB.some((b) => Array.from({ length: 41 * 41 }, (_, k) => [b.y - b.h / 2 + (b.h * (k % 41)) / 40, b.z - b.d / 2 + (b.d * Math.floor(k / 41)) / 40])
      .some(([y, z]) => Math.abs((y - m.position.y) * Math.cos(a) + (z - m.position.z) * Math.sin(a)) < th / 2 - 0.02 && Math.abs(-(y - m.position.y) * Math.sin(a) + (z - m.position.z) * Math.cos(a)) < dd / 2 - 0.02));
  });
};
// Вирахування на згин (одна деталь, один згин 90°: t = 3 мм, внутрішній радіус 3 мм, K = 0,44), см.
const BEND_DEDUCT = 2 * (0.3 + 0.3) - (Math.PI / 2) * (0.3 + 0.44 * 0.3);
const badV = [], badF = [];
for (const [label, cfg] of gateCfgs) {
  const parts = buildBOM(cfg, null, 'uk').parts, row = (n) => parts.find((p) => p.name === n), g = buildStove(cfg).group;
  const same = (tag, part, w, h, t) => { if (!part || !near1(part.wCm, w) || !near1(part.hCm, h) || (t !== undefined && !near1(part.tCm, t))) badV.push(`${label}:${tag} bom=${part && `${part.wCm}x${part.hCm}`} 3d=${w}x${h}`); };
  const sh = boxes(find(g, 'airSystems')).find((b) => b.name === 'primaryShutter');
  same('gate', row('Primary — 2 овальні отвори + заслінка'), sh.w, sh.h, sh.d);
  const guides = boxes(find(g, 'airSystems')).filter((b) => b.w === 0.9 || b.w === 1.5), gr = row('Напрямні primary-заслінки (Л/П)');
  if (guides.length !== 4 || gr.qty !== 2 || !guides.every((b) => near1(b.h, gr.hCm)) || Math.max(...guides.map((b) => b.w)) !== gr.wCm || !near1(Math.max(...guides.map((b) => b.d)) + Math.min(...guides.map((b) => b.d)), gr.tCm)) badV.push(`${label}:guides`);
  const risers = boxes(find(g, 'secondaryAirPreheat')).filter((b) => b.w === cfg.secondaryAir.channelWidthCm && b.d === cfg.secondaryAir.channelDepthCm), rr = row('Secondary стояки (Л/П)');
  if (risers.length !== 2 || rr.qty !== 2 || !risers.every((b) => near1(b.h, rr.hCm))) badV.push(`${label}:risers bom=${rr.hCm} 3d=${risers.map((b) => b.h)}`);
  const { hoodBoxes, shelf, wall, sl, sr } = hood3d(g);
  const flapM = find(g, 'airWashFlap'), [fw, fh, ft] = flapM.geometry.args, pivot = find(g, 'airWashFlapPivot'), rod = find(g, 'airWashRod');
  // Козирок - одна деталь: ширина як у полиці, висота - розгортка з одним згином (виступ + висота зовні мінус вирахування).
  same('hood', row('Air-wash козирок (гнутий)'), shelf.w, shelf.d + (shelf.y + shelf.h / 2 - (wall.y - wall.h / 2)) - BEND_DEDUCT, shelf.h);
  same('hood-side', row('Air-wash козирок — боковинки (Л/П)'), sl.d, sl.h, sl.w);
  if (row('Air-wash козирок — боковинки (Л/П)').qty !== 2 || sr.d !== sl.d || sr.h !== sl.h || sr.x !== -sl.x) badV.push(`${label}:sides-pair`);
  same('flap', row('Air-wash заслінка (флоп)'), fw, fh, ft);
  same('axle', row('Вісь air-wash заслінки (пруток Ø8)'), rod.geometry.args[2], rod.geometry.args[0] * 2, rod.geometry.args[1] * 2);
  // Козирок складається: полиця від панелі, стінка під її задньою кромкою, боковинки всередині профілю; нижньої губи немає.
  const t3 = steel3d(cfg), front = cfg.dimensions.depthCm / 2 - t3, wallZ = wall.z + wall.d / 2, ceil = shelf.y - shelf.h / 2, wallLo = wall.y - wall.h / 2;
  const closeTo = (a, b) => Math.abs(a - b) < 1e-9, slot3 = find(g, 'airWashSlot'), slotLo = slot3.position.y - slot3.geometry.args[1] / 2;
  if (hoodBoxes.length !== 2 || boxes(find(g, 'airWashChannel')).some((b) => b.z < front - 1e-9 && b.name !== 'airWashHoodSide')) badV.push(`${label}:hood-lip`);
  if (!(wall.w === shelf.w && closeTo(shelf.z + shelf.d / 2, front) && closeTo(wall.z - wall.d / 2, shelf.z - shelf.d / 2) && closeTo(wall.y + wall.h / 2, ceil))) badV.push(`${label}:hood-l`);
  if (![sl, sr].every((s) => Math.abs(s.x) + s.w / 2 <= shelf.w / 2 + 1e-9 && closeTo(s.z + s.d / 2, front) && closeTo(s.z - s.d / 2, wallZ) && closeTo(s.y - s.h / 2, wallLo) && closeTo(s.y + s.h / 2, ceil))) badV.push(`${label}:hood-sides`);
  // Профіль сталий і не залежить від печі: виступ 25 мм, стінка на 10 мм нижче щілини, внутрішній верх на 8 мм над віссю.
  if (!(closeTo(shelf.d, 2.5) && closeTo(shelf.h, 0.3) && closeTo(wall.d, 0.3) && closeTo(slotLo - wallLo, 1) && closeTo(ceil - rod.position.y, 0.8) && closeTo(sl.d, 2.2) && closeTo(sl.h, 4.3) && closeTo(shelf.w, slot3.geometry.args[0] + 3))) badV.push(`${label}:hood-profile`);
  // (г) Заслінка в усьому ході 0…flapMaxDeg (поворот осі при 100 %) не зачіпає полицю, стінку, передню панель і боковинки;
  // на максимумі дальній кут торкається стінки козирка (ще 0,5° - і вже заходить у неї).
  const full = clone(cfg); full.airWash.intakePct = 100;
  const maxA = find(buildStove(full).group, 'airWashFlapPivot').rotation.x;
  const corners = (a) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => {
    const ly = flapM.position.y + u * (fh / 2), lz = flapM.position.z + v * (ft / 2);
    return [pivot.position.y + ly * Math.cos(a) - lz * Math.sin(a), pivot.position.z + ly * Math.sin(a) + lz * Math.cos(a)];
  });
  for (let i = 0; i <= 100; i++) {
    const a = (maxA * i) / 100;
    for (const [y, z] of corners(a)) if (y > ceil + 1e-9 || z < wallZ - 1e-6 || z > front + 1e-9) badF.push(`${label}:flap@${(a * 180 / Math.PI).toFixed(1)} y=${(y - ceil).toFixed(3)} z=${(z - wallZ).toFixed(3)}/${(front - z).toFixed(3)}`);
  }
  const zFar = (a) => Math.min(...corners(a).map((q) => q[1])), touch = corners(maxA).find((q) => q[1] === zFar(maxA));
  if (!(Math.abs(zFar(maxA) - wallZ) < 1e-6 && touch[0] > wallLo && touch[0] < ceil && zFar(maxA + Math.PI / 360) < wallZ - 1e-3)) badF.push(`${label}:flap-stop ${(zFar(maxA) - wallZ).toFixed(4)}`);
  if (!(Math.abs(flapM.position.x) + fw / 2 < Math.abs(sl.x) - sl.w / 2)) badF.push(`${label}:flap-width`);
  if ((label === 'default' || label in MODEL_PRESETS) && shelf.y + shelf.h / 2 > cfg.dimensions.heightCm - t3) badF.push(`${label}:hood-above-lid`);
}
ok(badV.length === 0, `3D = BOM для перероблених вузлів у ${gateCfgs.length} конфігах: заслінка primary й напрямні, стояки, air-wash (козирок Г-подібний без губи: розгортка з одним згином, боковинки всередині профілю, заслінка, вісь; профіль сталий)`, JSON.stringify(badV.slice(0, 4)));
ok(badF.length === 0, `Air-wash: заслінка в усьому ході 0…≈39° не зачіпає полицю, стінку, передню панель і боковинки козирка, на максимумі торкається стінки; у default і WS козирок під кришкою`, JSON.stringify(badF.slice(0, 4)));
const sbSrc2 = readApp('js/stove-builder.js'), bomSrc2 = readApp('js/bom.js');
ok(['primaryOvalLayout', 'secondaryRiserLayout', 'airWashLayout', 'rearShieldLayout', 'stripDoorLayout', 'plateLiningLayout', 'flueBellLayout', 'gasPathLayout'].every((f) => new RegExp(`${f}\\(cfg`).test(sbSrc2) && new RegExp(`${f}\\(cfg`).test(bomSrc2)),
  '3D і BOM викликають ті самі функції config.js: заслінка, стояки, air-wash, екран, дверцята зі штаб, футерування, внутрішня труба, димова полиця');

// Овали primary в 3D: висота = ovalH (масштаб циліндра діє до повороту), і отвір не виступає перед передньою панеллю крізь закриту заслінку.
const badH = [];
for (const [label, cfg] of gateCfgs) {
  const g = buildStove(cfg).group, po = primaryOvalLayout(cfg, steel3d(cfg)), sh = find(g, 'primaryShutter');
  const holes = find(g, 'airSystems').children.filter((m) => m.geometry && !(m.geometry instanceof Box) && m.geometry.args[0] === 1 && m.geometry.args[1] === 1);
  if (holes.length !== 2 || !holes.every((m) => near1(m.scale.x * 2, po.ovalWCm) && near1(m.scale.z * 2, po.ovalHCm) && m.position.z + (m.scale.y * m.geometry.args[2]) / 2 <= sh.position.z - sh.geometry.args[2] / 2 && m.position.y === po.yCm)) badH.push(label);
}
ok(badH.length === 0, 'Заслінка primary: овали в 3D мають розміри ovalW × ovalH і не виступають крізь заслінку', JSON.stringify(badH.slice(0, 4)));
// Нижній упор, смуга-заслінка air-wash, козирок під полицею, незалежність від режиму горіння: default і WS-1…WS-10 × 5 режимів × 2 виходи
// (кожна піч - шляхом UI: режим, потім designInternals).
const modeCfgs = matrixCfgs.filter((m) => PLATE_PRESETS.includes(m.pn));
for (const mode of OPERATION_MODES) for (const outlet of ['top', 'rear']) {
  const c0 = applyModePreset(normalizeConfig(clone(defaultConfig)), mode);
  c0.chimney.outlet = outlet;
  modeCfgs.push({ pn: 'default', mode, outlet, label: `default/${mode}/${outlet}`, cfg: designInternals(normalizeConfig(c0)) });
}
const modeTotal = (PLATE_PRESETS.length + 1) * 5 * 2;
const badS = [], badW = [], badH2 = [];
for (const { label, cfg } of modeCfgs) {
  const parts = buildBOM(cfg, null, 'uk').parts, partsEn = buildBOM(cfg, null, 'en').parts, row = (n) => parts.find((p) => p.name === n);
  const closed = clone(cfg); closed.primaryAir.openPct = 0;
  const g = buildStove(closed).group, air = boxes(find(g, 'airSystems'));
  // Упор: рядок BOM (планка, з листа не ріжеться) і меш у 3D того самого розміру.
  const stopRows = parts.filter((p) => p.name === 'Упор primary-заслінки (нижній)'), sr0 = stopRows[0], stops = air.filter((b) => b.name === 'primaryStop');
  if (stopRows.length !== 1 || stops.length !== 1) { badS.push(`${label}:count bom=${stopRows.length} 3d=${stops.length}`); continue; }
  const stop = stops[0], sh = air.find((b) => b.name === 'primaryShutter'), spacers = air.filter((b) => b.w === 0.9);
  if (sr0.qty !== 1 || sr0.kind !== 'bar' || sr0.cutFromSheet || partsEn[sr0.no - 1].name !== 'Primary gate bottom stop') badS.push(`${label}:row`);
  if (!near1(sr0.wCm, stop.w) || !near1(sr0.hCm, stop.h) || !near1(sr0.tCm, stop.d)) badS.push(`${label}:size bom=${sr0.wCm}x${sr0.hCm}x${sr0.tCm} 3d=${stop.w}x${stop.h}x${stop.d}`);
  // Впритул під закритою пластиною, під нею по ширині й по товщині (інакше пластина проходить повз), між прокладками напрямних.
  if (Math.abs((stop.y + stop.h / 2) - (sh.y - sh.h / 2)) > 1e-9) badS.push(`${label}:gap ${((sh.y - sh.h / 2) - (stop.y + stop.h / 2)).toFixed(3)}`);
  if (stop.x !== 0 || stop.w < sh.w || !(stop.z - stop.d / 2 <= sh.z - sh.d / 2 && stop.z + stop.d / 2 >= sh.z + sh.d / 2)) badS.push(`${label}:not-under-plate`);
  if (spacers.length !== 2 || !spacers.every((b) => Math.abs(b.x) - b.w / 2 >= stop.w / 2 - 1e-9)) badS.push(`${label}:into-guides`);
  // Не перекриває отворів: його верх нижче обох еліпсів, що ріжуться (від 5 мм), і не нижче дна печі.
  const ovals = partsEn.find((p) => /below door/.test(p.name)).features.filter((f) => f.key === 'primaryOval');
  if (ovals.length !== 2 || !ovals.every((o) => o.cyMm + steel3d(cfg) * 10 - o.ryMm - (stop.y + stop.h / 2) * 10 >= 5)) badS.push(`${label}:over-holes`);
  if (stop.y - stop.h / 2 < 0) badS.push(`${label}:below-bottom ${(stop.y - stop.h / 2).toFixed(2)}`);
  // Упор нерухомий: з відкритою заслінкою він там само.
  const opened = clone(cfg); opened.primaryAir.openPct = 100;
  const stop100 = boxes(find(buildStove(opened).group, 'airSystems')).find((b) => b.name === 'primaryStop');
  if (!stop100 || stop100.y !== stop.y || stop100.x !== stop.x || stop100.z !== stop.z) badS.push(`${label}:stop-moves`);

  // Заслінка air-wash: щонайменше 2 мм зазору до боковинок козирка з кожного боку (3D і BOM), на 5 мм ширша за щілину з кожного боку.
  const full = clone(cfg); full.airWash.intakePct = 100;
  const fg = buildStove(full).group, { shelf, sl, sr } = hood3d(fg);
  const flapM = find(fg, 'airWashFlap'), fw = flapM.geometry.args[0], slotW = find(fg, 'airWashSlot').geometry.args[0];
  const inner = Math.abs(sr.x - sl.x) - sl.w;
  if (!((inner - fw) / 2 >= 0.2 - 1e-9) || Math.abs(fw - slotW - 1) > 1e-9) badW.push(`${label}:3d inner=${inner.toFixed(3)} flap=${fw.toFixed(3)} slot=${slotW.toFixed(3)}`);
  const rHood = row('Air-wash козирок (гнутий)'), rSide = row('Air-wash козирок — боковинки (Л/П)'), rFlap = row('Air-wash заслінка (флоп)');
  if (!(rHood.wCm - 2 * rSide.tCm - rFlap.wCm >= 0.4 - 0.101)) badW.push(`${label}:bom hood=${rHood.wCm} flap=${rFlap.wCm}`);
  // 100 % = найбільший кут із геометрії (≈38,7°, заслінка в стінку козирка); ручка - під тим самим кутом.
  const a100 = find(fg, 'airWashFlapPivot').rotation.x * 180 / Math.PI;
  if (!(a100 > 38.6 && a100 < 38.75 && find(fg, 'airWashLeverPivot').rotation.x === find(fg, 'airWashFlapPivot').rotation.x) || !(rFlap.hCm < rSide.hCm) || !(shelf.y > find(fg, 'airWashRod').position.y)) badW.push(`${label}:angle ${a100.toFixed(2)}`);

  // Козирок із боковинками не вищий за нижню грань димової полиці.
  const smoke = find(g, 'smokeHood'), smokeBottom = smoke.position.y - smoke.geometry.args[1] / 2;
  const parts4 = hood3d(g).all, hoodTop = Math.max(...parts4.map((b) => b.y + b.h / 2));
  if (parts4.length !== 4 || !(hoodTop < smokeBottom)) badH2.push(`${label}:hood=${hoodTop.toFixed(2)} shelf=${smokeBottom.toFixed(2)}`);
}
const nCfg = `${modeCfgs.length} конфігів (default і WS-1…WS-10 × 5 режимів × 2 виходи)`;
ok(modeCfgs.length === modeTotal && badS.length === 0, `Упор primary-заслінки: є в BOM і 3D, впритул під закритою пластиною, між напрямними, не перекриває овалів, не нижче дна, нерухомий - ${nCfg}`, JSON.stringify(badS.slice(0, 4)));
ok(modeCfgs.length === modeTotal && badW.length === 0, `Air-wash: заслінка ширша за щілину на 5 мм з боку й коротша за внутрішню ширину козирка щонайменше на 2 мм з боку (3D і BOM), 100 % = поворот осі й ручки на ≈38,7° - ${nCfg}`, JSON.stringify(badW.slice(0, 4)));
ok(modeCfgs.length === modeTotal && badH2.length === 0, `Air-wash: козирок не перетинає димову полицю - ${nCfg}`, JSON.stringify(badH2.slice(0, 4)));
// Деталі заслінок і air-wash не залежать від режиму горіння: та сама піч, 5 режимів перемикачем UI (applyModePreset + designInternals).
const badM = []; let rowsSeen = 0;
const damperRows = (c, l) => buildBOM(c, null, l).parts.filter((p) => /^Primary|^Напрямні primary|^Упор primary|^Primary gate|^Засувка вторинного|^Secondary air damper|^Air-wash|^Вісь air-wash/.test(p.name) || p.features.some((f) => /^airWash/.test(f.key)))
  .map((p) => JSON.stringify([p.no, p.name, p.kind, p.qty, p.wCm, p.hCm, p.tCm, p.massKg, p.cutFromSheet, p.note, p.features]));
for (const pn of ['default', ...PLATE_PRESETS]) {
  const start = modeCfgs.find((m) => m.pn === pn && m.mode === 'medium' && m.outlet === 'top').cfg;
  const byMode = OPERATION_MODES.map((mode) => designInternals(applyModePreset(clone(start), mode)));
  for (const l of ['uk', 'en']) {
    const sets = byMode.map((c) => damperRows(c, l));
    rowsSeen = sets[0].length;
    if (sets[0].length !== 13 || !sets.every((v) => JSON.stringify(v) === JSON.stringify(sets[0]))) badM.push(`${pn}/${l}:${sets.map((v) => v.length)}`);
  }
}
ok(OPERATION_MODES.length === 5 && badM.length === 0, `BOM заслінок і air-wash (${rowsSeen} рядків, серед них панель над дверима й боковини з отворами: номер, розмір, маса, нотатка, отвори) однаковий у всіх 5 режимах горіння - default і WS-1…WS-10, uk і en`, JSON.stringify(badM.slice(0, 4)));

// ======== Вимоги власника до air-wash: щілина 20 мм, два упорні кільця, ширина = скло + 2 см; дверцята без скла - без air-wash ========
{
  const codesOf = (c) => { const v = validateConfig(c); return [...v.errors, ...v.warnings].map((i) => i.code); };
  const eps = 1e-6, countArrows = (root) => { let n = 0; root.traverse((m) => { if (m instanceof Arrow) n++; }); return n; };
  const partsOf = (c, l = 'uk') => buildBOM(c, null, l).parts;

  // (1) Щілина 2 см і ширина = скло + по 1 см; козирок уміщується між боковинами; заслінка при 100 % впирається в стінку козирка,
  // а прохід під її нижнім краєм ≈20 мм (3D).
  const badW = [], badFit = [], badBack = [];
  for (const [label, cfg] of gateCfgs) {
    const st = steel3d(cfg), a = airWashLayout(cfg, st), pane = doorGlassSize(cfg, st), W = cfg.dimensions.widthCm;
    const clamped = a.hoodWCm >= W - 2 * st - 2 * 0.2 - eps;
    if (!(a.slotHCm === 2 && (Math.abs(a.slotWCm - (pane.wCm + 2)) < eps || (clamped && a.slotWCm < pane.wCm + 2)))) badW.push(`${label}:${a.slotWCm}/${pane.wCm}`);
    if (!(a.hoodWCm <= W - 2 * st - 2 * 0.2 + eps && a.slotWCm < a.hoodWCm)) badFit.push(`${label}:${a.hoodWCm}/${W}`);
    const open = clone(cfg); open.airWash.intakePct = 100;
    const g = buildStove(open).group, { wall } = hood3d(g), pivot = find(g, 'airWashFlapPivot'), flap = find(g, 'airWashFlap');
    const ang = pivot.rotation.x, [, fh, ft] = flap.geometry.args;
    const zAt = (ly, lz) => pivot.position.z + (flap.position.y + ly) * Math.sin(ang) + (flap.position.z + lz) * Math.cos(ang);
    let zMin = Infinity;
    for (const ly of [-fh / 2, fh / 2]) for (const lz of [-ft / 2, ft / 2]) zMin = Math.min(zMin, zAt(ly, lz));
    const gap = zMin - (wall.z + wall.d / 2), passage = cfg.dimensions.depthCm / 2 - st - Math.max(zAt(-fh / 2, -ft / 2), zAt(-fh / 2, ft / 2));
    if (!(ang > 0 && ang < Math.PI / 4 && Math.abs(gap) < 1e-6 && passage >= 1.9 && Math.abs(passage - 1.966) < 1e-3)) badBack.push(`${label}:gap=${gap.toFixed(3)} pass=${passage.toFixed(3)}`);
  }
  ok(AIR_WASH_SLOT_H_CM === 2 && badW.length === 0, `Air-wash: щілина 20 мм заввишки, завширшки як скло + 10 мм з кожного боку (вужча лише коли не вміщується в топку) - ${gateCfgs.length} конфігів`, JSON.stringify(badW.slice(0, 4)));
  ok(badFit.length === 0, `Air-wash: козирок уміщується між боковинами печі з зазором від 2 мм і ширший за щілину - ${gateCfgs.length} конфігів`, JSON.stringify(badFit.slice(0, 4)));
  ok(badBack.length === 0, `Air-wash 3D: при 100 % заслінка відведена на ≈38,7° і торкається стінки козирка, під її нижнім краєм прохід 19,7 мм (не менше 19 мм) - ${gateCfgs.length} конфігів, включно з мілкими печами`, JSON.stringify(badBack.slice(0, 4)));
  const presetW = ['default', ...PLATE_PRESETS].map((n) => { const c = cases[n], st = steel3d(c); return airWashLayout(c, st).slotWCm - doorGlassSize(c, st).wCm; });
  ok(presetW.every((v) => Math.abs(v - 2) < eps), 'Air-wash: у default і WS-1…WS-10 щілина рівно на 20 мм ширша за скло (обмеження топки не спрацьовує)', JSON.stringify(presetW));
  const glassRow = partsOf(cases.default).find((p) => p.name === 'Скло дверцят'), pane0 = doorGlassSize(cases.default, steel3d(cases.default));
  const leafGlass = find(buildStove(cases.default).group, 'doorGlass');
  ok(glassRow.wCm === pane0.wCm && glassRow.hCm === pane0.hCm && leafGlass && leafGlass.geometry.args[0] === pane0.wCm && leafGlass.geometry.args[1] === pane0.hCm,
    'Розмір скла в BOM і 3D - той самий doorGlassSize, що задає ширину щілини', JSON.stringify([glassRow.wCm, glassRow.hCm, pane0]));

  // (2) Два упорні кільця: покупні в BOM, меші 'airWashCollar' на осі всередині короба, осьовий люфт не більше 1 мм з боку, у DXF не ріжуться.
  const badC = [];
  for (const [label, cfg] of gateCfgs) {
    const uk = partsOf(cfg).filter((p) => p.name === 'Air-wash упорні кільця осі'), g = buildStove(cfg).group, wg = find(g, 'airWashChannel');
    const rings = wg.children.filter((m) => m.name === 'airWashCollar'), rod = find(g, 'airWashRod'), flap = find(g, 'airWashFlap'), { sl, sr, shelf } = hood3d(g);
    if (!(uk.length === 1 && uk[0].qty === 2 && uk[0].kind === 'purchased' && !uk[0].cutFromSheet && rings.length === 2)) { badC.push(`${label}:rows=${uk.length} rings=${rings.length}`); continue; }
    const washZ = cfg.dimensions.depthCm / 2 - steel3d(cfg);
    for (const r of rings) {
      const side = r.position.x < 0 ? sl : sr, wid = r.geometry.args[2], rad = r.geometry.args[0];
      const toSide = Math.abs(side.x) - side.w / 2 - (Math.abs(r.position.x) + wid / 2);
      const toFlap = Math.abs(r.position.x) - wid / 2 - (Math.abs(flap.position.x) + flap.geometry.args[0] / 2);
      if (!(toSide > 0 && toSide <= 0.1 + eps && toFlap > 0 && Math.abs(r.position.y - rod.position.y) < eps && Math.abs(r.position.z - rod.position.z) < eps && Math.abs(r.rotation.z - Math.PI / 2) < eps && Math.abs(2 * rad - 1.2) < eps && Math.abs(wid - 0.6) < eps && r.position.z + rad < washZ && r.position.y + rad <= shelf.y - shelf.h / 2 - 0.2 + eps)) badC.push(`${label}:side=${toSide.toFixed(3)} flap=${toFlap.toFixed(3)}`);
    }
  }
  ok(badC.length === 0, `Air-wash: два упорні кільця (Ø8/Ø12 × 6 мм) на осі між торцями заслінки й боковинками козирка, люфт не більше 1 мм з боку, не торкаються панелі, під полицею 2 мм - BOM і 3D, ${gateCfgs.length} конфігів`, JSON.stringify(badC.slice(0, 4)));
  const ringUk = partsOf(cases.default).find((p) => p.name === 'Air-wash упорні кільця осі'), ringEn = partsOf(cases.default, 'en').find((p) => p.name === 'Air-wash axle stop collars');
  ok(ringUk && ringEn && /отвір Ø8, зовні Ø12, ширина 6 мм, прихопити до осі/.test(ringUk.note) && /bore D8, outer D12, width 6 mm, tack to the axle/.test(ringEn.note),
    'BOM: нотатка кілець називає отвір Ø8, зовні Ø12, ширину 6 мм і прихватку до осі (uk, en)', JSON.stringify([ringUk && ringUk.note, ringEn && ringEn.note]));

  // (3) Передня панель: бічні смуги до верху отвору, «над дверима» на всю ширину; площа металу = панель мінус отвір; 3D = BOM.
  const badP = [];
  for (const [label, cfg] of gateCfgs) {
    const o = doorOpening(cfg, steel3d(cfg)), W = cfg.dimensions.widthCm, H = cfg.dimensions.heightCm, p = partsOf(cfg, 'en');
    const front = p.filter((q) => /^Front panel/.test(q.name)), side = front.find((q) => /side/.test(q.name)), above = front.find((q) => /above/.test(q.name));
    const area = front.reduce((a, q) => a + q.qty * q.wCm * q.hCm, 0), pieces = boxes(find(buildStove(cfg).group, 'frontPanel'));
    const area3d = pieces.reduce((a, b) => a + b.w * b.h, 0);
    // Різ: стінка стоїть на дні під кришкою й між боковими, тож на товщину листа менша з кожного боку; у 3D вона на весь фасад.
    const s = steel3d(cfg), net = (W - 2 * s) * (H - 2 * s) - o.openingW * o.openingH;
    if (!(side && above && Math.abs(side.hCm - o.openingTop + s) <= 0.05 + eps && Math.abs(above.wCm - W + 2 * s) <= 0.05 + eps && Math.abs(area - net) < 0.11 * W + 0.11 * H && Math.abs(area3d - (W * H - o.openingW * o.openingH)) < eps * W * H)) badP.push(`${label}:${area.toFixed(1)}/${net.toFixed(1)}`);
  }
  ok(badP.length === 0, `Передня панель: бічні до верху отвору, «над дверима» на всю ширину між боковими, площа = панель мінус отвір (BOM і 3D) - ${gateCfgs.length} конфігів`, JSON.stringify(badP.slice(0, 4)));

  // (4) Дверцята без скла: нічого від air-wash у BOM, DXF, швах і 3D; замість скла - суцільна панель.
  const noGlass = (c, mode) => { const x = clone(c); x.door.glass = false; if (mode) applyModePreset(x, mode); return designInternals(normalizeConfig(x), { keepBaffle: true }); };
  const bases = ['default', ...PLATE_PRESETS].map((n) => [n, cases[n]]);
  const badN = [], badN3 = [], badNP = [];
  for (const [label, base] of bases) for (const mode of OPERATION_MODES) {
    const c = noGlass(base, mode), st = steel3d(c), pane = doorGlassSize(c, st), id = `${label}/${mode}`;
    for (const l of ['uk', 'en']) {
      const p = partsOf(c, l), solid = p.filter((q) => q.name === (l === 'uk' ? 'Дверцята — суцільна панель' : 'Door — solid panel'));
      if (p.some((q) => /air.?wash|Скло дверцят|Door glass/i.test(`${q.name} ${q.note}`) || q.features.some((f) => /^airWash/.test(f.key)))) badN.push(`${id}/${l}:air-wash row`);
      if (!(solid.length === 1 && solid[0].qty === 1 && solid[0].kind === 'sheet' && solid[0].cutFromSheet && solid[0].wCm === pane.wCm && solid[0].hCm === pane.hCm && Math.abs(solid[0].tCm - st) < eps)) badN.push(`${id}/${l}:panel`);
    }
    const en = partsOf(c, 'en'), dxf = buildDXFExport(c), solidNo = en.find((q) => q.name === 'Door — solid panel')?.no;
    const placed = dxf.layout.sheets.flatMap((s) => s.placements.map((q) => q.no));
    if (/air.?wash/i.test(dxf.text) || !placed.includes(solidNo) || dxf.layout.warnings.length) badN.push(`${id}:dxf`);
    if (Object.keys(buildWeldPlan(c).byPart).some((n) => /air.?wash/i.test(n)) || buildFitPlan(c).rows.some((r) => r.key === 'glass')) badN.push(`${id}:weld/fit`);
    const g = buildStove(c).group, names = []; g.traverse((n) => names.push(n.name));
    const panel = find(g, 'doorPanel'), withG = clone(c); withG.door.glass = true;
    const gg = buildStove(withG).group;
    if (names.some((n) => /^airWash|^doorGlass$/.test(n)) || !panel || panel.geometry.args[0] !== pane.wCm || panel.geometry.args[1] !== pane.hCm || countArrows(gg) - countArrows(g) !== 2) badN3.push(id);
    const r = PhysicsModel.evaluate(c), m = r.metrics;
    if (!(m.airWashOpeningAreaCm2 === 0 && m.airWashVelocityMs === 0 && m.airWashPreheatC === 0 && r.breakdown.airWashCoverage === 0) || r.warnings.some((w) => /^AIRWASH_|^DIRTY_GLASS$/.test(w.code)) || codesOf(c).some((k) => /^AIRWASH_/.test(k))) badNP.push(`${id}:${m.airWashOpeningAreaCm2}/${m.airWashVelocityMs}/${m.airWashPreheatC}`);
    const other = clone(c); Object.assign(other.airWash, { intakePct: 95, gapCm: 4, slotWidthPct: 100, preheatLengthCm: 120 });
    if (JSON.stringify(PhysicsModel.evaluate(other).metrics) !== JSON.stringify(m)) badNP.push(`${id}:slider`);
  }
  const nBase = `default і WS-1…WS-10 × 5 режимів`;
  ok(badN.length === 0, `Дверцята без скла: у BOM (uk, en), DXF, швах і посадках немає скла й жодного air-wash; є «Дверцята — суцільна панель» розміру скла зі сталі листа печі, вона в розкладці - ${nBase}`, JSON.stringify(badN.slice(0, 4)));
  ok(badN3.length === 0, `Дверцята без скла, 3D: немає жодного вузла airWash* й скла, є суцільна панель, прибрано дві стрілки потоку air-wash - ${nBase}`, JSON.stringify(badN3.slice(0, 4)));
  ok(badNP.length === 0, `Дверцята без скла, фізика: площа, швидкість, підігрів і покриття air-wash = 0, немає AIRWASH_* і DIRTY_GLASS, слайдери air-wash нічого не міняють - ${nBase}`, JSON.stringify(badNP.slice(0, 4)));
  const wide = noGlass(cases.default); wide.airWash.channelWidthCm = 40;
  const wideG = clone(wide); wideG.door.glass = true;
  ok(!codesOf(wide).includes('AIRWASH_CHANNEL_WIDE') && codesOf(wideG).includes('AIRWASH_CHANNEL_WIDE') && airWashLayout(wide, steel3d(wide)) === null && airWashLayout(wideG, steel3d(wideG)) !== null,
    'Дверцята без скла: airWashLayout = null і валідатор не згадує ширину каналу air-wash (зі склом той самий конфіг її згадує)', JSON.stringify([codesOf(wide), codesOf(wideG)]));

  // (5) Прапорець не губиться: normalizeConfig, пресети, режими, автопроєкт, імпорт файлу, посилання, збереження, знімок для журналу.
  const norm = (v) => { const c = clone(defaultConfig); if (v === undefined) delete c.door.glass; else c.door.glass = v; return normalizeConfig(c).door.glass; };
  ok(defaultConfig.door.glass === true && [undefined, true, 'false', 0, null].every((v) => norm(v) === true) && norm(false) === false && hasDoorGlass({}) && !hasDoorGlass({ door: { glass: false } }),
    'door.glass: типово true; вимикає лише явне false (старі конфіги без поля - зі склом)');
  const off = clone(defaultConfig); off.door.glass = false;
  const kept = {
    preset: applyModelPreset(normalizeConfig(clone(off)), 'ws3').door.glass,
    mode: applyModePreset(normalizeConfig(clone(off)), 'high').door.glass,
    design: designInternals(normalizeConfig(clone(off))).door.glass,
    file: applyImported(normalizeConfig(clone(defaultConfig)), parseConfigText(JSON.stringify(off)).patch).door.glass,
    link: applyImported(normalizeConfig(clone(defaultConfig)), parseShareValue(encodeConfig(off)).patch).door.glass,
    bootLink: bootState({ hash: '#config=' + encodeConfig(off), storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } }).config.door.glass,
    stored: bootState({ storage: { getItem: (k) => (k === STORAGE_KEY ? JSON.stringify(off) : null), setItem: () => {}, removeItem: () => {} } }).config.door.glass,
    snapshot: configSnapshot(off).door.glass,
  };
  ok(Object.values(kept).every((v) => v === false), 'door.glass = false переживає пресет моделі, режим, автопроєкт, імпорт файлу, посилання, збережений проєкт і знімок журналу', JSON.stringify(kept));

  // REPORT: числа про дверцята без скла (§5 і §7) перераховуються з коду.
  {
    const doc = readApp('REPORT.md').replace(/\s+/g, ' '), nm = (v, d) => v.toFixed(d).replace('.', ',');
    const withG = designInternals(normalizeConfig(clone(defaultConfig))), woG = designInternals(normalizeConfig(off)), b = buildBOM(woG, null, 'uk'), t = b.totals;
    const cut = b.parts.filter((p) => p.cutFromSheet), pcs = cut.reduce((a, p) => a + p.qty, 0), pane = b.parts.find((p) => p.name === 'Дверцята — суцільна панель');
    const bom5 = doc.includes(`(${pane.wCm * 10} × ${pane.hCm * 10} × ${pane.tCm * 10} мм, сталь листа печі)`) && doc.includes(`метал ≈${nm(t.steelMassKg, 1)} кг, скло 0, разом ≈${nm(t.totalMassKg, 1)} кг, площі ≈${nm(t.steelAreaM2, 2)} і ≈${nm(t.cutAreaM2, 2)} м², шви ≈${nm(t.weldMeters, 1)} м; ${b.parts.length} рядків, ${t.partCount} деталей, покупних ${t.purchasedCount}; з листа йде ${cut.length} рядків (${pcs} заготовок)`) && t.glassMassKg === 0;
    ok(bom5, 'REPORT §5: рядок про дверцята без скла (панель, маса, площі, шви, рядки, деталі, заготовки) збігається з buildBOM', JSON.stringify([t, cut.length, pcs]));
    const ratios = [], lean = [];
    for (const pn of PLATE_PRESETS) for (const mode of OPERATION_MODES) {
      // як у застосунку: перемикання режиму перепідбирає внутрішню геометрію (designInternals) - і зі склом, і без нього
      const a = designInternals(applyModePreset(clone(cases[pn]), mode)), x = clone(cases[pn]); x.door.glass = false;
      const c = designInternals(applyModePreset(x, mode)), ra = PhysicsModel.evaluate(a), rc = PhysicsModel.evaluate(c);
      ratios.push(rc.metrics.heatOutputKw / ra.metrics.heatOutputKw);
      if (mode === 'high' && rc.warnings.some((w) => w.code === 'MIX_LEAN') && !ra.warnings.some((w) => w.code === 'MIX_LEAN')) lean.push(pn);
    }
    const kwG = PhysicsModel.evaluate(withG).metrics.heatOutputKw, kwN = PhysicsModel.evaluate(woG).metrics.heatOutputKw;
    const range = `${Math.round(Math.min(...ratios) * 100)}–${Math.round(Math.max(...ratios) * 100)} % від печі зі склом`;
    ok(doc.includes(`потужність за моделлю ${nm(kwN, 2)} кВт проти ${nm(kwG, 2)}`) && doc.includes(range) && lean.length === 10 && doc.includes('у режимі high без скла в усіх 10 пресетах з\'являється `MIX_LEAN`'),
      'REPORT §7: потужність без скла (default medium і діапазон по 10 пресетах × 5 режимів) та MIX_LEAN у high збігаються з моделлю', JSON.stringify([kwG, kwN, range, lean.length]));
  }

  // (6) UI: прапорець у секції дверцят, тексти uk і en. Що без скла вимикається й зникає з екрана, перевіряє браузер.
  const keys = ['doorGlass', 'doorGlassHint', 'airNoGlass', 'phiRichNoWash', 'phiLeanNoWash'];
  ok(/id="doorHingeSide"[\s\S]{0,240}<input type="checkbox" id="doorGlass" data-path="door\.glass"><label for="doorGlass" data-i18n="doorGlass">Скло у дверцятах<\/label><\/div>\s*<div class="hint" data-i18n="doorGlassHint">/.test(readApp('index.html')),
    'UI: прапорець «Скло у дверцятах» і підказка до нього - у секції дверцят');
  ok(['uk', 'en'].every((l) => keys.every((k) => typeof STR[l][k] === 'string' && STR[l][k].length > 5) && !/на скло|to the glass/i.test(STR[l].phiRichNoWash + STR[l].phiLeanNoWash))
    && PROD_TXT && keys.every((k) => STR.uk[k] !== STR.en[k]),
    'i18n: нові ключі є в обох словниках, поради без скла не пропонують повітря на скло', JSON.stringify(keys));

  // (7) Без скла вимір T скла нічого не значить: зауваження TB_TEMP_ORDER немає.
  const hot = { ...defaultConfig.testBurn, glassTempC: 600, stoveTopTempC: 300 };
  const tbCodes = (opts) => checkTestBurnPlausibility(computeTestBurnCore(PhysicsModel.evaluate(cases.default), hot), opts).map((i) => i.code);
  ok(tbCodes().includes('TB_TEMP_ORDER') && tbCodes({ hasGlass: true }).includes('TB_TEMP_ORDER') && !tbCodes({ hasGlass: false }).includes('TB_TEMP_ORDER'),
    'Дверцята без скла: немає зауваження TB_TEMP_ORDER', JSON.stringify([tbCodes(), tbCodes({ hasGlass: false })]));

  // (8) Козирок, що не вміщується (димова полиця зверху, бафль знизу), - не мовчки: зауваження валідатора uk і en.
  const clash = (preset, dh, glass = true) => {
    let c = normalizeConfig(clone(defaultConfig));
    if (preset) c = applyModelPreset(c, preset);
    if (dh) { c.door.heightCm = dh; c.door.preferredHeightCm = dh; }
    c.door.glass = glass;
    return codesOf(designInternals(c)).filter((k) => /^AIRWASH_HITS_/.test(k)).join();
  };
  const range = (preset, code, glass = true) => Array.from({ length: 51 }, (_, i) => i + 20).filter((dh) => clash(preset, dh, glass).includes(code));
  const lowDef = range(null, 'AIRWASH_HITS_BAFFLE'), highDef = range(null, 'AIRWASH_HITS_SHELF'), highWs1 = range('ws1', 'AIRWASH_HITS_SHELF');
  const quiet = [null, ...PLATE_PRESETS].every((p) => clash(p, 0) === '');
  ok(quiet && lowDef.length === 0 && highDef[0] === 56 && highWs1.length === 0 && range(null, 'AIRWASH_HITS_', false).length === 0
    && ['uk', 'en'].every((l) => ['AIRWASH_HITS_SHELF', 'AIRWASH_HITS_BAFFLE'].every((k) => /20/.test(VALIDATION_TXT[l][k]({ door: 20 })) && (l === 'uk' ? /козирок/ : /hood/).test(VALIDATION_TXT[l][k]({ door: 20 })))),
    'Air-wash: козирок у димовій полиці дає зауваження AIRWASH_HITS_SHELF (default від 56 см; у WS-1 автопідбір таких дверцят не ставить); у бафль з типовим бафлем не заходить за жодної висоти дверцят; default і WS-1…WS-10 з їхніми дверцятами та піч без скла - без зауважень', JSON.stringify([quiet, lowDef, highDef[0], highWs1[0]]));
  // Козирок виступає на 25 мм, бафль відступає від передньої панелі на 40 мм і більше: перетин можливий лише з відступом, меншим за виступ
  // (вручну змінений конфіг). Тоді валідатор попереджає - і саме тоді, коли козирок справді перетинає бафль чи плиту над ним у 3D.
  const baffleCase = (gap, bh) => { const c = normalizeConfig(clone(defaultConfig)); c.baffle.frontGapCm = gap; c.baffle.heightCm = bh; const d = designInternals(c, { keepBaffle: true }); return [d.baffle.frontGapCm, d.baffle.heightCm, codesOf(d).includes('AIRWASH_HITS_BAFFLE'), hitsBaffle3d(d)]; };
  const bfc = [baffleCase(2, 66), baffleCase(2, 52), baffleCase(4, 66), baffleCase(10, 66)];
  ok(JSON.stringify(bfc) === '[[2,66,true,true],[2,52,false,false],[4,66,false,false],[10,66,false,false]]',
    'Air-wash: AIRWASH_HITS_BAFFLE збігається з перетином козирка й бафля в 3D (відступ бафля 2 см і бафль 66 см - так; низький бафль чи відступ 4 і 10 см - ні)', JSON.stringify(bfc));
}

// ======== Air-wash: щілина в панелі над дверцятами, заслінка на осі крізь боковини, ручка праворуч (рішення власника за фото прототипу) ========
// Усе нижче міряється по 3D (меші й поворот осі), а не по числах airWashLayout; BOM / DXF звіряються з тими самими мешами.
{
  // Світові (відносно корпусу) межі всіх мешів-коробок і циліндрів вузла; поворот меша враховано лише навколо X (бафль) і Z/X циліндрів.
  const aabb = (root, skip = []) => {
    const out = [];
    const walk = (n, ox, oy, oz) => {
      if (skip.includes(n.name)) return;
      const x = ox + n.position.x, y = oy + n.position.y, z = oz + n.position.z, g = n.geometry;
      if (g instanceof Box) {
        const [w, h, d] = g.args, c = Math.abs(Math.cos(n.rotation.x)), sn = Math.abs(Math.sin(n.rotation.x));
        out.push({ n, name: n.name, x0: x - w / 2, x1: x + w / 2, y0: y - (h * c + d * sn) / 2, y1: y + (h * c + d * sn) / 2, z0: z - (h * sn + d * c) / 2, z1: z + (h * sn + d * c) / 2 });
      }
      for (const k of n.children) walk(k, n === root ? 0 : x, n === root ? 0 : y, n === root ? 0 : z);
    };
    walk(root, 0, 0, 0);
    return out;
  };
  const meet = (a, b) => a.x0 < b.x1 - 1e-6 && a.x1 > b.x0 + 1e-6 && a.y0 < b.y1 - 1e-6 && a.y1 > b.y0 + 1e-6 && a.z0 < b.z1 - 1e-6 && a.z1 > b.z0 + 1e-6;
  // Відстань від внутрішньої грані передньої панелі (z = washZ) вздовж -Z до заслінки; Infinity - промінь її не зустрічає.
  const rayToFlap = (g, x, y, washZ) => {
    const pivot = find(g, 'airWashFlapPivot'), flap = find(g, 'airWashFlap'), a = pivot.rotation.x, c = Math.cos(a), sn = Math.sin(a);
    const toLocal = (py, pz) => [py * c + pz * sn, -py * sn + pz * c];
    const [oy, oz] = toLocal(y - pivot.position.y, washZ - pivot.position.z), [dy, dz] = toLocal(0, -1);
    const [fw, fh, ft] = flap.geometry.args;
    let t0 = -1e-6, t1 = Infinity;
    for (const [o, d, lo, hi] of [[x - pivot.position.x, 0, flap.position.x - fw / 2, flap.position.x + fw / 2], [oy, dy, flap.position.y - fh / 2, flap.position.y + fh / 2], [oz, dz, flap.position.z - ft / 2, flap.position.z + ft / 2]]) {
      if (Math.abs(d) < 1e-12) { if (o < lo - 1e-9 || o > hi + 1e-9) return Infinity; continue; }
      const a1 = (lo - o) / d, a2 = (hi - o) / d;
      t0 = Math.max(t0, Math.min(a1, a2)); t1 = Math.min(t1, Math.max(a1, a2));
    }
    return t0 <= t1 + 1e-9 ? Math.max(0, t0) : Infinity;
  };
  const badSlot = [], badShut = [], badAxle = [], badRodHit = [], badOut = [], badDxf = [], facts = { gapMm: Infinity, mm: [] };
  for (const { label, cfg } of modeCfgs) {
    const at = (pct, shields = false) => { const c = clone(cfg); c.airWash.intakePct = pct; c.visibility.shields = shields; return buildStove(c).group; };
    const g = at(0), t = steel3d(cfg), washZ = cfg.dimensions.depthCm / 2 - t, w = cfg.dimensions.widthCm, h = cfg.dimensions.heightCm, d = cfg.dimensions.depthCm;
    const slot = find(g, 'airWashSlot'), [sw, sh, st] = slot.geometry.args, sx0 = slot.position.x - sw / 2, sx1 = slot.position.x + sw / 2, sy0 = slot.position.y - sh / 2, sy1 = slot.position.y + sh / 2;
    // (1) Щілина: наскрізь у передній панелі, вище дверцят щонайменше на 8 мм, у межах деталі «панель над дверима» й козирка.
    const pivot = find(g, 'doorPivot'), leaf = pivot.children[0];
    const doorTop = Math.max(...boxes(leaf).map((b) => pivot.position.y + leaf.position.y + b.y + b.h / 2));
    facts.gapMm = Math.min(facts.gapMm, Math.round((sy0 - doorTop) * 100) / 10);
    const over = boxes(find(g, 'frontPanel')).filter((b) => b.x === 0).reduce((a, b) => (b.y > a.y ? b : a), { y: -1 });
    const wg = find(g, 'airWashChannel'), { shelf, sl, sr } = hood3d(g);
    const hoodLo = sl.y - sl.h / 2, hoodHi = shelf.y - shelf.h / 2, inner = Math.abs(sr.x - sl.x) / 2 - sl.w / 2;
    if (!(sw >= 10 && sh >= 2 - 1e-9 && sy0 - doorTop >= 0.8 - 1e-9 && Math.abs(st - t) < 0.05)) badSlot.push(`${label}:door gap=${(sy0 - doorTop).toFixed(2)}`);
    if (!(sx0 >= -over.w / 2 + 0.5 && sx1 <= over.w / 2 - 0.5 && sy0 >= over.y - over.h / 2 + 0.2 && sy1 <= over.y + over.h / 2 - 0.2)) badSlot.push(`${label}:panel`);
    if (!(-inner < sx0 && sx1 < inner && hoodLo < sy0 && sy1 < hoodHi)) badSlot.push(`${label}:hood`);
    // (2) 0 %: у кожній точці щілини (з кроком ~1 см по ширині, включно з краями) заслінка прилягає до панелі; 100 % (≈38,7°): щілина відкрита -
    // заслінка ніде її не торкається (біля верхньої кромки 2 мм, біля нижньої 18 мм від панелі; вона працює як відбивач, прямий погляд крізь щілину впирається в неї).
    const nx = Math.ceil(sw), ny = 28;
    const g100 = at(100);
    let nearAll = Infinity, nearLow = Infinity, minPrev = null;
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const x = sx0 + (sw * i) / nx, y = sy0 + (sh * j) / ny;
      const t0 = rayToFlap(g, x, y, washZ), t1 = rayToFlap(g100, x, y, washZ);
      if (!(t0 <= 0.05)) badShut.push(`${label}:closed-open@${x.toFixed(1)},${y.toFixed(2)} t=${t0}`);
      nearAll = Math.min(nearAll, t1); if (j === 0) nearLow = Math.min(nearLow, t1);
    }
    if (!(Math.abs(nearAll - 0.204) < 1e-3 && Math.abs(nearLow - 1.805) < 1e-3)) badShut.push(`${label}:open-near=${nearAll.toFixed(3)}/${nearLow.toFixed(3)}`);
    for (const pct of [0, 25, 50, 75, 100]) {
      const gp = at(pct), m = Math.min(...[sy0, (sy0 + sy1) / 2, sy1].map((y) => rayToFlap(gp, 0, y, washZ)));
      if (minPrev !== null && !(m >= minPrev - 1e-9)) badShut.push(`${label}:not-monotone@${pct}`);
      minPrev = m;
    }
    // (3) Отвір боковини печі, отвір боковинки козирка й вісь у 3D - одна пряма: ті самі (y, z), вісь виходить за обидві боковини, отвір більший за вісь.
    const rod = find(g, 'airWashRod'), r = rod.geometry.args[0], len = rod.geometry.args[2];
    const parts = buildBOM(cfg, null, 'en').parts, sideRow = parts.find((p) => p.name === 'Side panel (L/R)'), washRow = parts.find((p) => p.name === 'Air-wash hood — side plates (L/R)');
    const hs = sideRow.features.find((f) => f.key === 'airWashRod'), hw = washRow.features.find((f) => f.key === 'airWashRod');
    const sides = boxes(find(g, 'shell')?.name === 'shell' ? find(g, 'shell') : g).filter((b) => b.h === h && Math.abs(b.d - d - 2 * shellLipCm(t)) < 1e-9 && Math.abs(b.w - t) < 1e-9);
    if (!hs || !hw || sides.length !== 2) { badAxle.push(`${label}:missing sides=${sides.length}`); continue; }
    for (const sp of sides) { // передня кромка боковини - z = +d/2, низ - y = 0
      const y = sp.y - sp.h / 2 + t + hs.cyMm / 10, z = sp.z + sp.d / 2 - hs.cxMm / 10; // cx - від краю боковини, разом із уступом під шов
      if (Math.abs(y - rod.position.y) > 1e-3 || Math.abs(z - rod.position.z) > 1e-3) badAxle.push(`${label}:side hole (${y.toFixed(3)},${z.toFixed(3)}) rod (${rod.position.y.toFixed(3)},${rod.position.z.toFixed(3)})`);
    }
    for (const sp of [sl, sr]) { // передня кромка боковинки козирка прилягає до панелі
      const y = sp.y - sp.h / 2 + hw.cyMm / 10, z = sp.z + sp.d / 2 - hw.cxMm / 10;
      if (Math.abs(y - rod.position.y) > 1e-3 || Math.abs(z - rod.position.z) > 1e-3 || Math.abs(sp.z + sp.d / 2 - washZ) > 1e-9) badAxle.push(`${label}:hood hole (${y.toFixed(3)},${z.toFixed(3)})`);
    }
    if (!(hs.rMm / 10 > r && hw.rMm / 10 > r && rod.position.x - len / 2 <= -w / 2 - 1 && rod.position.x + len / 2 >= w / 2 + 1 && rod.position.z + r < washZ)) badAxle.push(`${label}:axle-fit`);
    // (4) Вісь не проходить крізь інші деталі (крім боковин і боковинок козирка з отворами): футерування, ізоляція, бафль, полиця, панелі, верх, дверцята, екрани.
    const rodBox = { x0: rod.position.x - len / 2, x1: rod.position.x + len / 2, y0: rod.position.y - r, y1: rod.position.y + r, z0: rod.position.z - r, z1: rod.position.z + r };
    const skip = ['innerChamber', 'thermalZones', 'airWashChannel', 'flowVisualization', 'aeroFlow'];
    for (const sw3 of [false, true]) {
      const gs = at(0, sw3), sh3 = find(gs, 'shell'), all = aabb(sh3, skip).filter((b) => !(Math.abs((b.x1 - b.x0) - t) < 1e-9 && Math.abs((b.y1 - b.y0) - h) < 1e-9));
      if (all.length < 20) badRodHit.push(`${label}:too-few ${all.length}`);
      const rx = find(gs, 'airWashRod'), l3 = rx.geometry.args[2];
      const rb = { ...rodBox, x0: rx.position.x - l3 / 2, x1: rx.position.x + l3 / 2 };
      for (const b of all) if (meet(rb, b)) badRodHit.push(`${label}/${sw3 ? 'shields' : 'plain'}:${b.name || `box ${(b.x1 - b.x0).toFixed(1)}x${(b.y1 - b.y0).toFixed(1)}x${(b.z1 - b.z0).toFixed(1)}`}`);
      // (5) Ручка (важіль і кулька) у всьому ході 0...≈39° (перевірено із запасом до 90°): поза корпусом, вище всього, що є на дверцятах (дверцята повертаються навколо вертикальної осі),
      // не перетинає екранів і з екранами стоїть ЗОВНІ правого екрана (інакше її не взяти рукою).
      const lp = find(gs, 'airWashLeverPivot'), lever = find(gs, 'airWashHandle'), knob = lp.children.find((c) => !(c.geometry instanceof Box)), kr = knob.geometry.args[0];
      const dp = find(gs, 'doorPivot'), lf = dp.children[0];
      const doorHigh = Math.max(...boxes(lf).map((b) => dp.position.y + lf.position.y + b.y + b.h / 2), ...sh3.children.filter((m) => m.name === 'doorHinge').map((m) => m.position.y + m.geometry.args[2] / 2));
      const shields = find(gs, 'heatShield'), shieldBoxes = shields ? aabb(shields) : [];
      if (sw3 !== (shieldBoxes.length > 0)) badOut.push(`${label}:shields-toggle`);
      for (let deg = 0; deg <= 90; deg += 5) {
        const a = deg * Math.PI / 180, spot = (lz) => [lp.position.y - lz * Math.sin(a), lp.position.z + lz * Math.cos(a)];
        const [ly, lzz] = spot(lever.position.z), [ky, kz] = spot(knob.position.z);
        const half = lever.geometry.args[2] / 2, lh = lever.geometry.args[1] / 2;
        const lb = { x0: lp.position.x - lever.geometry.args[0] / 2, x1: lp.position.x + lever.geometry.args[0] / 2, y0: ly - half * Math.sin(a) - lh * Math.cos(a), y1: ly + half * Math.sin(a) + lh * Math.cos(a), z0: lzz - half * Math.cos(a) - lh * Math.sin(a), z1: lzz + half * Math.cos(a) + lh * Math.sin(a) };
        const kb = { x0: lp.position.x - kr, x1: lp.position.x + kr, y0: ky - kr, y1: ky + kr, z0: kz - kr, z1: kz + kr };
        for (const q of [lb, kb]) {
          if (!(q.x0 >= w / 2 + 0.3)) badOut.push(`${label}:into-body@${deg}`);
          if (!(q.y0 > doorHigh)) badOut.push(`${label}:door@${deg} ${q.y0.toFixed(2)}<=${doorHigh.toFixed(2)}`);
          if (shieldBoxes.some((b) => meet(q, b))) badOut.push(`${label}:shield-hit@${deg}`);
          const right = shieldBoxes.filter((b) => b.x0 > w / 2 && b.y1 - b.y0 > 10);
          if (sw3 && !(right.length === 1 && q.x0 >= right[0].x1 + 0.3)) badOut.push(`${label}:behind-shield@${deg}`);
        }
      }
      if (!(rx.position.x + l3 / 2 >= lp.position.x + lever.geometry.args[0] / 2 - 1e-9)) badOut.push(`${label}:lever-off-axle`);
      const rowAxle = buildBOM((() => { const c = clone(cfg); c.visibility.shields = sw3; return c; })(), null, 'en').parts.find((p) => p.name === 'Air-wash damper axle (Ø8 rod)');
      if (Math.abs(rowAxle.wCm - l3) > 0.0501) badOut.push(`${label}:axle-bom ${rowAxle.wCm} 3d=${l3}`);
      if (!sw3 && (rx.position.x !== 0 || Math.abs(l3 - w - 4) > 1e-9)) badOut.push(`${label}:plain-axle`);
    }
    // (6) Козирок із боковинками не перетинає бафль, його вогнетривку плиту й димову полицю (пресети з їхніми дверцятами).
    const sh4 = find(g, 'shell'), others = [find(sh4, 'bafflePlate'), find(sh4, 'refractoryRoof'), find(sh4, 'smokeHood')].filter(Boolean).flatMap((m) => aabb({ children: [m], position: { x: 0, y: 0, z: 0 }, name: '' }));
    const hoodBoxes = aabb({ children: [...find(g, 'airWashHood').children, ...wg.children.filter((m) => m.name === 'airWashHoodSide')], position: { x: 0, y: 0, z: 0 }, name: '' });
    if (others.length !== 3 || hoodBoxes.length !== 4 || hoodBoxes.some((q) => others.some((o) => meet(q, o)))) badRodHit.push(`${label}:hood-vs-baffle(${others.length}/${hoodBoxes.length})`);
    // (7) DXF: щілина, всі чотири отвори під вісь і лінія згину козирка розкладені, нічого не пропущено й не винесено в OVERSIZE.
    const { layout, text } = buildDXFExport(cfg);
    const placed = layout.sheets.flatMap((s) => s.placements), count = (key) => placed.reduce((a, q) => a + q.features.filter((f) => f.key === key).length, 0);
    const hoodRow = parts.find((p) => p.name === 'Air-wash hood (bent)');
    if (count('airWashSlot') !== 1 || count('airWashRod') !== 4 || count('airWashBend') !== 1 || layout.warnings.some((q) => /^airWash/.test(q.key || '')) || /WARN [^\n]*airWash/.test(text) || [sideRow, washRow, hoodRow].some((p) => layout.oversize.some((o) => o.no === p.no))) badDxf.push(`${label}:slot=${count('airWashSlot')} rod=${count('airWashRod')} bend=${count('airWashBend')}`);
  }
  const nm = `${modeCfgs.length} конфігів (default і WS-1…WS-10 × 5 режимів × 2 виходи)`;
  ok(modeCfgs.length === modeTotal && badSlot.length === 0 && facts.gapMm >= 8, `Air-wash 3D: щілина (не менше 20 мм заввишки) вище дверцят щонайменше на ${facts.gapMm} мм, у межах деталі «панель над дверима» й козирка - ${nm}`, JSON.stringify(badSlot.slice(0, 4)));
  ok(badShut.length === 0, `Air-wash 3D: 0 % - заслінка прилягає до панелі в кожній точці щілини; 100 % - не торкається щілини ніде (2 мм біля верхньої кромки, 18 мм біля нижньої); хід монотонний - ${nm}`, JSON.stringify(badShut.slice(0, 4)));
  ok(badAxle.length === 0, `Air-wash: отвір у боковині печі, отвір у боковинці козирка й вісь у 3D - одна пряма; вісь Ø8 виходить за обидві боковини - ${nm}`, JSON.stringify(badAxle.slice(0, 4)));
  ok(badRodHit.length === 0, `Air-wash: вісь не проходить крізь інші деталі (також з тепловими екранами), козирок не перетинає бафль і димову полицю - ${nm}`, JSON.stringify(badRodHit.slice(0, 4)));
  ok(badOut.length === 0, `Air-wash: ручка в усьому ході праворуч від корпусу, вище дверцят і петель, а з тепловими екранами - зовні правого екрана; довжина осі в BOM = 3D - ${nm}`, JSON.stringify(badOut.slice(0, 4)));
  ok(badDxf.length === 0, `Air-wash DXF: щілина (1), отвори під вісь (4) і лінія згину козирка (1) розкладені без пропусків - ${nm}`, JSON.stringify(badDxf.slice(0, 4)));
}

// ВІДОМІ обмеження air-wash і упора (не виправлені): числа для REPORT §11.
{
  const overHood = (c) => { const gg = buildStove(c).group, smoke = find(gg, 'smokeHood'); return Math.max(...hood3d(gg).all.map((b) => b.y + b.h / 2)) - (smoke.position.y - smoke.geometry.args[1] / 2); };
  const doorCfg = (preset, dh) => { let c = normalizeConfig(clone(defaultConfig)); if (preset) c = applyModelPreset(c, preset); c.door.heightCm = dh; c.door.preferredHeightCm = dh; return designInternals(normalizeConfig(c)); };
  const firstHit = (preset) => {
    for (let dh = 20; dh <= 70; dh++) { const c = doorCfg(preset, dh); if (overHood(c) > 0) return { dh, valid: validateConfig(c).valid }; }
    return null;
  };
  // Бафль: козирок виступає менше, ніж бафль відступає від панелі, тож у жодній готовій моделі за жодної висоти дверцят не перетинає його
  // (default - перевірено по 3D, WS-1…WS-10 - валідатором, який збігається з 3D, див. вище).
  const hits = []; for (let dh = 20; dh <= 70; dh++) if (hitsBaffle3d(doorCfg(null, dh))) hits.push(dh);
  const presetHits = PLATE_PRESETS.flatMap((p) => Array.from({ length: 51 }, (_, i) => i + 20).filter((dh) => validateConfig(doorCfg(p, dh)).warnings.some((w) => w.code === 'AIRWASH_HITS_BAFFLE')).map((dh) => `${p}:${dh}`));
  // Повітря: модель фізики вважає відкриту щілину = ширина дверцят × slotWidthPct × gapCm × intake, прорізано - slotW × 1,4 см.
  const ratio = (cfg) => { const a = buildBOM(cfg, null, 'en').parts.find((p) => /above door/.test(p.name)).features.find((f) => f.key === 'airWashSlot'); return PhysicsModel.evaluate(cfg).metrics.airWashOpeningAreaCm2 / ((a.wMm * a.hMm) / 100); };
  const def = (mode) => modeCfgs.find((m) => m.pn === 'default' && m.mode === mode && m.outlet === 'top').cfg;
  const air = Object.fromEntries(['start-up', 'high'].map((mode) => {
    const c = def(mode), all = matrixCfgs.filter((m) => m.mode === mode).map((m) => ratio(m.cfg));
    return [mode, { gap: c.airWash.gapCm, intake: c.airWash.intakePct, heightPct: Math.round((c.airWash.gapCm * c.airWash.intakePct / 100 / AIR_WASH_SLOT_H_CM - 1) * 100), model: Math.round(PhysicsModel.evaluate(c).metrics.airWashOpeningAreaCm2), cut: Math.round((PhysicsModel.evaluate(c).metrics.airWashOpeningAreaCm2) / ratio(c)), areaPct: Math.round((ratio(c) - 1) * 100), maxPct: Math.round((Math.max(...all) - 1) * 100), minPct: Math.round((Math.min(...all) - 1) * 100) }];
  }));
  const otherModes = ['low', 'medium', 'overnight'].every((mode) => matrixCfgs.filter((m) => m.mode === mode).every((m) => ratio(m.cfg) < 1));
  const narrow = normalizeConfig(clone(defaultConfig)); Object.assign(narrow.dimensions, { widthCm: 30, depthCm: 30, heightCm: 60 }); Object.assign(narrow.door, { widthCm: 55, heightCm: 55, preferredWidthCm: 55, preferredHeightCm: 55 }); narrow.materials.steelThicknessMm = 3;
  const nc = designInternals(normalizeConfig(narrow)), ns = boxes(find(buildStove(nc).group, 'airSystems')).find((b) => b.name === 'primaryStop');
  // Прохід за заслінкою за геометрією 3D: найменша відстань від нижньої кромки щілини (на внутрішній грані панелі) до заслінки (мм).
  const throatMm = (pct) => {
    const c = clone(def('medium')); c.airWash.intakePct = pct;
    const g = buildStove(c).group, slot = find(g, 'airWashSlot'), pivot = find(g, 'airWashFlapPivot'), flap = find(g, 'airWashFlap'), a = pivot.rotation.x;
    const py = slot.position.y - slot.geometry.args[1] / 2, pz = c.dimensions.depthCm / 2 - steel3d(c), [, fh, ft] = flap.geometry.args;
    let m = Infinity;
    for (let i = 0; i <= 2000; i++) for (const k of [-0.5, 0.5]) {
      const ly = flap.position.y - fh / 2 + (fh * i) / 2000, lz = flap.position.z + k * ft;
      m = Math.min(m, Math.hypot(pivot.position.y + ly * Math.cos(a) - lz * Math.sin(a) - py, pivot.position.z + ly * Math.sin(a) + lz * Math.cos(a) - pz));
    }
    return round(m * 10, 1);
  };
  const throat = Object.fromEntries(['overnight', 'medium', 'start-up'].map((mode) => [mode, { intake: def(mode).airWash.intakePct, mm: throatMm(def(mode).airWash.intakePct), modelMm: round(def(mode).airWash.gapCm * def(mode).airWash.intakePct / 10, 1) }]));
  facts.open = { throat, full: throatMm(100), hitDefault: firstHit(null), hitWs1: firstHit('ws1'), baffle: { def: hits.length, presets: presetHits }, air, otherModes, narrowStopMm: ns ? round(-(ns.y - ns.h / 2) * 10, 1) : null, narrowValid: validateConfig(nc).valid };
}

// ---- REPORT, README, AGENTS: числа про вузли в тексті - ті самі, що в коді ----
{
  const report = readApp('REPORT.md'), readme = readApp('README.md'), agents = readApp('AGENTS.md'), sec11 = report.slice(report.indexOf('## 11. Фаза 4'));
  const s11 = sec11.replace(/\s+/g, ' '), nm = (v, d) => v.toFixed(d).replace('.', ','), cfgD = designInternals(normalizeConfig(clone(defaultConfig)));
  // §11: ВІДКРИТЕ (air-wash: чим модель відрізняється від щілини, що не спроєктовано, де короб заважає) - числа з коду.
  const op = facts.open, o11 = s11.slice(s11.indexOf('**Відкрите, потрібне рішення власника.**')), up = op.air['start-up'], hi = op.air.high, th = op.throat;
  ok(o11.length > 100 && op.otherModes && up.gap === 2.4 && up.intake === 85 && hi.gap === 2 && hi.intake === 80
    && up.heightPct > 0 && hi.heightPct < 0 && up.areaPct > 0 && hi.areaPct < 0 && up.minPct < 0 && up.maxPct > 0 && hi.maxPct < 0
    && o11.includes(`у start-up це ${nm(up.gap, 1)} см × ${up.intake} %, тобто на ${up.heightPct} % вище за прорізані ${nm(AIR_WASH_SLOT_H_CM, 1)} см, у high ${nm(hi.gap, 1)} см × ${hi.intake} % — на ${-hi.heightPct} % нижче`)
    && o11.includes(`за площею (разом із різницею ширини) в default у start-up на ${up.areaPct} % більше (${up.model} проти ${up.cut} см²), у high на ${-hi.areaPct} % менше (${hi.model} проти ${hi.cut} см²); у WS-1…WS-10 у start-up від −${-up.minPct} до +${up.maxPct} %, у high на ${-hi.maxPct}–${-hi.minPct} % менше`)
    && o11.includes(`при ${th.overnight.intake} % (overnight) прохід уже ${nm(th.overnight.mm, 1)} мм (модель бере ${nm(th.overnight.modelMm, 1)} мм), при ${th.medium.intake} % (medium) ${nm(th.medium.mm, 1)} мм (модель ${nm(th.medium.modelMm, 1)} мм), при ${th['start-up'].intake} % (start-up) ${nm(th['start-up'].mm, 1)} мм (модель ${nm(th['start-up'].modelMm, 1)} мм)`)
    && o11.includes(`Повністю відкрита (100 %) — ${nm(op.full, 1)} мм, а не всі 20 мм щілини`) && op.full < 15 && th.overnight.mm > th.overnight.modelMm && th['start-up'].mm < th['start-up'].modelMm,
  'REPORT §11: модель проти щілини - на скільки модель припускає більше повітря (start-up, high; висота й площа) і прохід за заслінкою в інших режимах та при 100 % - збігається з кодом', JSON.stringify({ air: op.air, throat: th, full: op.full }));
  ok(/Вихід козирка донизу відкритий на всю глибину \(22 мм\), це не вузьке сопло/.test(o11) && /Підшипників осі не спроєктовано/.test(o11) && /два упорні кільця/.test(o11)
    && !/не входять у метри зварювання/.test(o11)
    && Object.keys(buildWeldPlan(cfgD).byPart).length >= 5 && ['Напрямні primary-заслінки (Л/П)', 'Упор primary-заслінки (нижній)', 'Air-wash заслінка (флоп)'].every((n) => buildWeldPlan(cfgD).byPart[n] > 0)
    && op.baffle.def === 0 && op.baffle.presets.length === 0 && o11.includes('У бафль козирок не заходить за жодної висоти дверцят (20…70 см; default і WS-1…WS-10)')
    && o11.includes('бафль нижче верху дверцят, тому козирок опиняється над бафлем, на шляху диму') && o11.includes('Це власник обговорить окремо; у залізі не випробувано.'),
  'REPORT §11: не спроєктовано підшипники осі (осьове положення тримають кільця); шви напрямних, упора й заслінки в плані швів; вихід козирка не сопло; у бафль козирок не заходить, але стоїть над ним на шляху диму (відкрите)', JSON.stringify(op.baffle));
  ok(op.hitDefault && op.hitDefault.valid && !op.hitWs1 && designInternals((() => { const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws1'); c.door.preferredHeightCm = 40; return c; })()).door.heightCm === 22
    && s11.includes(`у default з висотою дверцят від ${op.hitDefault.dh} см; у WS-1 автопідбір вищих за 22 см не ставить`)
    && op.narrowValid && op.narrowStopMm < 0 && s11.includes(`а з §13 стоїть на ${nm(-op.narrowStopMm, 1)} мм вище`) && s11.includes('Не вистачає його лише корпусам заввишки 40 см')
    && !/безпечн\S* закрив/i.test(s11) && !/щілин\S* на всю ширину/i.test(report + readme) && !/суцільна щілина над\s+склом/.test(report),
  'REPORT §11: з яких дверцят козирок air-wash заходить у димову полицю (конфіг лишається чинним) і місце упора у вузькій печі збігаються з кодом; неправдивих тверджень про щілину немає', JSON.stringify(op));
  // Застарілих тверджень про непрацюючий air-wash у документах немає; нова конструкція описана.
  const allDocs = `${report} ${readme} ${agents}`.replace(/\s+/g, ' ');
  ok(!/повітрю (в кожух )?немає звідки зайти|вхід повітря не спроєкт|не є робочим|нинішньому вигляді не працює|такому вигляді не працює|намальован\S* в 3D щілин|щілина в 3D лише намальована|смуга всередині кожуха|Air-wash бокова ручка \+ тяга|Щілину air-wash не ріжемо/i.test(allDocs)
    && /щілин\S* 20 мм/.test(report) && /щілин\S* 20 мм/.test(readme) && !/прорізана щілина 14 мм|щілина \*\*14 мм|сталою — 14 мм/.test(allDocs) && /вісь Ø8/i.test(report) && /вісь Ø8/i.test(readme) && /HEAT_SHIELD_OFFSET_CM/.test(agents),
  'REPORT, README, AGENTS: застарілих тверджень («вхід не спроєктований», смуга всередині кожуха) немає; щілина 20 мм, вісь Ø8 і константа екрана описані');
}
