// Рядки списку деталей старої конструкції (десять моделей серії): дверцята з планок, бафль із пластини з газовими каналами, труби
// вторинного повітря. Нова конструкція - js/bom-frame.js. g (bomGeometry), add і план посадок дає js/bom.js; порядок add() не міняти:
// від нього залежать номери деталей.
import { hasDoorGlass, stripDoorLayout, STRIP_DOOR, TUBE_DOOR, cleanoutPortLayout, secondaryHolePattern, secondaryRiserLayout, SECONDARY_TUBE_WALL_CM } from './config.js';
import { round } from './production.js';

// Дверцята - рама з 4 окремих планок, скло або суцільна панель, важіль із ручкою.
export function addStripDoorParts(cfg, { doorW, doorH, frameT, steelMm, steelCm }, add, lang, fGlass) {
  const tr = (uk, en) => (lang === 'en' ? en : uk), steel = `сталь ${steelMm} мм`;
  const frameSide = Math.max(2, doorH - frameT * 2);
  add('Дверцята — планки рами гориз. (верх/низ)', 2, doorW, frameT, frameT, 'сталь', '', 'bar');
  add('Дверцята — планки рами верт. (Л/П)', 2, frameSide, frameT, frameT, 'сталь', '', 'bar');
  // Склокераміка (покупна) або, без скла, суцільна панель того самого розміру з листа печі (ріжеться, йде в DXF).
  const S = stripDoorLayout(cfg, steelCm), glazed = hasDoorGlass(cfg), mmOf = (cm) => round(cm * 10, 0);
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

// Бафль + уголки + refractory, далі газові канали. Переднього дефлектора й бічних напрямних немає (рішення власника): дефлектор ховався
// в refractory-плиті, не над проходом газів, і дублював димову полицю; напрямні стояли за 2,5 мм від стінок і нічого не давали.
export function addPlateBaffleParts(cfg, g, add, lang, fitByKey) {
  const { steelMm, steelCm, refrT, innerW, gas, bell } = g, hatch = cleanoutPortLayout(cfg, steelCm);
  const tr = (uk, en) => (lang === 'en' ? en : uk), steel = `сталь ${steelMm} мм`;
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
  // Газові канали.
  add('Димова полиця', 1, innerW, gas.shelfDCm, steelCm, steel, tr('від передньої стінки до перепускної', 'from the front panel to the bypass wall'));
  add('Задня перепускна стінка', 1, innerW, gas.wallHCm, steelCm, steel, tr('звисає з полиці перед трубою', 'hangs from the shelf in front of the flue'));
  // Внутрішня димова труба йде від отвору в КРИШЦІ вниз; у заднього виходу кришка суцільна, тож цієї деталі немає.
  if (bell) add('Внутрішня димова труба (flue bell)', 1, Math.PI * (2 * bell.rCm - 0.3), bell.hCm, 0.3, 'сталь 3 мм', tr(`купити готову, зовні Ø${round(bell.rCm * 20, 0)} мм; низ на ${round(bell.gapCm * 10, 0)} мм вищий за плиту бафля: не опускати, інакше диму нікуди вийти`, `buy ready-made, outside D${round(bell.rCm * 20, 0)} mm; its lower end is ${round(bell.gapCm * 10, 0)} mm above the baffle board: do not lower it or the smoke has no way out`), 'tube');
  if (hatch) add('Люк чистки + кришка', 1, 2 * hatch.capRCm, 2 * hatch.capRCm, 0.9, 'сталь', tr('Ø68/82 мм, ззаду над бафлем; сажу просунути вперед, вона впаде в топку, тоді вигребти крізь дверцята; лишити місце за піччю', 'D68/82 mm, at the rear above the baffle; push the soot forward, it falls into the firebox, then take it out through the door; leave room behind the stove'), 'purchased');
}

// Secondary: 2 стояки, перемички вперед, поперечна SS-труба з отворами.
export function addCrossTubeParts(cfg, add, lang, fTube) {
  const tr = (uk, en) => (lang === 'en' ? en : uk);
  const pattern = secondaryHolePattern(cfg);
  // Стояки, перемички до труби й заглушки. Профільну трубу купують готовою.
  const R = secondaryRiserLayout(cfg), dev = (hCm) => 2 * (R.chW + hCm), tubeOf = (hCm) => { const size = `${round(R.chW * 10, 0)}×${round(hCm * 10, 0)}×3`; return tr(`профільна труба ${size}`, `profile tube ${size}`); };
  const winTxt = `${round((R.chW - 0.6) * 10, 0)}×${round((R.arm.hCm - 0.6) * 10, 0)}`;
  add('Secondary стояки (Л/П)', 2, dev(R.chD), R.lenCm, R.wallT, 'сталь/профіль', tr(
    `${tubeOf(R.chD)}; стоїть на днищі над вікном, впритул до місця задньої стінки; спереду й з боків обварити згори, ззаду знизу крізь вікно в днищі, до того як стануть бокові й задня стінки та колектор; угорі спереду вікно ${winTxt} мм під перемичку`,
    `${tubeOf(R.chD)}; stands on the bottom over the window, tight against the line where the back panel will stand; weld the front and the sides from above and the rear from below through the window in the bottom, before the side and back panels and the collector go on; at the top front a ${winTxt} mm window for the arm`), 'tube');
  add('Secondary перемички до труби (Л/П)', 2, dev(R.arm.hCm), R.arm.lenCm, R.wallT, 'сталь/профіль', tr(
    `${tubeOf(R.arm.hCm)}; від верху стояка вперед уздовж бокової стінки; у внутрішній грані отвір Ø${fTube.holeMm} мм під трубу з отворами, центр за ${round((R.arm.z1 - R.tubeZ) * 10, 0)} мм від переднього кінця`,
    `${tubeOf(R.arm.hCm)}; from the riser top forward along the side wall; in the inner face a D${fTube.holeMm} mm hole for the tube with holes, centre ${round((R.arm.z1 - R.tubeZ) * 10, 0)} mm from the front end`), 'tube');
  add('Secondary заглушки стояків', 2, R.chW, R.chD, 0.3, 'сталь 3 мм', tr('на верх стояка', 'on the riser top'));
  add('Secondary заглушки перемичок', 2, R.chW, R.arm.hCm, 0.3, 'сталь 3 мм', tr('на передній кінець', 'on the front end'));
  const odMm = round(R.odCm * 10, 0);
  const holeNote = lang === 'en'
    ? `D${odMm}x1.5, ${pattern.count}xD${round(pattern.diaCm * 10, 0)} mm in ${pattern.rows} row(s), pitch ${round(pattern.pitchCm * 10, 1)} mm, first hole ${round(pattern.firstCm * 10, 0)} mm from the tube end: all holes between the arms, facing down; put it into both arms before the second riser is welded: later it does not go in${fTube ? `; axial float ${fTube.floatMm} mm, hole D${fTube.holeMm} mm` : ''}`
    : `Ø${odMm}×1.5, ${pattern.count}×Ø${round(pattern.diaCm * 10, 0)} мм у ${pattern.rows} ряд(и), крок ${String(round(pattern.pitchCm * 10, 1)).replace('.', ',')} мм, перший отвір за ${round(pattern.firstCm * 10, 0)} мм від кінця труби: усі отвори між перемичками, донизу; вставити в обидві перемички до того, як приварено другий стояк: потім не зайде${fTube ? `; осьовий хід ${fTube.floatMm} мм, отвір Ø${fTube.holeMm} мм` : ''}`;
  const tubeP = add('Secondary труба впоперек (SS)', 1, Math.PI * R.odCm, pattern.tubeLenCm, SECONDARY_TUBE_WALL_CM, 'нерж. 1.5 мм', holeNote, 'tube');
  tubeP.fitRef = fTube?.id || null;
}
