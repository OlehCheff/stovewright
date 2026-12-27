// Геометрія нової конструкції: порожнистий бафль (baffle.type 'frame') і дверцята з труби (door.type 'tube').
// Числа - з прототипу WS-3 (креслення 2026-12-25): на корпусі 53×46×65 см формули дають ті самі розміри, на інших
// габаритах це перерахунок за тими самими правилами, НЕ перевірений ні в моделі, ні в металі (NEW_DESIGN_UNCHECKED).
// Модуль чистий і нічого не бере з config.js (інакше цикл); решта файлів бере ці функції через js/config.js.
// Одиниці - см. Осі як у stove-builder.js: x від осі печі, y від низу корпусу (без ніжок), z від середини до дверцят.
//
// Як працює бафль: повітря з каналу під днищем іде двома стояками в задніх кутах, далі похилими боковими трубами до
// передньої поперечної труби й виходить РІВНО ВНИЗ крізь отвори в її нижній грані. Низький край бафля - біля задньої
// стінки, високий - до дверцят; гази обходять його спереду. Плита не приварена: на поличках рами лежать вільні
// половинки (сталь + легка цегла), які виймаються крізь дверцята, тож труба й верх бафля чистяться знизу.
import { shellLipCm, stainlessStrain, ceilTo, DESIGN_TEMP_C } from './production.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, def) => { const n = +v; return Number.isFinite(n) ? n : def; };
const r1 = (v) => Math.round(v * 10) / 10;
const RAD = Math.PI / 180;

export const isFrameBaffle = (cfg) => cfg?.baffle?.type === 'frame';
export const isTubeDoor = (cfg) => cfg?.door?.type === 'tube';

export const BAFFLE_FRAME = {
  slopeDeg: 18,          // нахил: передній край вищий
  coverShare: 0.62,      // бафль накриває 62 % глибини, решта - прохід для газів біля дверцят
  topClearShare: 0.125,  // над переднім краєм до кришки: частка висоти корпусу, але не менше topClearMinCm
  topClearMinCm: 8,
  topClearFitCm: 5,      // менше за це - помилка BAFFLE_FRAME_NO_ROOM
  tubesCm: [3, 4, 5, 6], // ряд квадратних труб (стінка 3 мм): найменша, у якій два стояки мають >= pathRatio площі отворів
  wallCm: 0.3,
  pathRatio: 1.5,
  gapRearCm: 0.3,        // стояк від задньої стінки
  gapSideMinCm: 0.4,     // рама від бокової стінки; на ширшій печі - за розширенням передньої труби
  stripTCm: 0.4,         // полички, тавр і смуги на стінках: смуга 4 мм
  sideLedgeCm: 2, endLedgeCm: 3, teeWCm: 4, webTCm: 0.4, webHCm: 3,
  teeShortCm: 0.3,       // низ тавра коротший за бокову поличку: ззаду він вільний (розширення)
  webShortCm: 1.5,
  trayPlateTCm: 0.4, trayLipHCm: 1.5, trayLipTCm: 0.4,
  trayPlayXCm: 1.1, trayRearCm: 1.8, trayFrontCm: 0.64, // люфт половинки по ширині; відступ ззаду; зазор спереду
  trayMaxWCm: 24, brickShortCm: 1, // легка цегла коротша за плиту: місце на два бортики й люфт
  brickTCm: 3.1,         // цегла 64 мм, розпиляна навпіл
  brickMaxWCm: 11.5,
  wallStripWCm: 2, wallStripZ0Cm: 4, wallStripRiserCm: 0.5, wallStripFrontCm: 0.4, wallStripLowCm: 0.1, // бокова труба лежить на смузі вільно, люфт 1 мм
  sideInsFrontCm: 1.4,   // бокова ізоляція не доходить до передньої стінки: там проходить вісь air-wash
  liningGapCm: 0.2,      // поріг стоїть між боковими цеглинами, зазор з кожного боку
  liningBelowCm: 1.1,    // футерування закінчується на стільки нижче рами біля задньої стінки
  holeDiaCm: 0.5,
  flueShare: 0.25,       // вісь труби - 25 % глибини від задньої стінки: гази не йдуть у неї повз бафль
};
// Піч, на якій конструкцію пораховано (WS-3, сталь 4 мм, шамот 3 см): усе інше - лише перерахунок.
export const FRAME_CHECKED_CM = { w: 53, d: 46, h: 65 };
export const FRAME_CHECKED_STEEL_MM = 4, FRAME_CHECKED_BRICK_CM = 3;
export const FRAME_CHECKED_DOOR_CM = 28; // ширина й висота дверцят
export const FRAME_CHECKED_BAFFLE = { heightCm: 44.5, holes: 24 }; // висота рами біля задньої стінки й отвори вниз
export const FRAME_CHECKED_TOL = 0.005; // лише похибка запису числа

const body = (cfg) => {
  const w = num(cfg?.dimensions?.widthCm, 70), d = num(cfg?.dimensions?.depthCm, 55), h = num(cfg?.dimensions?.heightCm, 95);
  const steelT = Math.min(num(cfg?.materials?.steelThicknessMm, 5) / 10, w / 6, d / 6, h / 8);
  const brickT = Math.min(num(cfg?.materials?.firebrickThicknessCm, 4), 12);
  const insT = clamp(num(cfg?.thermal?.insulationThicknessCm, 3), 0, 8);
  return { w, d, h, steelT, brickT, insT, linerT: brickT + insT, innerW: Math.max(10, w - steelT * 2), innerD: Math.max(10, d - steelT * 2) };
};

// Верх поду (шамотного дна) - від нього стоять отвори повітря до дров і дверцята нової конструкції.
export const hearthTopCm = (cfg) => { const b = body(cfg); return b.steelT + b.insT + b.brickT; };

const frameSlope = (cfg) => clamp(-num(cfg?.baffle?.angleDeg, -BAFFLE_FRAME.slopeDeg), 5, 30) * RAD;
const frameEdge = (cfg, innerD) => innerD - clamp(num(cfg?.baffle?.frontGapCm, innerD * (1 - BAFFLE_FRAME.coverShare)), innerD * 0.15, innerD * 0.7);

// Середня висота бафля над топкою - від неї залежить об'єм топки у фізиці. Пластина: це baffle.heightCm (як було).
// Рама: heightCm - низ рами біля задньої стінки, середня висота береться між заднім футеруванням і переднім краєм.
export function baffleEffectiveHeightCm(cfg) {
  if (!isFrameBaffle(cfg)) return +cfg.baffle.heightCm;
  const b = body(cfg);
  return num(cfg.baffle.heightCm, 58) + Math.tan(frameSlope(cfg)) * (Math.min(b.linerT, b.innerD / 3) + frameEdge(cfg, b.innerD)) / 2;
}

// Об'єм топки під рамою, л - та сама формула, що у physics-model.js.
export function frameFireboxLiters(cfg) {
  const b = body(cfg);
  const inW = Math.max(10, b.innerW - b.linerT * 2), inD = Math.max(10, b.innerD - b.linerT * 2);
  return inW * inD * Math.max(10, baffleEffectiveHeightCm(cfg) - b.steelT - b.linerT) / 1000;
}

// Отвори передньої труби: свердло одне (Ø5), ряд не ширший за топку між футеруванням, перемичка >= 1.2×Ø; не вміщуються - два ряди.
export function frameHoleRow(cfg, count, diaCm) {
  const b = body(cfg);
  const spanMax = Math.max(8, b.innerW - b.linerT * 2);
  const perRowMax = Math.max(4, Math.floor(spanMax / (diaCm * 2.2)) + 1);
  const n = Math.min(Math.max(1, Math.round(count)), perRowMax * 2);
  const rows = n > perRowMax ? 2 : 1, perRow = Math.ceil(n / rows);
  return { count: n, rows, perRow, pitchCm: Math.floor(spanMax / Math.max(1, perRow - 1) * 10 + 1e-6) / 10 };
}
export function sizeFrameHoles(cfg, areaPerLiterCm2) {
  const dia = BAFFLE_FRAME.holeDiaCm;
  const want = Math.max(8, Math.round(frameFireboxLiters(cfg) * areaPerLiterCm2 / (Math.PI * dia * dia / 4)));
  return { holeCount: frameHoleRow(cfg, want, dia).count, holeDiameterCm: dia };
}

function frameTubeCm(holesCm2) {
  const F = BAFFLE_FRAME;
  return F.tubesCm.find((T) => 2 * (T - 2 * F.wallCm) ** 2 >= F.pathRatio * holesCm2) || F.tubesCm[F.tubesCm.length - 1];
}
// Найширша половинка, яка проходить крізь отвір дверцят (отвір = дверцята мінус 1,5 см з кожного боку).
const trayMax = (cfg) => Math.min(BAFFLE_FRAME.trayMaxWCm, Math.max(10, num(cfg?.door?.widthCm, 42) - 3 - 1));

// Єдине джерело розмірів порожнистого бафля для 3D, BOM, креслення, фізики й перевірок.
// at(s, n) - точка перерізу збоку: s уздовж низу рами від задньої стінки, n - перпендикулярно вгору.
export function baffleFrameLayout(cfg) {
  const F = BAFFLE_FRAME, b = body(cfg);
  const { w, d, h, steelT, innerW, innerD, linerT } = b;
  const a = frameSlope(cfg), cs = Math.cos(a), sn = Math.sin(a), tg = Math.tan(a);
  const y0 = num(cfg?.baffle?.heightCm, 58), edge = frameEdge(cfg, innerD), passage = innerD - edge;
  const zRear = -d / 2 + steelT;
  const at = (s, n) => ({ z: zRear + s * cs - n * sn, y: y0 + s * sn + n * cs });

  const dia = clamp(num(cfg?.secondaryAir?.holeDiameterCm, F.holeDiaCm), 0.25, 5);
  const row = frameHoleRow(cfg, num(cfg?.secondaryAir?.holeCount, 10), dia);
  const areaCm2 = Math.PI * (dia / 2) ** 2 * row.count;
  const T = frameTubeCm(areaCm2), bore = T - 2 * F.wallCm;
  // Гаряча передня труба (нержавійка) у холодному корпусі: зазор з кожного боку - половина її подовження.
  const gapSide = Math.max(F.gapSideMinCm, ceilTo(innerW * 10 * stainlessStrain(DESIGN_TEMP_C.stainless) / 2 - 0.1, 0.5) / 10);
  const width = innerW - gapSide * 2;
  const SF = edge / cs, sIn = SF - T, zr1 = F.gapRearCm + T;
  const mitreDeg = (90 - a / RAD) / 2;
  const sideShort = sIn - zr1 / cs;

  const rearS = F.gapRearCm / cs, sideS0 = rearS + F.endLedgeCm, sideS1 = sIn - F.endLedgeCm;
  const crossLen = width - 2 * T, sideLen = sideS1 - sideS0;
  // Половинки: ширина поля між трубами ділиться таврами порівну.
  const maxField = trayMax(cfg) + F.trayPlayXCm;
  const trays = Math.max(2, Math.ceil((crossLen + F.webTCm) / (maxField + F.webTCm) - 1e-9));
  const fieldW = (crossLen - F.webTCm * (trays - 1)) / trays;
  const trayW = fieldW - F.trayPlayXCm, trayLen = sIn - F.trayRearCm - F.trayFrontCm;
  const brickT = clamp(num(cfg?.thermal?.baffleRefractoryThicknessCm, F.brickTCm), 0, 8);
  const step = fieldW + F.webTCm;
  const trayX = Array.from({ length: trays }, (_, i) => -crossLen / 2 + fieldW / 2 + i * step);
  const teeX = Array.from({ length: trays - 1 }, (_, i) => -crossLen / 2 + fieldW + F.webTCm / 2 + i * step);
  const topN = Math.max(T, F.stripTCm + F.trayPlateTCm + brickT);

  // Легка цегла: кілька штук уряд на кожній половинці (покупна 64 мм завтовшки, розпиляна навпіл), не ширших за 11,5 см.
  const brickCount = Math.max(1, Math.ceil(trayW / F.brickMaxWCm - 1e-9));
  const frontTop = at(SF, T), hole = at(SF - T / 2, 0);
  const clearTopCm = h - steelT - Math.max(frontTop.y, at(F.trayRearCm + trayLen, topN).y);
  // Смуга на стінці починається перед стояком: товща труба (4…6 см) інакше стала б на неї.
  const stripZ0 = Math.max(F.wallStripZ0Cm, F.gapRearCm + T + F.wallStripRiserCm), stripZ1 = edge - F.wallStripFrontCm;
  return {
    T, bore, wallT: F.wallCm, slopeDeg: a / RAD, a, cs, sn, tg, y0, edge, passage, passagePct: passage / innerD * 100, at, zRear,
    yFrontLow: y0 + edge * tg, frontTopY: frontTop.y, topN, clearTopCm,
    topYAt: (z) => y0 + topN / cs + (z - zRear) * tg, // верх бафля над точкою z
    // рама
    gapSide, width, riserX: innerW / 2 - gapSide - T / 2, riserZ: zRear + F.gapRearCm + T / 2,
    riserLong: y0 + F.gapRearCm * tg + T / cs - steelT, riserShort: y0 + zr1 * tg - steelT, mitreDeg,
    sideX: innerW / 2 - gapSide - T / 2, sideShort, sideLong: sideShort + T * Math.tan(mitreDeg * RAD), sideS0: (F.gapRearCm + T / 2) / cs, sideS1: sIn,
    frontS: SF - T / 2, frontLen: width - 2 * F.wallCm, SF, sIn,
    // Вікна, крізь які повітря з бокових труб заходить у передню: у її задній грані, врівень із торцями (до заглушок).
    inlet: { w: bore, h: bore, x: (width - 2 * F.wallCm - bore) / 2, s: sIn + F.wallCm / 2 },
    // отвори вниз
    // rowS - зсув ряду від осі труби вздовж рами (один ряд - рівно посередині).
    holes: { ...row, diaCm: dia, areaCm2, y: hole.y, z: hole.z, rowS: row.rows > 1 ? [T * 0.2, -T * 0.2] : [0], firstCm: (width - (row.perRow - 1) * row.pitchCm) / 2 },
    // полички й тавр (смуга 4 мм, врівень із низом труб)
    ledge: { t: F.stripTCm, crossLen, end: F.endLedgeCm, side: F.sideLedgeCm, sideLen, sideS: (sideS0 + sideS1) / 2, rearS: rearS + F.endLedgeCm / 2, frontS: sIn - F.endLedgeCm / 2, sideX: crossLen / 2 - F.sideLedgeCm / 2 },
    tee: { count: trays - 1, x: teeX, w: F.teeWCm, len: sideLen - F.teeShortCm, s: sideS1 - (sideLen - F.teeShortCm) / 2, webT: F.webTCm, webH: F.webHCm, webLen: sIn - rearS - F.webShortCm, webS: sIn - (sIn - rearS - F.webShortCm) / 2 },
    // вільні половинки
    tray: { count: trays, x: trayX, w: trayW, len: trayLen, t: F.trayPlateTCm, s: F.trayRearCm + trayLen / 2, n: F.stripTCm + F.trayPlateTCm / 2, lipH: F.trayLipHCm, lipT: F.trayLipTCm, playXCm: F.trayPlayXCm,
      bearingCm: Math.min(F.sideLedgeCm, (F.teeWCm - F.webTCm) / 2) - F.trayPlayXCm,
      brickT, brickLen: Math.max(1, trayLen - F.brickShortCm), brickN: F.stripTCm + F.trayPlateTCm + brickT / 2, brickCount, brickW: trayW / brickCount },
    // смуги на бокових стінках: рама лежить на них вільно
    wallStrip: { w: F.wallStripWCm, t: F.stripTCm, len: (stripZ1 - stripZ0) / cs, x: innerW / 2 - F.wallStripWCm / 2, s: (stripZ0 + stripZ1) / 2 / cs, n: -(F.wallStripLowCm * cs) - F.stripTCm / 2 },
    linerTopY: y0 - F.liningBelowCm, sideLinerZ0: zRear + F.gapRearCm + T + 0.5,
    // false - рама не вміщується: замало місця над переднім краєм, над подом або для половинок і поличок.
    fits: clearTopCm >= F.topClearFitCm - 1e-9 && y0 - F.liningBelowCm >= steelT + linerT + 8 && sideLen >= 8 && trayW >= 8 && passage >= 6,
    // true - корпус той самий, на якому конструкцію пораховано (WS-3).
    checked: [[w, FRAME_CHECKED_CM.w], [d, FRAME_CHECKED_CM.d], [h, FRAME_CHECKED_CM.h]].every(([v, k]) => Math.abs(v / k - 1) <= FRAME_CHECKED_TOL),
  };
}

// Футерування під рамою. Стояки стоять у задніх кутах на днищі, тож усе, крім задньої ізоляції, починається перед ними,
// а задня ізоляція стоїть між ними. Кожна деталь: w×h×t (ширина, висота чи глибина, товщина) і центр x, y, z.
export function frameLiningLayout(cfg) {
  const b = body(cfg), L = baffleFrameLayout(cfg);
  const { steelT, insT, brickT, innerW, innerD, linerT } = b;
  const front = L.zRear + innerD, z0 = L.sideLinerZ0, off = z0 - L.zRear;
  const brickW = Math.max(10, innerW - insT * 2), brickFront = front - insT;
  const insD = Math.max(10, innerD - off), brickD = Math.max(10, brickFront - z0);
  const insH = L.linerTopY - steelT, brickH = Math.max(6, L.linerTopY - steelT - linerT), brickY = steelT + linerT + brickH / 2;
  const rearBrickW = Math.max(6, innerW - linerT * 2), rearInsW = Math.max(6, innerW - 2 * (L.gapSide + L.T + 0.5));
  const insZ = z0 + insD / 2, brickZ = z0 + brickD / 2;
  // Бокова ізоляція стоїть НА підлоговій (та - на всю ширину) й закінчується перед віссю air-wash.
  const sideInsD = Math.max(10, insD - BAFFLE_FRAME.sideInsFrontCm), sideInsH = Math.max(6, insH - insT);
  return {
    floorBrick: { w: brickW, d: brickD, t: brickT, x: 0, y: steelT + insT + brickT / 2, z: brickZ },
    lip: { w: Math.max(6, brickW - 2 * (brickT + BAFFLE_FRAME.liningGapCm)), d: brickT, t: brickT, x: 0, y: steelT + linerT + brickT / 2, z: brickFront - brickT / 2 },
    sideBrick: { w: brickD, h: brickH, t: brickT, x: innerW / 2 - insT - brickT / 2, y: brickY, z: brickZ },
    rearBrick: { w: rearBrickW, h: brickH, t: brickT, x: 0, y: brickY, z: z0 + brickT / 2 },
    floorIns: insT > 0 ? { w: innerW, d: insD, t: insT, x: 0, y: steelT + insT / 2, z: insZ } : null,
    sideIns: insT > 0 ? { w: sideInsD, h: sideInsH, t: insT, x: innerW / 2 - insT / 2, y: steelT + insT + sideInsH / 2, z: z0 + sideInsD / 2 } : null,
    rearIns: insT > 0 ? { w: rearInsW, h: insH, t: insT, x: 0, y: steelT + insH / 2, z: L.zRear + insT / 2 } : null,
  };
}

// Де стоїть рама на цій печі: висота біля задньої стінки, нахил і прохід спереду. Оптимізатор тут не потрібен:
// форму задає конструкція, а не перебір (optimizeConfig повертає рівно цього кандидата).
// rearCollarR - радіус коміра заднього виходу: рама опускається так, щоб комір став над її заднім краєм.
export function frameBaffleDesign(cfg, areaPerLiterCm2, rearCollarR = 0) {
  const F = BAFFLE_FRAME, b = body(cfg);
  const edge = r1(b.innerD * F.coverShare), a = F.slopeDeg * RAD;
  const c = { ...cfg, baffle: { ...cfg.baffle, type: 'frame', angleDeg: -F.slopeDeg, frontGapCm: r1(b.innerD - edge) }, secondaryAir: { ...cfg.secondaryAir } };
  // Товщина труби залежить від площі отворів, та - від об'єму топки, а він - від висоти рами. Труба, під яку рахуємо
  // висоту, лише росте: крок назад до тоншої дав би раму, вищу, ніж дозволяє її справжня товщина.
  for (let T = F.tubesCm[0], next = T; ; T = next) {
    const brickT = num(cfg?.thermal?.baffleRefractoryThicknessCm, F.brickTCm);
    let y = b.h - b.steelT - Math.max(F.topClearMinCm, b.h * F.topClearShare) - edge * Math.tan(a) - T * Math.cos(a);
    if (rearCollarR > 0) y = Math.min(y, b.h - b.steelT - 2 * rearCollarR - frameRearRise(a, Math.max(T, F.stripTCm + F.trayPlateTCm + brickT)));
    c.baffle.heightCm = clamp(Math.floor(y * 2 + 1e-6) / 2, 20, 120);
    Object.assign(c.secondaryAir, sizeFrameHoles(c, areaPerLiterCm2));
    next = frameTubeCm(Math.PI * F.holeDiaCm ** 2 / 4 * c.secondaryAir.holeCount);
    if (next <= T) break;
  }
  return { heightCm: c.baffle.heightCm, angleDeg: c.baffle.angleDeg, frontGapCm: c.baffle.frontGapCm };
}
// Від низу рами біля задньої стінки до низу коміра заднього виходу: товщина бафля, підйом на перших 3 см і 5 мм запасу.
export const frameRearRise = (a, topN) => topN / Math.cos(a) + 3 * Math.tan(a) + 0.5;

// ---- Дверцята з труби 40×40×3 --------------------------------------------------------------------------------------
// Скло стоїть з боку печі (air-wash дме просто по ньому), шнур - на задній грані рами. Дверцята опущено так низько, як
// дозволяє відкрита заслінка повітря до дров: попіл вигрібають лопаткою крізь них.
export const TUBE_DOOR = {
  tubeCm: 4, wallCm: 0.3, gapCm: 0.7, ropeCm: 1, ropeInsetCm: 0.9, // зазор рами до печі; шнур і відступ його середини від краю рами
  glassOverCm: 1, glassTCm: 0.4, tapeCm: 0.15,                       // скло ширше за вікно з кожного боку; стрічка під склом стиснута
  slotSideCm: 1,                                                     // щілина air-wash ширша за скло ще на стільки з боку (накриває й край рами)
  clipShortCm: 4, clipBlankCm: 2.3, clipTCm: 0.15, clipBendCm: 1.58, clipHoleCm: 1.12, clipHoleEndCm: 1, clipPilotCm: 0.3,
  stopLenCm: 2, stopWCm: 0.8, stopTCm: 0.4, tapeWCm: 1, tapeFreeCm: 0.2, // скляна стрічка до стискання: скло стоїть на ній, а не на сталі
  hingeDCm: 1.6, hingeLenCm: 8, hingeOutCm: 1, hingePitchShare: 0.607,
  leverWCm: 5.4, leverHCm: 4, leverTCm: 0.4, leverHoleCm: 1.05, leverHoleXCm: 1.1, leverHoleYCm: 2.5, leverOutCm: 0.3, leverInCm: 1.8, rodDCm: 1.2, rodOutCm: 3.2, rodDownCm: 11,
  hookWCm: 3, hookTCm: 0.4, hookInCm: 3.5, hookLipCm: 2.4, hookBlankCm: 7.9, hookBendCm: 5.45, hookDownCm: 0.5,
  pinDCm: 0.8, pinLenCm: 0.8, pinLeftCm: 1.55, pinDownCm: 2,          // упор важеля: далі вниз ручка не падає
  clipScrewInCm: 2.5, studDCm: 1, threadDrillCm: 0.42,               // отвори в трубах рами під гвинти притисків (М5) і шпильку важеля
  washStopInCm: 0.9, washSideWeldCm: 2.5,                            // точки - за стільки всередину від краю щілини; боковинки козирка варять лише знизу
  knobHoleCm: 0.5, gateKnobUpCm: 1.1, springWCm: 0.4, springTCm: 0.05, // заслінка повітря до дров: отвір під ручку М6 і пружинні смужки
  washStopCm: 0.2,                                                   // дві точки під заслінкою air-wash: повністю вона не закривається
  ribWCm: 2, ribTCm: 0.4, ribShortCm: 0.4, ribUpCm: 0.25,
  sideRoomCm: 4,                                                     // місце на фасаді з кожного боку дверцят: петля, скоба
  overlapCm: 1.5, gateClearCm: 0.4,                                  // перекриття отвору (= DOOR_OVERLAP_CM); дверцята над відкритою заслінкою
  slotUpCm: 0.2, slotHCm: 2, slotWShare: 0.38, slotXShare: 0.248, gateOverCm: 0.6, // отвори повітря до дров над подом
  topRoomCm: 4.9,                                                    // над дверцятами: щілина, вісь і козирок air-wash
};

// Два отвори повітря до дров: одразу над подом, із заокругленими кінцями. Дверцята стоять над їхньою відкритою заслінкою.
export function tubeDoorAirSlots(cfg) {
  const D = TUBE_DOOR, y0 = hearthTopCm(cfg) + D.slotUpCm;
  return { y0, yCm: y0 + D.slotHCm / 2, hCm: D.slotHCm, openingBottom: y0 + 2 * D.slotHCm + 2 * D.gateOverCm + D.gateClearCm + D.overlapCm };
}
// Найбільші дверцята нової конструкції на цьому корпусі.
export function tubeDoorMaxCm(cfg) {
  const b = body(cfg), D = TUBE_DOOR;
  // Скоба засувки стоїть на передній стінці, а не на торці боковини, і не заходить на її зовнішній шов.
  const side = Math.max(D.sideRoomCm, D.hookInCm + D.hookTCm + b.steelT + shellLipCm(b.steelT));
  return { w: b.w - 2 * side, h: b.h - b.steelT - (tubeDoorAirSlots(cfg).openingBottom - D.overlapCm) - D.topRoomCm };
}
