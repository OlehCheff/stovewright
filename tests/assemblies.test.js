// Вузли печі: 3D і специфікація беруть розміри з тих самих функцій config.js, рухомі деталі ходять, нічого не перетинається.
// Лише цей файл: node tests/assemblies.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, round, PLATE_PRESETS, stoveCases, stoveMatrix, gateStoves, readApp, UI, threeStub, find, boxes, steel3d } from './helper.mjs';
import { PhysicsModel } from '../js/physics-model.js';
import {
  BAFFLE_FRAME, baffleFrameLayout, MODEL_PRESETS, defaultConfig, OPERATION_MODES, normalizeConfig, doorOpening, tubeDoorLayout, rearOutletLayout,
  flueAxisZ, secondaryHolePattern, shellLipCm, shellWeldA, cleanoutPortLayout, primaryOvalLayout, primaryGateLiftCm, airWashLayout, intakeSlideLayout,
  bottomIntakeGeometry, applyModelPreset, validateConfig, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { bomGeometry, buildBOM, bomToCsv, buildDXF, buildDrawingSVG } from '../js/bom.js';
import { buildCutLayout } from '../js/cutlayout.js';
import { ISO2768_M, tolFor } from '../js/production.js';
import { PROD_TXT, WARN_TXT, VALIDATION_TXT } from '../js/i18n.js';

// Числа вузлів, які потім звіряємо з текстом REPORT.
const facts = {}, cases = stoveCases(), matrixCfgs = stoveMatrix(), gateCfgs = gateStoves();

const { buildStove, Box } = await threeStub();
// Кожна деталь 3D має скінченні розмір, місце й кут: деталь із NaN three.js мовчки не малює (так зникали дверцята з планок).
{
  const lost = []; let seen = 0;
  const variants = { plain: () => {}, rear: (c) => { c.chimney.outlet = 'rear'; }, noGlass: (c) => { c.door.glass = false; }, burners: (c) => { c.combustion.catalyst.enabled = true; c.combustion.tertiary.enabled = true; }, shields: (c) => { c.visibility.shields = true; } };
  for (const name of Object.keys(MODEL_PRESETS)) for (const [label, change] of Object.entries(variants)) {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name); change(c);
    buildStove(designInternals(normalizeConfig(c))).group.traverse((o) => {
      const t = [o.position, o.rotation, o.scale].flatMap((v) => [v.x, v.y, v.z]), g = o.geometry ? o.geometry.args.slice(0, /Box/.test(o.geometry.constructor.name) ? 3 : 1) : [];
      seen++; if (![...t, ...g].every(Number.isFinite) || g.some((v) => v <= 0)) lost.push(`${name}/${label}:${o.name || '-'}`);
    });
  }
  ok(seen > 5000 && lost.length === 0, '3D: кожна деталь кожної моделі має скінченні розмір, місце й кут (пряма, зад, без скла, допалювачі, екрани)', JSON.stringify([seen, lost.slice(0, 6)]));
}
// Старі моделі: деталі стають на місце й не заходять одна в одну - від WS-1 до WS-10 і на крайніх розмірах.
{
  const { stripDoorLayout, STRIP_DOOR, primaryGateRoomCm, plateLiningLayout, secondaryRiserLayout, plateBaffleLayout, primaryOvalLayout, bottomIntakeGeometry, intakeSlideLayout } = await import('../js/config.js');
  const cases = Object.keys(MODEL_PRESETS).map((n) => [n, applyModelPreset(normalizeConfig(clone(defaultConfig)), n)]);
  for (const [w, dd, h] of [[30, 30, 60], [46, 43, 47], [60, 50, 40], [60, 80, 90], [120, 50, 80], [140, 50, 80], [140, 120, 180]]) {
    const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: w, depthCm: dd, heightCm: h }); cases.push([`${w}x${dd}x${h}`, c]);
  }
  const bad = [], D0 = stripDoorLayout; let n = 0, notches = 0;
  for (const [name, raw] of cases) {
    const c = designInternals(normalizeConfig(raw)); if (c.baffle.type === 'frame' || c.door.type === 'tube') continue; n++;
    const s = c.materials.steelThicknessMm / 10, must = (cond, what) => { if (!cond) bad.push(`${name}: ${what}`); };
    const P = secondaryHolePattern(c), R = secondaryRiserLayout(c), face = R.x - R.chW / 2, end = P.tubeLenCm / 2;
    must(end >= face + 0.8 && end <= R.x + R.chW / 2 - 0.3 - 0.4, 'кінець труби стоїть у перемичці й має куди рости');
    must((P.perRow - 1) * P.pitchCm / 2 + P.diaCm / 2 < face, 'усі отвори між перемичками');
    const T = D0(c, s); must(T.lever.q - T.lever.t / 2 >= T.glassQ + STRIP_DOOR.glassTCm / 2 + STRIP_DOOR.tapeCm + STRIP_DOOR.clipT + 0.5, 'важіль іде над головками гвинтів притисків');
    must(primaryGateRoomCm(c, s) >= (c.dimensions.heightCm > 40 ? 0 : -0.5), `заслінка повітря до дров піднімається повністю (${round(primaryGateRoomCm(c, s), 2)})`);
    const L = plateLiningLayout(c), B = plateBaffleLayout(c, s), under = B.yCm - s / 2 * Math.cos(B.a) - B.lenCm / 2 * Math.abs(Math.sin(B.a));
    must(L.linerTopY <= under - 0.1, 'футерування нижче за бафль'); must(R.y0 + R.lenCm + 0.3 <= under - 0.3, 'заглушка стояка нижче за бафль'); must(!L.notch || L.rearBrick.w / 2 - (L.rearNotch?.w || 0) <= face, 'задня цегла не заходить у перемички');
    if (L.rearNotch) notches++;
    const O = primaryOvalLayout(c, s), I = intakeSlideLayout(bottomIntakeGeometry(c)); must(!I || O.stopYCm - O.stopHCm / 2 >= I.upCm + 0.1, 'упор заслінки над плитою нижнього входу');
    const D = stripDoorLayout(c, s), edge = D.doorW / 2, leverEnd = D.lever.x + D.lever.w / 2, lipIn = D.catch.x + D.catch.t / 2 - D.catch.lip;
    must(D.hinge.x - STRIP_DOOR.hingeRCm >= edge - 1e-9 && D.hinge.x + STRIP_DOOR.hingeRCm <= c.dimensions.widthCm / 2, 'петля збоку від рами й на стінці');
    must(leverEnd - lipIn >= 0.8 - 1e-9 && lipIn >= edge + 0.4, 'важіль заходить за скобу, скоба не чіпляє раму');
    // Важіль крутиться на осі: ручку піднімають до середини дверцят, кінець іде вниз. Верхній кут не чіпляє стояк, верхній край опускається нижче за полицю.
    const up = D.catch.x - D.catch.t / 2 - D.mount.x, lip = lipIn - D.mount.x, low = D.catch.y - D.catch.w / 2, end2 = leverEnd - D.mount.x;
    const turn = (Math.atan2(-low, lip) + Math.asin(Math.min(1, D.lever.holeY / Math.hypot(lip, low)))) * 180 / Math.PI;
    must(Math.hypot(end2, D.lever.holeY) <= up - 0.4 && Math.hypot(lip, low) > D.lever.holeY && turn < 95, `важіль виходить з-під полиці скоби й не впирається в стояк (${round(turn, 0)}°)`);
    must(D.catch.out - D.catch.t > D.lever.q + D.lever.t / 2 && D.catch.x + D.catch.t / 2 <= c.dimensions.widthCm / 2 + 1e-9 && D.clips % 2 === 0, 'полиця скоби перед важелем, скоба на стінці');
    const g = buildStove(c).group;
    must(['latchLever', 'latchPivot', 'handleMount', 'doorCatch', 'doorCatchTongue', 'hingePad'].every((k) => find(g, k)), 'засувка й петлі є в 3D');
  }
  ok(n === cases.length - 1 && notches >= 4 && bad.length === 0, 'Старі моделі: труба, отвори, футерування, упор заслінки, петлі й засувка стають на місце без перетинів (WS-1…WS-10 і крайні розміри)', JSON.stringify([n, notches, bad.slice(0, 6)]));
  const wide = normalizeConfig(clone(defaultConfig)); wide.door.widthCm = 68;
  ok(validateConfig(wide).errors.some((e) => e.code === 'DOOR_TOO_WIDE') && Math.abs(stripDoorLayout(wide, 0.5).doorW - 62.4) < 1e-9, 'Дверцята з планок: збоку між рамою й швом боковини лишається 2,8 см стінки під петлі й скобу');
  const wp = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws3p')), strip = buildBOM(wp, null, 'uk').parts.find((r) => r.name === 'Смуги під бафль на бокових стінках (Л/П)');
  ok(/верх за 453 мм від низу бокової панелі ззаду й за 530 мм спереду/.test(strip.note), 'Прототип: висоти смуг під бафль відкладають від низу бокової панелі, як на затвердженому аркуші 6 (453 і 530 мм)', strip.note);
}

// ======================= Нова конструкція: порожнистий бафль (baffle.type 'frame') і дверцята з труби (door.type 'tube') =======================
{
  const DRAW_TXT_CHECK = { uk: ['309L', 'лінійкою'], en: ['309L', 'straightedge'] };
  const design = (pn, f = () => {}) => { const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), pn); f(c); return designInternals(normalizeConfig(c)); };
  const both = (c) => { c.baffle.type = 'frame'; c.door.type = 'tube'; };
  const steelOf = (c) => Math.min(c.materials.steelThicknessMm / 10, c.dimensions.widthCm / 6, c.dimensions.depthCm / 6, c.dimensions.heightCm / 8);
  const proto = design('ws3p'), mm = (v) => Math.round(v * 10);
  const partsOf = (c, l = 'uk') => buildBOM(c, null, l).parts;
  // Затверджене креслення прототипу (2026-12-25), мм: назва -> [шт., розміри, товщина]. Труби - довга сторона косого різу.
  const DRAWING = {
    'Бафль — стояк (Л/П)': [2, 120, 474, 3], 'Бафль — бокова труба (Л/П)': [2, 120, 252, 3], 'Бафль — передня труба з отворами': [1, 120, 508, 3], 'Бафль — заглушки передньої труби': [2, 30, 30, 3],
    'Бафль — бокові полички (Л/П)': [2, 201, 20, 4], 'Бафль — задня поличка': [1, 454, 30, 4], 'Бафль — передня поличка': [1, 454, 30, 4], 'Бафль — тавр, низ': [1, 198, 40, 4], 'Бафль — тавр, ребро': [1, 246, 30, 4],
    'Бафль — плита знімної половинки': [2, 214, 240, 4], 'Бафль — бортики половинок': [4, 214, 15, 4], 'Смуги під бафль на бокових стінках (Л/П)': [2, 248, 20, 4],
    'Дверцята — труба рами гориз. (верх/низ)': [2, 160, 280, 3], 'Дверцята — труба рами верт. (Л/П)': [2, 160, 280, 3], 'Скло дверцят': [1, 220, 220, 4], 'Дверцята — притиски скла (гнуті, Л/П)': [2, 160, 23, 1.5],
    'Дверцята — важіль': [1, 54, 40, 4], 'Дверцята — скоба (гнута)': [1, 79, 30, 4], 'Ребро над дверцятами': [1, 276, 20, 4], 'Air-wash козирок (гнутий)': [1, 290, 66, 3], 'Air-wash заслінка (флоп)': [1, 270, 29, 3],
    'Дверцята — упор важеля (пруток Ø8)': [1, 8, 8, 8], 'Шамот — поріг': [1, 394, 26, 30],
    'Нижній вхід — плита з щілиною': [1, 100, 60, 3], 'Нижній вхід — прокладки напрямних': [2, 100, 9, 4], 'Нижній вхід — накладки напрямних': [2, 100, 14, 3], 'Нижній вхід — повзун + ручка': [1, 50, 40, 3],
    'Primary — 2 овальні отвори + заслінка': [1, 231, 32, 3], 'Primary — пружинні смужки заслінки': [2, 70, 4, 0.5], 'Дверцята — скляна стрічка': [1, 1240, 10, 2], 'Дверцята — упори під скло': [2, 20, 8, 4],
    'Нижній вхід — канал поздовжній': [1, 160, 421, 3], 'Нижній вхід — колектор поперечний': [1, 160, 522, 3],
  };
  const uk = partsOf(proto), badD = Object.entries(DRAWING).filter(([n, [q, w, h, t]]) => { const p = uk.find((r) => r.name === n); return !p || p.qty !== q || mm(p.wCm) !== w || mm(p.hCm) !== h || Math.abs(p.tMm - t) > 1e-6; }).map(([n]) => n);
  const holes = uk.find((p) => /передня труба з отворами/.test(p.name)), air = uk.find((p) => /під дверима/.test(p.name)).features.filter((f) => f.key === 'primaryOval');
  ok(badD.length === 0 && /24×Ø5 мм/.test(holes.note) && /клин 18°/.test(holes.note) && /2 вікна 24×24 мм у задній грані/.test(holes.note) && /17 мм/.test(holes.note) && air.length === 2 && air.every((f) => f.type === 'slot' && mm(f.wMm / 10) === 95 && mm(f.hMm / 10) === 20) && air[1].cxMm - air[0].cxMm === 124,
    `WS-3 прототип: ${Object.keys(DRAWING).length} деталей бафля, дверцят, каналу, козирка й порога мають розміри затвердженого креслення; 24 отвори Ø5 з кроком 17 мм`, JSON.stringify([badD, holes.note, air]));

  // Конфіги для геометрії: прототип і нова конструкція на всіх моделях, обидва виходи, петлі з обох боків, зі склом і без.
  const newCfgs = [['ws3p', proto]];
  for (const pn of PLATE_PRESETS) newCfgs.push([`${pn}+frame+tube`, design(pn, both)], [`${pn}+frame/rear`, design(pn, (c) => { c.baffle.type = 'frame'; c.chimney.outlet = 'rear'; })], [`${pn}+tube/right/noglass`, design(pn, (c) => { c.door.type = 'tube'; c.door.hingeSide = 'right'; c.door.glass = false; })]);
  newCfgs.push(['ws3p/rear/right', design('ws3p', (c) => { c.chimney.outlet = 'rear'; c.door.hingeSide = 'right'; })], ['ws3p/noglass', design('ws3p', (c) => { c.door.glass = false; })]);
  const allBoxes = (root) => { const o = []; root.traverse((n) => { if (n.geometry instanceof Box) o.push({ name: n.name, d: [...n.geometry.args].slice(0, 3).sort((a, b) => a - b), node: n }); }); return o; };
  const near1mm = (a, b) => Math.abs(a - b) <= 0.0501;
  // 3D = BOM: кожна листова деталь нової конструкції є в 3D у тій самій кількості й тих самих розмірів (порівнюються як набір трьох сторін).
  const SHEET3D = { 'Бафль — бокові полички (Л/П)': 'baffleSideLedge', 'Бафль — задня поличка': 'baffleRearLedge', 'Бафль — передня поличка': 'baffleFrontLedge', 'Бафль — тавр, низ': 'baffleTee', 'Бафль — тавр, ребро': 'baffleTeeWeb', 'Бафль — плита знімної половинки': 'baffleTrayPlate', 'Бафль — бортики половинок': 'baffleTrayLip', 'Бафль — заглушки передньої труби': 'baffleFrontCap', 'Смуги під бафль на бокових стінках (Л/П)': 'baffleWallStrip',
    'Скло дверцят': 'doorGlass', 'Дверцята — суцільна панель': 'doorPanel', 'Дверцята — упори під скло': 'doorGlassStop', 'Дверцята — важіль': 'doorLever', 'Ребро над дверцятами': 'doorRib' };
  const bad3 = [], badH = [], badTray = [], badGap = [], tubes = [['Бафль — стояк (Л/П)', 'baffleRiser'], ['Бафль — бокова труба (Л/П)', 'baffleSideTube'], ['Бафль — передня труба з отворами', 'baffleFrontTube']];
  for (const [label, c] of newCfgs) {
    const g = buildStove(c).group, parts = partsOf(c), bx = allBoxes(g), row = (n) => parts.find((p) => p.name === n);
    for (const [name, node] of Object.entries(SHEET3D)) {
      const p = row(name), seen = bx.filter((b) => b.name === node);
      if (!p ? seen.length : seen.length !== p.qty || !seen.every((b) => [p.wCm, p.hCm, p.tMm / 10].sort((x, y) => x - y).every((v, i) => near1mm(v, b.d[i])))) bad3.push(`${label}:${node} ${p ? `bom ${p.qty}x${p.wCm}x${p.hCm}x${p.tMm}` : 'no row'} 3d ${JSON.stringify(seen[0]?.d)}x${seen.length}`);
    }
    if (c.baffle.type !== 'frame') continue;
    for (const [name, node] of tubes) {
      const found = []; g.traverse((n) => { if (n.name === node) found.push(n); });
      const p = row(name), len = (n) => Math.max(...allBoxes(n).map((b) => b.d[2]));
      if (found.length !== p.qty || !found.every((n) => near1mm(len(n), p.hCm))) bad3.push(`${label}:${node} ${found.map(len)} bom ${p.hCm}`);
    }
    // Повітря - лише вниз: вісь кожного отвору прямовисна, отвір стоїть під передньою трубою і в її межах, ближче до задньої стінки, ніж дверцята.
    const L = baffleFrameLayout(c), hs = []; g.traverse((n) => { if (n.name === 'baffleHole') hs.push(n); });
    const front = L.at(L.SF, 0), back = L.at(L.SF - L.T, 0);
    if (hs.length !== c.secondaryAir.holeCount || hs.length !== L.holes.count || !hs.every((n) => n.rotation.x === 0 && n.rotation.z === 0 && n.position.z > back.z && n.position.z < front.z && n.position.y > back.y - 1e-9 && n.position.y < front.y + 1e-9 && Math.abs(n.position.x) + n.geometry.args[0] < L.frontLen / 2)) badH.push(label);
    if (!(L.at(L.SF, 0).y > L.at(0, 0).y) || L.at(L.SF, 0).z <= L.at(0, 0).z) badH.push(`${label}:slope`);
    // Половинка проходить крізь отвір дверцят шириною, лежить на поличках щонайменше на 5 мм; рама не ширша за корпус і не торкається кришки.
    const o = doorOpening(c, steelOf(c));
    if (!(L.tray.w < o.openingW) || L.tray.bearingCm < 0.5 - 1e-9) badTray.push(`${label} tray=${L.tray.w} opening=${o.openingW}`);
    if (!(L.fits && L.clearTopCm >= BAFFLE_FRAME.topClearFitCm && L.gapSide > 0 && L.riserX + L.T / 2 < c.dimensions.widthCm / 2 - steelOf(c))) badGap.push(label);
  }
  ok(bad3.length === 0, `Нова конструкція: 3D = BOM (кількість і розміри) у ${newCfgs.length} конфігах`, JSON.stringify(bad3.slice(0, 5)));
  ok(badH.length === 0, 'Порожнистий бафль: отвори дивляться рівно вниз із передньої труби (не до дверцят), передній край вищий за задній', JSON.stringify(badH.slice(0, 5)));
  ok(badTray.length === 0 && badGap.length === 0, 'Порожнистий бафль: знімні половинки проходять крізь дверцята й лежать на поличках від 5 мм; рама вміщується в корпус із зазором', JSON.stringify([...badTray, ...badGap].slice(0, 5)));

  // Старих вузлів у новій конструкції немає, нових у старій - теж.
  const OLD_ROWS = ['Бафль (пластина)', 'Уголки бафля (Л/П, 2 шт)', 'Refractory плита над бафлем', 'Упор бафля передній', 'Димова полиця', 'Внутрішня димова труба (flue bell)', 'Люк чистки + кришка', 'Secondary стояки (Л/П)', 'Secondary перемички до труби (Л/П)', 'Secondary заглушки стояків', 'Secondary заглушки перемичок', 'Secondary труба впоперек (SS)'], OLD_DOOR = /планки рами/, NEW_ANY = /^Бафль — |^Смуги під бафль|труба рами|притиски скла \(гнуті|важіль|скоба|Ребро над/;
  const nodes = (c) => { const s = new Set(); buildStove(c).group.traverse((n) => n.name && s.add(n.name)); return [...s]; };
  const NEW_NODE = /^baffle(Frame|Riser|SideTube|FrontTube|Hole|Tray|WallStrip)|^doorFrameTube|^doorCatchLip|^doorRib/, OLD_NODE = /^bafflePlate$|^refractoryRoof$|^smokeHood$/;
  const mixed = [], plain = partsOf(cases.default).map((p) => p.name), plainNodes = nodes(cases.default);
  if (!OLD_ROWS.every((n) => plain.includes(n)) || !['bafflePlate', 'refractoryRoof', 'smokeHood'].every((n) => plainNodes.includes(n) && OLD_NODE.test(n)) || !plain.some((n) => OLD_DOOR.test(n))) mixed.push('control: old names changed');
  for (const [label, c] of newCfgs) {
    const names = partsOf(c).map((p) => p.name), nn = nodes(c);
    if (c.baffle.type === 'frame' && (names.some((n) => OLD_ROWS.includes(n)) || nn.some((n) => OLD_NODE.test(n)))) mixed.push(`${label}: ${names.filter((n) => OLD_ROWS.includes(n))} ${nn.filter((n) => OLD_NODE.test(n))}`);
    if (c.door.type === 'tube' && names.some((n) => OLD_DOOR.test(n))) mixed.push(`${label}: old door`);
  }
  for (const { label, cfg } of matrixCfgs) if (cfg.baffle.type !== 'plate' || cfg.door.type !== 'strip' || partsOf(cfg).some((p) => NEW_ANY.test(p.name)) || nodes(cfg).some((n) => NEW_NODE.test(n))) mixed.push(`${label}: new part in an old model`);
  ok(mixed.length === 0, `Нова й стара конструкції не змішуються: у ${newCfgs.length} нових конфігах немає старих вузлів, у ${matrixCfgs.length} старих - нових`, JSON.stringify(mixed.slice(0, 4)));

  // Перемикачі оборотні (шлях js/ui/model.js: тип -> normalizeConfig -> designInternals), а готова модель після прототипу - така сама, як після завантаження.
  const flip = (c, key, to) => { const x = clone(c); x[key].type = to; return designInternals(normalizeConfig(x)); };
  const badF2 = [];
  for (const pn of PLATE_PRESETS) {
    const base = design(pn), J = JSON.stringify;
    if (J(flip(flip(base, 'baffle', 'frame'), 'baffle', 'plate')) !== J(base)) badF2.push(`${pn}:baffle`);
    if (J(flip(flip(base, 'door', 'tube'), 'door', 'strip')) !== J(base)) badF2.push(`${pn}:door`);
    if (J(designInternals(applyModelPreset(clone(proto), pn))) !== J(designInternals(applyModelPreset(clone(base), pn)))) badF2.push(`${pn}:after-ws3p`);
  }
  ok(badF2.length === 0, 'Перемикачі «Бафль» і «Дверцята» оборотні, а WS-1…WS-10 після прототипу дають звичайну піч', JSON.stringify(badF2));
  // Старі, чужі й пошкоджені конфіги - стара конструкція.
  const typed = (b, d) => { const c = clone(defaultConfig); if (b === undefined) { delete c.baffle.type; delete c.door.type; } else { c.baffle.type = b; c.door.type = d; } const n = normalizeConfig(c); return `${n.baffle.type}/${n.door.type}`; };
  ok(typed() === 'plate/strip' && typed('FRAME', {}) === 'plate/strip' && typed(null, 1) === 'plate/strip' && typed('frame', 'tube') === 'frame/tube' && defaultConfig.baffle.type === 'plate' && defaultConfig.door.type === 'strip',
    'Конфіг без типу бафля чи дверцят (збережений раніше) або з чужим значенням відкривається зі звичайною конструкцією');

  // «Не перевірено» - на всіх печах, крім прототипу; звичайні моделі цього зауваження не мають.
  const codes = (c) => validateConfig(c).warnings.map((w) => w.code), errs = newCfgs.filter(([, c]) => !validateConfig(c).valid).map(([l]) => l);
  const known = (l, c) => /^ws3(p|\+|\/|$)/.test(l) && !(c.baffle.type === 'frame' && c.chimney.outlet === 'rear'), offList = newCfgs.filter(([l, c]) => codes(c).includes('NEW_DESIGN_UNCHECKED') === known(l, c)).map(([l]) => l);
  const thick = [(x) => { x.materials.steelThicknessMm = 6; }, (x) => { x.materials.firebrickThicknessCm = 5; }, (x) => { x.dimensions.widthCm = 55; }, (x) => { x.door.type = 'strip'; Object.assign(x.door, { widthCm: 24, preferredWidthCm: 24 }); }].every((f) => codes(design('ws3p', f)).includes('NEW_DESIGN_UNCHECKED'));
  ok(errs.length === 0 && offList.length === 0 && thick && matrixCfgs.every((m) => !codes(m.cfg).includes('NEW_DESIGN_UNCHECKED')),
    'Нова конструкція на печі з іншими розмірами, сталлю, шамотом чи виходом, ніж у прототипу, завжди має зауваження NEW_DESIGN_UNCHECKED; у прототипу й звичайних моделей його немає', JSON.stringify([errs, offList, thick]));

  // Без цих вказівок зварена рама була б глухою: повітря дійшло б до передньої труби й зупинилось.
  const badN2 = [];
  for (const [label, c] of newCfgs) for (const l of ['uk', 'en']) {
    const parts = partsOf(c, l), note = (rx) => (parts.find((p) => rx.test(p.name)) || {}).note || '', F = c.baffle.type === 'frame' ? baffleFrameLayout(c) : null, bore = F && `${mm(F.bore)}×${mm(F.bore)}`;
    if (F) {
      const front = note(/передня труба з отворами|front tube with holes/), arm = note(/колектор поперечний|cross collector/), seen = allBoxes(buildStove(c).group).filter((b) => b.name === 'baffleInlet');
      if (!(l === 'uk' ? /нижньою гранню догори на клин 18°.*рівно вниз.*до заглушок прорізати 2 вікна/ : /underside up on a wedge of 18 deg.*straight down.*before the caps cut 2 windows/).test(front) || !front.includes(bore)) badN2.push(`${label}/${l}:front`);
      if (arm && !(l === 'uk' ? /прорізати в ньому 2 вирізи .* зверху .* 1 виріз .* спереду/ : /cut 2 openings .* top .* 1 opening .* front/).test(arm)) badN2.push(`${label}/${l}:collector`);
      if (seen.length !== 2 || !seen.every((b) => Math.abs(b.node.position.x) + F.bore / 2 <= F.frontLen / 2 + 1e-9 && Math.abs(Math.abs(b.node.position.x) - F.sideX) < 1e-9)) badN2.push(`${label}:inlet-3d`);
    }
    if (c.door.type === 'tube') {
      const vert = note(/труба рами верт|frame tube vert/), flap = note(/^Air-wash (заслінка|flap)/);
      if (!/М5|M5/.test(vert) || !/Ø10|D10/.test(vert)) badN2.push(`${label}/${l}:door-holes`);
      if (c.door.glass && !(l === 'uk' ? /дві точки висотою 2 мм.*чадний газ/ : /two weld dots 2 mm.*carbon monoxide/).test(flap)) badN2.push(`${label}/${l}:flap-dots`);
      if (!c.door.glass && parts.some((p) => /скло|glass(?!-)|air-wash/i.test(p.note || ''))  && parts.filter((p) => /скло|glass(?!-)|air-wash/i.test(p.note || '')).some((p) => !/замість скла|in place of the glass/.test(p.note))) badN2.push(`${label}/${l}:glass-words`);
      const panel = parts.find((p) => /суцільна панель|solid panel|blank panel/i.test(p.name)); if (panel && panel.tMm !== 4) badN2.push(`${label}/${l}:panel ${panel.tMm}`);
    }
  }
  ok(badN2.length === 0, 'Нова конструкція: специфікація каже прорізати вікна в передній трубі й колекторі, свердлити прямовисно на клині, просвердлити раму дверцят і наплавити точки під заслінку air-wash; без скла - жодного слова про скло', JSON.stringify([...new Set(badN2)].slice(0, 6)));
  // Деталі, що не можуть стояти в одному місці: футерування між собою, з віссю air-wash і стояками; смуги на стінках і стояки.
  const clash = [], aabb = (b) => { const [w, h, d] = b.node.geometry.args, p = b.node.position; return [p.x - w / 2, p.x + w / 2, p.y - h / 2, p.y + h / 2, p.z - d / 2, p.z + d / 2]; };
  const deep = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.01 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 0.01 && Math.min(a[5], b[5]) - Math.max(a[4], b[4]) > 0.01;
  for (const [label, c] of newCfgs.filter(([, q]) => q.baffle.type === 'frame')) {
    const g = buildStove(c).group, F = baffleFrameLayout(c), lin = allBoxes(g).filter((b) => /^lining|^firebrickLip$/.test(b.name)).map((b) => [b.name, aabb(b)]);
    const riser = [F.riserX - F.T / 2, F.riserX + F.T / 2, 0, F.y0, F.riserZ - F.T / 2, F.riserZ + F.T / 2], wa = airWashLayout(c, steelOf(c)), inner = c.dimensions.depthCm / 2 - steelOf(c), others = [['riser', riser]];
    if (wa) others.push(['axle', [-1e3, 1e3, wa.rodYCm - 0.4, wa.rodYCm + 0.4, inner - wa.rodBackCm - 0.4, inner - wa.rodBackCm + 0.4]]);
    for (let i = 0; i < lin.length; i++) for (const [n, b] of [...lin.slice(i + 1), ...others]) if (deep(lin[i][1], b)) clash.push(`${label}: ${lin[i][0]} x ${n}`);
    const s0 = F.at(F.wallStrip.s - F.wallStrip.len / 2, F.wallStrip.n).z; if (s0 < F.riserZ + F.T / 2 + 0.3) clash.push(`${label}: wall strip x riser ${(s0 - F.riserZ - F.T / 2).toFixed(2)}`);
  }
  ok(clash.length === 0, 'Порожнистий бафль: футерування не перетинається саме з собою, зі стояками й віссю air-wash; смуги на стінках починаються перед стояками', JSON.stringify([...new Set(clash)].slice(0, 6)));
  // Горизонталь до стінного димоходу: довжина в BOM = у 3D (вісь труби з рамою ближче до задньої стінки).
  const runBad = [];
  for (const pn of ['ws3p', 'ws6', 'ws10', 'ws3']) { const c = design(pn, (x) => { x.chimney.route = 'wall'; if (pn === 'ws6' || pn === 'ws10') both(x); }), bomRun = partsOf(c).find((p) => /^Горизонталь до/.test(p.name)).hCm, want = flueAxisZ(c) + c.dimensions.depthCm / 2 + rearOutletLayout(c).connectorCm, lens = []; buildStove(c).group.traverse((n) => { if (n.geometry && !(n.geometry instanceof Box) && Math.abs(n.geometry.args[2] - want) < 0.01) lens.push(n); }); if (Math.abs(bomRun - want) > 0.051 || !lens.length) runBad.push([pn, bomRun, want, lens.length]); }
  ok(runBad.length === 0, 'Горизонталь до стінного димоходу: довжина в BOM і в 3D однакова зі старим і новим бафлем', JSON.stringify(runBad));
  // Найбільші дверцята, які ставить сам застосунок, не є помилкою; задній вихід не дає хибної відмови, коли раму можна опустити.
  const falseDoor = [], falseRear = [];
  for (let h = 50; h <= 81; h++) for (const brick of [2.5, 3, 4.5]) { const c = design('ws3p', (x) => { Object.assign(x.dimensions, { widthCm: 70, depthCm: 55, heightCm: h }); Object.assign(x.materials, { steelThicknessMm: 4, firebrickThicknessCm: brick }); Object.assign(x.door, { widthCm: 90, heightCm: 90, preferredWidthCm: 90, preferredHeightCm: 90 }); }); if (validateConfig(c).errors.some((e) => /^DOOR_TOO/.test(e.code))) falseDoor.push(`${h}/${brick}`); }
  for (const [w, d, h, st, brick] of [[81, 40, 126, 4, 2.5], [76, 60, 98, 5, 4], [53, 46, 65, 4, 3], [90, 70, 110, 5, 4], [60, 50, 80, 4, 3]]) {
    const c = design('ws3p', (x) => { Object.assign(x.dimensions, { widthCm: w, depthCm: d, heightCm: h }); Object.assign(x.materials, { steelThicknessMm: st, firebrickThicknessCm: brick }); x.chimney.outlet = 'rear'; });
    if (!rearOutletLayout(c).fits) { const low = clone(c); low.baffle.heightCm -= 1; if (rearOutletLayout(normalizeConfig(low)).fits) falseRear.push(`${w}x${d}x${h}`); }
  }
  ok(falseDoor.length === 0 && falseRear.length === 0, 'Нова конструкція: немає хибних помилок «дверцята завеликі» на межі повзунка й «задній вихід не вміщується», коли досить опустити раму', JSON.stringify([falseDoor.slice(0, 5), falseRear]));
  // Туди й назад: задній вихід -> верхній повертає прототипу його розміри (js/ui/model.js перераховує раму щоразу; саму кнопку натискає браузер).
  const there = clone(proto); there.chimney.outlet = 'rear'; const rearP = designInternals(normalizeConfig(there)); const back2 = clone(rearP); back2.chimney.outlet = 'top';
  ok(rearP.baffle.heightCm < proto.baffle.heightCm && JSON.stringify(designInternals(normalizeConfig(back2)).baffle) === JSON.stringify(proto.baffle),
    'Прототип: після заднього виходу й назад рама має ті самі розміри');

  // Прототип зі старого файла з іншою висотою бафля - вже не та піч, яку пораховано.
  const lowP = clone(proto); lowP.baffle.heightCm = 36; const lessP = clone(proto); lessP.secondaryAir.holeCount = 10;
  ok(!codes(proto).includes('NEW_DESIGN_UNCHECKED') && [lowP, lessP].every((c) => codes(normalizeConfig(c)).includes('NEW_DESIGN_UNCHECKED')), 'Прототип з іншою висотою рами чи кількістю отворів має зауваження NEW_DESIGN_UNCHECKED');
  // Засувка повітря бафля: закрита перекриває щілину з обох боків, відкрита звільняє її повністю, повзун не виходить за напрямні; BOM = 3D = DXF.
  const badS = [];
  for (const [label, c0] of newCfgs.filter(([, q]) => q.baffle.type === 'frame')) for (const pct of [0, 20, 100]) {
    const c = clone(c0); c.operation.secondaryAirPct = pct;
    const I = bottomIntakeGeometry(c), Z = intakeSlideLayout(I); if (!Z) { badS.push(`${label}:none`); continue; }
    const g = buildStove(c).group, bx = allBoxes(g), one = (n) => bx.filter((b) => b.name === n), sl = one('secondaryIntakeSlider')[0], sizes = (b) => b.node.geometry.args.slice(0, 3).map((v) => Math.round(v * 100) / 100).join('x');
    const x = sl.node.position.x, half = Z.w / 2, open = Math.max(0, Math.min(I.slotW, (x - half) + I.slotW / 2)), plateL = Z.plateX - Z.plateW / 2, plateR = Z.plateX + Z.plateW / 2;
    if (Math.abs(open - I.slotW * pct / 100) > 0.011) badS.push(`${label}/${pct}: open ${open.toFixed(2)} of ${I.slotW}`);
    if (pct === 0 && !(x - half <= -I.slotW / 2 - 0.79 && x + half >= I.slotW / 2 + 0.79)) badS.push(`${label}: closed overlap`);
    if (x - half < plateL - 1e-6 || x + half > plateR + 1e-6) badS.push(`${label}/${pct}: slider off the plate`);
    if (Z.h + 2 * Z.spacer.w > Z.plateH - 0.1 || Z.cover.w - Z.spacer.w < 0.3 || Z.spacer.t <= Z.t) badS.push(`${label}: guides`);
    if (pct) continue;
    const parts = partsOf(c), row = (n) => parts.find((p) => p.name === n);
    for (const [n, node, q] of [['Нижній вхід — плита з щілиною', 'intakePlate', 1], ['Нижній вхід — прокладки напрямних', 'intakeGuideSpacer', 2], ['Нижній вхід — накладки напрямних', 'intakeGuideCover', 2], ['Нижній вхід — повзун + ручка', 'secondaryIntakeSlider', 1]]) { const p = row(n), seen = one(node); if (!p || p.qty !== q || seen.length !== q || !seen.every((b) => [p.wCm, p.hCm, p.tMm / 10].sort((i, j) => i - j).every((v, i) => near1mm(v, b.d[i])))) badS.push(`${label}: ${node} ${p && [p.wCm, p.hCm, p.tMm]} ${seen.map(sizes)}`); }
    const sp = row('Нижній вхід — плита з щілиною').features.find((f) => f.key === 'intakeSlot'), kn = row('Нижній вхід — повзун + ручка').features.find((f) => f.key === 'knobHole');
    if (!sp || Math.abs(sp.cxMm - (Z.plateW / 2 - Z.plateX) * 10) > 0.01 || !kn || Math.abs(kn.cxMm - (Z.w - 0.8) * 10) > 0.01) badS.push(`${label}: holes`);
  }
  ok(badS.length === 0, 'Засувка повітря бафля: закрита перекриває щілину на 8 мм з боків, відкрита звільняє рівно стільки, скільки каже повзунок, ходить у напрямних; BOM, 3D і DXF збігаються', JSON.stringify([...new Set(badS)].slice(0, 6)));
  // Вказівки з аркушів креслення, без яких вузол не складеться або не працюватиме.
  const badT = [], NOTE_RX = {
    uk: [[/^Смуги під бафль/, /приварити ребром.*на 20 мм.*не варити/], [/^Шамот — поріг/, /впритул не ставити, закриє повітря/], [/^Бафль — стояк/, /до того, як стануть стінки/], [/передня труба з отворами/, /309L.*перший отвір за/], [/колектор поперечний/, /герметичним.*мильною водою/], [/канал поздовжній/, /герметичним.*мильною водою/]],
    en: [[/^Baffle support strips/, /weld on edge.*sticks out 20 mm.*do not weld to it/], [/front sill/, /do not push it against the wall/], [/^Baffle — riser/, /before the body walls go on/], [/front tube with holes/, /309L.*first hole/], [/cross collector/, /gas-tight.*soapy water/], [/longitudinal/, /gas-tight.*soapy water/]] };
  const DOOR_RX = {
    uk: [[/^Дверцята — важіль$/, /навскіс: 3 мм углиб, 12 мм/], [/скоба \(гнута\)/, /стояк за 35 мм.*навскіс: 2 мм углиб, 8 мм/], [/притиски скла/, /ніжка притиску торкнеться рами, не далі/], [/упори під скло/, /верх за 28 мм.*2 мм лишено на стрічку/], [/^Primary — 2/, /пружинні смужки/], [/точені петлі/, /щілина 2 мм/]],
    en: [[/^Door — lever$/, /3 mm deep, 12 mm wide/], [/catch \(bent\)/, /upright 35 mm.*2 mm deep, 8 mm wide/], [/glass clips/, /touches the frame, no further/], [/glass rests/, /top 28 mm.*2 mm left for the tape/], [/^Primary — 2/, /spring strips/], [/lift-off hinges/, /2 mm gap/]] };
  for (const [label, c] of newCfgs) for (const l of ['uk', 'en']) {
    const parts = partsOf(c, l), chk = [...(c.baffle.type === 'frame' ? NOTE_RX[l] : []), ...(c.door.type === 'tube' ? DOOR_RX[l] : [])];
    for (const [n, rx] of chk) { const p = parts.find((q) => n.test(q.name)); if (!p || !rx.test(p.note)) badT.push(`${label}/${l}: ${n} ${p && p.note}`); }
    if (parts.some((p) => /NaN|undefined|null/.test(p.note) || (l === 'en' && /[а-яіїєґ]/i.test(p.name + p.note + p.mat)))) badT.push(`${label}/${l}: text`);
    const svg = buildDrawingSVG(c, l), T3 = DRAW_TXT_CHECK[l];
    if (svg.includes(T3[0]) !== (c.baffle.type === 'frame') || svg.includes(T3[1]) !== (c.door.type === 'tube')) badT.push(`${label}/${l}: drawing notes`);
    // Вказівки не вилазять за край креслення (рядок до 118 знаків) і не втрачають слів при переносі.
    const lines = [...svg.matchAll(/font-size="8\.6" fill="#333">([^<]*)</g)].map((m) => m[1]), flatN = lines.join(' ').replace(/\u00a0/g, '').replace(/\s+/g, ' ');
    for (const n of [...(c.baffle.type === 'frame' ? PROD_TXT[l].notesFrame({ glass: c.door.glass, intake: true }) : []), ...(c.door.type === 'tube' ? PROD_TXT[l].notesTubeDoor : [])]) if (!flatN.includes(n)) badT.push(`${label}/${l}: note lost ${n.slice(0, 30)}`);
    if (lines.slice(7).some((x) => x.length > 118)) badT.push(`${label}/${l}: long drawing line`);
  }
  ok(badT.length === 0, 'Нова конструкція: вказівки з аркушів (смуги ребром, поріг не впритул, 309L, герметичні труби, скоси засувки дверцят, стрічка під склом, порядок складання) є в BOM і на кресленні обома мовами', JSON.stringify(badT.slice(0, 4)));
  // Без скла чи без труб під днищем креслення не згадує деталей, яких немає; порада про замало повітря бафля - без упору.
  const noT = clone(proto); noT.secondaryAir.bottomIntake = false; const noG = clone(proto); noG.door.glass = false; const few = clone(proto); few.operation.secondaryAirPct = 10;
  const lowOld = design('ws3', (c) => { c.operation.secondaryAirPct = 10; }); lowOld.operation.secondaryAirPct = 10;
  const wc = (c) => PhysicsModel.evaluate(c).warnings.filter((w) => /^SECONDARY_(INTAKE|SLIDE)_LOW$/.test(w.code)), fw = wc(few);
  ok(!/труби під днищем|плиту засувки/i.test(buildDrawingSVG(noT, 'uk')) && !/tubes under the bottom|slider plate/i.test(buildDrawingSVG(noT, 'en')) && !/насуваючи/.test(buildDrawingSVG(noG, 'uk')) && !/air-wash axle/.test(buildDrawingSVG(noG, 'en')) && /насуваючи/.test(buildDrawingSVG(proto, 'uk').replace(/<[^>]*>/g, ' ')),
    'Порядок складання на кресленні: без скла немає осі air-wash, без нижнього входу - труб і засувки');
  ok(fw.length === 1 && fw[0].code === 'SECONDARY_SLIDE_LOW' && fw[0].message === WARN_TXT.uk.SECONDARY_SLIDE_LOW(10) && !/упор|stop/.test(fw[0].message + WARN_TXT.en.SECONDARY_SLIDE_LOW(10)) && wc(lowOld).map((w) => w.code).join() === 'SECONDARY_INTAKE_LOW'
   , 'Засувка повітря бафля: менше 20 % - зауваження без поради про упор; стара конструкція - як була', JSON.stringify([fw, wc(lowOld)]));
  const rows2 = design('ws6', both), n2 = partsOf(rows2).find((p) => /передня труба з отворами/.test(p.name)).note, L2 = baffleFrameLayout(rows2);
  ok(L2.holes.rows === 2 && n2.includes(`(${L2.holes.perRow} і ${L2.holes.count - L2.holes.perRow} шт, між рядами ${mm(L2.holes.rowS[0] - L2.holes.rowS[1])} мм`), 'Два ряди отворів: специфікація каже, скільки отворів у кожному й відстань між рядами', n2);
  // Боковинки козирка: з дверцятами з труби шов лише внизу, не ближче 5 мм до отвору осі. Упор під скло лишає місце на стрічку.
  const badW2 = newCfgs.filter(([, c]) => c.door.type === 'tube' && c.door.glass).filter(([, c]) => { const wa = airWashLayout(c, steelOf(c)), p = partsOf(c).find((q) => /козирок — боковинки/.test(q.name)), D = tubeDoorLayout(c, steelOf(c)); return p.weldCm !== 5 || wa.rodYCm - wa.hoodBottomY - wa.holeRCm - 2.5 < 0.45 || Math.abs(-D.glass.h / 2 - (D.stop.v + D.stop.t / 2) - 0.2) > 1e-9; }).map(([l]) => l);
  ok(badW2.length === 0, 'Air-wash із дверцятами з труби: боковинки варять лише на нижніх 25 мм, отвір осі вільний; під склом 2 мм на стрічку', JSON.stringify(badW2));

  // DXF: нержавійка на окремих аркушах, лист підписано; звичайні моделі нержавіючих аркушів не мають.
  const lay = buildCutLayout(partsOf(proto, 'en')), byNo = partsOf(proto, 'en');
  const stainlessOk = lay.sheets.every((s) => s.placements.every((p) => /stainless/.test(byNo[p.no - 1].mat) === Boolean(s.stainless)));
  ok(stainlessOk && lay.sheets.some((s) => s.stainless) && lay.sheets.some((s) => !s.stainless && s.tMm === 4) && matrixCfgs.every((m) => buildCutLayout(partsOf(m.cfg, 'en')).sheets.every((s) => !s.stainless)),
    'DXF: деталі з нержавійки лежать на окремих підписаних аркушах, у звичайних моделях таких аркушів немає');
  // Англійські документи без кирилиці, текст безпеки на місці.
  const cyr = [];
  for (const [label, c] of newCfgs) { const b = buildBOM(c, null, 'en'); if (/[А-Яа-яЇїІіЄєҐґ]/.test(bomToCsv(b, 'en') + buildDrawingSVG(c, 'en')) || !/^[\x00-\x7F]*$/.test(buildDXF(c))) cyr.push(label); }
  ok(cyr.length === 0, 'Нова конструкція: англійські CSV і креслення без кирилиці, DXF - лише ASCII', JSON.stringify(cyr.slice(0, 5)));
  // Фізика: усі режими дають скінченні числа; один прохід газів, засувки в трубі бафля немає. Користі від повітря вниз модель не бачить
  // (§12), тож кіловати на літр топки - майже ті самі, що в такої ж печі з пластиною й дверцятами з квадрата.
  const badP2 = [];
  const modeSet = newCfgs.filter(([l, c]) => c.baffle.type === 'frame' || /^ws(1|10)\+/.test(l)); // дверцята з труби без рами: найменша й найбільша моделі
  for (const [label, c] of modeSet) for (const mode of OPERATION_MODES) { const x = designInternals(applyModePreset(clone(c), mode)), m = PhysicsModel.evaluate(x).metrics, twin = clone(c);
    twin.baffle.type = 'plate'; twin.door.type = 'strip';
    const old = PhysicsModel.evaluate(designInternals(applyModePreset(twin, mode))).metrics, ratio = (m.heatOutputKw / m.fireboxLiters) / (old.heatOutputKw / old.fireboxLiters);
    if (!Object.values(m).filter((v) => typeof v === 'number').every(Number.isFinite) || !(ratio > 0.85 && ratio < 1.15) || (x.baffle.type === 'frame' && x.thermal.heatExchangePasses !== 1)) badP2.push(`${label}/${mode} ${round(ratio, 2)}`); }
  ok(badP2.length === 0, `Нова конструкція: модель дає скінченні числа й стільки ж кВт на літр (±15 %), що й стара, в усіх режимах (${modeSet.length} печей × ${OPERATION_MODES.length})`, JSON.stringify(badP2.slice(0, 5)));
  facts.proto = { kw: PhysicsModel.evaluate(proto).metrics, bom: buildBOM(proto, null, 'uk').totals, rows: uk.length, sheets: lay.sheets.length, stainless: lay.sheets.filter((s) => s.stainless).length };
}


// (а) Закрита пластина (розміру з BOM, у положенні з 3D) перекриває ОБИДВА еліпси, що ріжуться в DXF, повністю; відкрита - не перекриває жодного; площа росте.
const openArea = (oval, plate) => { // чисельно, смужками по 1/400 ширини овала (мм²)
  let a = 0; const N = 400, dx = (2 * oval.rx) / N;
  for (let i = 0; i < N; i++) {
    const x = oval.cx - oval.rx + (i + 0.5) * dx, half = oval.ry * Math.sqrt(Math.max(0, 1 - ((x - oval.cx) / oval.rx) ** 2));
    const covered = x >= plate.x0 && x <= plate.x1 ? Math.max(0, Math.min(oval.cy + half, plate.y1) - Math.max(oval.cy - half, plate.y0)) : 0;
    a += (2 * half - covered) * dx;
  }
  return a;
};
const badA = [];
for (const [label, cfg] of gateCfgs) {
  const parts = buildBOM(cfg, null, 'en').parts, row = parts.find((p) => p.name === 'Primary — 2 oval holes + gate'), under = parts.find((p) => /below door/.test(p.name));
  const ovals = under.features.filter((f) => f.key === 'primaryOval').map((f) => ({ cx: f.cxMm - under.wCm * 5, cy: f.cyMm + steel3d(cfg) * 10, rx: f.rxMm, ry: f.ryMm })); // панель стоїть на дні
  if (ovals.length !== 2 || !(ovals[0].cx < 0 && ovals[1].cx > 0)) badA.push(`${label}:ovals`);
  const areaAt = [];
  for (let pct = 0; pct <= 100; pct++) {
    const c = clone(cfg); c.primaryAir.openPct = pct;
    const sh = (pct % 25 === 0) ? find(buildStove(c).group, 'primaryShutter') : null;
    const po = primaryOvalLayout(c, steel3d(c)), cy = sh ? sh.position.y * 10 : (po.yCm + primaryGateLiftCm(po, pct)) * 10;
    if (sh && (Math.abs(sh.position.y - po.yCm - primaryGateLiftCm(po, pct)) > 1e-9 || sh.position.x !== 0)) badA.push(`${label}:3d-pos ${pct}`);
    const plate = { x0: -row.wCm * 5, x1: row.wCm * 5, y0: cy - row.hCm * 5, y1: cy + row.hCm * 5 };
    areaAt.push(ovals.map((o) => openArea(o, plate)));
    if (pct === 0 && !ovals.every((o) => o.cx - o.rx - plate.x0 >= 5 && plate.x1 - o.cx - o.rx >= 5 && o.cy - o.ry - plate.y0 >= 5 && plate.y1 - o.cy - o.ry >= 5)) badA.push(`${label}:overlap<5mm`);
  }
  ovals.forEach((o, k) => {
    const full = Math.PI * o.rx * o.ry, a = areaAt.map((v) => v[k]);
    if (a[0] > 1e-9) badA.push(`${label}:closed-leaks ${a[0]}`);
    if (a[100] < 0.995 * full || a[100] > 1.001 * full) badA.push(`${label}:not-open ${a[100] / full}`);
    if (!a.every((v, i) => i === 0 || v >= a[i - 1] - 1e-9) || !(a[25] > 0.1 * full && a[50] > a[25] && a[50] > 0.35 * full && a[50] < 0.65 * full && a[75] > a[50])) badA.push(`${label}:monotone`);
  });
}
ok(badA.length === 0, `Заслінка primary: 0 % - пластина з BOM перекриває обидва еліпси повністю (нахлест від 5 мм), 100 % - обидва відкриті, відкрита площа росте з повзунком; ${gateCfgs.length} конфігів (default, WS-1…WS-10, крайні габарити)`, JSON.stringify(badA.slice(0, 4)));

// (б) Пластина й напрямні не виходять за низ печі (коректні конфіги); раму дверцят (за 3D) зачіпають лише там, де про це сказано в нотатці рядка.
const badB = []; let validN = 0, noted = 0;
for (const [label, cfg] of gateCfgs) {
  const po = primaryOvalLayout(cfg, steel3d(cfg)), c = clone(cfg); c.primaryAir.openPct = 100;
  const g = buildStove(c).group, doorBottom = (() => { const pivot = find(g, 'doorPivot'), leaf = pivot.children[0]; return Math.min(...boxes(leaf).map((b) => pivot.position.y + leaf.position.y + b.y - b.h / 2)); })();
  const sh = find(g, 'primaryShutter'), guides = boxes(find(g, 'airSystems')).filter((b) => b.w === 0.9 || b.w === 1.5);
  const top = Math.max(sh.position.y + po.gateHCm / 2, ...guides.map((b) => b.y + b.h / 2)), bottom = Math.min(po.yCm - po.gateHCm / 2, ...guides.map((b) => b.y - b.h / 2));
  const uk = buildBOM(cfg, null, 'uk').parts.find((p) => /^Primary/.test(p.name)).note, en = buildBOM(cfg, null, 'en').parts.find((p) => /^Primary/.test(p.name)).note;
  const says = /під раму дверцят/.test(uk);
  if (guides.length !== 4 || says !== /behind the door frame/.test(en) || says !== (top > doorBottom + 1e-9)) badB.push(`${label}:note says=${says} top=${top.toFixed(2)} door=${doorBottom.toFixed(2)}`);
  if (validateConfig(cfg).valid) { validN++; if (bottom < -1e-9) badB.push(`${label}:below-bottom ${bottom.toFixed(2)}`); }
  if (says) noted++;
  if (label === 'default' || label in MODEL_PRESETS) { if (says) badB.push(`${label}:preset-under-door`); }
}
ok(badB.length === 0 && validN >= 30 && noted >= 3 && noted < gateCfgs.length, `Заслінка primary: пластина й напрямні не нижчі за дно (коректні конфіги); під раму дверцят заходять лише там, де це сказано в нотатці рядка (uk, en); у default і WS-1…WS-10 не заходять (${noted} крайніх конфігів із нотаткою)`, JSON.stringify(badB.slice(0, 4)));

// Повзун нижнього входу: частка щілини, відкрита в 3D, дорівнює числу на повзунку.
facts.slider = Object.fromEntries(['default', 'ws1', 'ws5', 'ws10'].map((n) => [n, [20, 100].map((pct) => {
  const c = clone(gateCfgs.find(([l]) => l === n)[1]); c.operation.secondaryAirPct = pct;
  const g = buildStove(c).group, slot = find(g, 'bottomIntakeSlot'), sl = find(g, 'secondaryIntakeSlider'), sw = slot.geometry.args[0];
  return Math.round((Math.max(0, Math.min(sw / 2, sl.position.x - sl.geometry.args[0] / 2) + sw / 2) / sw) * 100);
})]));

// Числа для REPORT §11 (default, WS-1, WS-10): «було» - формули версії до виправлення (пластина з горизонтальним ходом, квадрат засувки від ширини печі,
// стояк = підігрів + 8, одна смуга air-wash), «стало» - з buildBOM.
facts.redone = Object.fromEntries(['default', 'ws1', 'ws10'].map((n) => {
  const cfg = gateCfgs.find(([l]) => l === n)[1], g = bomGeometry(cfg), po = primaryOvalLayout(cfg, g.steelCm), b = buildBOM(cfg, null, 'uk'), row = (re) => b.parts.find((p) => re.test(p.name));
  const mm = (v) => Math.round(v * 10), size = (p) => [mm(p.wCm), mm(p.hCm)];
  const oldGateW = po.xCm + po.ovalWCm * 0.7, oldGateH = po.ovalHCm * 2.6;
  return [n, {
    gateOld: [mm(oldGateW), mm(oldGateH)], gateNew: size(row(/^Primary/)), travel: mm(po.travelCm), tOld: round(g.steelMm, 0),
    centres: mm(2 * po.xCm), outer: mm(2 * po.xCm + po.ovalWCm),
    riserNew: size(row(/стояки/))[1], armNew: size(row(/перемички/))[1],
    stripOld: [mm(Math.max(12, Math.min(g.w - g.steelCm * 3, g.doorW + 6))), mm(Math.max(3, cfg.airWash.gapCm * 4))],
    hood: size(row(/козирок \(гнутий\)/)), side: size(row(/козирок — боковинки/)), flap: size(row(/\(флоп\)/)), guide: size(row(/^Напрямні/)),
    gateTolOld: tolFor(ISO2768_M, Math.max(oldGateW, oldGateH) * 10), gateTol: row(/^Primary/).tolMm,
    gateMass: row(/^Primary/).massKg, gateArea: row(/^Primary/).areaCm2, totals: b.totals,
  }];
}));

// Стара конструкція: прохід диму, люк чистки, повзун, повітря бафля; одна цифра швів; специфікація матеріалів (REPORT §13).
{
  const { flueBellLayout: bellOf, plateBaffleLayout: plateOf, gasPathLayout: gasOf, secondaryRiserLayout: riserOf, secondaryTubeOdCm: tubeOdOf } = await import('../js/config.js');
  const { buildSpec, weldMetalKg } = await import('../js/spec.js');
  const bad = { bell: [], hatch: [], slide: [], air: [], gas: [], fit: [], weld: [], spec: [] };
  const cases = [];
  for (const name of ['default', ...Object.keys(MODEL_PRESETS)]) for (const outlet of ['top', 'rear']) for (const catalyst of [false, true]) {
    let c = normalizeConfig(clone(defaultConfig));
    if (name !== 'default') c = applyModelPreset(c, name);
    if (c.baffle.type === 'frame' && outlet === 'rear') continue;
    c.chimney.outlet = outlet; c.combustion.catalyst.enabled = catalyst;
    cases.push([`${name}/${outlet}${catalyst ? '/cat' : ''}`, designInternals(normalizeConfig(c))]);
  }
  for (const [label, c] of cases) {
    const s = c.materials.steelThicknessMm / 10, h = c.dimensions.heightCm, d = c.dimensions.depthCm, dia = c.chimney.diameterCm;
    if (c.baffle.type === 'plate') {
      const top = plateOf(c, s), bell = bellOf(c, s), hatch = cleanoutPortLayout(c, s), gas = gasOf(c, s);
      if (bell && !(bell.gapCm >= dia / 2 - 1e-6 && bell.bottomCm + bell.hCm <= h - s + 1e-6)) bad.bell.push(`${label}:${bell.gapCm.toFixed(1)}`);
      if (c.chimney.outlet === 'top') {
        // Увесь отвір люка вищий за верх плити біля задньої стінки, а кришка нижча за верх печі.
        if (!hatch || !(hatch.yCm - hatch.rCm > top.topYAt(-d / 2 + s) && hatch.yCm + hatch.capRCm < h - s)) bad.hatch.push(label);
      } else if (hatch) bad.hatch.push(`${label}:rear`);
      if (gas.passCm < gas.needCm - 1e-6) bad.gas.push(`${label}:${gas.passCm.toFixed(1)}/${gas.needCm.toFixed(1)}`);
      // Перемичка починається на стояку й накриває трубу з отворами; труба входить у неї на обох боках.
      const R = riserOf(c), od = tubeOdOf(c);
      if (!(Math.abs(R.arm.z0 - (-(d - 2 * s) / 2 + R.chD)) < 1e-6 && R.arm.z1 >= R.tubeZ + od / 2 && R.arm.z0 < R.tubeZ - od / 2 && od + 0.8 <= R.arm.hCm && R.arm.yCm + R.arm.hCm / 2 < top.yCm && Math.abs(R.lenCm - (R.arm.yCm + R.arm.hCm / 2 - s)) < 1e-6)) bad.air.push(label);
    }
    // Повзун: відкрита ширина щілини = число на повзунку, від упору до 100 %.
    const S = intakeSlideLayout(bottomIntakeGeometry(c));
    if (S) for (const pct of [20, 55, 100]) {
      const slotW = bottomIntakeGeometry(c).slotW, open = Math.max(0, Math.min(slotW, S.shiftAt(pct / 100) - S.over)) / slotW * 100;
      if (Math.abs(open - pct) > 0.01) bad.slide.push(`${label}:${pct}->${open.toFixed(1)}`);
    }
    const uk = buildBOM(c, null, 'uk'), en = buildBOM(c, null, 'en');
    bad.fit.push(...uk.fitPlan.rows.filter((r) => r.status !== 'ok').map((r) => `${label}:${r.key}`));
    // Одна цифра швів: сума «шов × кількість» по рядках = план швів = підсумок; кожен шов має свій рядок.
    const sum = uk.parts.reduce((a, q) => a + q.weldCm * q.qty, 0), plan = uk.weldPlan.rows.reduce((a, r) => a + r.lengthCm, 0);
    if (Math.abs(sum - plan) > 0.6 || Math.abs(uk.totals.weldMeters - plan / 100) > 0.051 || Object.keys(uk.weldPlan.byPart).some((n) => !uk.parts.some((q) => q.name === n))) bad.weld.push(`${label}:${sum.toFixed(1)}/${plan.toFixed(1)}`);
    // Специфікація: ті самі рядки обома мовами, без кирилиці в EN, без NaN; скло, шов нержавійки й легка цегла лише там, де вони є.
    const a = buildSpec(uk, 'uk'), b = buildSpec(en, 'en'), keys = a.map((r) => r.key).join();
    if (keys !== b.map((r) => r.key).join() || /[а-яіїєґ]/i.test(JSON.stringify(b)) || /NaN|undefined|null|Infinity/.test(JSON.stringify([a, b])) || !(weldMetalKg(uk.weldPlan) > 0.3)
      || keys.includes('stainlessWeld') !== (c.baffle.type === 'frame') || keys.includes('lightBrick') !== (c.baffle.type === 'frame') || !['sheet', 'tube', 'stainless', 'wire', 'rod', 'glass', 'rope', 'brick', 'insulation', 'bolts'].every((k) => a.some((r) => r.key === k))) bad.spec.push(`${label}:${keys}`);
    if (!a.find((r) => r.key === 'wire').text.includes(`${String(uk.totals.weldMeters).replace('.', ',')} м швів`)) bad.spec.push(`${label}:weld figure`);
  }
  const n = `${cases.length} печей (default і готові моделі, верх і зад, з каталізатором і без)`;
  ok(cases.length > 40 && bad.bell.length === 0, `Внутрішня димова труба не ближче половини діаметра до плити бафля - ${n}`, JSON.stringify(bad.bell.slice(0, 5)));
  ok(bad.hatch.length === 0, `Люк чистки: увесь отвір над плитою бафля й під кришкою печі; із заднім виходом люка немає - ${n}`, JSON.stringify(bad.hatch.slice(0, 5)));
  ok(bad.slide.length === 0, `Повзун нижнього входу: 20 / 55 / 100 % на повзунку = стільки ж щілини - ${n}`, JSON.stringify(bad.slide.slice(0, 5)));
  ok(bad.air.length === 0, `Повітря бафля: стояк, перемичка й труба з отворами з'єднані - ${n}`, JSON.stringify(bad.air.slice(0, 5)));
  ok(bad.gas.length === 0, `Прохід диму під перепускною стінкою не менший за переріз димоходу - ${n}`, JSON.stringify(bad.gas.slice(0, 5)));
  ok(bad.fit.length === 0, `Посадки: усі рядки «ok» - ${n}`, JSON.stringify(bad.fit.slice(0, 5)));
  ok(bad.weld.length === 0, `Шви: сума по рядках BOM = план швів = підсумок - ${n}`, JSON.stringify(bad.weld.slice(0, 5)));
  ok(bad.spec.length === 0, `Специфікація матеріалів: однакові рядки uk і en, числа з BOM - ${n}`, JSON.stringify(bad.spec.slice(0, 3)));
  // Вага присадки перерахована вручну: кутовий шов a = 4 мм, 1 м: 16 мм² × 1 м × 7,85 × 1,2 = 0,151 кг; стик V 5 мм: (10 + 25·tg30°) мм².
  const w = (r) => weldMetalKg({ rows: [{ lengthCm: 100, ...r }] });
  ok(Math.abs(w({ type: 'fillet', a: 4 }) - 0.1507) < 1e-3 && Math.abs(w({ type: 'butt-V', s: 5 }) - 0.2302) < 1e-3 && Math.abs(w({ type: 'butt-I', s: 3 }) - 0.0565) < 1e-3, 'Специфікація: вага наплавленого металу для трьох типів шва', JSON.stringify([w({ type: 'fillet', a: 4 }), w({ type: 'butt-V', s: 5 }), w({ type: 'butt-I', s: 3 })]));
  // CSV: рядки матеріалів між підсумком і допусками; панель показує ті самі рядки.
  for (const lang of ['uk', 'en']) {
    const bom = buildBOM(cases[0][1], null, lang), lines = bomToCsv(bom, lang).split('\n'), label = PROD_TXT[lang].csvSpecLabel, first = 1 + bom.parts.length + 1, spec = buildSpec(bom, lang);
    ok(lines.length === first + spec.length + 2 && spec.every((r, i) => lines[first + i].startsWith(`,${label}: ${r.name},`)), `${lang} CSV: матеріали одразу після підсумку`, lines[first]);
  }
  ok(/id="bomSpec"/.test(readApp('index.html')) && /buildSpec\(bom, lang\)/.test(UI), 'Панель: перелік матеріалів з js/spec.js');
}

// ---- REPORT, README, AGENTS: числа про вузли в тексті - ті самі, що в коді ----
{
  const report = readApp('REPORT.md'), agents = readApp('AGENTS.md'), sec11 = report.slice(report.indexOf('## 11. Фаза 4'));
  const s11 = sec11.replace(/\s+/g, ' '), nm = (v, d) => v.toFixed(d).replace('.', ',');

  // §11: заслінка primary - один абзац з числами «було / стало» для default, WS-1, WS-10.
  const fR = facts.redone, x = (a) => `${a[0]} × ${a[1]}`, three = (k) => `${x(fR.default[k])} мм для default, ${x(fR.ws1[k])} мм для WS-1, ${x(fR.ws10[k])} мм для WS-10`;
  ok((sec11.match(/\*\*Заслінка primary\.\*\*/g) || []).length === 1 && s11.includes(`Було: ${three('gateOld')}`) && s11.includes(`Стало: ${three('gateNew')}`)
    && s11.includes(`хід угору ${fR.default.travel} / ${fR.ws1.travel} / ${fR.ws10.travel} мм`) && s11.includes(`(${fR.default.gateOld[0]} проти ${fR.default.centres} мм між центрами овалів; щоб перекрити обидва, треба щонайменше ${fR.default.outer} мм)`) && fR.default.gateOld[0] < fR.default.centres
    && s11.includes(`напрямні ${x(fR.default.guide)} мм`) && s11.includes(`маса рядка default 0,46 → ${nm(fR.default.gateMass, 2)} кг, площа 116,2 → ${nm(fR.default.gateArea, 1)} см²`),
  'REPORT §11: абзац про заслінку primary - розмір було / стало для default, WS-1, WS-10, хід, напрямні, чому стара не закривала, маса й площа рядка - збігається з кодом', JSON.stringify(fR.default));
  // §11: одна геометрія для 3D і BOM - три колишні розбіжності з числами «було / стало» (default).
  const fd = fR.default;
  ok(s11.includes(`стояки ${fd.riserNew} мм, перемички ${fd.armNew} мм`)
    && s11.includes(`одна смуга ${x(fd.stripOld)} мм → три рядки: козирок ${x(fd.hood)} мм (розгортка), боковинки ${x(fd.side)} мм (2 шт.), флоп ${x(fd.flap)} мм`)
    && !/три заготовки/.test(report) && !/не збігається з 3D \(для default\)/.test(s11),
  'REPORT §11: стояки з перемичками й air-wash «було / стало» для default збігаються з кодом; твердження про три заготовки, що не збігаються з 3D, прибрано', JSON.stringify(fd));
  // §11: побічні наслідки: маса в штампі SVG (totals.totalMassKg), сталь і площа в підсумках.
  ok(s11.includes(`маса в штампі SVG-креслення default (\`totalMassKg\`) — ${nm(fR.default.totals.totalMassKg, 1)} кг`) && /const massKg = bomForMass\.totals\.totalMassKg;/.test(readApp('js/bom.js'))
    && s11.includes(`сталь ${nm(fR.default.totals.steelMassKg, 1)} кг, площа деталей із листа ${nm(fR.default.totals.steelAreaM2, 2)} м²`),
  'REPORT §11: підсумки після виправлень - маса в штампі SVG, сталь і площа в підсумках default збігаються з кодом', JSON.stringify(fd.totals));
  ok(s11.includes(`(WS-1 ±${nm(fR.ws1.gateTolOld, 1)} → ±${nm(fR.ws1.gateTol, 1)} мм; у default і WS-10 лишається ±${nm(fR.default.gateTol, 1)} мм)`) && fR.default.gateTolOld === fR.default.gateTol && fR.ws10.gateTolOld === fR.ws10.gateTol,
    'REPORT §11: допуск ISO 2768-mK у примітці рядка Primary (WS-1, WS-10, default) збігається з кодом', JSON.stringify(['default', 'ws1', 'ws10'].map((k) => [fR[k].gateTolOld, fR[k].gateTol])));
  // §11: чесні обмеження виправлення.
  const sl = facts.slider;
  ok(!/нічого не перекриває/.test(s11) && /1,2 мм на метр на 100 °C/.test(s11) && /Напрямні й пружинні смужки не випробувані/.test(s11) && /preheatLengthCm/.test(s11) && /жодного випробування в залізі/i.test(s11)
    && Object.values(sl).every(([a, b]) => a === 20 && b === 100) && s11.includes('Повзун нижнього входу відкриває рівно стільки щілини, скільки показує повзунок'),
    'REPORT §11: повзун нижнього входу відкриває стільки, скільки показує (20 і 100 %, default, WS-1, WS-5, WS-10); модель бере preheatLengthCm, напрямні й пружинні смужки не випробувані, видовження 1,2 мм/м на 100 °C, без випробувань у залізі');

  // Незалежна перевірка 2026-12-27: уступ під шов, вікна колектора, труба в мілкому корпусі, опущені дверцята, специфікація.
  {
    const mkC = (p, f = () => {}) => { const c = normalizeConfig(clone(defaultConfig)), q = p ? applyModelPreset(c, p) : c; f(q); return designInternals(normalizeConfig(q)); };
    const P3 = buildBOM(mkC('ws3p'), null, 'uk').parts, part = (rx) => P3.find((p) => rx.test(p.name)), size = (rx) => [part(rx).wCm, part(rx).hCm].map((v) => Math.round(v * 10)).join('x');
    const at = (rx) => part(rx).features.map((f) => `${Math.round(f.cxMm)}/${Math.round(f.cyMm)}`).join();
    ok(size(/^Днище/) === '536x466' && size(/^Верх/) === '536x466' && size(/^Бічна панель/) === '466x642' && size(/^Задня панель/) === '522x642' && at(/^Днище/) === '26/25,510/25' && at(/^Верх/) === '268/120' && at(/^Бічна панель/) === '14/431',
      'Прототип: дно, верх, боковини, задня стінка й отвори в них мають розміри аркуша 6 (уступ 3 мм під зовнішній шов)', JSON.stringify([size(/^Днище/), size(/^Бічна панель/), at(/^Днище/), at(/^Верх/), at(/^Бічна панель/)]));
    const badGeo = [];
    for (const p of ['ws1', 'ws2', 'ws3', 'ws4', 'ws5', 'ws6', 'ws7', 'ws8', 'ws9', 'ws10']) {
      const c = mkC(p), g = bottomIntakeGeometry(c), front = g.holeZ + g.holeDepth / 2 + c.dimensions.depthCm / 2;
      if (front > g.ductD - 0.2 + 1e-9 || g.choked) badGeo.push(`${p}:window ${front}`);
      if (validateConfig(c).warnings.some((x) => x.code === 'DOOR_LOWERED')) badGeo.push(`${p}:door`);
    }
    for (const w of [30, 40, 70, 140]) for (const d of [30, 40]) for (const h of [40, 44, 45, 80, 180]) for (const mm of [3, 4, 5, 6, 8]) for (const dw of [20, 70]) {
      const c = mkC('ws6', (x) => { Object.assign(x.dimensions, { widthCm: w, depthCm: d, heightCm: h }); x.materials.steelThicknessMm = mm; Object.assign(x.door, { widthCm: dw, preferredWidthCm: dw }); });
      const { stripDoorLayout, gasPathLayout } = await import('../js/config.js'); const s = mm / 10, k = stripDoorLayout(c, s).catch, gp = gasPathLayout(c, s), v = validateConfig(c), id = `${w}x${d}x${h}/${mm}/${dw}`;
      if (shellWeldA(s) * Math.SQRT2 > shellLipCm(s) * 10 || (mm <= 4 && shellLipCm(s) !== 0.3)) badGeo.push(`${id}:weld`);
      if (!v.valid || k.x + k.t / 2 > w / 2 - s - shellLipCm(s) + 1e-6 || k.in < 2.35) badGeo.push(`${id}:catch`);
      if (gp.shelfDCm > d / 2 - s - gp.wallZ - s / 2 + 1e-6) badGeo.push(`${id}:shelf`);
      if (v.warnings.some((x) => x.code === 'GATE_LOW') !== (h < 45)) badGeo.push(`${id}:gate`);
    }
    for (const w of [30, 60, 100, 140]) for (const d of [30, 34, 40]) for (const h of [60, 120, 180]) for (const s of [3, 5, 8]) {
      const c = mkC('ws6', (x) => { Object.assign(x.dimensions, { widthCm: w, depthCm: d, heightCm: h }); x.materials.steelThicknessMm = s; });
      const lid = buildBOM(c, null, 'uk').parts.find((q) => q.name.startsWith('Верх')).features[0];
      if (lid.cyMm - lid.rMm < shellLipCm(s / 10) * 10 + s + 4.9 || lid.cyMm + lid.rMm > d * 10) badGeo.push(`${w}x${d}x${h}/${s}:flue ${lid.cyMm}`);
    }
    ok(badGeo.length === 0, 'Вікна днища не виходять за внутрішню грань колектора; отвір під димохід не заходить на задню стінку в мілких корпусах (108 конфігів)', JSON.stringify(badGeo.slice(0, 5)));
    const low = (h) => mkC('ws6', (x) => { x.dimensions.heightCm = h; Object.assign(x.door, { heightCm: 38, preferredHeightCm: 38 }); }), code = (c) => validateConfig(c).warnings.find((x) => x.code === 'DOOR_LOWERED');
    ok(code(low(55))?.values.door === 30 && code(low(55)).values.wanted === 38 && !code(low(65)) && !code(low(95)) && ['uk', 'en'].every((l) => /30.*38/.test(VALIDATION_TXT[l].DOOR_LOWERED({ door: 30, wanted: 38 }))),
      'Опущені автопідбором дверцята дають зауваження DOOR_LOWERED з обома розмірами; де місця досить, його немає');
    const { buildSpec } = await import('../js/spec.js');
    const spec = (c, l) => Object.fromEntries(buildSpec(buildBOM(c, null, l), l).map((r) => [r.key, r.text])), s7 = mkC('ws6', (x) => { x.materials.steelThicknessMm = 7; }), sD = spec(mkC(), 'uk');
    ok(/для 7 мм ходового листа там немає/.test(spec(s7, 'uk').sheet) && /no common sheet there for 7 mm/.test(spec(s7, 'en').sheet) && !/немає/.test(sD.sheet) && /400×200×30/.test(sD.brick) && /без цинку/.test(sD.bolts)
      && report.includes(`${sD.wire.match(/близько ([\d,]+) кг/)[1]} кг дроту або ${sD.rod.match(/близько ([\d,]+) кг/)[1]} кг електродів`),
    'Специфікація: 7 мм без відповідника у США названо, плити 30 мм для України, шпильки під зварювання; вага дроту й електродів у REPORT §13 збігається з кодом', JSON.stringify([sD.wire, sD.rod]));
    ok(['ws3p', 'ws3'].every((p) => !buildBOM(mkC(p), null, 'uk').parts.some((q) => /стопорн/.test(q.name + q.note))), 'Air-wash: стопорних гвинтів немає, кільця прихоплено, ручку приварено (як на аркушах прототипу)');
  }
  // §12: числа прототипу збігаються з кодом.
  {
    const s12 = report.slice(report.indexOf('## 12. ')).replace(/\s+/g, ' '), P = facts.proto, n = (v, d) => v.toFixed(d).replace('.', ','), old = PhysicsModel.evaluate(designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws3'))).metrics;
    ok(s12.includes(`${n(P.kw.heatOutputKw, 2)} кВт, топка ${n(P.kw.fireboxLiters, 1)} л, ККД ${n(P.kw.efficiencyPct, 1)} %; звичайна WS-3 — ${n(old.heatOutputKw, 2)} кВт, ${n(old.fireboxLiters, 1)} л, ${n(old.efficiencyPct, 1)} %`) && s12.includes(`Маса ≈${n(P.bom.totalMassKg, 1)} кг, ${P.rows} рядків BOM`) && P.stainless > 0,
      'REPORT §12: потужність, об\'єм топки, ККД, маса й кількість рядків прототипу збігаються з кодом', JSON.stringify([P, old.heatOutputKw, old.fireboxLiters, old.efficiencyPct]));
  }

  {
    const s11f = sec11.replace(/\s+/g, ' ');
    ok(s11f.includes('труби купуються готовими (рішення власника)') && /Труби[^.]*купують готовими/.test(agents), 'REPORT §11 і AGENTS: труби купуються готовими');
    // Повзун нижнього входу: BOM бере розмір з intakeSlideLayout за будь-яких ніжок (3D звіряє блок DXF).
    const badSlider = [4.5, 5, 5.5, 6].filter((leg) => {
      const c = designInternals((() => { const x = normalizeConfig(clone(defaultConfig)); x.dimensions.legHeightCm = leg; return x; })()), S = intakeSlideLayout(bottomIntakeGeometry(c));
      const row = buildBOM(c, null, 'en').parts.find((p) => /slider \+ knob/i.test(p.name));
      return !S || Math.abs(row.wCm - S.w) > 0.051 || Math.abs(row.hCm - S.h) > 0.051;
    });
    ok(badSlider.length === 0, 'Повзун нижнього входу за ніжок 4,5-6 см: розмір у BOM = intakeSlideLayout', JSON.stringify(badSlider));
  }

}
