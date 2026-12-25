// Рядки специфікації, шви й посадки нової конструкції: порожнистий бафль (рама з труби) і дверцята з труби.
// Розміри - лише з функцій js/config.js (тих самих, що й 3D у js/stove-frame.js). add/own/addWeld передає js/bom.js:
// тут немає ні власної нумерації, ні перекладу одиниць. Примітки складаються відразу двома мовами, без translateNote.
import { BAFFLE_FRAME, baffleFrameLayout, frameLiningLayout, tubeDoorLayout, hasDoorGlass, bottomIntakeGeometry, intakeSlideLayout, TUBE_DOOR } from './config.js';
import { stitch, steelStrain, stainlessStrain, DESIGN_TEMP_C, FIT_MM } from './production.js';

export const NAME_EN_FRAME = {
  'Бафль — стояк (Л/П)': 'Baffle — riser (L/R)', 'Бафль — бокова труба (Л/П)': 'Baffle — side tube (L/R)',
  'Бафль — передня труба з отворами': 'Baffle — front tube with holes', 'Бафль — заглушки передньої труби': 'Baffle — front tube end caps',
  'Бафль — бокові полички (Л/П)': 'Baffle — side ledges (L/R)', 'Бафль — задня поличка': 'Baffle — rear ledge', 'Бафль — передня поличка': 'Baffle — front ledge',
  'Бафль — тавр, низ': 'Baffle — tee, flange', 'Бафль — тавр, ребро': 'Baffle — tee, web',
  'Бафль — плита знімної половинки': 'Baffle — loose half, plate', 'Бафль — бортики половинок': 'Baffle — loose half, end lips',
  'Бафль — легка цегла на половинках': 'Baffle — light brick on the halves', 'Смуги під бафль на бокових стінках (Л/П)': 'Baffle support strips on the side walls (L/R)',
  'Нижній вхід — заглушки колектора': 'Bottom intake — collector end caps', 'Нижній вхід — прокладки напрямних': 'Bottom intake — guide spacers', 'Нижній вхід — накладки напрямних': 'Bottom intake — guide covers',
  'Нижній вхід — ручка повзуна': 'Bottom intake — slider knob', 'Primary — ручка заслінки': 'Primary — gate knob', 'Primary — пружинні смужки заслінки': 'Primary — gate spring strips', 'Дверцята — скляна стрічка': 'Door — glass tape',
  'Дверцята — труба рами гориз. (верх/низ)': 'Door — frame tube horiz. (top/bottom)', 'Дверцята — труба рами верт. (Л/П)': 'Door — frame tube vert. (L/R)',
  'Дверцята — ущільнювальний шнур': 'Door — rope seal', 'Дверцята — притиски скла (гнуті, Л/П)': 'Door — glass clips (bent, L/R)', 'Дверцята — упори під скло': 'Door — glass rests',
  'Дверцята — точені петлі': 'Door — lift-off hinges', 'Дверцята — підкладки під петлі': 'Door — hinge pads', 'Дверцята — важіль': 'Door — lever',
  'Дверцята — шпилька важеля': 'Door — lever stud', 'Дверцята — ручка (пруток Ø12)': 'Door — handle (Ø12 rod)', 'Дверцята — скоба (гнута)': 'Door — catch (bent)', 'Дверцята — упор важеля (пруток Ø8)': 'Door — lever stop (Ø8 rod)', 'Ребро над дверцятами': 'Rib above the door',
  'Шамот — стіни (Л/П)': 'Firebrick — walls (L/R)', 'Шамот — задня стінка': 'Firebrick — rear wall', 'Шамот — поріг': 'Firebrick — front sill',
  'Ізоляція — дно': 'Insulation — floor', 'Ізоляція — стіни (Л/П)': 'Insulation — walls (L/R)', 'Ізоляція — задня стінка': 'Insulation — rear wall',
};

const mm = (cm, d = 0) => { const k = 10 ** d; return Math.round(cm * 10 * k) / k; };
const dec = (v, lang) => (lang === 'en' ? String(v) : String(v).replace('.', ','));
const stitchCm = (cm) => stitch(cm * 10).weldMm / 10;
const LIGHT_BRICK = 'легка цегла (муліт)';

// Шви рами бафля. own(деталь, см на 1 шт) - ПЕРЕД addWeld тієї самої групи (як у buildWeldPlan).
export function addFrameWelds(cfg, own, addWeld) {
  const L = baffleFrameLayout(cfg), around = 4 * L.T;
  const mitre = 2 * L.T + 2 * L.T / Math.cos(L.mitreDeg * Math.PI / 180); // косий стик стояка з боковою трубою, кругом
  own('Бафль — стояк (Л/П)', mitre + around);        // стик на вус і ніжка стояка до днища
  own('Бафль — бокова труба (Л/П)', around);         // до передньої труби
  own('Бафль — заглушки передньої труби', around);
  addWeld({ key: 'frameTubes', type: 'fillet', a: 3, allAround: true, lengthCm: 2 * (mitre + around) + 2 * around + 2 * around });
  const side = stitchCm(L.ledge.sideLen), front = stitchCm(L.ledge.crossLen), rear = 2 * L.ledge.end, web = stitchCm(L.tee.webLen), tee = L.tee.w + L.tee.webH;
  own('Бафль — бокові полички (Л/П)', side); own('Бафль — передня поличка', front); own('Бафль — задня поличка', rear);
  own('Бафль — тавр, низ', tee); own('Бафль — тавр, ребро', web);
  addWeld({ key: 'frameLedges', type: 'fillet', a: 3, lengthCm: 2 * side + front + rear + L.tee.count * (tee + web) });
  const lip = stitchCm(L.tray.w);
  own('Бафль — бортики половинок', lip);
  addWeld({ key: 'trays', type: 'fillet', a: 3, stitch: stitch(L.tray.w * 10), lengthCm: 2 * L.tray.count * lip });
  const strip = stitchCm(L.wallStrip.len);
  own('Смуги під бафль на бокових стінках (Л/П)', strip);
  addWeld({ key: 'wallStrips', type: 'fillet', a: 3, stitch: stitch(L.wallStrip.len * 10), lengthCm: 2 * strip });
  // Труби під днищем: суцільно й герметично, інакше повітря зайде повз засувку.
  const I = bottomIntakeGeometry(cfg), S = intakeSlideLayout(I);
  if (!S) return;
  const ring = 4 * I.tubeT;
  own('Нижній вхід — канал поздовжній', 2 * I.ductLenCm + ring); own('Нижній вхід — колектор поперечний', 2 * I.armSpanCm);
  own('Нижній вхід — заглушки колектора', ring); own('Нижній вхід — плита з щілиною', ring);
  own('Нижній вхід — прокладки напрямних', stitchCm(S.plateW)); own('Нижній вхід — накладки напрямних', stitchCm(S.plateW));
  addWeld({ key: 'intakeTubes', type: 'fillet', a: 3, lengthCm: 2 * I.ductLenCm + ring + 2 * I.armSpanCm + 2 * ring + ring + 4 * stitchCm(S.plateW) });
}

// Шви дверцят із труби: чотири стики на вус, петлі, дрібні деталі й ребро на передній стінці.
export function addTubeDoorWelds(cfg, steelCm, own, addWeld) {
  const D = tubeDoorLayout(cfg, steelCm), corner = 2 * D.T * Math.SQRT2 + 2 * D.T;
  own('Дверцята — труба рами верт. (Л/П)', 2 * corner);
  addWeld({ key: 'doorFrame', type: 'fillet', a: 3, allAround: true, lengthCm: 4 * corner });
  own('Дверцята — точені петлі', 2 * D.hinge.len);
  addWeld({ key: 'hinges', type: 'fillet', a: 3, sides: 'both', lengthCm: 4 * D.hinge.len });
  const rib = stitchCm(D.rib.len), stud = Math.PI, rod = 2 * D.lever.h / 2, pin = Math.PI * D.pin.d;
  own('Дверцята — упори під скло', D.stop.len); own('Дверцята — шпилька важеля', stud); own('Дверцята — ручка (пруток Ø12)', rod);
  own('Дверцята — скоба (гнута)', 2 * D.hook.w); own('Дверцята — упор важеля (пруток Ø8)', pin); own('Ребро над дверцятами', rib);
  addWeld({ key: 'doorParts', type: 'fillet', a: 3, lengthCm: 2 * D.stop.len + stud + rod + pin + 2 * D.hook.w + rib });
}

// Посадки рами: гаряча передня труба між холодними стінками й вільна половинка на поличках.
export function addFrameFits(cfg, addFit) {
  const L = baffleFrameLayout(cfg), T = DESIGN_TEMP_C.stainless, eSS = stainlessStrain(T), eB = steelStrain(DESIGN_TEMP_C.baffle);
  const growth = mm(L.width * eSS, 1), gap = mm(L.gapSide, 1);
  addFit({ key: 'frameWidth', lengthMm: mm(L.width), tempC: T, growthMm: growth, gapMm: gap, status: 2 * gap >= growth - 0.25 ? 'ok' : 'fix' });
  const bearing = mm(L.tray.bearingCm, 1);
  addFit({ key: 'frameTray', lengthMm: mm(L.tray.w), depthMm: mm(L.tray.len), growthMm: mm(L.tray.w * eB, 1), playMm: mm(L.tray.playXCm, 1), bearingMm: bearing, needMm: FIT_MM.trayBearingMin, status: bearing >= FIT_MM.trayBearingMin ? 'ok' : 'fix' });
}

export function addFrameBaffleParts(cfg, add, lang, fitByKey) {
  const L = baffleFrameLayout(cfg), en = lang === 'en', t = (uk, e) => (en ? e : uk), H = L.holes, slope = Math.round(L.slopeDeg * 10) / 10, win = `${mm(L.inlet.w)}×${mm(L.inlet.h)}`;
  const T = mm(L.T), W = mm(L.wallT), tube = t(`профільна труба ${T}×${T}×${W}`, `square tube ${T}×${T}×${W}`), dev = 4 * L.T;
  const cut = Math.round(L.mitreDeg * 10) / 10, strip = mm(L.ledge.t), first = H.firstCm - L.wallT;
  const rowGap = H.rows > 1 ? mm(H.rowS[0] - H.rowS[1]) : 0, inFirst = Math.min(H.count, H.perRow);
  const rowsUk = rowGap ? ` (${inFirst} і ${H.count - inFirst} шт, між рядами ${rowGap} мм, порівну від осі труби, кожен ряд по центру довжини)` : ', посередині грані', rowsEn = rowGap ? ` (${inFirst} and ${H.count - inFirst} pcs, ${rowGap} mm apart, evenly about the tube axis, each row centred along the tube)` : ', in the middle of the face';
  const riser = add('Бафль — стояк (Л/П)', 2, dev, L.riserLong, L.wallT, 'сталь/профіль', t(
    `${tube}; верх під ${dec(cut, lang)}°, довга сторона ${mm(L.riserLong)}, коротка ${mm(L.riserShort)} мм; стоїть на днищі над вікном; обварити кругом до того, як стануть стінки корпусу: потім до нього не дістатись`,
    `${tube}; top cut at ${cut} deg, long side ${mm(L.riserLong)}, short side ${mm(L.riserShort)} mm; stands on the bottom over the window; weld all round before the body walls go on: later it cannot be reached`), 'tube');
  add('Бафль — бокова труба (Л/П)', 2, dev, L.sideLong, L.wallT, 'сталь/профіль', t(
    `${tube}; задній кінець під ${dec(cut, lang)}°, довга сторона ${mm(L.sideLong)}, коротка ${mm(L.sideShort)} мм; нахил ${dec(Math.round(L.slopeDeg * 10) / 10, lang)}°, передній край вищий; до стінок не варити`,
    `${tube}; rear end cut at ${cut} deg, long side ${mm(L.sideLong)}, short side ${mm(L.sideShort)} mm; slope ${Math.round(L.slopeDeg * 10) / 10} deg, front edge higher; do not weld to the walls`), 'tube');
  const front = add('Бафль — передня труба з отворами', 1, dev, L.frontLen, L.wallT, 'нерж. 3 мм', t(
    `${tube}, нержавійка 304, до звичайної сталі варити присадкою 309L; ${H.count}×Ø${dec(mm(H.diaCm, 1), lang)} мм у нижній грані, рядів: ${H.rows}${rowsUk}, крок ${dec(mm(H.pitchCm, 1), lang)} мм, перший отвір за ${dec(mm(first, 1), lang)} мм від торця; свердлити прямовисно: трубу покласти нижньою гранню догори на клин ${dec(slope, lang)}°, задній бік вище, тоді повітря виходить рівно вниз; до заглушок прорізати 2 вікна ${win} мм у задній грані, врівень із торцями, навпроти бокових труб: крізь них заходить повітря`,
    `${tube}, stainless 304, weld to ordinary steel with 309L filler; ${H.count}xD${mm(H.diaCm, 1)} mm in the underside, rows: ${H.rows}${rowsEn}, pitch ${mm(H.pitchCm, 1)} mm, first hole ${mm(first, 1)} mm from the tube end; drill plumb: lay the tube underside up on a wedge of ${slope} deg, rear side higher, then the air leaves straight down; before the caps cut 2 windows ${win} mm in the rear face, flush with the ends, facing the side tubes: the air comes in through them`), 'tube');
  front.fitRef = riser.fitRef = fitByKey.frameWidth?.id || null;
  add('Бафль — заглушки передньої труби', 2, L.T, L.T, L.wallT, 'нерж. 3 мм', '');
  add('Бафль — бокові полички (Л/П)', 2, L.ledge.sideLen, L.ledge.side, L.ledge.t, `сталь ${strip} мм`, t('врівень із низом бокової труби', 'flush with the underside of the side tube'));
  add('Бафль — задня поличка', 1, L.ledge.crossLen, L.ledge.end, L.ledge.t, `сталь ${strip} мм`, t('між стояками', 'between the risers'));
  add('Бафль — передня поличка', 1, L.ledge.crossLen, L.ledge.end, L.ledge.t, `нерж. ${strip} мм`, t('до передньої труби; нержавійка 304, до звичайної сталі - присадка 309L', 'to the front tube; stainless 304, 309L filler to ordinary steel'));
  add('Бафль — тавр, низ', L.tee.count, L.tee.len, L.tee.w, L.ledge.t, `нерж. ${strip} мм`, t('приварити лише спереду; ззаду до полички лишається 3 мм, не заварювати', 'weld at the front only; 3 mm stay free to the rear ledge, do not close them'));
  add('Бафль — тавр, ребро', L.tee.count, L.tee.webLen, L.tee.webH, L.tee.webT, `нерж. ${strip} мм`, t('зварити з низом у тавр; ззаду вільно лежить на задній поличці, не варити до неї', 'weld to the flange as a tee; the rear end lies loose on the rear ledge, do not weld it there'));
  const B = L.tray, plate = mm(B.t);
  const half = add('Бафль — плита знімної половинки', B.count, B.w, B.len, B.t, `сталь ${plate} мм`, t(
    `лежить на поличках вільно, виймається крізь дверцята: підняти, тоді передній край униз; люфт ${dec(mm(B.playXCm, 1), lang)} мм по ширині, щілини засипати просіяним попелом`,
    `lies loose on the ledges, comes out through the door: lift it, then front edge down; play ${mm(B.playXCm, 1)} mm across the width, fill the gaps with sifted ash`));
  half.fitRef = fitByKey.frameTray?.id || null;
  add('Бафль — бортики половинок', 2 * B.count, B.w, B.lipH, B.lipT, `сталь ${plate} мм`, t('спереду й ззаду, варити із зовнішнього боку', 'front and rear, weld on the outer side'));
  if (B.brickT > 0) add('Бафль — легка цегла на половинках', B.count * B.brickCount, B.brickW, B.brickLen, B.brickT, LIGHT_BRICK, t('вкладена насухо між бортиками; для товщини 31 мм цеглу 64 мм розпиляти навпіл', 'laid dry between the lips; for 31 mm thickness saw a 64 mm brick in half'));
  const strS = [-1, 1].map((k) => L.at(L.wallStrip.s + k * L.wallStrip.len / 2, L.wallStrip.n + L.wallStrip.t / 2)), [sTop0, sTop1] = strS, rearZ = -cfg.dimensions.depthCm / 2;
  add('Смуги під бафль на бокових стінках (Л/П)', 2, L.wallStrip.len, L.wallStrip.w, L.wallStrip.t, `сталь ${strip} мм`, t(
    `приварити ребром до бокової панелі ще до складання корпусу: виступає всередину на ${mm(L.wallStrip.w)} мм; верх за ${mm(sTop0.y)} мм від низу бокової панелі ззаду й за ${mm(sTop1.y)} мм спереду, кінці за ${mm(sTop0.z - rearZ)} і ${mm(sTop1.z - rearZ)} мм від її заднього краю; до рами зазор ${dec(mm(BAFFLE_FRAME.wallStripLowCm, 1), lang)} мм, до неї не варити`,
    `weld on edge to the side panel before the body is assembled: sticks out ${mm(L.wallStrip.w)} mm; top ${mm(sTop0.y)} mm above the lower edge of the side panel at the rear and ${mm(sTop1.y)} mm at the front, ends ${mm(sTop0.z - rearZ)} and ${mm(sTop1.z - rearZ)} mm from its rear edge; ${mm(BAFFLE_FRAME.wallStripLowCm, 1)} mm below the frame, do not weld to it`));
}

export function addFrameLiningParts(cfg, add, lang, fBrick) {
  const N = frameLiningLayout(cfg), en = lang === 'en', gap = fBrick ? fBrick.gapMm / 5 : 0;
  const note = fBrick ? (en ? `gap ${fBrick.gapMm} mm/side` : `зазор ${dec(fBrick.gapMm, lang)} мм/бік`) : '';
  const lipGap = mm(cfg.dimensions.depthCm / 2 - Math.min(cfg.materials.steelThicknessMm / 10, cfg.dimensions.widthCm / 6, cfg.dimensions.depthCm / 6, cfg.dimensions.heightCm / 8) - N.lip.z - N.lip.d / 2);
  const hot = en ? 'refractory board rated for 1000 °C or more' : 'вогнетривка плита, від 1000 °C';
  const brick = (name, qty, a, b, t, more = '') => { const p = add(name, qty, a - gap, b - gap, t, 'шамот', note + more); p.fitRef = fBrick?.id || null; p.tolMm = 2; };
  brick('Шамот — дно', 1, N.floorBrick.w, N.floorBrick.d, N.floorBrick.t);
  brick('Шамот — стіни (Л/П)', 2, N.sideBrick.w, N.sideBrick.h, N.sideBrick.t);
  brick('Шамот — задня стінка', 1, N.rearBrick.w, N.rearBrick.h, N.rearBrick.t);
  brick('Шамот — поріг', 1, N.lip.w, N.lip.d, N.lip.t, en
    ? `; stands on the floor brick, ${lipGap} mm from the front wall: do not push it against the wall, it would close the air to the wood`
    : `; стоїть на шамоті дна, за ${lipGap} мм від передньої стінки: впритул не ставити, закриє повітря до дров`);
  if (!N.floorIns) return;
  add('Ізоляція — дно', 1, N.floorIns.w, N.floorIns.d, N.floorIns.t, 'vermiculite/CFB', hot);
  add('Ізоляція — стіни (Л/П)', 2, N.sideIns.w, N.sideIns.h, N.sideIns.t, 'vermiculite/CFB', hot);
  add('Ізоляція — задня стінка', 1, N.rearIns.w, N.rearIns.h, N.rearIns.t, 'vermiculite/CFB', `${en ? 'between the risers' : 'між стояками'}; ${hot}`);
}

export function addTubeDoorParts(cfg, steelCm, add, lang, fGlass) {
  const D = tubeDoorLayout(cfg, steelCm), en = lang === 'en', t = (uk, e) => (en ? e : uk), T = mm(D.T), W = mm(D.wallT);
  const tube = t(`профільна труба ${T}×${T}×${W}, кінці під 45°, довжина по довгій стороні`, `square tube ${T}×${T}×${W}, ends cut at 45 deg, length along the long side`);
  add('Дверцята — труба рами гориз. (верх/низ)', 2, 4 * D.T, D.frame.cutW, D.wallT, 'сталь/профіль', tube, 'tube');
  // Отвори в рамі свердлять до зварювання: різьба під гвинти притисків і отвір під шпильку важеля.
  const h = D.drill, glass = hasDoorGlass(cfg);
  add('Дверцята — труба рами верт. (Л/П)', 2, 4 * D.T, D.frame.cutH, D.wallT, 'сталь/профіль', tube + t(
    `; з боку печі в кожній 2 отвори Ø${dec(mm(h.screwD, 1), lang)} під різьбу М5: за ${mm(h.screwIn)} мм від зовнішнього краю, за ${mm(h.screwV)} мм від середини; у трубі з боку ручки спереду отвір Ø${mm(h.studD)} під шпильку: за ${mm(h.studIn)} мм від зовнішнього краю, посередині`,
    `; on the stove side 2 holes D${mm(h.screwD, 1)} in each for M5 threads: ${mm(h.screwIn)} mm from the outer edge, ${mm(h.screwV)} mm from the middle; in the handle-side tube one hole D${mm(h.studD)} in front for the stud: ${mm(h.studIn)} mm from the outer edge, in the middle`), 'tube');
  add('Дверцята — ущільнювальний шнур', 1, D.rope.lenCm, D.rope.dCm, D.rope.dCm, 'вогнетривкий шнур', t(`м'який, Ø${mm(D.rope.dCm)} мм; клеїти до рами пічним клеєм, середина за ${mm(TUBE_DOOR.ropeInsetCm)} мм від її краю, стик унизу; щілина до печі ${dec(mm(D.back, 1), lang)} мм`, `soft, D${mm(D.rope.dCm)} mm; glue to the frame with stove cement, centre ${mm(TUBE_DOOR.ropeInsetCm)} mm from its edge, joint at the bottom; gap to the stove ${mm(D.back, 1)} mm`), 'purchased');
  if (glass) {
    const g = add('Скло дверцят', 1, D.glass.w, D.glass.h, D.glass.t, `скло ${mm(D.glass.t)} мм`, t(
      `склокераміка для камінів, з боку печі, на стрічці; зазор ${dec(fGlass.gapMm, lang)} мм/бік, допуск різу ±${fGlass.tolMm} мм`,
      `fireplace glass-ceramic, on the stove side, on tape; gap ${fGlass.gapMm} mm/side, cut tol +-${fGlass.tolMm} mm`), 'purchased');
    g.fitRef = fGlass.id; g.tolMm = fGlass.tolMm;
  } else {
    add('Дверцята — суцільна панель', 1, D.glass.w, D.glass.h, D.glass.t, `сталь ${mm(D.glass.t)} мм`, t('замість скла, того самого розміру й товщини, на тих самих притисках і стрічці', 'in place of the glass, same size and thickness, held by the same clips and tape'));
  }
  add('Дверцята — скляна стрічка', 1, D.tape.lenCm, D.tape.w, D.tape.t, 'вогнетривка стрічка', t(
    `по всьому колу ${glass ? 'скла' : 'панелі'}, на упорах і під притисками: ${glass ? 'скло ніде не торкається металу' : 'панель ніде не лежить на голій рамі'}`,
    `all round the ${glass ? 'glass' : 'panel'}, on the rests and under the clips: ${glass ? 'the glass touches no metal anywhere' : 'the panel never lies on the bare frame'}`), 'purchased');
  const c = D.clip, clip = add('Дверцята — притиски скла (гнуті, Л/П)', 2, c.len, c.blank, c.t, `сталь ${dec(mm(c.t, 1), lang)} мм`, t(
    `один згин 90°, полиця накриває ${glass ? 'скло' : 'панель'}; отвори Ø${mm(c.pilot)} розсвердлити до 5,5 після згину; гвинт М5×16, нержавійка, 4 шт; крутити, доки ніжка притиску торкнеться рами, не далі${glass ? ': скло трісне' : ''}`,
    `one 90 deg bend, the shelf covers the ${glass ? 'glass' : 'panel'}; drill the D${mm(c.pilot)} holes to 5.5 after bending; M5x16 stainless screws, 4 pcs; tighten until the clip leg touches the frame, no further${glass ? ': the glass would crack' : ''}`));
  clip.features.push(...[c.holeEnd, c.len - c.holeEnd].map((x) => ({ key: 'clipHole', type: 'circle', cxMm: mm(x, 3), cyMm: mm(c.blank - c.hole, 3), rMm: mm(c.pilot / 2, 3) })),
    { key: 'clipBend', type: 'line', x1Mm: 0, y1Mm: mm(c.blank - c.bend, 3), x2Mm: mm(c.len), y2Mm: mm(c.blank - c.bend, 3) });
  const stopUp = mm(D.doorH / 2 + D.stop.v + D.stop.t / 2), hingeEnd = mm(D.doorH / 2 - D.hinge.v), hingeGap = mm(TUBE_DOOR.hingeOutCm - D.hinge.d / 2);
  add('Дверцята — упори під скло', 2, D.stop.len, D.stop.w, D.stop.t, `сталь ${mm(D.stop.t)} мм`, t(
    `на ребрі, під нижнім краєм ${glass ? 'скла' : 'панелі'}; верх за ${stopUp} мм від нижнього краю рами (${mm(D.tape.t)} мм лишено на стрічку), середини за ${mm(2 * D.stop.u)} мм одна від одної`,
    `on edge, under the lower edge of the ${glass ? 'glass' : 'panel'}; top ${stopUp} mm above the lower edge of the frame (${mm(D.tape.t)} mm left for the tape), centres ${mm(2 * D.stop.u)} mm apart`));
  add('Дверцята — точені петлі', 2, D.hinge.d, D.hinge.len, D.hinge.d, 'сталь', t(`Ø${mm(D.hinge.d)}×${mm(D.hinge.len)} мм, знімні: дверцята знімаються вгору; середини за ${hingeEnd} мм від верху й низу рами, до рами щілина ${hingeGap} мм; нижні половини на печі, верхні на рамі`, `D${mm(D.hinge.d)}x${mm(D.hinge.len)} mm, lift-off: the door lifts up and off; centres ${hingeEnd} mm from the top and bottom of the frame, ${hingeGap} mm gap to it; lower halves on the stove, upper ones on the frame`), 'purchased');
  add('Дверцята — підкладки під петлі', 2, D.hinge.len / 2, 1.2, c.t, `сталь ${dec(mm(c.t, 1), lang)} мм`, t('під нижні половини, що на печі', 'under the lower halves, on the stove'));
  const v = D.lever, lever = add('Дверцята — важіль', 1, v.w, v.h, v.t, `сталь ${mm(v.t)} мм`, t('заходить за скобу, коли ручку опущено; край із боку ручки сточити навскіс: 3 мм углиб, 12 мм завширшки', 'goes behind the catch when the handle is down; bevel the edge on the handle side: 3 mm deep, 12 mm wide'));
  lever.features.push({ key: 'leverHole', type: 'circle', cxMm: mm(v.holeX, 3), cyMm: mm(v.holeY, 3), rMm: mm(v.holeR, 3) });
  add('Дверцята — шпилька важеля', 1, 3.5, 1, 1, 'сталь', t('М10×35, шайба М20, пружинна шайба, 2 гайки', 'M10x35, M20 washer, spring washer, 2 nuts'), 'purchased');
  add('Дверцята — ручка (пруток Ø12)', 1, D.rod.out + D.rod.down, D.rod.d, D.rod.d, 'сталь', t(`назовні ${mm(D.rod.out)} мм, тоді вниз ${mm(D.rod.down)} мм; гаряча, лише в рукавиці`, `${mm(D.rod.out)} mm outwards, then ${mm(D.rod.down)} mm down; hot, use a glove`), 'bar');
  const k = D.hook, hook = add('Дверцята — скоба (гнута)', 1, k.blank, k.w, k.t, `сталь ${mm(k.t)} мм`, t(
    `один згин 90°, після згину ззовні ${mm(k.qOut)}×${mm(k.lip)} мм; на передній стінці, стояк за ${mm(TUBE_DOOR.hookInCm)} мм від рами дверцят, середина на ${mm(-k.v)} мм нижче середини рами; верхній край полиці зсередини сточити навскіс: 2 мм углиб, 8 мм завширшки; прихопити, коли полиця лягає на опущений важіль`,
    `one 90 deg bend, ${mm(k.qOut)}x${mm(k.lip)} mm outside after bending; on the front panel, upright ${mm(TUBE_DOOR.hookInCm)} mm from the door frame, its middle ${mm(-k.v)} mm below the middle of the frame; bevel the upper inner edge of the shelf: 2 mm deep, 8 mm wide; tack it with the shelf resting on the lowered lever`));
  hook.features.push({ key: 'hookBend', type: 'line', x1Mm: mm(k.bend, 3), y1Mm: 0, x2Mm: mm(k.bend, 3), y2Mm: mm(k.w) });
  add('Дверцята — упор важеля (пруток Ø8)', 1, D.pin.len, D.pin.d, D.pin.d, 'сталь', t('на рамі, впритул до опущеного важеля: ручка не падає нижче', 'on the frame, touching the lowered lever: the handle drops no further'), 'bar');
  add('Ребро над дверцятами', 1, D.rib.len, D.rib.w, D.rib.t, `сталь ${mm(D.rib.t)} мм`, t(
    `на ребрі, за ${dec(mm(D.rib.up, 1), lang)} мм над рамою дверцят${glass ? ', під щілиною air-wash' : ''}; тримає передню стінку рівною`,
    `on edge, ${mm(D.rib.up, 1)} mm above the door frame${glass ? ', below the air-wash slot' : ''}; keeps the front panel flat`));
}

// Засувка повітря бафля на торці поздовжньої труби: плита, дві напрямні (прокладка + накладка) і повзун. Повертає рядок плити.
export function addIntakeSlideParts(intake, S, add, lang) {
  const t = (uk, e) => (lang === 'en' ? e : uk), slot = `${mm(intake.slotW)}×${mm(intake.slotH)}`;
  const plate = add('Нижній вхід — плита з щілиною', 1, S.plateW, S.plateH, S.plateT, 'сталь 3 мм', t(
    `щілина ${slot} мм, її центр за ${mm(S.slotX)} мм від лівого краю, навпроти отвору труби; приварити до торця труби суцільним швом, верхній край на ${mm(S.upCm)} мм вищий за низ днища: варити після стінок, коли шов днища спереду вже зачищено врівень`,
    `slot ${slot} mm, its centre ${mm(S.slotX)} mm from the left edge, facing the tube opening; weld to the tube end with a continuous seam, the top edge is ${mm(S.upCm)} mm above the underside of the bottom: weld it after the walls, once the front seam of the bottom is ground flush`));
  add('Нижній вхід — прокладки напрямних', 2, S.plateW, S.spacer.w, S.spacer.t, `сталь ${mm(S.spacer.t)} мм`, t('уздовж верхнього й нижнього краю плити', 'along the top and bottom edges of the plate'));
  add('Нижній вхід — накладки напрямних', 2, S.plateW, S.cover.w, S.cover.t, 'сталь 3 мм', t('поверх прокладок, врівень із зовнішнім краєм; повзун ходить під ними', 'over the spacers, flush with the outer edge; the slider runs under them'));
  const slider = add('Нижній вхід — повзун + ручка', 1, S.w, S.h, S.t, 'сталь 3 мм', t(
    `ходить праворуч на ${mm(S.travel)} мм, перші ${mm(S.over)} мм ще закрито; позначки за шириною щілини: 3 мм, 10 мм, повністю; отвір під ручку М6 за ${mm(S.knobIn)} мм від правого краю`,
    `moves ${mm(S.travel)} mm to the right, the first ${mm(S.over)} mm stay closed; marks by slot width: 3 mm, 10 mm, full; hole for the M6 knob ${mm(S.knobIn)} mm from the right edge`));
  slider.features.push({ key: 'knobHole', type: 'circle', cxMm: mm(S.w - S.knobIn, 3), cyMm: mm(S.h / 2, 3), rMm: mm(S.knobR, 3) });
  add('Нижній вхід — ручка повзуна', 1, 2, 2, 2, 'сталь', t('готова, Ø20 зі шпилькою М6; різьбу М6 нарізати в отворі Ø5', 'ready-made, D20 with an M6 stud; tap M6 in the D5 hole'), 'purchased');
  return plate;
}

// Заслінка повітря до дров із дверцятами з труби: ручка й пружинні смужки, без яких вона падає сама.
export function tubeGateNote(cfg, oval, lang) {
  const travel = mm(oval.travelCm), up = mm(TUBE_DOOR.gateKnobUpCm);
  return lang === 'en'
    ? `2 long holes in the front plate, under the door; the gate slides ${travel} mm up in the guides, two spring strips hold it; hole for the M6 knob in the middle, ${up} mm from the lower edge, the stud must not stick out at the back`
    : `2 довгі отвори в передній плиті під дверцятами; заслінка ходить угору на ${travel} мм у напрямних, її тримають дві пружинні смужки; отвір під ручку М6 посередині, за ${up} мм від нижнього краю, шпилька ззаду не виступає`;
}
export function addTubeGateParts(gate, oval, add, lang) {
  const t = (uk, e) => (lang === 'en' ? e : uk), D = TUBE_DOOR;
  gate.features.push({ key: 'knobHole', type: 'circle', cxMm: mm(oval.gateWCm / 2, 3), cyMm: mm(D.gateKnobUpCm, 3), rMm: mm(D.knobHoleCm / 2, 3) });
  add('Primary — ручка заслінки', 1, 2, 2, 2, 'сталь', t('готова, Ø20 зі шпилькою М6; різьбу М6 нарізати в отворі Ø5', 'ready-made, D20 with an M6 stud; tap M6 in the D5 hole'), 'purchased');
  add('Primary — пружинні смужки заслінки', 2, oval.guideHCm + 0.7, D.springWCm, D.springTCm, 'сталь', t('вигнути й вкласти в паз під кожною накладкою, верх загнути; підігнати по руці: заслінка не має падати сама', 'bow them and slip one under each guide cover, bend the top over; adjust by hand: the gate must not drop by itself'), 'purchased');
}
