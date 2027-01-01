// BOM (Bill of Materials) + технічні дані з конфігу.
// Розміри деталей рахуються за тими ж формулами, що й у stove-builder.js,
// щоб специфікація збігалася з 3D-моделлю 1:1.
import { PhysicsModel } from './physics-model.js';
import { doorOpening, collarRCm, rearOutletLayout, cleanoutPortLayout, primaryOvalLayout, intakeSlideLayout, bottomIntakeGeometry, secondaryRiserLayout, airWashLayout, hasDoorGlass, secondaryHolePattern, baffleAngleSizeCm, LEG_SIZE_CM, TUBE_DOOR, isFrameBaffle, isTubeDoor, baffleFrameLayout, frameLiningLayout, flueAxisZ, secondaryTubeOdCm, tertiaryLayout, wallFlueLayout, catalystLayout, sideShieldHCm, plateBaffleLayout, bodyPanels, flueCollarLayout, flueBellLayout, gasPathLayout, plateLiningLayout, stripDoorLayout, STRIP_DOOR, rearShieldLayout, shellLipCm, shellWeldA, SHIELD_Y0_CM, SHIELD_HATCH_R_CM, SHIELD_POSTS } from './config.js';
import { NAME_EN_FRAME, addFrameWelds, addTubeDoorWelds, addFrameFits, addFrameBaffleParts, addLiningParts, addTubeDoorParts, addFastenerParts } from './bom-frame.js';
import { addStripDoorParts, addPlateBaffleParts, addCrossTubeParts } from './bom-plate.js';
import { addPrimaryParts, addIntakeParts, addTertiaryParts, addAirWashParts } from './bom-air.js';
import {
  ISO2768_M, tolFor, steelStrain, stainlessStrain, fireclayStrain,
  DESIGN_TEMP_C, FIT_MM, gapPerSideMm, filletA, stitch, weldSymbolSVG, ceilTo, round, mm3,
} from './production.js';
import { PROD_TXT, STR } from './i18n.js';
import { safetyShortLines, safetyDxfNotes, dxfAscii } from './safety.js';
import { buildCutLayout, ELLIPSE_SEGMENTS, slotPoints } from './cutlayout.js';
import { BLANK_ALLOWANCE, BLANK_ALLOWANCE_PCT } from './thresholds.js';
import { buildSpec } from './spec.js';
import { buildDrawingViews } from './drawing.js';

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
  const chimR = cfg.chimney.diameterCm / 2, chimZ = flueAxisZ(cfg), collarR = collarRCm(cfg.chimney.diameterCm);
  const bell = flueBellLayout(cfg, steelCm), gas = gasPathLayout(cfg, steelCm), sleeve = flueCollarLayout(cfg.chimney.diameterCm), panels = bodyPanels(cfg, steelCm);
  const angleLen = clampBom(innerD * 0.5, 6, 24);
  const { legCm: angleLegCm, tCm: angleTCm } = baffleAngleSizeCm(cfg);
  const tubeLen = secondaryHolePattern(cfg).tubeLenCm;
  const lining = isFrameBaffle(cfg) ? frameLiningLayout(cfg) : plateLiningLayout(cfg);
  const isRear = cfg.chimney.outlet === 'rear';
  const rl = rearOutletLayout(cfg);
  return {
    w, d, h, legH, steelMm, steelCm, brickT, insT, refrT, innerW, innerD, doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW, frameT,
    baffleGap, baffleDepth, chimR, chimZ, collarR, bell, gas, sleeve, panels, angleLen, angleLegCm, angleTCm, tubeLen, lining, isRear, rl,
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
  const rearGap = ceilTo(Ld * epsB + FIT_MM.assembly, 0.5), B = plateBaffleLayout(cfg, g.steelCm);
  add({ key: 'baffleRear', lengthMm: Ld, tempC: tBaffle, growthMm: round(Ld * epsB, 1), gapMm: rearGap, hotGapMm: round(rearGap - Ld * epsB, 1), frontGapMm: round((g.d / 2 - g.steelCm - B.frontEndZ) * 10, 0), cutMm: round(Ld - rearGap, 0) });
  if (g.refrT > 0) add({ key: 'board', lengthMm: Lb, gapMm: FIT_MM.board, cutMm: round(Lb - 2 * FIT_MM.board, 0) });
  const Lt = round(g.tubeLen * 10, 0);
  add({ key: 'tube', lengthMm: Lt, tempC: DESIGN_TEMP_C.stainless, growthMm: round(Lt * epsSS, 1), floatMm: ceilTo(Lt * epsSS + FIT_MM.tubeAxialExtra, 0.5), holeMm: round(secondaryTubeOdCm(cfg) * 10, 0) + FIT_MM.tubeHoleClear });
  }
  const ter = tertiaryLayout(cfg, g.steelCm);
  if (ter) {
    const L3 = round(ter.lenCm * 10, 0);
    add({ key: 'tertiary', lengthMm: L3, tempC: DESIGN_TEMP_C.stainless, growthMm: round(L3 * epsSS, 1), floatMm: ceilTo(L3 * epsSS + FIT_MM.tubeAxialExtra, 0.5), holeMm: round(ter.rCm * 20, 0) + FIT_MM.tubeHoleClear });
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

const densityOf = (mat) => {
  if (mat === 'шамот') return 0.0021;                 // шамот ~2.1 г/см³
  if (mat.includes('легка цегла')) return 0.0007;     // муліт ~0.55-0.8 г/см³ (припущення)
  if (/шнур|стрічка/.test(mat)) return 0.0004;            // керамічний шнур ~0.4 г/см³ (припущення)
  if (mat.includes('скло')) return 0.0025;            // скло ~2.5 г/см³
  if (mat.includes('vermiculite') || mat.includes('CFB')) return 0.0005; // вермикуліт/CFB ~0.5 г/см³
  return 0.00785;                                     // сталь 7.85 г/см³
};

// Рядок списку: add(назва, штук, розміри, матеріал, примітка, вид, розгортка) дописує його в parts і повертає.
function partAdder(parts, weldPlan, lang) {
  const trName = (s) => (lang === 'en' ? (NAME_EN[s] || s.replace('Димохід', 'Flue').replace(/ см/g, ' cm').replace('підйом', 'rise').replace('вертикаль', 'vertical')) : s);
  // kind: sheet | bar | tube | purchased. weldCm деталі - лише з плану швів (weldPlan.byPart за укр. назвою).
  // flat (останній параметр, за замовчуванням false): розгортка з листа - плоска заготовка, яку ріжуть лазером чи
  // плазмою з листа, а потім гнуть або вальцюють (комір димоходу). Тип kind лишається 'tube' (у CSV
  // «розгортка»). Труби (димохід, горизонтальні ділянки, flue bell, труби вторинного й третинного повітря) і профільні
  // труби купують готовими (рішення власника), тож flat НЕ мають, як і прутки (kind 'bar'): з листа їх не ріжуть.
  return (name, qty, wCm, hCm, tCm, mat, note = '', kind = 'sheet', flat = false) => {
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
}

// Корпус: розміри різу (bodyPanels). Дно й верх - на весь слід, стінки стоять між ними. Повертає рядки, у яких потім ріжуть отвори.
function addBodyParts(cfg, { steelMm, steelCm, sleeve, panels, isRear, rl }, add, lang) {
  const tr = (uk, en) => (lang === 'en' ? en : uk), steel = `сталь ${steelMm} мм`;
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
  return { floorP, sideP, backP, underDoorP, overDoorP, lidP };
}

// Отвори листових деталей для різу (DXF): координати в мм від лівого нижнього кута заготовки, центр за ЗАОКРУГЛЕНИМ
// розміром деталі з BOM. Формули - ті самі, що в 3D (config.js: cleanoutPortLayout, primaryOvalLayout, rearOutletLayout,
// bottomIntakeGeometry). Щілину air-wash і отвори під її вісь додає addAirWashParts.
function cutHoles(cfg, { d, steelCm, sleeve, isRear, rl }, { floorP, backP, underDoorP, lidP }, facePlateP) {
  const hatch = cleanoutPortLayout(cfg, steelCm), oval = primaryOvalLayout(cfg, steelCm), intake = bottomIntakeGeometry(cfg);
  // Стінки стоять на дні, тож висота отвору на стінці - від її нижнього краю, на товщину дна менша.
  const up = (y) => mm3(y - steelCm);
  if (hatch) backP.features.push({ key: 'cleanout', type: 'circle', cxMm: mm3(backP.wCm / 2), cyMm: up(hatch.yCm), rMm: mm3(hatch.rCm) });
  if (isRear) backP.features.push({ key: 'rearOutlet', type: 'circle', cxMm: mm3(backP.wCm / 2), cyMm: up(rl.yCm), rMm: mm3(sleeve.holeCm / 2) });
  else lidP.features.push({ key: 'flueHole', type: 'circle', cxMm: mm3(lidP.wCm / 2), cyMm: mm3(flueAxisZ(cfg) + d / 2 + shellLipCm(steelCm)), rMm: mm3(sleeve.holeCm / 2) });
  // Стояки стоять на днищі завжди, тож вікна під ними є й без каналу (повітря просто з-під печі).
  for (const sx of [-1, 1]) {
    floorP.features.push({ key: 'floorWindow', type: 'rect', cxMm: mm3(floorP.wCm / 2 + sx * intake.riserX), cyMm: mm3(intake.holeZ + d / 2 + shellLipCm(steelCm)), wMm: mm3(intake.holeW), hMm: mm3(intake.holeDepth) });
  }
  if (facePlateP) {
    facePlateP.features.push({ key: 'intakeSlot', type: 'rect', cxMm: mm3(intakeSlideLayout(intake).slotX), cyMm: mm3(facePlateP.hCm / 2), wMm: mm3(intake.slotW), hMm: mm3(intake.slotH) });
  }
  if (oval.round) {
    // Дверцята з труби: довгі щілини із заокругленими кінцями.
    for (const sx of [-1, 1]) underDoorP.features.push({ key: 'primaryOval', type: 'slot', cxMm: mm3(underDoorP.wCm / 2 + sx * oval.xCm), cyMm: up(oval.yCm), wMm: mm3(oval.ovalWCm), hMm: mm3(oval.ovalHCm) });
  } else for (const sx of [-1, 1]) {
    underDoorP.features.push({ key: 'primaryOval', type: 'ellipse', cxMm: mm3(underDoorP.wCm / 2 + sx * oval.xCm), cyMm: up(oval.yCm), rxMm: mm3(oval.ovalWCm / 2), ryMm: mm3(oval.ovalHCm / 2) });
  }
}

// Димохід і комір (короткий патрубок, у який вставляють трубу).
function addFlueParts(cfg, { h, chimR, sleeve, isRear, rl }, add, lang) {
  const tr = (uk, en) => (lang === 'en' ? en : uk);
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
    // Верхній вихід у стінний димохід: підйом над кришкою, горизонталь назад,
    // вертикаль до тієї ж абсолютної висоти, два коліна 90°.
    const { riseCm: wallRiseCm, runCm } = wallFlueLayout(cfg);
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
}

// Теплові екрани (опція).
function addShieldParts(cfg, { w, d, steelCm }, add, lang) {
  const tr = (uk, en) => (lang === 'en' ? en : uk);
  // Задній екран: із заднім виходом коротший (під комір), із люком чистки - з вирізом навпроти нього (rearShieldLayout).
  const rear = rearShieldLayout(cfg, steelCm), sideH = sideShieldHCm(cfg);
  const post = (p, half) => { for (const x of [p.wCm / 2 - half, p.wCm / 2 + half]) for (const y of [6 - SHIELD_Y0_CM, p.hCm - 4]) p.features.push({ key: 'shieldPost', type: 'circle', cxMm: mm3(x), cyMm: mm3(y), rMm: 3.5 }); };
  const rearP = add('Тепловий екран — задній', 1, rear.wCm, rear.hCm, 0.3, 'сталь 3 мм', tr('за 30 мм від печі, на 4 втулках', '30 mm from the stove, on 4 stand-offs') + (rear.hatchYCm == null ? '' : tr('; виріз навпроти люка чистки', '; cut-out opposite the cleaning port')));
  if (rear.hatchYCm != null) rearP.features.push({ key: 'cleanout', type: 'circle', cxMm: mm3(rearP.wCm / 2), cyMm: mm3(rear.hatchYCm), rMm: mm3(SHIELD_HATCH_R_CM) });
  post(rearP, w / 4);
  post(add('Тепловий екран — бічні (Л/П)', 2, d - 4, sideH, 0.3, 'сталь 3 мм', tr('за 30 мм від печі, кожен на 4 втулках', '30 mm from the stove, each on 4 stand-offs')), d / 4);
  add('Екран — втулка', 3 * SHIELD_POSTS, 1.2, 3, 1.2, 'сталь', tr('Ø12×30 з різьбою М6, приварена до стінки печі', 'D12x30 with an M6 thread, welded to the stove wall'), 'bar');
}

function totalsOf(parts, weldPlan) {
  const steelMass = parts.filter(p => METAL_RX.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const brickMass = parts.filter(p => /firebrick|шамот/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const glassMass = parts.filter(p => /glass|скло/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const insMass = parts.filter(p => /vermiculite|CFB|вермикуліт|легка цегла|light brick|шнур|rope|стрічка|tape/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const cutParts = parts.filter(p => p.cutFromSheet); // лише те, що ріжуть із листа: готові труби й прутки сюди не входять
  const cutAreaCm2 = cutParts.reduce((s, p) => s + p.areaCm2 * p.qty, 0);
  return {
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
  };
}

export function buildBOM(cfg, physicsResult = null, lang = 'uk') {
  const g = bomGeometry(cfg), { steelMm, steelCm, legH } = g, frame = isFrameBaffle(cfg), tube = isTubeDoor(cfg), shields = Boolean(cfg.visibility?.shields);
  // Виробничий шар (блок G): план швів (ISO 2553) і план посадок (теплові зазори EN 1993-1-2, розрахунковий випадок — розпал) —
  // єдине джерело weldCm/weldRef і виробничих розмірів вільних деталей. Номінальна геометрія тут і в 3D (stove-builder.js) лишається
  // 1:1; вільні деталі (бафль, refractory-плита, шамот) отримують виробничий розмір = номінал − теплові зазори (buildFitPlan).
  const weldPlan = buildWeldPlan(cfg), fitPlan = buildFitPlan(cfg), fitByKey = Object.fromEntries(fitPlan.rows.map((r) => [r.key, r]));
  const parts = [], add = partAdder(parts, weldPlan, lang);

  const body = addBodyParts(cfg, g, add, lang);
  if (tube) addTubeDoorParts(cfg, steelCm, add, lang, fitByKey.glass); else addStripDoorParts(cfg, g, add, lang, fitByKey.glass);
  if (frame) addFrameBaffleParts(cfg, add, lang, fitByKey); else addPlateBaffleParts(cfg, g, add, lang, fitByKey);
  addPrimaryParts(cfg, g, add, lang);
  if (!frame) addCrossTubeParts(cfg, add, lang, fitByKey.tube);
  cutHoles(cfg, g, body, addIntakeParts(cfg, g, add, lang));
  addTertiaryParts(cfg, g, add, lang, fitByKey.tertiary);
  const cat = catalystLayout(cfg, steelCm);
  if (cat) add('Каталітичний стільник', 1, cat.rCm * 2, cat.rCm * 2, cat.tCm, 'каталізатор', '', 'purchased');
  addAirWashParts(cfg, g, add, lang, body);
  addLiningParts(cfg, add, lang, fitByKey.brick, g.lining);
  addFlueParts(cfg, g, add, lang);
  // Ніжки — ПРОФІЛЬНА труба 50×50×3 (≈4.4 кг/м), а не суцільний пруток: маса = розгортка стінки × товщина, як в інших профілів.
  if (legH > 0) add('Ніжки 50×50', 4, LEG_SIZE_CM * 4, legH, 0.3, 'сталь/профіль', lang === 'en' ? `profile tube 50×50×3, welded to the ${steelMm} mm bottom` : `профільна труба 50×50×3, приварена до днища ${steelMm} мм`, 'tube');
  if (shields) addShieldParts(cfg, g, add, lang);
  addFastenerParts(cfg, add, lang, { hatch: cleanoutPortLayout(cfg, steelCm), wash: airWashLayout(cfg, steelCm), shields, clips: !tube && hasDoorGlass(cfg) ? stripDoorLayout(cfg, steelCm).clips : 0 });
  // Номер деталі = 1-based індекс рядка BOM (перший стовпчик CSV і мітка в DXF). Новий рядок додавати лише за наявним порядком add().
  parts.forEach((p, i) => { p.no = i + 1; });

  const { metrics } = physicsResult || PhysicsModel.evaluate(cfg);
  return {
    estimate: true,
    stationary: true, // фізика — стаціонарна модель (transitionDisclaimer), не розпал/дозавантаження
    parts, weldPlan, fitPlan,
    fitIssues: fitPlan.rows.filter((r) => r.status === 'fix').length,
    totals: totalsOf(parts, weldPlan),
    metrics: { heatOutputKw: metrics.heatOutputKw, efficiencyPct: metrics.efficiencyPct, fireboxLiters: metrics.fireboxLiters },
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
// (контур аркуша), NOTE (затверджена нотатка безпеки з js/safety.js, два рядки). Нотатка: коментарі групи 999 на самому
// початку файлу і TEXT на шарі NOTE поза листами (y < 0). Кирилиці в DXF немає навмисно: R12 не знає UTF-8, а кодової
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

  // Службові рядки під нотаткою (y < 0): NOTE (10 мм) при y = -30 і -46, далі INFO/WARN із кроком 14 мм від y = -66.
  const notes = safetyDxfNotes();
  notes.forEach((s, i) => text(20, -30 - 16 * i, 10, s, 'NOTE'));
  const service = [`INFO UNITS MM. SHEET ${lenMm}X${widMm}. MARGIN ${marginMm} GAP ${gapMm}. NO KERF COMPENSATION, NO LEAD-INS. NUMBERS = BOM NO. SIMPLE SHELF LAYOUT, NOT OPTIMISED.`];
  if (layout.sheets.some((s) => s.placements.some((p) => p.features.some((f) => f.type === 'line')))) service.push('INFO A LINE ON LAYER MARK IS A BEND LINE: MARK IT, DO NOT CUT.');
  for (const w of layout.warnings) service.push(w.text);
  // У DXF лише ASCII: знаки з назв замінюємо на читані, інакше dxfAscii лишив би пробіл («Ø17.5» -> «17.5», «50×50» -> «50 50»).
  const asciiName = (s) => s.replace(/Ø/g, 'D').replace(/×/g, 'x').replace(/°/g, ' deg').replace(/[—–]/g, '-');
  for (const n of layout.notCut) {
    service.push(`INFO #${n.no} x${n.qty} ${n.reason} ${Math.round(n.wCm * 10)}x${Math.round(n.hCm * 10)} t${n.tMm} mm - ${asciiName(n.name)}`);
  }
  service.forEach((s, i) => text(20, -66 - 14 * i, 6, s));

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
  return { text: [...notes.flatMap((s) => ['999', s]), ...head, ...out, '0', 'ENDSEC', '0', 'EOF'].join('\n'), layout };
}

export function buildDXF(cfg, lang = 'uk') {
  void lang;
  return buildDXFExport(cfg).text;
}

// name - назва печі для аркуша (stoveName): передає той, хто зберігає; тут її не шукаємо, бо пошук сам порівнює креслення.
// Технічне креслення у SVG, розміри в мм: види з js/drawing.js, праворуч шви, посадки й технічні вимоги, унизу штамп і футер безпеки.
export function buildDrawingSVG(cfg, lang = 'uk', date = new Date().toLocaleDateString(), name = '') {
  const steelMm = cfg.materials.steelThicknessMm;
  const steelCm = steelMm / 10;
  const brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const margin = 40;
  const FL = isFrameBaffle(cfg);
  // Виробничий шар (блок G): план швів і посадок - джерело таблиць на кресленні.
  const weldPlan = buildWeldPlan(cfg);
  const fitPlan = buildFitPlan(cfg);
  const tx = PROD_TXT[lang] || PROD_TXT.uk;
  const bomForMass = buildBOM(cfg, null, lang);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const views = buildDrawingViews(cfg, lang, bomGeometry(cfg), { x0: margin, y0: 84 });

  // ---- ПАНЕЛЬ ПРАВОРУЧ: таблиця швів + посадки + технічні вимоги ----
  const panelX = views.right + 40;
  const panelW = 580;
  let py = 84;
  const weldRowsSvg = weldPlan.rows.map((r) => {
    const y = py; py += 24;
    // Номер шва (як у BOM), поруч повне позначення ISO 2553.
    const full = weldSymbolSVG(panelX + 66, y, panelX + 46, y, { ...r, tail: r.id }, { refLen: 20, compact: true }) + weldSymbolSVG(panelX + 240, y, panelX + 190, y, { ...r, tail: r.process }, { refLen: 88, compact: false });
    const nm = tx.weld[r.key] || r.key;
    return `${full}<text x="${panelX + 252}" y="${y + 3}" font-size="10" fill="#172033">${nm}</text><text x="${panelX + panelW}" y="${y + 3}" text-anchor="end" font-size="10" fill="#555">${round(r.lengthCm / 100, 2)} ${tx.unitM}</text>`;
  }).join('');
  const weldsTop = 66;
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
  const tbY = Math.max(panelBottom, views.bottom) + 30;
  const totalW = round(panelX + panelW + margin, 1);
  const titleBlock = `
    <line x1="${margin}" y1="${tbY}" x2="${totalW - margin}" y2="${tbY}" stroke="#172033" stroke-width="1"/>
    <text x="${margin}" y="${tbY + 16}" font-size="11" font-weight="bold" fill="#172033">${tx.tb.title}${name && ` · ${esc(name)}`}</text>
    <text x="${margin}" y="${tbY + 32}" font-size="9" fill="#555">${tx.tb.steel} ${steelMm} ${tx.tolUnit} · ${tx.tb.mass} ${massKg} ${tx.tb.kg} · ${tx.tb.scale} · ${tx.tb.date} ${date}</text>
    <text x="${margin}" y="${tbY + 48}" font-size="9.5" font-style="italic" fill="#8a4b00">${esc((STR[lang] || STR.uk).transitionDisclaimerShort)}</text>
  `;
  // ---- ФУТЕР БЕЗПЕКИ (js/safety.js): «оцінка, не сертифікація» і «ще не перевірено» мовою lang під штампом ----
  // <text> у SVG не переноситься сам, тож рядок розбито наперед за СТАЛОЮ кількістю символів (не за totalW): число
  // рядків не залежить від конфігу, і полотно росте лише від самого креслення. Футер стоїть
  // НИЖЧЕ штампа й розширює viewBox донизу, тому не накладається на креслення; кожен рядок екранований (esc).
  const safetyLines = safetyShortLines(lang);
  const safetyY0 = tbY + 76;
  const safetyFooter = `
    <g id="safety-footer">
      <line x1="${margin}" y1="${tbY + 62}" x2="${totalW - margin}" y2="${tbY + 62}" stroke="#c9a66b" stroke-width="0.8"/>
      ${safetyLines.map((ln, i) => `<text x="${margin}" y="${safetyY0 + i * 13}" font-size="9.5" font-weight="bold" fill="#8a4b00">${esc(ln)}</text>`).join('\n      ')}
    </g>
  `;
  const totalH = round(safetyY0 + (safetyLines.length - 1) * 13 + 14, 1);

  const title = lang === 'en' ? 'Stovewright — technical drawing, sizes in mm' : 'Stovewright — технічне креслення, розміри в мм';
  const sub = lang === 'en'
    ? `steel ${steelMm} mm · firebrick ${round(brickT * 10, 0)} mm · ${date}`
    : `сталь ${steelMm} мм · шамот ${round(brickT * 10, 0)} мм · ${date}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" font-family="Arial">
    <rect width="${totalW}" height="${totalH}" fill="#fff"/>
    <text x="${margin}" y="${30}" font-size="14" font-weight="bold" fill="#172033">${title}</text>
    <text x="${margin}" y="${48}" font-size="10" fill="#666">${name && `<tspan font-weight="bold" fill="#172033">${esc(name)}</tspan> · `}${sub}</text>
    <g id="views" data-scale="${views.scale}">${views.svg}</g>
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
