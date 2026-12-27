// BOM (Bill of Materials) + технічні дані з конфігу.
// Розміри деталей рахуються за тими ж формулами, що й у stove-builder.js,
// щоб специфікація збігалася з 3D-моделлю 1:1.
import { PhysicsModel } from './physics-model.js';
import { doorOpening, DOOR_OVERLAP_CM, rearOutletLayout, cleanoutPortLayout, primaryOvalLayout, intakeSlideLayout, bottomIntakeGeometry, secondaryRiserLayout, airWashLayout, AIR_WASH_BEND_R_CM, AIR_WASH_RIB_H_CM, hasDoorGlass, secondaryHolePattern, baffleAngleSizeCm, LEG_SIZE_CM, TUBE_DOOR, isFrameBaffle, isTubeDoor, baffleFrameLayout, frameLiningLayout, flueAxisZ, legFootprints, doorCenterY, secondaryTubeOdCm, bodyPanels, flueCollarLayout, flueBellLayout, gasPathLayout, plateLiningLayout, stripDoorLayout, STRIP_DOOR, rearShieldLayout, shellLipCm, shellWeldA, SHIELD_Y0_CM, SHIELD_HATCH_R_CM, SHIELD_POSTS, SECONDARY_TUBE_WALL_CM } from './config.js';
import { NAME_EN_FRAME, addFrameWelds, addTubeDoorWelds, addFrameFits, addFrameBaffleParts, addLiningParts, addTubeDoorParts, addIntakeSlideParts, addTubeGateParts, tubeGateNote, addFastenerParts } from './bom-frame.js';
import {
  ISO2768_M, ISO13920_B, tolFor, steelStrain, stainlessStrain, fireclayStrain,
  DESIGN_TEMP_C, FIT_MM, gapPerSideMm, filletA, stitch, weldSymbolSVG, ceilTo,
} from './production.js';
import { PROD_TXT, STR } from './i18n.js';
import { safetyShortLines, safetyDxfNote, dxfAscii } from './safety.js';
import { buildCutLayout, ELLIPSE_SEGMENTS, slotPoints } from './cutlayout.js';
import { BLANK_ALLOWANCE, BLANK_ALLOWANCE_PCT } from './thresholds.js';
import { buildSpec } from './spec.js';

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const clampBom = (v, a, b) => Math.max(a, Math.min(b, v));
// Нержавійка (secondary/tertiary труби) — теж метал: входить у масу й "Площу металу".
// У DXF ці труби не йдуть: їх купують готовими (див. прапорець flat у add()).
const METAL_RX = /steel|сталь|нерж|stainless/;

const NAME_EN = {
  'Днище': 'Bottom', 'Бічна панель (Л/П)': 'Side panel (L/R)', 'Задня панель': 'Back panel',
  'Передня панель — бічна (Л/П)': 'Front panel — side (L/R)', 'Передня панель — під дверима': 'Front panel — below door',
  'Передня панель — над дверима': 'Front panel — above door',
  'Дверцята — планки рами гориз. (верх/низ)': 'Door — frame bars horiz. (top/bottom)',
  'Дверцята — планки рами верт. (Л/П)': 'Door — frame bars vert. (L/R)',
  'Скло дверцят': 'Door glass', 'Дверцята — суцільна панель': 'Door — solid panel', 'Air-wash упорні кільця осі': 'Air-wash axle stop collars', 'Петля дверцят (кріплення + втулка)': 'Door hinge (mount + bushing)',
  'Пружинна ручка-спіраль': 'Spring coil handle', 'Засувка дверцят (клямка)': 'Door latch',
  'Бафль (пластина)': 'Baffle plate', 'Refractory плита над бафлем': 'Refractory plate above baffle',
  'Димова полиця': 'Smoke shelf',
  'Задня перепускна стінка': 'Rear bypass wall', 'Внутрішня димова труба (flue bell)': 'Internal flue bell',
  'Люк чистки + кришка': 'Cleaning port + cap', 'Панель primary + задвижка': 'Primary panel + gate',
  'Secondary стояки (Л/П)': 'Secondary risers (L/R)', 'Secondary manifold': 'Secondary manifold',
  'Air-wash канали (Л/П)': 'Air-wash channels (L/R)', 'Air-wash корпус + щілина': 'Air-wash box + slot',
  'Верхнє піддувало': 'Upper vent', 'Колосник (прути)': 'Grate bars', 'Зольник (ящик + фасад)': 'Ash pan (box + front)',
  'Шамот — дно': 'Firebrick — floor', 'Шамот — стіни (Л/П/З)': 'Firebrick — walls (L/R/back)',
  'Ізоляція топки (4 сторони)': 'Firebox insulation (4 sides)', 'Комір димоходу': 'Flue collar', 'Ніжки 50×50': 'Legs 50×50',
  'Тепловий екран — задній': 'Heat shield — rear', 'Тепловий екран — бічні (Л/П)': 'Heat shield — sides (L/R)',
  'Primary — 2 овальні отвори + заслінка': 'Primary — 2 oval holes + gate',
  'Secondary труба впоперек (SS)': 'Secondary cross tube (SS)',
  'Air-wash козирок (гнутий)': 'Air-wash hood (bent)',
  'Air-wash козирок — боковинки (Л/П)': 'Air-wash hood — side plates (L/R)', 'Air-wash заслінка (флоп)': 'Air-wash flap',
  'Напрямні primary-заслінки (Л/П)': 'Primary gate guides (L/R)', 'Упор primary-заслінки (нижній)': 'Primary gate bottom stop',
  'Air-wash ручка заслінки': 'Air-wash damper handle', 'Вісь air-wash заслінки (пруток Ø8)': 'Air-wash damper axle (Ø8 rod)',
  'Уголки бафля (Л/П, 2 шт)': 'Baffle angle supports (L/R, 2 pcs)',
  'Третинна труба (tertiary)': 'Tertiary tube', 'Каталітичний стільник': 'Catalytic honeycomb',
  'Нижній вхід — канал поздовжній': 'Bottom intake — longitudinal duct',
  'Нижній вхід — колектор поперечний': 'Bottom intake — cross collector',
  'Нижній вхід — плита з щілиною': 'Bottom intake — slotted face plate',
  'Нижній вхід — повзун + ручка': 'Bottom intake — slider + knob',
  'Верх (суцільний)': 'Top (solid)', 'Задня панель (виріз під задній вихід)': 'Back panel (rear outlet cut-out)',
  'Комір заднього виходу': 'Rear flue collar', 'Горизонтальний патрубок': 'Horizontal connector',
  'Трійник 90° з ревізією': '90° tee with cleanout',
  'Горизонталь до стінного димоходу': 'Horizontal run to wall chimney', 'Коліно 90°': '90° elbow',
  ...NAME_EN_FRAME,
};
function translateNote(s, lang) {
  if (lang !== 'en' || !s) return s;
  return s
    .replace(/розгортка короба/g, 'developed duct').replace(/розгортка/g, 'developed').replace(/з ручкою/g, 'with handle').replace(/переріз/g, 'section')
    .replace(/щілина/g, 'slot').replace(/кут/g, 'angle').replace(/зазор/g, 'clearance').replace(/знімний/g, 'removable')
    .replace(/Л \+ П \+ задня/g, 'L+R+back').replace(/Л \+ П/g, 'L+R').replace(/покупна\/токарка/g, 'purchased/machined')
    .replace(/кручена/g, 'coiled').replace(/з зачепом/g, 'with catch').replace(/термостійке/g, 'heat-resistant')
    .replace(/гориз\./g, 'horiz.').replace(/верт\./g, 'vert.').replace(/профільна труба/g, 'profile tube')
    .replace(/опора дефлекторів/g, 'deflector support').replace(/отвори в передній плиті під дверцятами/g, 'holes in front plate, under the door')
    .replace(/на всю ширину/g, 'full width').replace(/права стінка/g, 'right wall').replace(/звʼязок з флопом/g, 'linked to the flap')
    .replace(/у корпусі перед трубою/g, 'in housing, ahead of the tube')
    .replace(/см/g, 'cm').replace(/мм/g, 'mm');
}
const NOTE_LINE_CHARS = 115; // найдовший рядок вказівок, що вміщується в панель креслення
function translateMat(s, lang) {
  if (lang !== 'en') return s;
  return s.replace(/легка цегла \(муліт\)/g, 'light brick (mullite)').replace(/вогнетривкий шнур/g, 'fire rope').replace(/вогнетривка стрічка/g, 'fire tape').replace(/(\d),(\d)/g, '$1.$2')
    .replace(/сталь/g, 'steel').replace(/шамот/g, 'firebrick').replace(/скло/g, 'glass')
    .replace(/вермикуліт/g, 'vermiculite').replace(/нерж\.?/g, 'stainless').replace(/каталізатор/g, 'catalyst media').replace(/цинк/g, 'zinc-plated')
    .replace(/профіль/g, 'profile').replace(/покупна/g, 'purchased').replace(/мм/g, 'mm');
}

// Похідна геометрія корпусу — винесена з buildBOM без зміни формул, щоб її
// могли використати і buildWeldPlan/buildFitPlan (виробничий шар G), і сам
// buildBOM, не дублюючи вирази.
export function bomGeometry(cfg) {
  const w = cfg.dimensions.widthCm, d = cfg.dimensions.depthCm, h = cfg.dimensions.heightCm, legH = cfg.dimensions.legHeightCm;
  const steelMm = cfg.materials.steelThicknessMm, steelCm = steelMm / 10;
  const brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const thermal = cfg.thermal || {};
  const insT = Math.min(Math.max(thermal.insulationThicknessCm == null ? 3 : +thermal.insulationThicknessCm, 0), 8);
  const refrT = Math.min(Math.max(thermal.baffleRefractoryThicknessCm == null ? 3 : +thermal.baffleRefractoryThicknessCm, 0), 8);
  const innerW = Math.max(10, w - steelCm * 2), innerD = Math.max(10, d - steelCm * 2);
  const { doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW } = doorOpening(cfg, steelCm);
  const frameT = cfg.door.frameThicknessCm;
  const baffleGap = isFrameBaffle(cfg) ? baffleFrameLayout(cfg).passage : Math.min(cfg.baffle.frontGapCm, innerD * 0.45);
  const baffleDepth = Math.max(8, innerD - baffleGap);
  const chimR = cfg.chimney.diameterCm / 2, chimZ = flueAxisZ(cfg), collarR = chimR * 1.08;
  const bell = flueBellLayout(cfg, steelCm), gas = gasPathLayout(cfg, steelCm), sleeve = flueCollarLayout(cfg.chimney.diameterCm), panels = bodyPanels(cfg, steelCm);
  const angleLen = clampBom(innerD * 0.5, 6, 24);
  const { legCm: angleLegCm, tCm: angleTCm } = baffleAngleSizeCm(cfg);
  const tubeLen = secondaryHolePattern(cfg).tubeLenCm;
  const tertLen = Math.max(14, innerW * 0.8);
  const lining = isFrameBaffle(cfg) ? frameLiningLayout(cfg) : plateLiningLayout(cfg);
  const isRear = cfg.chimney.outlet === 'rear';
  const rl = rearOutletLayout(cfg);
  return {
    w, d, h, legH, steelMm, steelCm, brickT, insT, refrT, innerW, innerD, doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW, frameT,
    baffleGap, baffleDepth, chimR, chimZ, collarR, bell, gas, sleeve, panels, angleLen, angleLegCm, angleTCm, tubeLen, tertLen, lining, isRear, rl,
  };
}

// План швів (виробничий шар G), ISO 2553. Одна цифра: кожен шов належить рівно одній деталі. own(деталь, штук, см на штуку)
// складає і довжину деталі (weldCm у BOM), і довжину групи, тож сума «шов × кількість» по BOM завжди дорівнює totalM.
// own викликають ПЕРЕД add() своєї групи; група без швів у плані не з'являється. Останній аргумент own - шов, де є
// нержавійка (інша присадка). Готові труби поздовжнього шва не потребують: його в плані немає.
export function buildWeldPlan(cfg) {
  const g = bomGeometry(cfg), frame = isFrameBaffle(cfg), t = g.steelMm, aShell = shellWeldA(g.steelCm), P = g.panels;
  const rows = [], byPart = {}, partRef = {};
  let acc = 0, ss = 0, owners = [];
  const own = (part, qty, cm, stainless = false) => {
    const c = round(cm, 1);
    if (!(c > 0)) return;
    byPart[part] = round((byPart[part] || 0) + c, 1); acc += c * qty; owners.push(part);
    if (stainless) ss += c * qty;
  };
  const add = (row) => {
    if (acc > 0) {
      const id = 'W' + (rows.length + 1);
      rows.push({ id, process: '135', quality: 'C', sides: 'arrow', ...row, lengthCm: round(acc, 1), stainlessCm: round(ss, 1) });
      for (const p of new Set(owners)) partRef[p] = partRef[p] ? `${partRef[p]}/${id}` : id;
    }
    acc = 0; ss = 0; owners = [];
  };
  const weldCm = (L) => stitch(L * 10).weldMm / 10;
  // Оболонка: кожне з 12 ребер коробки один раз - дно, верх і чотири стояки кутів (по два на бокову панель).
  own('Днище', 1, 2 * (g.w + g.d));
  own(g.isRear ? 'Верх (суцільний)' : 'Верх (отвір під комір)', 1, 2 * (g.w + g.d));
  own('Бічна панель (Л/П)', 2, 2 * g.h);
  add({ key: 'shell', type: 'fillet', a: aShell });
  // Стики фасаду (лицьові - зачистити врівень): панель під дверима з бічними смугами й панель над дверима над ними.
  own('Передня панель — під дверима', 1, 2 * P.under.h);
  own('Передня панель — над дверима', 1, 2 * P.frontSide.w);
  add({ key: 'seams', type: t <= 4 ? 'butt-I' : 'butt-V', s: t, flush: true });
  own(g.isRear ? 'Комір заднього виходу' : 'Комір димоходу', 1, Math.PI * g.sleeve.odCm);
  add({ key: 'collar', type: 'fillet', a: filletA(Math.min(t, 3)), allAround: true });
  if (g.bell) own('Внутрішня димова труба (flue bell)', 1, 2 * Math.PI * g.bell.rCm);
  add({ key: 'bell', type: 'fillet', a: 3, allAround: true });
  if (g.legH > 0) own('Ніжки 50×50', 4, 4 * LEG_SIZE_CM);
  add({ key: 'legs', type: 'fillet', a: 3, allAround: true });
  if (isTubeDoor(cfg)) addTubeDoorWelds(cfg, g.steelCm, own, add);
  else {
    const D = stripDoorLayout(cfg, g.steelCm);
    own('Дверцята — планки рами верт. (Л/П)', 2, 4 * g.frameT);
    if (!hasDoorGlass(cfg)) own('Дверцята — суцільна панель', 1, 2 * (D.pane.wCm + D.pane.hCm));
    own('Кріплення ручки дверцят', 1, 2 * D.mount.h);
    add({ key: 'doorFrame', type: 'fillet', a: 3, sides: 'both' });
    own('Петля дверцят (кріплення + втулка)', 2, 2 * STRIP_DOOR.hingeLenCm);
    own('Підставка петлі', 2, 2 * D.pad.h);
    own('Зачіп засувки на корпусі', 1, 2 * D.catch.w); own('Кріплення — вісь клямки', 1, Math.PI * STRIP_DOOR.pivotDCm);
    if (hasDoorGlass(cfg)) own('Дверцята — упори під скло', 2, 2);
    add({ key: 'hinges', type: 'fillet', a: 3, sides: 'both' });
  }
  if (frame) addFrameWelds(cfg, own, add);
  else {
    const st = stitch(g.angleLen * 10), R = secondaryRiserLayout(cfg), ring = 2 * (R.chW + R.chD), armRing = 2 * (R.chW + R.arm.hCm);
    own('Уголки бафля (Л/П, 2 шт)', 2, st.weldMm / 10);
    own('Упор бафля передній', 2, 2);
    add({ key: 'rails', type: 'fillet', a: 3, stitch: st });
    const e10 = (L) => stitch(L * 10, 50, 100), shelf = e10(g.innerW + 2 * g.gas.shelfDCm);
    own('Димова полиця', 1, shelf.weldMm / 10);
    own('Задня перепускна стінка', 1, e10(g.innerW + 2 * g.gas.wallHCm).weldMm / 10);
    add({ key: 'gasPath', type: 'fillet', a: 3, stitch: shelf });
    // Повітряні канали герметичні: стояк кругом до днища, перемичка кругом до стояка, чотири заглушки кругом.
    own('Secondary стояки (Л/П)', 2, ring); own('Secondary перемички до труби (Л/П)', 2, armRing);
    own('Secondary заглушки стояків', 2, ring); own('Secondary заглушки перемичок', 2, armRing);
  }
  // Air-wash: край полиці козирка до передньої панелі й дві боковинки. Дверцята з труби: боковинки варять лише внизу з двох боків,
  // бо отвір осі стоїть за 2-3 мм від решти країв і шов заклинив би вісь; в старій конструкції отвір там само, тож так само.
  const wash = airWashLayout(cfg, g.steelCm);
  if (wash) {
    own('Air-wash козирок (гнутий)', 1, wash.hoodWCm);
    own('Air-wash козирок — боковинки (Л/П)', 2, 2 * TUBE_DOOR.washSideWeldCm);
    own('Air-wash заслінка (флоп)', 1, weldCm(wash.flapWCm)); own('Air-wash ручка заслінки', 1, Math.PI * wash.rodDCm);
  }
  add({ key: 'airDucts', type: 'fillet', a: 3 });
  // Труби під днищем і засувка на їхньому торці.
  const I = bottomIntakeGeometry(cfg), slide = intakeSlideLayout(I);
  if (slide) {
    const ductRing = 2 * (I.ductW + I.ductH), capRing = 2 * (I.ductD + I.ductH);
    own('Нижній вхід — канал поздовжній', 1, 2 * I.ductLenCm + ductRing); own('Нижній вхід — колектор поперечний', 1, 2 * I.armSpanCm);
    own('Нижній вхід — заглушки колектора', 2, capRing); own('Нижній вхід — плита з щілиною', 1, ductRing);
    own('Нижній вхід — прокладки напрямних', 2, weldCm(slide.plateW)); own('Нижній вхід — накладки напрямних', 2, weldCm(slide.plateW));
  }
  add({ key: 'intakeTubes', type: 'fillet', a: 3 });
  // Заслінка повітря до дров: прокладка до стінки, накладка до прокладки, нижній упор.
  const oval = primaryOvalLayout(cfg, g.steelCm);
  own('Напрямні primary-заслінки (Л/П)', 2, 2 * weldCm(oval.guideHCm)); own('Упор primary-заслінки (нижній)', 1, weldCm(oval.stopWCm));
  add({ key: 'airParts', type: 'fillet', a: 3 });
  const hatch = cleanoutPortLayout(cfg, g.steelCm);
  if (hatch) own('Люк чистки + кришка', 1, 2 * Math.PI * hatch.rCm);
  add({ key: 'cleanout', type: 'fillet', a: 3, allAround: true });
  if (cfg.visibility?.shields) own('Екран — втулка', 3 * SHIELD_POSTS, Math.PI * 1.2);
  add({ key: 'shields', type: 'fillet', a: 3, allAround: true });
  const totalCm = rows.reduce((s, r) => s + r.lengthCm, 0);
  return { rows, byPart, partRef, aShell, totalM: round(totalCm / 100, 1) };
}

// План посадок (виробничий шар G): теплові зазори за EN 1993-1-2, розрахунковий
// випадок — гаряча деталь у холодному корпусі (розпал). ID фіксовані за
// ключем. status:'fix' відзначає ДЕФЕКТИ поточної геометрії (полиця
// кутника/перекриття дверцят), а не косметичні зазори — навмисно НЕ маскуємо.
export function buildFitPlan(cfg) {
  const g = bomGeometry(cfg);
  const tBaffle = DESIGN_TEMP_C.baffle;
  const epsB = steelStrain(tBaffle), epsSS = stainlessStrain(DESIGN_TEMP_C.stainless), epsBr = fireclayStrain(DESIGN_TEMP_C.firebrick);
  const ID = { baffle: 'F1', rail: 'F2', baffleRear: 'F3', board: 'F4', tube: 'F5', tertiary: 'F6', brick: 'F7', glass: 'F8', door: 'F9', flue: 'F10', frameWidth: 'F11', frameTray: 'F12' };
  const rows = [], frame = isFrameBaffle(cfg);
  const add = (r) => rows.push({ id: ID[r.key], status: 'ok', ...r });
  if (frame) addFrameFits(cfg, add);
  else {
  const Lb = round((g.innerW - 2 * g.angleTCm) * 10, 0); // пластина й плита лежать між вертикальними полицями кутників
  const gB = gapPerSideMm(Lb, epsB);
  add({ key: 'baffle', lengthMm: Lb, tempC: tBaffle, growthMm: round(Lb * epsB, 1), gapMm: gB, cutMm: round(Lb - 2 * gB, 0) });
  // Найгірший випадок: бафль зсунутий до однієї полиці — опора з іншого боку = полиця − її товщина − 2·зазор.
  const railLegMm = g.angleLegCm * 10; // config.js:baffleAngleSizeCm
  const bearing = railLegMm - g.angleTCm * 10 - 2 * gB;
  const need = 2 * gB + g.angleTCm * 10 + FIT_MM.railBearingMin;
  const legNeed = [25, 30, 40, 50].find((s) => s >= need) || 50;
  add({ key: 'rail', lengthMm: round(g.angleLen * 10, 0), legMm: railLegMm, bearingMm: round(bearing, 1), legNeedMm: legNeed, status: bearing >= FIT_MM.railBearingMin ? 'ok' : 'fix' });
  const Ld = round(g.baffleDepth * 10, 0);
  // Передній упор (рішення власника): гарячий бафль росте НАЗАД, передній
  // прохід (frontGap) лишається таким, як у моделі; холодна задня щілина
  // працює як байпас на розпалі.
  const rearGap = ceilTo(Ld * epsB + FIT_MM.assembly, 0.5);
  add({ key: 'baffleRear', lengthMm: Ld, tempC: tBaffle, growthMm: round(Ld * epsB, 1), gapMm: rearGap, hotGapMm: round(rearGap - Ld * epsB, 1), frontGapMm: round(g.baffleGap * 10, 0), cutMm: round(Ld - rearGap, 0) });
  if (g.refrT > 0) add({ key: 'board', lengthMm: Lb, gapMm: FIT_MM.board, cutMm: round(Lb - 2 * FIT_MM.board, 0) });
  const Lt = round(g.tubeLen * 10, 0);
  add({ key: 'tube', lengthMm: Lt, tempC: DESIGN_TEMP_C.stainless, growthMm: round(Lt * epsSS, 1), floatMm: ceilTo(Lt * epsSS + FIT_MM.tubeAxialExtra, 0.5), holeMm: round(secondaryTubeOdCm(cfg) * 10, 0) + FIT_MM.tubeHoleClear });
  }
  if (cfg.combustion && cfg.combustion.tertiary && cfg.combustion.tertiary.enabled) {
    const L3 = round(g.tertLen * 10, 0);
    add({ key: 'tertiary', lengthMm: L3, tempC: DESIGN_TEMP_C.stainless, growthMm: round(L3 * epsSS, 1), floatMm: ceilTo(L3 * epsSS + FIT_MM.tubeAxialExtra, 0.5), holeMm: 16 + FIT_MM.tubeHoleClear });
  }
  const Lbr = round(Math.max(g.lining.floorBrick.w, g.lining.sideBrick.w) * 10, 0);
  add({ key: 'brick', lengthMm: Lbr, tempC: DESIGN_TEMP_C.firebrick, growthMm: round(Lbr * epsBr, 1), gapMm: Math.max(FIT_MM.brickMin, gapPerSideMm(Lbr, epsBr, 0.5)) });
  // Скло дверцят із планок лежить зовні на рамі: зазору збоку немає, лише допуск різу.
  if (hasDoorGlass(cfg)) add({ key: 'glass', gapMm: isTubeDoor(cfg) ? FIT_MM.glassSide : null, tolMm: FIT_MM.glassCutTol });
  // Дверцята: перекриття отвору вже 15 мм/бік (config.js:DOOR_OVERLAP_CM,
  // doorOpening) — дефект відкритих питань дослідження зачинено в геометрії,
  // тут лише підтверджуємо це числом на кресленні.
  const overlap = round((g.doorW - g.openingW) / 2 * 10, 1);
  add({ key: 'door', overlapMm: overlap, needMm: FIT_MM.doorOverlapMin, status: overlap >= FIT_MM.doorOverlapMin ? 'ok' : 'fix' });
  const pipeMm = cfg.chimney.diameterCm * 10;
  add({ key: 'flue', pipeMm, collarIdMm: pipeMm + FIT_MM.flueSlip, insertMm: FIT_MM.flueInsertMin });
  return { tBaffle, rows };
}

// Допуск ISO 2768-mK для різаної деталі (лист/планка/розгортка): за
// найбільшим лінійним розміром (мм). Покупні деталі допуску не отримують —
// їх виготовляє постачальник, а не цех.
function partTolMm(kind, wCm, hCm) {
  if (kind === 'purchased') return null;
  return tolFor(ISO2768_M, Math.max(wCm, hCm) * 10);
}

export function buildBOM(cfg, physicsResult = null, lang = 'uk') {
  const trName = (s) => (lang === 'en' ? (NAME_EN[s] || s.replace('Димохід', 'Flue').replace(/ см/g, ' cm').replace('підйом', 'rise').replace('вертикаль', 'vertical').replace('підйом', 'rise').replace('вертикаль', 'vertical')) : s);
  const g = bomGeometry(cfg);
  const { w, d, h, legH, steelMm, steelCm, refrT, doorW, doorH, openingTop, frameT, chimR, bell, gas, sleeve, panels, isRear, rl, innerW } = g;
  const tr = (uk, en) => (lang === 'en' ? en : uk);
  // Виробничий шар (блок G): план швів (ISO 2553) і план посадок
  // (теплові зазори EN 1993-1-2, розрахунковий випадок — розпал) — єдине
  // джерело weldCm/weldRef і виробничих розмірів вільних деталей нижче.
  // Номінальна геометрія тут і в 3D (stove-builder.js) лишається 1:1;
  // вільні деталі (бафль, refractory-плита, шамот) отримують виробничий
  // розмір = номінал − теплові зазори (buildFitPlan).
  const frame = isFrameBaffle(cfg);
  const weldPlan = buildWeldPlan(cfg);
  const fitPlan = buildFitPlan(cfg);
  const fitByKey = Object.fromEntries(fitPlan.rows.map(r => [r.key, r]));

  const parts = [];
  const densityOf = (mat) => {
    if (mat === 'шамот') return 0.0021;                 // шамот ~2.1 г/см³
    if (mat.includes('легка цегла')) return 0.0007;     // муліт ~0.55-0.8 г/см³ (припущення)
    if (/шнур|стрічка/.test(mat)) return 0.0004;            // керамічний шнур ~0.4 г/см³ (припущення)
    if (mat.includes('скло')) return 0.0025;            // скло ~2.5 г/см³
    if (mat.includes('vermiculite') || mat.includes('CFB')) return 0.0005; // вермикуліт/CFB ~0.5 г/см³
    return 0.00785;                                     // сталь 7.85 г/см³
  };
  // kind: sheet | bar | tube | purchased. weldCm деталі - лише з плану швів (weldPlan.byPart за укр. назвою).
  // flat (останній параметр, за замовчуванням false): розгортка з листа - плоска заготовка, яку ріжуть лазером чи
  // плазмою з листа, а потім гнуть або вальцюють (комір димоходу). Тип kind лишається 'tube' (у CSV
  // «розгортка»). Труби (димохід, горизонтальні ділянки, flue bell, труби вторинного й третинного повітря) і профільні
  // труби купують готовими (рішення власника), тож flat НЕ мають, як і прутки (kind 'bar'): з листа їх не ріжуть.
  const add = (name, qty, wCm, hCm, tCm, mat, note = '', kind = 'sheet', flat = false) => {
    const areaCm2 = round(wCm * hCm, 1);
    const massKg = round(areaCm2 * tCm * densityOf(mat), 2);
    const weldCm = weldPlan.byPart[name] || 0;
    const weldRef = weldPlan.partRef[name] || null;
    const part = {
      name: trName(name), qty, wCm: round(wCm, 1), hCm: round(hCm, 1), tCm: round(tCm, 2),
      areaCm2, massKg, mat: translateMat(mat, lang), note: translateNote(note, lang), kind,
      weldCm, weldRef, tolMm: partTolMm(kind, wCm, hCm), fitRef: null, estimate: true,
      // Фаза 4 (DXF): товщина в мм ДО округлення tCm, ознака різу з листа (лист або розгортка flat; метал - за укр. рядком
      // матеріалу), отвори деталі (мм від лівого нижнього кута заготовки) і номер рядка (no) - його присвоює buildBOM
      // після останнього add().
      tMm: round(tCm * 10, 2), flat: flat === true, cutFromSheet: (kind === 'sheet' || flat === true) && METAL_RX.test(mat), features: [],
    };
    if (part.cutFromSheet && /нерж/.test(mat)) part.stainless = true; // у DXF нержавійка - на окремих аркушах
    parts.push(part);
    return part;
  };

  // Корпус: розміри різу (bodyPanels). Дно й верх - на весь слід, стінки стоять між ними.
  const steel = `сталь ${steelMm} мм`;
  const lipMm = round(shellLipCm(steelCm) * 10, 0), lipTxt = tr(`виступає за стінки на ${lipMm} мм з кожного боку: туди лягає зовнішній шов`, `sticks out ${lipMm} mm past the walls on every side: the outside weld lies there`);
  const floorP = add('Днище', 1, panels.plate.w, panels.plate.h, steelCm, steel, lipTxt);
  const sideP = add('Бічна панель (Л/П)', 2, panels.side.w, panels.side.h, steelCm, steel, tr(`стоїть на дні, між дном і верхом; спереду й ззаду врівень із дном: передня й задня стінки на ${lipMm} мм глибше, там лягає шов`, `stands on the bottom, between the bottom and the top; flush with the bottom at the front and rear: the front and back panels sit ${lipMm} mm deeper, the weld lies there`));
  const holeTxt = tr(`Ø${round(sleeve.holeCm * 10, 0)} мм`, `D${round(sleeve.holeCm * 10, 0)} mm`), measure = tr('отвір = зовнішній діаметр коміра + 1 мм; спершу купити трубу димоходу й виміряти: комір і отвір роблять під неї', 'hole = outside diameter of the collar + 1 mm; buy the flue pipe first and measure it: the collar and the hole are made to fit it');
  const backP = isRear
    ? add('Задня панель (виріз під задній вихід)', 1, panels.rear.w, panels.rear.h, steelCm, steel, tr(`між боковими; отвір ${holeTxt}, центр за ${round((rl.yCm - steelCm) * 10, 0)} мм від нижнього краю; ${measure}`, `between the sides; hole ${holeTxt}, centre ${round((rl.yCm - steelCm) * 10, 0)} mm from the lower edge; ${measure}`))
    : add('Задня панель', 1, panels.rear.w, panels.rear.h, steelCm, steel, tr('між боковими', 'between the sides'));
  // Щілина air-wash ширша за отвір дверцят, тому панель «над дверима» - на всю ширину між боковими, а бічні смуги - лише до
  // верху отвору.
  add('Передня панель — бічна (Л/П)', 2, panels.frontSide.w, panels.frontSide.h, steelCm, steel);
  const underDoorP = add('Передня панель — під дверима', 1, panels.under.w, panels.under.h, steelCm, steel);
  const overDoorP = add('Передня панель — над дверима', 1, panels.over.w, panels.over.h, steelCm, steel);
  // Верх - один лист: зі смуг навколо коміра лишались відкриті кути. У заднього виходу він суцільний - варильна поверхня.
  const lidP = add(isRear ? 'Верх (суцільний)' : 'Верх (отвір під комір)', 1, panels.plate.w, panels.plate.h, steelCm, steel, lipTxt + (isRear ? '' : tr(`; отвір ${holeTxt}; ${measure}`, `; hole ${holeTxt}; ${measure}`)));
  // Дверцята — рама з 4 окремих планок (або нова конструкція з труби, js/bom-frame.js)
  if (isTubeDoor(cfg)) addTubeDoorParts(cfg, steelCm, add, lang, fitByKey.glass);
  else {
  const frameSide = Math.max(2, doorH - frameT * 2);
  add('Дверцята — планки рами гориз. (верх/низ)', 2, doorW, frameT, frameT, 'сталь', '', 'bar');
  add('Дверцята — планки рами верт. (Л/П)', 2, frameSide, frameT, frameT, 'сталь', '', 'bar');
  // Склокераміка (покупна) або, без скла, суцільна панель того самого розміру з листа печі (ріжеться, йде в DXF).
  const S = stripDoorLayout(cfg, steelCm), fGlass = fitByKey.glass, glazed = hasDoorGlass(cfg), mmOf = (cm) => round(cm * 10, 0);
  if (glazed) {
    const glassP = add('Скло дверцят', 1, S.pane.wCm, S.pane.hCm, STRIP_DOOR.glassTCm, `скло ${mmOf(STRIP_DOOR.glassTCm)} мм`, tr(
      `склокераміка для камінів, не гартоване скло; лежить зовні на рамі, на стрічці, металу ніде не торкається; допуск різу ±${fGlass.tolMm} мм`,
      `fireplace glass-ceramic, not tempered glass; lies on the outside of the frame, on tape, touches no metal anywhere; cut tol +-${fGlass.tolMm} mm`), 'purchased');
    glassP.fitRef = fGlass.id;
    glassP.tolMm = fGlass.tolMm;
    add('Дверцята — скляна стрічка', 1, S.tapeCm, TUBE_DOOR.tapeWCm, TUBE_DOOR.tapeFreeCm, 'вогнетривка стрічка', tr('по всьому колу скла, на упорах і під притисками', 'all round the glass, on the rests and under the clips'), 'purchased');
    const clipP = add('Дверцята — притиски скла', S.clips, STRIP_DOOR.clipW, STRIP_DOOR.clipH, STRIP_DOOR.clipT, 'сталь 3 мм', tr(
      `по ${S.clips / 2} на кожній вертикальній планці, рівномірно; отвір Ø5,5 під гвинт М5 - з боку рами, за ${mmOf(STRIP_DOOR.clipHoleCm)} мм від краю; між притиском і рамою шайби М5, разом ${mmOf(STRIP_DOOR.glassTCm + 2 * STRIP_DOOR.tapeCm)} мм: на товщину скла з двома стрічками`,
      `${S.clips / 2} on each vertical bar, evenly spaced; hole D5.5 for an M5 screw on the frame side, ${mmOf(STRIP_DOOR.clipHoleCm)} mm from the edge; M5 washers between the clip and the frame, ${mmOf(STRIP_DOOR.glassTCm + 2 * STRIP_DOOR.tapeCm)} mm in all: the thickness of the glass with two tapes`));
    clipP.features.push({ key: 'clipHole', type: 'circle', cxMm: round(STRIP_DOOR.clipW * 5, 1), cyMm: mmOf(STRIP_DOOR.clipHoleCm), rMm: 2.75 });
    add('Дверцята — упори під скло', 2, 2, 0.8, 0.3, 'сталь 3 мм', tr('на ребрі, під нижнім краєм скла; лишити 2 мм на стрічку', 'on edge, under the lower edge of the glass; leave 2 mm for the tape'));
  } else {
    add('Дверцята — суцільна панель', 1, S.pane.wCm, S.pane.hCm, steelCm, steel, tr('замість скла, того самого розміру; приварити до рами суцільно по колу ззовні', 'in place of the glass, same size; weld to the frame all round on the outside'));
  }
  add('Дверцята — ущільнювальний шнур', 1, S.ropeCm, STRIP_DOOR.ropeCm, STRIP_DOOR.ropeCm, 'вогнетривкий шнур', tr(`м'який, Ø${mmOf(STRIP_DOOR.ropeCm)} мм; клеїти пічним клеєм до передньої стінки навколо отвору, стик унизу; щілина між рамою й стінкою ${mmOf(STRIP_DOOR.gapCm)} мм`, `soft, D${mmOf(STRIP_DOOR.ropeCm)} mm; glue to the front panel around the opening with stove cement, joint at the bottom; gap between frame and panel ${mmOf(STRIP_DOOR.gapCm)} mm`), 'purchased');
  add('Петля дверцят (кріплення + втулка)', 2, 2.4, STRIP_DOOR.hingeLenCm, 2.4, 'сталь', tr('Ø24 мм, покупна знімна або точена; нижня половина на підставці, верхня на рамі дверцят', 'D24 mm lift-off hinge, bought or turned; lower half on the pad, upper half on the door frame'), 'purchased');
  add('Підставка петлі', 2, S.pad.h, S.pad.d, S.pad.w, 'сталь', tr('між нижньою половиною петлі й передньою стінкою', 'between the lower half of the hinge and the front panel'), 'bar');
  add('Пружинна ручка-спіраль', 1, 14, 2.2, 2.2, 'сталь Ø8', 'кручена, Ø8 мм', 'purchased');
  add('Кріплення ручки дверцят', 1, S.mount.w, S.mount.h, S.mount.t, 'сталь', tr('на вільному краї рами, не на склі; посередині отвір Ø8: шпильку М8 вставити й обварити ззаду врівень, потім приварити до рами', 'on the free edge of the frame, not on the glass; D8 hole in the middle: put the M8 stud in and weld it flush at the back, then weld to the frame'), 'bar');
  const lv = S.lever, ct = S.catch;
  add('Засувка дверцят (клямка)', 1, lv.w, lv.h, lv.t, 'сталь', tr(
    `важіль на осі М8, ручка висить на ньому вниз; кінець заходить за зачіп; щоб відчинити, ручку підняти вбік, до середини дверцят; отвір Ø8,5 за ${mmOf(lv.holeX)} мм від краю й ${mmOf(lv.holeY)} мм від верху, під ним два М6 за ${lv.screws.map(mmOf).join(' і ')} мм`,
    `lever on the M8 stud, the handle hangs down from it; the end goes behind the catch; to open, swing the handle up sideways, towards the middle of the door; hole D8.5 ${mmOf(lv.holeX)} mm from the edge and ${mmOf(lv.holeY)} mm from the top, two M6 below it at ${lv.screws.map(mmOf).join(' and ')} mm`), 'bar');
  add('Зачіп засувки на корпусі', 1, ct.blank, ct.w, ct.t, 'сталь', tr(
    `один згин 90°, після згину ззовні ${mmOf(ct.out)}×${mmOf(ct.lip)} мм; на передній стінці, стояк за ${mmOf(ct.in)} мм від рами дверцят, полиця до дверцят, середина на ${mmOf(ct.y)} мм вище осі важеля; приварити по зачинених дверцятах`,
    `one 90 deg bend, outside after bending ${mmOf(ct.out)}×${mmOf(ct.lip)} mm; on the front panel, upright ${mmOf(ct.in)} mm from the door frame, lip towards the door, middle ${mmOf(ct.y)} mm above the lever pivot; weld with the door closed`), 'bar');
  }
  const hatch = cleanoutPortLayout(cfg, steelCm);
  if (frame) addFrameBaffleParts(cfg, add, lang, fitByKey);
  else {
  // Бафль + уголки + refractory. Передній дефлектор прибрано з 3D і BOM
  // (рішення власника): у геометрії він на 100% похований у refractory-плиті,
  // не над проходом газів, і фізика його не враховує — дублює smokeHood/
  // rearBaffleWall нижче.
  // Виробничі розміри бафля — номінал мінус тепловий зазор (F1 ширина, F3
  // глибина; передній упор на уголках, задня щілина — байпас на розпалі).
  const fF1 = fitByKey.baffle, fF3 = fitByKey.baffleRear, fF2 = fitByKey.rail;
  const baffleWCm = fF1.cutMm / 10, baffleHCm = fF3.cutMm / 10;
  const tiltMm = round(g.angleLen * Math.abs(Math.sin(cfg.baffle.angleDeg * Math.PI / 180)) * 10, 0), frontHigh = cfg.baffle.angleDeg < 0;
  const baffleP = add('Бафль (пластина)', 1, baffleWCm, baffleHCm, steelCm, steel, tr(
    `кут ${cfg.baffle.angleDeg}°; лежить на уголках вільно, зазор ${fF1.gapMm} мм/бік, ззаду ${fF3.gapMm} мм; покласти разом із плитою до того, як приварено димову полицю й верх: потім крізь дверцята не виймається`,
    `angle ${cfg.baffle.angleDeg} deg; lies loose on the angles, gap ${fF1.gapMm} mm/side, ${fF3.gapMm} mm at the rear; put it in together with the board before the smoke shelf and the top are welded: later it does not come out through the door`));
  baffleP.fitRef = `${fF1.id}/${fF3.id}`;
  const angleSize = `L${round(g.angleLegCm * 10, 0)}${tr('×', 'x')}${round(g.angleLegCm * 10, 0)}${tr('×', 'x')}${round(g.angleTCm * 10, 0)}`;
  const angleFix = fF2.status === 'fix' ? tr(` — опора ${fF2.bearingMm} мм, потрібен L${fF2.legNeedMm}`, ` — bearing ${fF2.bearingMm} mm, needs L${fF2.legNeedMm}`) : '';
  const angleNote = tr(`опора бафля, ${angleSize}, друга полиця вгору, до стінки`, `baffle support, ${angleSize}, second leg up, against the wall`)
    + (tiltMm > 0 ? tr(`; ${frontHigh ? 'передній' : 'задній'} кінець на ${tiltMm} мм вищий`, `; ${frontHigh ? 'front' : 'rear'} end ${tiltMm} mm higher`) : '') + angleFix;
  const angleP = add('Уголки бафля (Л/П, 2 шт)', 2, g.angleLen, g.angleLegCm, g.angleTCm, `сталь ${round(g.angleTCm * 10, 0)} мм`, angleNote, 'bar');
  angleP.fitRef = fF2.id;
  add('Упор бафля передній', 2, 2, 2, steelCm, steel, tr('на бокових стінках перед пластиною: вона росте назад', 'on the side walls in front of the plate: it grows towards the rear'));
  if (refrT > 0) {
    const fBoard = fitByKey.board;
    const boardP = add('Refractory плита над бафлем', 1, fBoard.cutMm / 10, baffleHCm, refrT, 'vermiculite/CFB', tr(`зазор ${fBoard.gapMm} мм/бік`, `gap ${fBoard.gapMm} mm/side`));
    boardP.fitRef = fBoard.id;
  }
  // Газові канали. Бічні напрямні верхнього ходу прибрано (рішення власника):
  // за 2.5 мм від бічних стінок — невидимий дубль без функції.
  add('Димова полиця', 1, innerW, gas.shelfDCm, steelCm, steel, tr('від передньої стінки до перепускної', 'from the front panel to the bypass wall'));
  add('Задня перепускна стінка', 1, innerW, gas.wallHCm, steelCm, steel, tr('звисає з полиці перед трубою', 'hangs from the shelf in front of the flue'));
  // Внутрішня димова труба йде від отвору в КРИШЦІ вниз; у заднього виходу кришка суцільна, тож цієї деталі немає.
  if (bell) add('Внутрішня димова труба (flue bell)', 1, Math.PI * (2 * bell.rCm - 0.3), bell.hCm, 0.3, 'сталь 3 мм', tr(`купити готову, зовні Ø${round(bell.rCm * 20, 0)} мм; низ на ${round(bell.gapCm * 10, 0)} мм вищий за плиту бафля: не опускати, інакше диму нікуди вийти`, `buy ready-made, outside D${round(bell.rCm * 20, 0)} mm; its lower end is ${round(bell.gapCm * 10, 0)} mm above the baffle board: do not lower it or the smoke has no way out`), 'tube');
  if (hatch) add('Люк чистки + кришка', 1, 2 * hatch.capRCm, 2 * hatch.capRCm, 0.9, 'сталь', tr('Ø68/82 мм, ззаду над бафлем; сажу просунути вперед, вона впаде в топку, тоді вигребти крізь дверцята; лишити місце за піччю', 'D68/82 mm, at the rear above the baffle; push the soot forward, it falls into the firebox, then take it out through the door; leave room behind the stove'), 'purchased');
  }
  // Повітряні системи: готові труби (маса = розгортка × товщина стінки) і дрібні деталі з листа.
  // Primary: 2 овальні отвори в передній плиті + одна заслінка 3 мм на обидва, ходить угору. Розмір - з тієї самої
  // функції, що й у 3D (primaryOvalLayout).
  const oval = primaryOvalLayout(cfg, steelCm);
  // Низька піч: у верхньому положенні пластина заходить під раму дверцят - кажемо це прямо в нотатці.
  const gateUnderDoor = oval.yCm + oval.travelCm + oval.gateHCm / 2 > oval.openingBottom - DOOR_OVERLAP_CM;
  const travelMm = Math.round(oval.travelCm * 10);
  const gateNote = lang === 'en'
    ? `holes in the front plate, under the door; the gate slides ${travelMm} mm up in guides, two spring strips hold it; hole for the M6 knob in the middle, 11 mm from the lower edge${gateUnderDoor ? '; note: fully open it reaches behind the door frame' : ''}`
    : `отвори в передній плиті під дверцятами; заслінка ходить угору на ${travelMm} мм у напрямних, її тримають дві пружинні смужки; отвір під ручку М6 посередині, за 11 мм від нижнього краю${gateUnderDoor ? '; увага: у верхньому положенні заходить під раму дверцят' : ''}`;
  const gateP = add('Primary — 2 овальні отвори + заслінка', 1, oval.gateWCm, oval.gateHCm, oval.gateTCm, 'сталь 3 мм', isTubeDoor(cfg) ? tubeGateNote(cfg, oval, lang) : gateNote);
  addTubeGateParts(gateP, oval, add, lang);
  add('Напрямні primary-заслінки (Л/П)', 2, 1.5, oval.guideHCm, 0.7, 'сталь', lang === 'en' ? '4 mm spacer + 3 mm cover; slot for the 3 mm plate' : 'прокладка 4 мм + накладка 3 мм; паз під пластину 3 мм', 'bar');
  add('Упор primary-заслінки (нижній)', 1, oval.stopWCm, oval.stopHCm, oval.stopTCm, 'сталь', lang === 'en' ? 'weld under the closed plate: without it the gate drops out of the guides' : 'приварити під закритою пластиною: без нього заслінка випаде з напрямних', 'bar');
  // Secondary: 2 стояки + поперечна SS-труба з отворами.
  const intake = bottomIntakeGeometry(cfg);
  if (!frame) {
  const pattern = secondaryHolePattern(cfg);
  // Стояки, перемички до труби й заглушки. Профільну трубу купують готовою.
  const R = secondaryRiserLayout(cfg), dev = (hCm) => 2 * (R.chW + hCm), tubeOf = (hCm) => { const size = `${round(R.chW * 10, 0)}×${round(hCm * 10, 0)}×3`; return tr(`профільна труба ${size}`, `profile tube ${size}`); };
  const winTxt = `${round((R.chW - 0.6) * 10, 0)}×${round((R.arm.hCm - 0.6) * 10, 0)}`;
  add('Secondary стояки (Л/П)', 2, dev(R.chD), R.lenCm, R.wallT, 'сталь/профіль', tr(
    `${tubeOf(R.chD)}; стоїть на днищі над вікном, впритул до місця задньої стінки; спереду й з боків обварити згори, ззаду знизу крізь вікно в днищі, до того як стануть бокові й задня стінки та колектор; угорі спереду вікно ${winTxt} мм під перемичку`,
    `${tubeOf(R.chD)}; stands on the bottom over the window, tight against the line where the back panel will stand; weld the front and the sides from above and the rear from below through the window in the bottom, before the side and back panels and the collector go on; at the top front a ${winTxt} mm window for the arm`), 'tube');
  add('Secondary перемички до труби (Л/П)', 2, dev(R.arm.hCm), R.arm.lenCm, R.wallT, 'сталь/профіль', tr(
    `${tubeOf(R.arm.hCm)}; від верху стояка вперед уздовж бокової стінки; у внутрішній грані отвір Ø${fitByKey.tube.holeMm} мм під трубу з отворами, центр за ${round((R.arm.z1 - R.tubeZ) * 10, 0)} мм від переднього кінця`,
    `${tubeOf(R.arm.hCm)}; from the riser top forward along the side wall; in the inner face a D${fitByKey.tube.holeMm} mm hole for the tube with holes, centre ${round((R.arm.z1 - R.tubeZ) * 10, 0)} mm from the front end`), 'tube');
  add('Secondary заглушки стояків', 2, R.chW, R.chD, 0.3, 'сталь 3 мм', tr('на верх стояка', 'on the riser top'));
  add('Secondary заглушки перемичок', 2, R.chW, R.arm.hCm, 0.3, 'сталь 3 мм', tr('на передній кінець', 'on the front end'));
  const fTube = fitByKey.tube;
  const odMm = round(R.odCm * 10, 0);
  const holeNote = lang === 'en'
    ? `D${odMm}x1.5, ${pattern.count}xD${round(pattern.diaCm * 10, 0)} mm in ${pattern.rows} row(s), pitch ${round(pattern.pitchCm * 10, 1)} mm, first hole ${round(pattern.firstCm * 10, 0)} mm from the tube end: all holes between the arms, facing down; put it into both arms before the second riser is welded: later it does not go in${fTube ? `; axial float ${fTube.floatMm} mm, hole D${fTube.holeMm} mm` : ''}`
    : `Ø${odMm}×1.5, ${pattern.count}×Ø${round(pattern.diaCm * 10, 0)} мм у ${pattern.rows} ряд(и), крок ${String(round(pattern.pitchCm * 10, 1)).replace('.', ',')} мм, перший отвір за ${round(pattern.firstCm * 10, 0)} мм від кінця труби: усі отвори між перемичками, донизу; вставити в обидві перемички до того, як приварено другий стояк: потім не зайде${fTube ? `; осьовий хід ${fTube.floatMm} мм, отвір Ø${fTube.holeMm} мм` : ''}`;
  const tubeP = add('Secondary труба впоперек (SS)', 1, Math.PI * R.odCm, pattern.tubeLenCm, SECONDARY_TUBE_WALL_CM, 'нерж. 1.5 мм', holeNote, 'tube');
  tubeP.fitRef = fTube?.id || null;
  }
  // Нижній вхід secondary: профільний канал під днищем + щілина з повзуном.
  // Маса профілю рахується як розгортка стінки (kind 'tube'), а не як суцільний
  // брусок — інакше труба 60×40×2 «важила» б як пруток.
  const slide = intakeSlideLayout(intake);
  let facePlateP = null;
  if (intake.buildable) {
    // Рама: квадратна труба зі стінкою 3 мм рівно під стояками; інакше - профіль 2 мм уздовж задньої кромки.
    const ductT = intake.square ? intake.tubeWallT : 0.2, ductTmm = round(ductT * 10, 0), ductMat = intake.square ? 'сталь/профіль' : 'сталь/профіль 2 мм';
    const stock = intake.square || (intake.ductH === 4 && [4, 5, 6, 8, 10, 12].includes(intake.ductW)); // ходові розміри профільної труби
    const ductDev = 2 * (intake.ductW + intake.ductH);
    const armDev = 2 * (intake.ductD + intake.ductH);
    const ductNote = lang === 'en'
      ? `profile tube ${round(intake.ductW * 10, 0)}×${round(intake.ductH * 10, 0)}×${ductTmm}, under the stove bottom, between the legs${stock ? '' : '; if this size is not sold, bend a channel from 2 mm sheet and weld it to the bottom'}`
      : `профільна труба ${round(intake.ductW * 10, 0)}×${round(intake.ductH * 10, 0)}×${ductTmm}, під днищем, між ніжками${stock ? '' : '; якщо такої не продають, зігнути швелер із листа 2 мм і приварити до днища'}`;
    const holeSize = `${round(intake.holeW * 10, 0)}×${round(intake.holeDepth * 10, 0)}`;
    const ductBore = `${round((intake.ductW - 2 * ductT) * 10, 0)}×${round((intake.ductH - 2 * ductT) * 10, 0)}`;
    const tight = lang === 'en' ? '; continuous gas-tight weld to the bottom and to each other, test with soapy water: no bubbles' : '; варити суцільним герметичним швом до днища й між собою, перевірити мильною водою: бульбашок не має бути';
    const stockArm = [3, 4, 5, 6].includes(intake.ductH); // 30×30…30×60 продають готовими
    const armNote = intake.square ? (lang === 'en'
      ? `profile tube ${round(intake.ductD * 10, 0)}×${round(intake.ductH * 10, 0)}×${ductTmm} right under the baffle risers, 2 windows ${holeSize} mm into the bottom, behind the legs; cut 2 openings ${holeSize} mm in its top under these windows and 1 opening ${ductBore} mm in the middle of its front side for the longitudinal duct`
      : `профільна труба ${round(intake.ductD * 10, 0)}×${round(intake.ductH * 10, 0)}×${ductTmm} рівно під стояками бафля, 2 вікна ${holeSize} мм у днищі, позаду ніжок; прорізати в ньому 2 вирізи ${holeSize} мм зверху під цими вікнами й 1 виріз ${ductBore} мм спереду посередині під поздовжній канал`)
      : lang === 'en'
      ? `profile tube ${round(intake.ductD * 10, 0)}×${round(intake.ductH * 10, 0)}×2 along the rear edge of the bottom, ${lipMm} mm in from it${stockArm ? '' : '; if this size is not sold, bend a channel from 2 mm sheet and weld it to the bottom'}; cut 2 openings ${holeSize} mm in its top under the windows in the bottom and 1 opening ${ductBore} mm in the middle of its front side for the longitudinal duct`
      : `профільна труба ${round(intake.ductD * 10, 0)}×${round(intake.ductH * 10, 0)}×2 уздовж задньої кромки днища, за ${lipMm} мм від неї${stockArm ? '' : '; якщо такої не продають, зігнути швелер із листа 2 мм і приварити до днища'}; прорізати 2 вирізи ${holeSize} мм зверху під вікнами днища й 1 виріз ${ductBore} мм спереду посередині під поздовжній канал`;
    add('Нижній вхід — канал поздовжній', 1, ductDev, intake.ductLenCm, ductT, ductMat, ductNote + tight, 'tube');
    add('Нижній вхід — колектор поперечний', 1, armDev, intake.armSpanCm, ductT, ductMat, armNote + tight, 'tube');
    add('Нижній вхід — заглушки колектора', 2, intake.ductD, intake.ductH, 0.3, 'сталь 3 мм', tr('без них повітря заходить повз повзун', 'without them the air goes in past the slider'));
    facePlateP = addIntakeSlideParts(intake, slide, add, lang);
  }
  // Отвори листових деталей для різу (DXF): координати в мм від лівого нижнього кута заготовки, центр за ЗАОКРУГЛЕНИМ
  // розміром деталі з BOM. Формули - ті самі, що в 3D (config.js: cleanoutPortLayout, primaryOvalLayout, rearOutletLayout,
  // bottomIntakeGeometry). Щілину air-wash і отвори під її вісь додає блок air-wash нижче.
  const mm3 = (v) => round(v * 10, 3);
  // Стінки стоять на дні, тож висота отвору на стінці - від її нижнього краю, на товщину дна менша.
  const up = (y) => mm3(y - steelCm);
  if (hatch) backP.features.push({ key: 'cleanout', type: 'circle', cxMm: mm3(backP.wCm / 2), cyMm: up(hatch.yCm), rMm: mm3(hatch.rCm) });
  if (isRear) backP.features.push({ key: 'rearOutlet', type: 'circle', cxMm: mm3(backP.wCm / 2), cyMm: up(rl.yCm), rMm: mm3(sleeve.holeCm / 2) });
  else lidP.features.push({ key: 'flueHole', type: 'circle', cxMm: mm3(lidP.wCm / 2), cyMm: mm3(flueAxisZ(cfg) + d / 2 + shellLipCm(steelCm)), rMm: mm3(sleeve.holeCm / 2) });
  // Стояки стоять на днищі завжди, тож вікна під ними є й без каналу (повітря просто з-під печі).
  for (const sx of [-1, 1]) {
    floorP.features.push({ key: 'floorWindow', type: 'rect', cxMm: mm3(floorP.wCm / 2 + sx * intake.riserX), cyMm: mm3(intake.holeZ + d / 2 + shellLipCm(steelCm)), wMm: mm3(intake.holeW), hMm: mm3(intake.holeDepth) });
  }
  if (intake.buildable) {
    facePlateP.features.push({ key: 'intakeSlot', type: 'rect', cxMm: mm3(slide.slotX), cyMm: mm3(facePlateP.hCm / 2), wMm: mm3(intake.slotW), hMm: mm3(intake.slotH) });
  }
  if (oval.round) {
    // Дверцята з труби: довгі щілини із заокругленими кінцями.
    for (const sx of [-1, 1]) underDoorP.features.push({ key: 'primaryOval', type: 'slot', cxMm: mm3(underDoorP.wCm / 2 + sx * oval.xCm), cyMm: up(oval.yCm), wMm: mm3(oval.ovalWCm), hMm: mm3(oval.ovalHCm) });
  } else for (const sx of [-1, 1]) {
    underDoorP.features.push({ key: 'primaryOval', type: 'ellipse', cxMm: mm3(underDoorP.wCm / 2 + sx * oval.xCm), cyMm: up(oval.yCm), rxMm: mm3(oval.ovalWCm / 2), ryMm: mm3(oval.ovalHCm / 2) });
  }
  if (cfg.combustion && cfg.combustion.tertiary && cfg.combustion.tertiary.enabled) {
    const fTert = fitByKey.tertiary;
    const tertNote = `${cfg.combustion.tertiary.holeCount}×Ø${cfg.combustion.tertiary.holeDiameterCm} см` + (fTert ? (lang === 'en' ? `; axial float ${fTert.floatMm} mm, hole D${fTert.holeMm} mm` : `; осьовий хід ${fTert.floatMm} мм, отвір Ø${fTert.holeMm} мм`) : '');
    const tertP = add('Третинна труба (tertiary)', 1, Math.PI * 1.6, g.tertLen, 0.15, 'нерж. 1.5 мм', tertNote, 'tube');
    tertP.fitRef = fTert?.id || null;
  }
  if (cfg.combustion && cfg.combustion.catalyst && cfg.combustion.catalyst.enabled) {
    add('Каталітичний стільник', 1, cfg.chimney.diameterCm, cfg.chimney.diameterCm, 2.5, 'каталізатор', '', 'purchased');
  }
  // Air-wash: щілина в панелі над дверцятами, за нею гнутий козирок (одна деталь) з боковинками, заслінка на осі, упорні
  // кільця й ручка. Дверцята без скла: жодної з цих деталей та отворів немає.
  const wash = airWashLayout(cfg, steelCm);
  if (wash) {
    const longFlap = wash.flapWCm > 40;
    const washWarn = (wash.underShelf ? '' : lang === 'en' ? `; note: too little room above the door, the hood runs into the ${frame ? 'top' : 'smoke shelf'}` : `; увага: над дверцятами замало місця, козирок заходить у ${frame ? 'кришку' : 'димову полицю'}`)
      + (wash.aboveDoorOk ? '' : lang === 'en' ? '; note: the slot does not fit above the door' : '; увага: щілина не вміщується над дверцятами');
    // Числа нотаток - мм із розкладки (config.js); в українському тексті десяткова кома.
    const mmTxt = (cm) => String(round(cm * 10, 1)).replace('.', lang === 'en' ? '.' : ',');
    const bendR = mmTxt(AIR_WASH_BEND_R_CM), reach = mmTxt(wash.hoodOutCm), bendAt = mmTxt(wash.hoodBendCm), holeD = mmTxt(wash.holeRCm * 2);
    const maxDeg = Math.round(wash.flapMaxDeg), ribH = mmTxt(AIR_WASH_RIB_H_CM), ribAt = Math.ceil(wash.ribFromEdgeCm * 10 - 1e-6);
    const hoodP = add('Air-wash козирок (гнутий)', 1, wash.hoodWCm, wash.hoodFlatCm, wash.wallTCm, 'сталь 3 мм', (lang === 'en'
      ? `one 90° bend, inner radius ${bendR} mm, reach ${reach} mm from the front panel; bend line (layer MARK in the DXF) ${bendAt} mm from the edge welded to the panel above the slot, the wall hangs down; the height is the developed length - check it on your press brake`
      : `один згин 90°, внутрішній радіус ${bendR} мм, виступ ${reach} мм від передньої панелі; лінія згину (шар MARK у DXF) за ${bendAt} мм від краю, який приварюється до панелі над щілиною, стінка йде вниз; висота заготовки - розгортка, перевірити під свій листогиб`) + washWarn);
    const sideWeld = lang === 'en'
      ? `; put it on the axle first, then weld only the lower ${round(TUBE_DOOR.washSideWeldCm * 10, 0)} mm, never near the hole: the axle would seize`
      : `; спершу надіти на вісь, тоді варити лише нижні ${round(TUBE_DOOR.washSideWeldCm * 10, 0)} мм, біля отвору не варити: вісь заклинить`;
    const washSideP = add('Air-wash козирок — боковинки (Л/П)', 2, wash.sideWCm, wash.sideHCm, wash.wallTCm, 'сталь 3 мм', (lang === 'en'
      ? `inside the hood profile, front edge against the front panel; hole D${holeD} for the axle; chamfer the corner at the bend by ${bendR} mm (inner bend radius)`
      : `усередині профілю козирка, передньою кромкою до передньої панелі; отвір Ø${holeD} під вісь; кут біля згину зняти фаскою ${bendR} мм (внутрішній радіус згину)`) + sideWeld);
    const stopMm = round(TUBE_DOOR.washStopCm * 10, 0), dotMm = round((innerW / 2 - wash.slotWCm / 2 + TUBE_DOOR.washStopInCm) * 10, 0);
    add('Air-wash заслінка (флоп)', 1, wash.flapWCm, wash.flapHCm, wash.wallTCm, 'сталь 3 мм',
      (lang === 'en'
        ? `weld the top edge to the axle; on the front panel, 2 mm below the slot, ${dotMm} mm from its inner left and right edges, build up two weld dots ${stopMm} mm high: the closed flap rests on them and never shuts the air off completely (embers without air give off carbon monoxide); turning the axle swings it back until it rests on the hood wall (about ${maxDeg}°)`
        : `приварити верхнім краєм до осі; на передній стінці, за 2 мм під щілиною й за ${dotMm} мм від лівої та правої бокових стінок, наплавити дві точки висотою ${stopMm} мм: закрита заслінка лягає на них і ніколи не перекриває повітря повністю (жарини без повітря дають чадний газ); поворот осі відводить назад до упору в стінку козирка (≈${maxDeg}°)`)
      + (!longFlap ? '' : lang === 'en'
        ? `; long strip: an edge flange does not fit here; for stiffness add a strip up to ${ribH} mm high on the firebox face, no closer than ${ribAt} mm to the bottom edge, or make two sections`
        : `; довга смуга: відбортовка краю тут не вміщується; для жорсткості - смужка до ${ribH} мм заввишки на грані з боку топки, не ближче ${ribAt} мм до нижнього краю, або дві секції`));
    add('Вісь air-wash заслінки (пруток Ø8)', 1, wash.rodLenCm, wash.rodDCm, wash.rodDCm, 'сталь', lang === 'en' ? 'through the hood side plates and both side panels' : 'крізь боковинки козирка й обидві боковини печі', 'bar');
    const playMm = round(wash.collarPlayCm * 10, 1), boreMm = round(wash.rodDCm * 10, 0), odMm = round(wash.collarODCm * 10, 0), collarMm = round(wash.collarWCm * 10, 0);
    add('Air-wash упорні кільця осі', 2, wash.collarODCm, wash.collarODCm, wash.collarWCm, 'сталь', lang === 'en'
      ? `bore D${boreMm}, outer D${odMm}, width ${collarMm} mm, tack to the axle; inside the hood between the flap ends and the side plates, play ${playMm} mm per side`
      : `отвір Ø${boreMm}, зовні Ø${odMm}, ширина ${collarMm} мм, прихопити до осі; усередині козирка між торцями заслінки й боковинками, люфт ${String(playMm).replace('.', ',')} мм з боку`, 'purchased');
    add('Air-wash ручка заслінки', 1, 6, 3, 0.8, 'сталь', lang === 'en' ? 'weld to the right end of the axle, lever pointing back, pressing the spring washer against the side panel: it holds the position' : 'приварити до правого кінця осі, важіль назад, притиснувши пружинну шайбу до бокової стінки: вона тримає положення', 'bar');
    // Отвори й лінії під це в листових деталях: щілина над дверцятами, вісь крізь боковини печі й боковинки козирка,
    // лінія згину козирка (шар MARK, не отвір) за hoodBendCm від краю заготовки, що приварюється до панелі.
    overDoorP.features.push({ key: 'airWashSlot', type: 'rect', cxMm: mm3(overDoorP.wCm / 2), cyMm: mm3(wash.slotYCm - openingTop), wMm: mm3(wash.slotWCm), hMm: mm3(wash.slotHCm) });
    sideP.features.push({ key: 'airWashRod', type: 'circle', cxMm: mm3(shellLipCm(steelCm) + steelCm + wash.rodBackCm), cyMm: up(wash.rodYCm), rMm: mm3(wash.holeRCm) });
    washSideP.features.push({ key: 'airWashRod', type: 'circle', cxMm: mm3(wash.rodBackCm), cyMm: mm3(wash.rodYCm - wash.hoodBottomY), rMm: mm3(wash.holeRCm) });
    hoodP.features.push({ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: mm3(wash.hoodBendCm), x2Mm: mm3(hoodP.wCm), y2Mm: mm3(wash.hoodBendCm) });
  }
  // Шамот + ізоляція
  addLiningParts(cfg, add, lang, fitByKey.brick, g.lining);
  // Димохід і комір (короткий патрубок, у який вставляють трубу)
  const pipeNote = tr(`купити готову, Ø${cfg.chimney.diameterCm} см`, `buy ready-made, D${cfg.chimney.diameterCm} cm`);
  const elbowNote = tr('; довжина між осями: уточнити за купленими колінами', '; length between axes: adjust to the elbows you buy');
  const collarNote = tr(`патрубок: усередині Ø${round(sleeve.idCm * 10, 0)}, зовні Ø${round(sleeve.odCm * 10, 0)} мм; труба заходить у нього не менше ніж на 50 мм`, `sleeve: inside D${round(sleeve.idCm * 10, 0)}, outside D${round(sleeve.odCm * 10, 0)} mm; the pipe goes at least 50 mm into it`);
  if (isRear) {
    // Вертикаль починається над трійником і доходить до тієї самої
    // абсолютної висоти, що й у верхнього виходу (та сама формула, що в 3D).
    const riseY0 = rl.yCm + rl.teeH / 2;
    const topAbs = h - rl.steelT / 2 + cfg.chimney.heightCm;
    const riserLen = Math.max(10, topAbs - riseY0);
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см', 1, Math.PI * chimR * 2, riserLen, 0.3, 'сталь 3 мм', pipeNote, 'tube');
    add('Комір заднього виходу', 1, sleeve.devCm, sleeve.hCm, 0.3, 'сталь 3 мм', collarNote, 'tube', true);
    const connNote = lang === 'en'
      ? `Ø${cfg.chimney.diameterCm} cm, slope up towards the tee (practical recommendation, about 2%)`
      : `Ø${cfg.chimney.diameterCm} см, ухил угору до трійника (практична рекомендація, близько 2%)`;
    add('Горизонтальний патрубок', 1, Math.PI * chimR * 2, rl.connectorCm, 0.3, 'сталь 3 мм', connNote + elbowNote, 'tube');
    const teeNote = lang === 'en'
      ? `Ø${cfg.chimney.diameterCm} cm, cleanout cap at the bottom`
      : `Ø${cfg.chimney.diameterCm} см, заглушка ревізії знизу`;
    add('Трійник 90° з ревізією', 1, cfg.chimney.diameterCm, cfg.chimney.diameterCm * 1.3, 0.3, 'сталь', teeNote, 'purchased');
  } else if (cfg.chimney.route === 'wall') {
    // Верхній вихід у стінний димохід — ті самі формули, що в stove-builder.js:
    // підйом над кришкою (wallRiseCm), горизонталь назад 0.3·D + патрубок,
    // вертикаль до тієї ж абсолютної висоти, два коліна 90°.
    const wallRiseCm = Math.min(cfg.chimney.heightCm * 0.5, 40);
    const runCm = (d / 2 + flueAxisZ(cfg)) + rl.connectorCm; // рама: вісь труби ближче до задньої стінки
    const pipeDev = Math.PI * chimR * 2;
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см — підйом', 1, pipeDev, wallRiseCm, 0.3, 'сталь 3 мм', pipeNote + elbowNote, 'tube');
    const runNote = lang === 'en'
      ? `Ø${cfg.chimney.diameterCm} cm, slope up towards the wall (practical recommendation, about 2%)`
      : `Ø${cfg.chimney.diameterCm} см, ухил угору до стіни (практична рекомендація, близько 2%)`;
    add('Горизонталь до стінного димоходу', 1, pipeDev, runCm, 0.3, 'сталь 3 мм', runNote + elbowNote, 'tube');
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см — вертикаль', 1, pipeDev, Math.max(10, cfg.chimney.heightCm - wallRiseCm), 0.3, 'сталь 3 мм', pipeNote + elbowNote, 'tube');
    add('Коліно 90°', 2, cfg.chimney.diameterCm, cfg.chimney.diameterCm * 1.3, 0.3, 'сталь', `Ø${cfg.chimney.diameterCm}`, 'purchased');
    add('Комір димоходу', 1, sleeve.devCm, sleeve.hCm, 0.3, 'сталь 3 мм', collarNote, 'tube', true);
  } else {
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см', 1, Math.PI * chimR * 2, cfg.chimney.heightCm, 0.3, 'сталь 3 мм', pipeNote, 'tube');
    add('Комір димоходу', 1, sleeve.devCm, sleeve.hCm, 0.3, 'сталь 3 мм', collarNote, 'tube', true);
  }
  // Ніжки
  // Ніжки — ПРОФІЛЬНА труба 50×50×3 (≈4.4 кг/м), а не суцільний пруток:
  // раніше рядок рахувався як 5×5 см суцільного перерізу (19.6 кг/м) і на
  // Standard давав 11.8 кг замість ~2.8 кг. Маса = розгортка стінки × товщина,
  // так само, як в інших профілів/коробів (kind 'tube').
  if (legH > 0) {
    const legNote = tr(`профільна труба 50×50×3, приварена до днища ${steelMm} мм`, `profile tube 50×50×3, welded to the ${steelMm} mm bottom`);
    add('Ніжки 50×50', 4, LEG_SIZE_CM * 4, legH, 0.3, 'сталь/профіль', legNote, 'tube');
  }
  // Теплові екрани
  // Теплові екрани — лише якщо увімкнені (опція).
  if (cfg.visibility && cfg.visibility.shields) {
    // Задній екран: із заднім виходом коротший (під комір), із люком чистки - з вирізом навпроти нього (rearShieldLayout).
    const rear = rearShieldLayout(cfg, steelCm), sideH = Math.min(h - 4, h * 0.78);
    const post = (p, half) => { for (const x of [p.wCm / 2 - half, p.wCm / 2 + half]) for (const y of [6 - SHIELD_Y0_CM, p.hCm - 4]) p.features.push({ key: 'shieldPost', type: 'circle', cxMm: mm3(x), cyMm: mm3(y), rMm: 3.5 }); };
    const rearP = add('Тепловий екран — задній', 1, rear.wCm, rear.hCm, 0.3, 'сталь 3 мм', tr('за 30 мм від печі, на 4 втулках', '30 mm from the stove, on 4 stand-offs') + (rear.hatchYCm == null ? '' : tr('; виріз навпроти люка чистки', '; cut-out opposite the cleaning port')));
    if (rear.hatchYCm != null) rearP.features.push({ key: 'cleanout', type: 'circle', cxMm: mm3(rearP.wCm / 2), cyMm: mm3(rear.hatchYCm), rMm: mm3(SHIELD_HATCH_R_CM) });
    post(rearP, w / 4);
    post(add('Тепловий екран — бічні (Л/П)', 2, d - 4, sideH, 0.3, 'сталь 3 мм', tr('за 30 мм від печі, кожен на 4 втулках', '30 mm from the stove, each on 4 stand-offs')), d / 4);
    add('Екран — втулка', 3 * SHIELD_POSTS, 1.2, 3, 1.2, 'сталь', tr('Ø12×30 з різьбою М6, приварена до стінки печі', 'D12x30 with an M6 thread, welded to the stove wall'), 'bar');
  }
  addFastenerParts(cfg, add, lang, { hatch, wash, shields: Boolean(cfg.visibility?.shields), clips: !isTubeDoor(cfg) && hasDoorGlass(cfg) ? stripDoorLayout(cfg, steelCm).clips : 0 });

  // Номер деталі = 1-based індекс рядка BOM (перший стовпчик CSV і мітка в DXF). Новий рядок додавати лише за наявним порядком add().
  parts.forEach((p, i) => { p.no = i + 1; });
  const steelMass = parts.filter(p => METAL_RX.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const brickMass = parts.filter(p => /firebrick|шамот/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const glassMass = parts.filter(p => /glass|скло/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const insMass = parts.filter(p => /vermiculite|CFB|вермикуліт|легка цегла|light brick|шнур|rope|стрічка|tape/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const cutParts = parts.filter(p => p.cutFromSheet); // лише те, що ріжуть із листа: готові труби й прутки сюди не входять
  const cutAreaCm2 = cutParts.reduce((s, p) => s + p.areaCm2 * p.qty, 0);
  const physics = physicsResult || PhysicsModel.evaluate(cfg);
  const fitIssues = fitPlan.rows.filter(r => r.status === 'fix').length;

  return {
    estimate: true,
    stationary: true, // фізика — стаціонарна модель (transitionDisclaimer), не розпал/дозавантаження
    parts,
    weldPlan,
    fitPlan,
    fitIssues,
    totals: {
      steelMassKg: round(steelMass, 1),
      brickMassKg: round(brickMass, 1),
      insulationMassKg: round(insMass, 1),
      glassMassKg: round(glassMass, 2),
      totalMassKg: round(steelMass + brickMass + glassMass + insMass, 1),
      steelAreaM2: round(cutAreaCm2 / 10000, 2),
      cutAreaM2: round((cutAreaCm2 * BLANK_ALLOWANCE) / 10000, 2), // площа заготовок із запасом (оцінка), НЕ довжина/площа різу й не результат розкладки
      // Одна цифра: план швів, він же сума «шов × кількість» по всіх рядках BOM.
      weldMeters: weldPlan.totalM,
      purchasedCount: parts.filter(p => p.kind === 'purchased').reduce((s, p) => s + p.qty, 0),
      partCount: parts.reduce((s, p) => s + p.qty, 0),
    },
    metrics: {
      heatOutputKw: physics.metrics.heatOutputKw,
      efficiencyPct: physics.metrics.efficiencyPct,
      fireboxLiters: physics.metrics.fireboxLiters,
    },
  };
}

// Запас до площі заготовок (BLANK_ALLOWANCE, thresholds.js) — константа-ОЦІНКА, плоска
// надбавка; реальної розкладки (nesting) у коді немає.

export function bomToCsv(bom, lang = 'uk') {
  const head = lang === 'en'
    ? 'No,Part,Qty,Width cm,Height cm,Thickness cm,Type,Blank area cm2,Mass kg,Material,Weld cm,Note'
    : '№,Деталь,К-ть,Ширина см,Висота см,Товщина см,Тип,Площа заготовки см2,Маса кг,Матеріал,Шов см,Примітка';
  const kindTxt = lang === 'en'
    ? { sheet: 'sheet', bar: 'bar', tube: 'tube', flat: 'developed', purchased: 'purchased' }
    : { sheet: 'лист', bar: 'планка', tube: 'труба', flat: 'розгортка', purchased: 'покупна' };
  const esc = (v) => { const s = String(v == null ? '' : v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const tx = PROD_TXT[lang] || PROD_TXT.uk;
  const noteOf = (p) => {
    const tol = p.tolMm != null ? `±${p.tolMm} ${tx.tolUnit}` : '';
    return [p.note, p.weldRef, p.fitRef, tol].filter(Boolean).join('; ');
  };
  const rows = bom.parts.map((p) => [
    p.no, p.name, p.qty, p.wCm, p.hCm, p.tCm, kindTxt[p.flat ? 'flat' : p.kind] || p.kind,
    (p.kind === 'purchased' ? '' : p.areaCm2), p.massKg, p.mat, p.weldCm, noteOf(p),
  ].map(esc).join(','));
  // Підсумок — теж рівно 12 полів (як заголовок і кожен рядок деталі): решта
  // колонок порожні, а зведення тексту йде в останню (Примітка/Note), інакше
  // короткий "РАЗОМ,,сталь Х кг,..." рядок ламав табличні парсери, які
  // очікують однакову кількість полів у кожному рядку CSV.
  const summary = lang === 'en'
    ? `steel ${bom.totals.steelMassKg} kg, brick ${bom.totals.brickMassKg} kg, glass ${bom.totals.glassMassKg} kg, blanks ${bom.totals.cutAreaM2} m2 (+${BLANK_ALLOWANCE_PCT}% allowance), weld ${bom.totals.weldMeters} m, purchased ${bom.totals.purchasedCount} pcs, total ${bom.totals.totalMassKg} kg (estimate)`
    : `сталь ${bom.totals.steelMassKg} кг, шамот ${bom.totals.brickMassKg} кг, скло ${bom.totals.glassMassKg} кг, заготовки ${bom.totals.cutAreaM2} м2 (+${BLANK_ALLOWANCE_PCT}% запас), шов ${bom.totals.weldMeters} м, покупних ${bom.totals.purchasedCount} шт, загалом ${bom.totals.totalMassKg} кг (оцінка)`;
  const totalsRow = ['', lang === 'en' ? 'TOTAL' : 'РАЗОМ', '', '', '', '', '', '', '', '', '', summary].map(esc).join(',');
  // Виробничий шар (блок G): ще 2 рядки по 12 полів — довідка про допуски й
  // дисклеймер стаціонарної моделі. Ті самі 12 колонок, решта полів порожні
  // (як і в рядку РАЗОМ; мітка в колонці «Деталь», «№» порожня), текст — в останньому полі (Примітка/Note).
  const S = STR[lang] || STR.uk;
  const tolRow = ['', tx.csvTolLabel, '', '', '', '', '', '', '', '', '', tx.csvTolerances].map(esc).join(',');
  const noteRow = ['', tx.csvNoteLabel, '', '', '', '', '', '', '', '', '', S.transitionDisclaimerShort].map(esc).join(',');
  // Специфікація матеріалів (js/spec.js): ті самі 12 полів, назва в колонці «Деталь», текст в останній.
  const specRows = buildSpec(bom, lang).map((r) => ['', `${tx.csvSpecLabel}: ${r.name}`, '', '', '', '', '', '', '', '', '', r.text].map(esc).join(','));
  return [head, ...rows, totalsRow, ...specRows, tolRow, noteRow].join('\n');
}

// DXF R12 ASCII для лазерного/плазмового різу: листові сталеві деталі (kind sheet) і розгортки з листа (kind tube з
// прапорцем flat у add()), розкладені js/cutlayout.js по листах 1250x2500 мм (окремі аркуші за товщиною). Одиниці -
// міліметри. Сутності: LINE, CIRCLE, TEXT.
// Шари: CUT (контури), HOLE (отвори), MARK (номери деталей = перший стовпчик BOM, лінії згину - features type 'line',
// їх позначають, а не ріжуть, і службові рядки INFO/WARN), SHEET
// (контур аркуша), NOTE (затверджена нотатка безпеки з js/safety.js). Нотатка: коментар групи 999 ПЕРШИМ рядком файлу
// і окремий TEXT на шарі NOTE поза листами (y < 0). Кирилиці в DXF немає навмисно: R12 не знає UTF-8, а кодової
// сторінки у файлі немає. Параметр lang на DXF не впливає (завжди англійський BOM). Без компенсації різу й підводів.
const DXF_LAYERS = [['CUT', 1], ['HOLE', 5], ['MARK', 3], ['SHEET', 8], ['NOTE', 2]];

// Повертає { text, layout }: рядок DXF і розкладка (sheets, oversize, notCut, warnings, orient) для перевірок і звітів.
// opts - необов'язкові параметри buildCutLayout (для тестів і порівнянь; buildDXF їх не передає: орієнтація 'auto').
export function buildDXFExport(cfg, opts = {}) {
  const bom = buildBOM(cfg, null, 'en');
  const layout = buildCutLayout(bom.parts, opts);
  const { lenMm, widMm, marginMm, gapMm } = layout.sheet;
  const out = [];
  const f3 = (v) => (Math.abs(v) < 0.0005 ? 0 : v).toFixed(3);
  const line = (layer, x1, y1, x2, y2) => {
    out.push('0', 'LINE', '8', layer, '10', f3(x1), '20', f3(y1), '30', f3(0), '11', f3(x2), '21', f3(y2), '31', f3(0));
  };
  const circle = (layer, cx, cy, r) => {
    out.push('0', 'CIRCLE', '8', layer, '10', f3(cx), '20', f3(cy), '30', f3(0), '40', f3(r));
  };
  const text = (tx, ty, h, s, layer = 'MARK') => {
    out.push('0', 'TEXT', '8', layer, '10', f3(tx), '20', f3(ty), '30', f3(0), '40', f3(h), '1', dxfAscii(s).slice(0, 200) || 'PART');
  };
  const rect = (layer, x0, y0, x1, y1) => { line(layer, x0, y0, x1, y0); line(layer, x1, y0, x1, y1); line(layer, x1, y1, x0, y1); line(layer, x0, y1, x0, y0); };

  // Службові рядки під нотаткою (y < 0): NOTE (10 мм) у (20, -30), далі INFO/WARN із кроком 14 мм від y = -50.
  const note = safetyDxfNote();
  text(20, -30, 10, note, 'NOTE');
  const service = [`INFO UNITS MM. SHEET ${lenMm}X${widMm}. MARGIN ${marginMm} GAP ${gapMm}. NO KERF COMPENSATION, NO LEAD-INS. NUMBERS = BOM NO. SIMPLE SHELF LAYOUT, NOT OPTIMISED.`];
  if (layout.sheets.some((s) => s.placements.some((p) => p.features.some((f) => f.type === 'line')))) service.push('INFO A LINE ON LAYER MARK IS A BEND LINE: MARK IT, DO NOT CUT.');
  for (const w of layout.warnings) service.push(w.text);
  // У DXF лише ASCII: знаки з назв замінюємо на читані, інакше dxfAscii лишив би пробіл («Ø17.5» -> «17.5», «50×50» -> «50 50»).
  const asciiName = (s) => s.replace(/Ø/g, 'D').replace(/×/g, 'x').replace(/°/g, ' deg').replace(/[—–]/g, '-');
  for (const n of layout.notCut) {
    service.push(`INFO #${n.no} x${n.qty} ${n.reason} ${Math.round(n.wCm * 10)}x${Math.round(n.hCm * 10)} t${n.tMm} mm - ${asciiName(n.name)}`);
  }
  service.forEach((s, i) => text(20, -50 - 14 * i, 6, s));

  for (const s of layout.sheets) {
    rect('SHEET', s.x0, s.y0, s.x0 + s.wMm, s.y0 + s.hMm);
    text(s.x0, s.hMm + 20, 20, `SHEET ${s.index} T${s.tMm} MM ${s.stainless ? 'STAINLESS ' : ''}${s.wMm}X${s.hMm} PARTS ${s.placements.length}`, 'SHEET');
    for (const p of s.placements) {
      for (const hf of p.features) {
        if (hf.type === 'line') line('MARK', hf.x1, hf.y1, hf.x2, hf.y2); // лінія згину: гравірувати, не різати
        else if (hf.type === 'circle') circle('HOLE', hf.cx, hf.cy, hf.r);
        else if (hf.type === 'rect') rect('HOLE', hf.cx - hf.w / 2, hf.cy - hf.h / 2, hf.cx + hf.w / 2, hf.cy + hf.h / 2);
        else {
          const pts = hf.type === 'slot' ? slotPoints(hf) : Array.from({ length: ELLIPSE_SEGMENTS }, (_, k) => {
            const a = (2 * Math.PI * k) / ELLIPSE_SEGMENTS;
            return [hf.cx + hf.rx * Math.cos(a), hf.cy + hf.ry * Math.sin(a)];
          });
          pts.forEach((pt, k) => { const q = pts[(k + 1) % pts.length]; line('HOLE', pt[0], pt[1], q[0], q[1]); });
        }
      }
      rect('CUT', p.xMm, p.yMm, p.xMm + p.wMm, p.yMm + p.hMm);
      text(p.markX, p.markY, p.markH, p.label);
    }
  }

  const head = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LTYPE', '70', '1', '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0', '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', String(DXF_LAYERS.length),
    ...DXF_LAYERS.flatMap(([name, color]) => ['0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS']),
    '0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  return { text: ['999', note, ...head, ...out, '0', 'ENDSEC', '0', 'EOF'].join('\n'), layout };
}

export function buildDXF(cfg, lang = 'uk') {
  void lang;
  return buildDXFExport(cfg).text;
}

// Технічне креслення у SVG: front/side/top. Підлога — внизу (Y інвертований коректно).
export function buildDrawingSVG(cfg, lang = 'uk') {
  const { widthCm: W, depthCm: D, heightCm: H, legHeightCm: L } = cfg.dimensions;
  const steelMm = cfg.materials.steelThicknessMm;
  const steelCm = steelMm / 10;
  const brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const scale = 3; // px per cm
  const margin = 70;
  const px = (v) => round(v * scale, 1);
  const u = lang === 'en' ? 'cm' : 'см';
  const lbBody = lang === 'en' ? 'Body H' : 'H корпусу';
  const lbLegs = lang === 'en' ? 'Legs' : 'Ніжки';
  const lbTotal = lang === 'en' ? 'Overall H' : 'H загальна';
  const lbDoor = lang === 'en' ? 'door' : 'дверцята';
  const lbBaffle = lang === 'en' ? 'baffle Y' : 'бафль Y';
  const lbRear = lang === 'en' ? 'rear outlet Ø' : 'задній вихід Ø';
  const lbConn = lang === 'en' ? 'connector' : 'патрубок';
  const lbOutletY = lang === 'en' ? 'outlet Y' : 'Y виходу';
  const lbBack = lang === 'en' ? 'back' : 'зад';
  const lbFront = lang === 'en' ? 'front' : 'перед';
  const lbTee = lang === 'en' ? 'tee' : 'трійник';
  // ВЛАСНІ імена для нових величин: L і D у цій функції вже означають ніжки
  // і глибину корпусу, тож «довжина патрубка» й «діаметр труби» — окремо.
  const lbIntake = lang === 'en' ? 'bottom intake' : 'нижній вхід';
  // Рама з труби: у боковому виді бафль похилий (стояк, бокова й передня труба, половинки, стрілка повітря вниз),
  // у виді спереду - два його краї; труба й ніжки стоять там само, де в 3D.
  const FL = isFrameBaffle(cfg) ? baffleFrameLayout(cfg) : null;
  const flueFromRear = flueAxisZ(cfg) + D / 2;
  const isRearView = cfg.chimney?.outlet === 'rear';
  const rl = rearOutletLayout(cfg);
  // Виробничий шар (блок G): план швів/посадок — джерело виносок ISO 2553,
  // таблиці посадок і технічних вимог на кресленні.
  const weldPlan = buildWeldPlan(cfg);
  const fitPlan = buildFitPlan(cfg);
  const tx = PROD_TXT[lang] || PROD_TXT.uk;
  const bomForMass = buildBOM(cfg, null, lang);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Нижній канал secondary малюємо на всіх видах: інакше креслення й BOM
  // розійшлися б на цілий вузол під днищем (і монтажник приварив би ніжки
  // там, де має проходити канал).
  const bi = bottomIntakeGeometry(cfg);
  const connLenCm = isRearView ? rl.connectorCm : 0;
  const flueDiaCm = cfg.chimney.diameterCm;
  const outletYCm = rl.yCm;
  const dimLine = (x1, y1, x2, y2, label, side = 'top') => {
    const midX = (x1 + x2) / 2, midY = (y1 + y2) / 2;
    const tx = side === 'top' ? midX : midX - 6;
    const ty = side === 'top' ? midY - 8 : midY + 4;
    // Плашка під підпис має підлаштовуватись під довжину тексту, інакше довші
    // підписи ("H корпусу 95 см", "H загальна 110 см") вилазять за рамку 64px
    // і перекриваються з сусідніми.
    const boxW = Math.max(64, label.length * 6.3 + 14);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#333" stroke-width="1" marker-start="url(#arrow)" marker-end="url(#arrow)"/>
      <rect x="${tx - boxW / 2}" y="${ty - 10}" width="${boxW}" height="16" rx="3" fill="#fff" stroke="#4f8cff"/><text x="${tx}" y="${ty + 2}" text-anchor="middle" font-size="10" fill="#172033">${label}</text>`;
  };

  // ---- FRONT VIEW ----
  const fw = px(W), fh = px(H + L);
  const fx0 = margin, fy0 = margin;
  const floorY = fy0 + fh;                      // низ = підлога
  const sy = (cm) => floorY - px(cm);           // см від підлоги → екран Y
  const doorW = Math.min(cfg.door.widthCm, W - steelCm * 4);
  const doorH = Math.min(cfg.door.heightCm, H - steelCm * 4);
  const doorCenterCm = L + doorCenterY(cfg, steelCm);
  const dx0 = fx0 + (fw - px(doorW)) / 2;
  const dyTop = sy(doorCenterCm + doorH / 2);
  const baffleY = Math.max(steelCm * 4, Math.min(H - steelCm * 2, cfg.baffle.heightCm));
  const front = `
    <rect x="${fx0}" y="${fy0}" width="${fw}" height="${fh}" fill="#f8f9fb" stroke="#172033" stroke-width="1.5"/>
    ${L > 0 ? `<line x1="${fx0}" y1="${sy(L)}" x2="${fx0 + fw}" y2="${sy(L)}" stroke="#172033" stroke-width="1" stroke-dasharray="3 3"/>` : ''}
    <rect x="${dx0}" y="${dyTop}" width="${px(doorW)}" height="${px(doorH)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1" stroke-dasharray="4 2"/>
    <text x="${dx0 + px(doorW) / 2}" y="${dyTop + px(doorH) / 2}" text-anchor="middle" font-size="10" fill="#4f8cff">${lbDoor}</text>
    <line x1="${fx0}" y1="${sy(L + baffleY)}" x2="${fx0 + fw}" y2="${sy(L + baffleY)}" stroke="#c56a2d" stroke-width="1.5" stroke-dasharray="6 3"/>
    ${FL ? `<line x1="${fx0}" y1="${sy(L + FL.yFrontLow)}" x2="${fx0 + fw}" y2="${sy(L + FL.yFrontLow)}" stroke="#c56a2d" stroke-width="1" stroke-dasharray="2 3"/>
    <text x="${fx0 + fw - 8}" y="${sy(L + FL.yFrontLow) - 4}" text-anchor="end" font-size="9" fill="#c56a2d">${round(FL.yFrontLow, 1)} ${u}, ${lbFront}</text>` : ''}
    <text x="${fx0 + fw - 8}" y="${sy(L + baffleY) - 4}" text-anchor="end" font-size="9" fill="#c56a2d">${lbBaffle}=${cfg.baffle.heightCm} ${u}${FL ? `, ${lbBack}` : ''}</text>
    ${isRearView ? `<circle cx="${fx0 + fw / 2}" cy="${sy(L + outletYCm)}" r="${px(flueDiaCm / 2)}" fill="none" stroke="#4f8cff" stroke-width="1" stroke-dasharray="4 2"/>
    <text x="${fx0 + fw / 2}" y="${sy(L + outletYCm) - px(flueDiaCm / 2) - 4}" text-anchor="middle" font-size="9" fill="#4f8cff">${lbRear}${flueDiaCm} ${u}</text>` : ''}
    ${bi.buildable ? `<rect x="${fx0 + fw / 2 - px(bi.ductW / 2)}" y="${sy(L)}" width="${px(bi.ductW)}" height="${px(bi.ductH)}" fill="#eafaf0" stroke="#22c55e" stroke-width="1"/>
    <rect x="${fx0 + fw / 2 - px(bi.slotW / 2)}" y="${sy(L - (bi.ductH - bi.slotH) / 2)}" width="${px(bi.slotW)}" height="${px(bi.slotH)}" fill="#fff" stroke="#22c55e" stroke-width="1" stroke-dasharray="3 2"/>
    <text x="${fx0 + fw / 2 + px(bi.ductW / 2) + 4}" y="${sy(L - bi.ductH / 2) + 3}" font-size="9" fill="#22c55e">${lbIntake} ${bi.slotW}×${bi.slotH} ${u}</text>` : ''}
    ${dimLine(fx0, floorY + 20, fx0 + fw, floorY + 20, `W ${W} ${u} ±${tolFor(ISO13920_B, W * 10)}`, 'top')}
    ${dimLine(fx0 + fw + 20, sy(L), fx0 + fw + 20, sy(L + H), `${lbBody} ${H} ${u} ±${tolFor(ISO13920_B, H * 10)}`, 'side')}
    ${L > 0 ? dimLine(fx0 + fw + 48, sy(0), fx0 + fw + 48, sy(L + H), `${lbTotal} ${H + L} ${u} ±${tolFor(ISO13920_B, (H + L) * 10)}`, 'side') : ''}
    ${L > 0 ? dimLine(fx0 - 22, sy(0), fx0 - 22, sy(L), `${lbLegs} ${L} ${u} ±${tolFor(ISO13920_B, L * 10)}`, 'side') : ''}
  `;
  // ---- SIDE VIEW ---- (лівий край = ЗАД печі, як і верхній край виду зверху)
  // Задній патрубок малюється ліворуч від виду, тож зсуваємо вид і на ту саму
  // величину збільшуємо totalW — інакше патрубок до 150 см (450 px) наїхав би
  // на фронтальний вид, а бічний вид обрізався б по краю полотна.
  const sideShift = isRearView ? px(connLenCm + flueDiaCm) : 0;
  const sx0 = margin + fw + 150 + sideShift;
  const sw = px(D);
  const connX0 = sx0 - px(connLenCm);
  const outletCy = sy(L + outletYCm);
  const rearSide = isRearView ? `
    <rect x="${connX0}" y="${outletCy - px(flueDiaCm / 2)}" width="${px(connLenCm)}" height="${px(flueDiaCm)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <rect x="${connX0 - px(flueDiaCm / 2)}" y="${outletCy - px(rl.teeH / 2)}" width="${px(flueDiaCm)}" height="${px(rl.teeH)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <text x="${connX0}" y="${outletCy + px(rl.teeH / 2) + 11}" text-anchor="middle" font-size="9" fill="#4f8cff">${lbTee}</text>
    <line x1="${connX0}" y1="${outletCy - px(rl.teeH / 2)}" x2="${connX0}" y2="${fy0 - 14}" stroke="#4f8cff" stroke-width="1" stroke-dasharray="5 3"/>
    ${dimLine(connX0, outletCy - px(flueDiaCm / 2) - 16, sx0, outletCy - px(flueDiaCm / 2) - 16, `${lbConn} ${connLenCm} ${u}`, 'top')}
    ${dimLine(sx0 + sw + 20, sy(L), sx0 + sw + 20, outletCy, `${lbOutletY} ${round(outletYCm, 1)} ${u}`, 'side')}
  ` : '';
  // Переріз рами збоку: точка розкладки (z від центра печі, y від низу корпусу) -> екран.
  const sPt = (p) => `${round(sx0 + (p.z + D / 2) * scale, 1)},${sy(L + p.y)}`;
  const sQuad = (s0, s1, n0, n1) => [[s0, n0], [s1, n0], [s1, n1], [s0, n1]].map(([s, n]) => sPt(FL.at(s, n))).join(' ');
  const sideBaffle = FL ? `
    <polygon points="${sQuad(0, FL.SF, 0, FL.T)}" fill="#fff" stroke="#c56a2d" stroke-width="1.2"/>
    <rect x="${round(sx0 + (FL.riserZ - FL.T / 2 + D / 2) * scale, 1)}" y="${sy(L + FL.y0)}" width="${px(FL.T)}" height="${px(FL.y0 - steelCm)}" fill="#fff" stroke="#c56a2d" stroke-width="1.2"/>
    <polygon points="${sQuad(FL.sIn, FL.SF, 0, FL.T)}" fill="#eafaf0" stroke="#22c55e" stroke-width="1.2"/>
    <polygon points="${sQuad(FL.tray.s - FL.tray.len / 2, FL.tray.s + FL.tray.len / 2, FL.ledge.t, FL.topN)}" fill="#f5e3d0" stroke="#c56a2d" stroke-width="0.8"/>
    <line x1="${round(sx0 + (FL.holes.z + D / 2) * scale, 1)}" y1="${sy(L + FL.holes.y)}" x2="${round(sx0 + (FL.holes.z + D / 2) * scale, 1)}" y2="${sy(L + FL.holes.y - 7)}" stroke="#22c55e" stroke-width="1.2" marker-end="url(#arrow)"/>
    <text x="${sx0 + px(FL.riserZ + FL.T / 2 + D / 2) + 6}" y="${sy(L + FL.y0 - 7)}" font-size="9" fill="#c56a2d">${lbBaffle}=${cfg.baffle.heightCm} ${u}, ${round(FL.slopeDeg, 1)}°</text>
    <text x="${sx0 + sw - 3}" y="${sy(L + FL.holes.y - 7) + 12}" text-anchor="end" font-size="9" fill="#22c55e">${FL.holes.count}×Ø${round(FL.holes.diaCm * 10, 1)} ${lang === 'en' ? 'mm' : 'мм'}</text>`
    : `<rect x="${sx0}" y="${sy(L + baffleY)}" width="${sw}" height="${px(brickT)}" fill="#f5e3d0" stroke="#c56a2d"/>`;
  const ductFrom = FL ? bi.rearEdgeCm : 0; // рама: труба під днищем починається під стояками, а не від задньої кромки
  const side = `
    <rect x="${sx0}" y="${fy0}" width="${sw}" height="${fh}" fill="#f8f9fb" stroke="#172033" stroke-width="1.5"/>
    ${L > 0 ? `<line x1="${sx0}" y1="${sy(L)}" x2="${sx0 + sw}" y2="${sy(L)}" stroke="#172033" stroke-width="1" stroke-dasharray="3 3"/>` : ''}
    ${sideBaffle}
    ${isRearView ? '' : `<circle cx="${sx0 + px(flueFromRear)}" cy="${sy(L + H)}" r="${px(flueDiaCm / 2)}" fill="none" stroke="#172033" stroke-width="1"/>`}
    <text x="${sx0 + 3}" y="${fy0 - 5}" font-size="9" fill="#666">${lbBack}</text>
    <text x="${sx0 + sw - 3}" y="${fy0 - 5}" text-anchor="end" font-size="9" fill="#666">${lbFront}</text>
    ${bi.buildable ? `<rect x="${sx0 + px(ductFrom)}" y="${sy(L)}" width="${FL ? px(D - ductFrom) : sw}" height="${px(bi.ductH)}" fill="#eafaf0" stroke="#22c55e" stroke-width="1"/>
    <text x="${sx0 + sw - 3}" y="${sy(L - bi.ductH) - 3}" text-anchor="end" font-size="9" fill="#22c55e">${lbIntake} ${bi.ductW}×${bi.ductH} ${u}</text>` : ''}
    ${rearSide}
    ${dimLine(sx0, floorY + 20, sx0 + sw, floorY + 20, `D ${D} ${u} ±${tolFor(ISO13920_B, D * 10)}`, 'top')}
  `;
  // ---- TOP VIEW ---- (перед унизу, зад/димохід — вище)
  // Той самий зсув по вертикалі: патрубок заднього виходу виходить ЗА задній
  // край кришки, тож вид зверху опускаємо (totalH рахується від ty0).
  const ty0 = fy0 + fh + 80 + (isRearView ? px(connLenCm + flueDiaCm) : 0);
  // Вид зверху — єдине місце, де видно головне обмеження компонування:
  // канал мусить пройти МІЖ ніжками, а отвори в днищі — повз їхній слід.
  const tX = (x) => fx0 + fw / 2 + px(x);
  const tZ = (z) => ty0 + px(D / 2 + z);
  const legPlan = FL ? legFootprints(cfg).map((f) => `<rect x="${tX(f.x0)}" y="${tZ(f.z0)}" width="${px(f.x1 - f.x0)}" height="${px(f.z1 - f.z0)}" fill="#dfe3ea" stroke="#172033" stroke-width="1"/>`).join('') : L > 0 ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) =>
    `<rect x="${tX(sx * (W / 2 - 6) - 2.5)}" y="${tZ(sz * (D / 2 - 6) - 2.5)}" width="${px(5)}" height="${px(5)}" fill="#dfe3ea" stroke="#172033" stroke-width="1"/>`).join('') : '';
  const topIntake = `${legPlan}${bi.buildable ? `
    <rect x="${tX(-bi.ductW / 2)}" y="${tZ(-D / 2 + ductFrom + bi.ductD)}" width="${px(bi.ductW)}" height="${px(bi.ductLenCm)}" fill="none" stroke="#22c55e" stroke-width="1" stroke-dasharray="5 3"/>
    <rect x="${tX(-bi.armSpanCm / 2)}" y="${tZ(-D / 2 + ductFrom)}" width="${px(bi.armSpanCm)}" height="${px(bi.ductD)}" fill="none" stroke="#22c55e" stroke-width="1" stroke-dasharray="5 3"/>
    ${[-bi.riserX, bi.riserX].map((hx) => `<rect x="${tX(hx - bi.holeW / 2)}" y="${tZ(bi.holeZ - bi.holeDepth / 2)}" width="${px(bi.holeW)}" height="${px(bi.holeDepth)}" fill="#22c55e" stroke="#22c55e" stroke-width="1"/>`).join('')}
    <text x="${tX(0)}" y="${tZ(D / 2) - 6}" text-anchor="middle" font-size="9" fill="#22c55e">${lbIntake}</text>` : ''}`;
  const top = `
    <rect x="${fx0}" y="${ty0}" width="${fw}" height="${sw}" fill="#f8f9fb" stroke="#172033" stroke-width="1.5"/>
    ${isRearView ? `<rect x="${fx0 + fw / 2 - px(flueDiaCm / 2)}" y="${ty0 - px(connLenCm)}" width="${px(flueDiaCm)}" height="${px(connLenCm)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <circle cx="${fx0 + fw / 2}" cy="${ty0 - px(connLenCm)}" r="${px(flueDiaCm / 2)}" fill="#fff" stroke="#4f8cff" stroke-width="1"/>
    <text x="${fx0 + fw / 2 + px(flueDiaCm / 2) + 4}" y="${ty0 - px(connLenCm) / 2}" font-size="9" fill="#4f8cff">${lbConn} ${connLenCm} ${u}</text>`
    : `<circle cx="${fx0 + fw / 2}" cy="${ty0 + px(flueFromRear)}" r="${px(flueDiaCm / 2)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <text x="${fx0 + fw / 2}" y="${ty0 + px(flueFromRear) - px(flueDiaCm / 2) - 5}" text-anchor="middle" font-size="9" fill="#4f8cff">Ø${flueDiaCm} ${u}</text>`}
    ${topIntake}
    ${dimLine(fx0, ty0 + sw + 20, fx0 + fw, ty0 + sw + 20, `W ${W} ${u}`, 'top')}
  `;

  // ---- ВИНОСКИ ЗВАРНИХ ШВІВ (ISO 2553) — компактний гліф на виді ----
  // Колонка виносок ліворуч від фронтального виду: кожен W# зʼявляється тут
  // (виноска) і ще раз у повній таблиці швів праворуч (тест: data-weld
  // кожної групи трапляється щонайменше двічі).
  const calloutX = fx0 - 18;
  const calloutY0 = fy0 + 14, calloutStep = Math.min(16, 12 * 16 / weldPlan.rows.length); // понад 12 груп (рама з труби) - щільніше, щоб не лягли на розмір ніжок
  const callouts = weldPlan.rows.map((r, i) => {
    const ky = calloutY0 + i * calloutStep;
    return weldSymbolSVG(calloutX + 20, ky, calloutX, ky, { ...r, tail: r.id }, { refLen: 20, compact: true });
  }).join('');

  // ---- ПАНЕЛЬ ПРАВОРУЧ: таблиця швів + посадки + технічні вимоги ----
  const panelX = sx0 + sw + 100;
  const panelW = 500;
  let py = fy0;
  const weldRowsSvg = weldPlan.rows.map((r) => {
    const y = py; py += 24;
    const full = weldSymbolSVG(panelX + 96, y, panelX + 8, y, { ...r, tail: r.process }, { refLen: 88, compact: false });
    const nm = tx.weld[r.key] || r.key;
    return `${full}<text x="${panelX + 200}" y="${y + 3}" font-size="10" fill="#172033">${nm}</text><text x="${panelX + panelW}" y="${y + 3}" text-anchor="end" font-size="10" fill="#555">${round(r.lengthCm / 100, 2)} ${tx.unitM}</text>`;
  }).join('');
  const weldsTop = fy0 - 18;
  py += 6;
  const totalRowY = py; py += 22;
  const fitsTop = py;
  py += 20;
  const fitRowsSvg = fitPlan.rows.map((r) => {
    const y = py; py += 14;
    const fn = tx.fit[r.key];
    const txt = fn ? fn(r) : r.key;
    const color = r.status === 'fix' ? '#b42318' : '#172033';
    const mark = r.status === 'fix' ? '⚠ ' : '';
    return `<text x="${panelX}" y="${y}" font-size="8.6" fill="${color}">${mark}${esc(txt)}</text>`;
  }).join('');
  py += 10;
  const notesTop = py;
  py += 20;
  // Скло в примітці про зазори - лише там, де воно стоїть у рамі (дверцята з труби); у планок воно лежить зовні, без зазору.
  // Рама: замість пластини, плити й труби secondary вільні деталі - сама рама й половинки.
  const baseNotes = FL ? tx.notes.map((n) => n.replace('бафль, плита, труба secondary', 'рама бафля, половинки').replace('baffle, board, secondary tube', 'baffle frame, loose halves')) : tx.notes;
  const ownNotes = [...(FL ? tx.notesFrame({ glass: hasDoorGlass(cfg), intake: bottomIntakeGeometry(cfg).buildable }) : []), ...(isTubeDoor(cfg) ? tx.notesTubeDoor : [])];
  const notes = hasDoorGlass(cfg) && isTubeDoor(cfg) ? baseNotes : baseNotes.map((n) => n.replace(', скло)', ')').replace(', glass)', ')'));
  // <text> сам не переноситься: довгі вказівки ділимо за сталою кількістю символів, продовження - з відступом.
  const wrapNote = (s) => s.split(' ').reduce((ls, word) => { const last = ls[ls.length - 1]; if (last && last.length + word.length < NOTE_LINE_CHARS) ls[ls.length - 1] = `${last} ${word}`; else ls.push(last ? `\u00a0\u00a0\u00a0${word}` : word); return ls; }, []);
  const notesSvg = [...notes, ...ownNotes].map((n) => n.replaceAll('{lip}', round(shellLipCm(steelCm) * 10, 0))).flatMap(wrapNote).map((n) => { const y = py; py += 13; return `<text x="${panelX}" y="${y}" font-size="8.6" fill="#333">${esc(n)}</text>`; }).join('');
  const panelBottom = py + 8;

  // ---- ШТАМП (title block) — на всю ширину, з дисклеймером стаціонарної моделі ----
  const massKg = bomForMass.totals.totalMassKg;
  const tbY = Math.max(panelBottom, ty0 + sw + 20) + 30;
  const totalW = Math.max(margin * 2 + fw + 150 + sw + sideShift + (isRearView ? 30 : 0), panelX + panelW + margin);
  const titleBlock = `
    <line x1="${margin}" y1="${tbY}" x2="${totalW - margin}" y2="${tbY}" stroke="#172033" stroke-width="1"/>
    <text x="${margin}" y="${tbY + 16}" font-size="11" font-weight="bold" fill="#172033">${tx.tb.title}</text>
    <text x="${margin}" y="${tbY + 32}" font-size="9" fill="#555">${tx.tb.steel} ${steelMm} mm · ${tx.tb.mass} ${massKg} kg · ${tx.tb.scale} · ${tx.tb.date} ${new Date().toLocaleDateString()}</text>
    <text x="${margin}" y="${tbY + 48}" font-size="9.5" font-style="italic" fill="#8a4b00">${esc((STR[lang] || STR.uk).transitionDisclaimerShort)}</text>
  `;
  // ---- ФУТЕР БЕЗПЕКИ (js/safety.js): короткий рядок «оцінка, не сертифікація» мовою lang під штампом ----
  // <text> у SVG не переноситься сам, тож рядок розбито наперед за СТАЛОЮ кількістю символів (не за totalW): число
  // рядків не залежить від конфігу, і полотно росте лише від самого креслення (рівно 3 px/см патрубка). Футер стоїть
  // НИЖЧЕ штампа й розширює viewBox донизу, тому не накладається на креслення; кожен рядок екранований (esc).
  const safetyLines = safetyShortLines(lang);
  const safetyY0 = tbY + 76;
  const safetyFooter = `
    <g id="safety-footer">
      <line x1="${margin}" y1="${tbY + 62}" x2="${totalW - margin}" y2="${tbY + 62}" stroke="#c9a66b" stroke-width="0.8"/>
      ${safetyLines.map((ln, i) => `<text x="${margin}" y="${safetyY0 + i * 13}" font-size="9.5" font-weight="bold" fill="#8a4b00">${esc(ln)}</text>`).join('\n      ')}
    </g>
  `;
  const totalH = safetyY0 + (safetyLines.length - 1) * 13 + 14;

  const title = lang === 'en' ? 'Woodstove 2 — technical drawing (cm)' : 'Woodstove 2 — технічне креслення (см)';
  const sub = lang === 'en'
    ? `steel ${steelMm} mm · firebrick ${brickT} cm · ${new Date().toLocaleDateString()}`
    : `сталь ${steelMm} мм · шамот ${brickT} см · ${new Date().toLocaleDateString()}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" font-family="Arial">
    <defs>
      <marker id="arrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 Z" fill="#333"/>
      </marker>
    </defs>
    <rect width="${totalW}" height="${totalH}" fill="#fff"/>
    <text x="${margin}" y="${30}" font-size="14" font-weight="bold" fill="#172033">${title}</text>
    <text x="${margin}" y="${48}" font-size="10" fill="#666">${sub}</text>
    ${front}${side}${top}
    ${callouts}
    <text x="${panelX}" y="${weldsTop}" font-size="11" font-weight="bold" fill="#172033">${tx.weldsTitle}</text>
    ${weldRowsSvg}
    <text x="${panelX}" y="${totalRowY}" font-size="10" font-weight="bold" fill="#172033">${tx.total}: ${weldPlan.totalM} ${tx.unitM}</text>
    <text x="${panelX}" y="${fitsTop}" font-size="11" font-weight="bold" fill="#172033">${tx.fitsTitle}</text>
    ${fitRowsSvg}
    <text x="${panelX}" y="${notesTop}" font-size="11" font-weight="bold" fill="#172033">${tx.notesTitle}</text>
    ${notesSvg}
    ${titleBlock}
    ${safetyFooter}
  </svg>`;
}
