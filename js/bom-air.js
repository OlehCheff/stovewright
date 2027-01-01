// Рядки списку деталей для повітря, спільні для обох конструкцій: заслінка до дров, нижній вхід, третинне, повітря на скло. Труби
// вторинного повітря старої конструкції - js/bom-plate.js; у новій це сам бафль (js/bom-frame.js). Готові труби: маса = розгортка ×
// товщина стінки (kind 'tube'), а не суцільний брусок. Порядок add() не міняти: від нього залежать номери деталей.
import { DOOR_OVERLAP_CM, primaryOvalLayout, bottomIntakeGeometry, intakeSlideLayout, tertiaryLayout, airWashLayout, AIR_WASH_BEND_R_CM, AIR_WASH_RIB_H_CM, TUBE_DOOR, isFrameBaffle, isTubeDoor, shellLipCm } from './config.js';
import { addIntakeSlideParts, addTubeGateParts, tubeGateNote } from './bom-frame.js';
import { round, mm3 } from './production.js';

// Primary: 2 овальні отвори в передній плиті + одна заслінка 3 мм на обидва, ходить угору. Розмір - з тієї самої функції, що й у 3D.
export function addPrimaryParts(cfg, { steelCm }, add, lang) {
  const oval = primaryOvalLayout(cfg, steelCm);
  // Низька піч: у верхньому положенні пластина заходить під раму дверцят - кажемо це прямо в нотатці.
  const gateUnderDoor = oval.yCm + oval.travelCm + oval.gateHCm / 2 > oval.openingBottom - DOOR_OVERLAP_CM;
  const travelMm = Math.round(oval.travelCm * 10);
  const gateNote = lang === 'en'
    ? `holes in the front plate, under the door; the gate slides ${travelMm} mm up in guides, two spring strips hold it; hole for the M6 knob in the middle, 11 mm from the lower edge${gateUnderDoor ? '; note: fully open it reaches behind the door frame' : ''}`
    : `отвори в передній плиті під дверцятами; заслінка ходить угору на ${travelMm} мм у напрямних, її тримають дві пружинні смужки; отвір під ручку М6 посередині, за 11 мм від нижнього краю${gateUnderDoor ? '; увага: у верхньому положенні заходить під раму дверцят' : ''}`;
  const gateP = add('Primary — 2 овальні отвори + заслінка', 1, oval.gateWCm, oval.gateHCm, oval.gateTCm, 'сталь 3 мм', isTubeDoor(cfg) ? tubeGateNote(cfg, oval, lang) : gateNote);
  addTubeGateParts(gateP, oval, add, lang);
  add('Напрямні primary-заслінки (Л/П)', 2, oval.guideWCm, oval.guideHCm, 0.7, 'сталь', lang === 'en' ? '4 mm spacer + 3 mm cover; slot for the 3 mm plate' : 'прокладка 4 мм + накладка 3 мм; паз під пластину 3 мм', 'bar');
  add('Упор primary-заслінки (нижній)', 1, oval.stopWCm, oval.stopHCm, oval.stopTCm, 'сталь', lang === 'en' ? 'weld under the closed plate: without it the gate drops out of the guides' : 'приварити під закритою пластиною: без нього заслінка випаде з напрямних', 'bar');
}

// Нижній вхід secondary: профільний канал під днищем + щілина з повзуном. Повертає рядок плити зі щілиною; null - каналу немає.
export function addIntakeParts(cfg, { steelCm }, add, lang) {
  const intake = bottomIntakeGeometry(cfg), lipMm = round(shellLipCm(steelCm) * 10, 0);
  if (!intake.buildable) return null;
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
  add('Нижній вхід — заглушки колектора', 2, intake.ductD, intake.ductH, 0.3, 'сталь 3 мм', lang === 'en' ? 'without them the air goes in past the slider' : 'без них повітря заходить повз повзун');
  return addIntakeSlideParts(intake, intakeSlideLayout(intake), add, lang);
}

export function addTertiaryParts(cfg, { steelCm }, add, lang, fTert) {
  const ter = tertiaryLayout(cfg, steelCm);
  if (!ter) return;
  const tertNote = `${cfg.combustion.tertiary.holeCount}×Ø${cfg.combustion.tertiary.holeDiameterCm} см` + (fTert ? (lang === 'en' ? `; axial float ${fTert.floatMm} mm, hole D${fTert.holeMm} mm` : `; осьовий хід ${fTert.floatMm} мм, отвір Ø${fTert.holeMm} мм`) : '');
  const tertP = add('Третинна труба (tertiary)', 1, Math.PI * 2 * ter.rCm, ter.lenCm, 0.15, 'нерж. 1.5 мм', tertNote, 'tube');
  tertP.fitRef = fTert?.id || null;
}

// Air-wash: щілина в панелі над дверцятами, за нею гнутий козирок (одна деталь) з боковинками, заслінка на осі, упорні кільця й ручка.
// Дверцята без скла: жодної з цих деталей та отворів немає. Отвори й лінії під них - у рядках корпусу (sideP, overDoorP).
export function addAirWashParts(cfg, { steelCm, innerW, openingTop }, add, lang, { sideP, overDoorP }) {
  const wash = airWashLayout(cfg, steelCm), frame = isFrameBaffle(cfg);
  if (!wash) return;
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
  sideP.features.push({ key: 'airWashRod', type: 'circle', cxMm: mm3(shellLipCm(steelCm) + steelCm + wash.rodBackCm), cyMm: mm3(wash.rodYCm - steelCm), rMm: mm3(wash.holeRCm) });
  washSideP.features.push({ key: 'airWashRod', type: 'circle', cxMm: mm3(wash.rodBackCm), cyMm: mm3(wash.rodYCm - wash.hoodBottomY), rMm: mm3(wash.holeRCm) });
  hoodP.features.push({ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: mm3(wash.hoodBendCm), x2Mm: mm3(hoodP.wCm), y2Mm: mm3(wash.hoodBendCm) });
}
