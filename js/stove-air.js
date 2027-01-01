// 3D повітря: заслінка до дров, нижній вхід, вторинне, третинне й повітря на скло. Розміри й положення - лише з js/config.js (ті самі, що
// в BOM: тест порівнює), власних формул тут не писати; S - js/stove-builder.js.
import { primaryGateLiftCm, shellLipCm, intakeSlideLayout, tertiaryLayout } from './config.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Нижній вхід: профільна труба під днищем між ніжками, поперечний колектор уздовж задньої кромки, спереду щілина з повзуном (ручка
// зелена). Це частина корпусу: йде в STL і при розбиранні не від'їжджає, тому живе окремо від решти повітря.
export function buildBottomIntake({ THREE, group, box, put, cfg, M: { ductM, darkM, holeM, secondaryAirM }, G: { d, h, steelT, intake } }) {
  const bottomIntake = group('bottomIntake'), y = -intake.ductH / 2, front = d / 2 + shellLipCm(steelT); // канал доходить до переднього краю днища
  if (!intake.buildable) return { bottomIntake };
  put(bottomIntake, box(intake.ductW, intake.ductH, intake.ductLenCm, ductM), 0, y, front - intake.ductLenCm / 2, 'bottomIntakeDuct');
  put(bottomIntake, box(intake.armSpanCm, intake.ductH, intake.ductD, ductM), 0, y, -d / 2 + (intake.rearEdgeCm || 0) + intake.ductD / 2, 'bottomIntakeCollector');
  const slide = intakeSlideLayout(intake), { plateT, plateX, plateW, spacer, cover } = slide;
  put(bottomIntake, box(plateW, slide.plateH, plateT, darkM), plateX, y, front + plateT / 2, 'intakePlate');
  for (const k of [-1, 1]) {
    put(bottomIntake, box(plateW, spacer.w, spacer.t, darkM), plateX, y + k * slide.spacerY, front + plateT + spacer.t / 2, 'intakeGuideSpacer');
    put(bottomIntake, box(plateW, cover.w, cover.t, darkM), plateX, y + k * slide.coverY, front + plateT + spacer.t + cover.t / 2, 'intakeGuideCover');
  }
  put(bottomIntake, box(intake.slotW, intake.slotH, 0.4, holeM), 0, y, front + 0.3, 'bottomIntakeSlot');
  // 0 % - закрито; далі щілина відкрита рівно на стільки, скільки показує повзунок на панелі.
  const open = clamp((cfg.operation?.secondaryAirPct ?? 55) / 100, 0, 1), x = slide.shiftAt(open), R = clamp(h * 0.02, 0.7, 1.2);
  put(bottomIntake, box(slide.w, slide.h, slide.t, ductM), x, y, front + plateT + slide.t / 2, 'secondaryIntakeSlider');
  put(bottomIntake, new THREE.Mesh(new THREE.SphereGeometry(R, 12, 12), secondaryAirM), x + slide.w / 2 - slide.knobIn, y, front + 0.8 + R, 'secondaryIntakeHandle');
  return { bottomIntake };
}

export function buildAirSystems(S) {
  const airSystems = S.group('airSystems'), shutter = addPrimaryGate(S, airSystems), secondary = buildSecondary(S), tertiary = buildTertiary(S), airWash = buildAirWash(S);
  airSystems.add(secondary, tertiary);
  if (airWash) airSystems.add(airWash);
  return { airSystems, shutter, tertiary };
}

// Повітря до дров: два отвори в передній стінці ПІД дверцятами й одна заслінка на обидва, ходить угору (ручка синя).
function addPrimaryGate({ THREE, box, rod, put, cfg, M: { ductM, holeM, primaryAirM }, G: { d, h, steelT, gate } }, air) {
  const { yCm: y, ovalWCm: ovalW, ovalHCm: ovalH } = gate, wallZ = d / 2 - steelT / 2;
  for (const x of [-gate.xCm, gate.xCm]) {
    // Отвір - у товщині стінки, не виступає перед нею: інакше «просвічував» би крізь заслінку. Довга щілина із заокругленими кінцями
    // (дверцята з труби) - прямокутник і два кола; овал - один сплюснутий циліндр.
    for (const dx of gate.round ? [-1, 1].map((k) => k * (ovalW - ovalH) / 2) : [0]) {
      const hole = put(air, rod(1, steelT + 0.02, 16, holeM, 'z'), x + dx, y, wallZ);
      hole.scale.set(gate.round ? ovalH / 2 : ovalW / 2, 1, ovalH / 2); // масштаб діє до повороту: x - ширина, z - висота овала
    }
    if (gate.round) put(air, box(ovalW - ovalH, ovalH, steelT + 0.02, holeM), x, y, wallZ, 'primarySlot');
  }
  const gateY = y + primaryGateLiftCm(gate, cfg.primaryAir.openPct), gateZ = d / 2 + gate.gateTCm, R = clamp(h * 0.028, 0.9, 1.6);
  const shutter = put(air, box(gate.gateWCm, gate.gateHCm, gate.gateTCm, ductM), 0, gateY, d / 2 + 0.02 + gate.gateTCm / 2, 'primaryShutter');
  // Напрямні по боках: прокладка 4 мм поруч із пластиною й накладка 3 мм поверх її краю.
  for (const s of [-1, 1]) {
    put(air, box(0.9, gate.guideHCm, 0.4, ductM), s * (gate.gateWCm / 2 + 0.55), gate.guideYCm, d / 2 + 0.2);
    put(air, box(gate.guideWCm, gate.guideHCm, 0.3, ductM), s * gate.guideXCm, gate.guideYCm, d / 2 + 0.55);
  }
  // Нижній упор тримає пластину в положенні «закрито»: без нього вона випала б із напрямних.
  put(air, box(gate.stopWCm, gate.stopHCm, gate.stopTCm, ductM), 0, gate.stopYCm, d / 2 + gate.stopTCm / 2, 'primaryStop');
  put(air, rod(0.45, 2, 10, ductM, 'z'), 0, gateY, gateZ + 1);
  put(air, new THREE.Mesh(new THREE.SphereGeometry(R, 14, 14), primaryAirM), 0, gateY, gateZ + 2 + R * 0.5, 'primaryHandle');
  return shutter;
}

// Вторинне повітря старої конструкції: два стояки біля задньої стінки, перемички вперед і поперечна труба з отворами під бафлем. Окремої
// заслінки біля труби немає: повітря регулює повзун спереду. Рама з труби - це сам бафль (stove-frame.js), тут лише вікна в днищі.
function buildSecondary({ group, box, rod, put, cfg, M: { innerSteelM, stainlessM, holeM }, G: { steelT, frame, intake, riser, holes } }) {
  const secondary = group('secondaryAirPreheat'), { arm } = riser;
  if (!frame) for (const x of [-riser.x, riser.x]) {
    put(secondary, box(riser.chW, riser.lenCm, riser.chD, innerSteelM), x, riser.y0 + riser.lenCm / 2, riser.z, 'secondaryRiser');
    put(secondary, box(riser.chW, arm.hCm, arm.lenCm, innerSteelM), x, arm.yCm, (arm.z0 + arm.z1) / 2, 'secondaryArm'); // без перемички повітря в трубу не потрапляє
  }
  // Вікна в днищі є завжди: стояки стоять на ньому, а без каналу беруть повітря просто з-під печі. Місце рахує config.js разом із
  // перевіркою, що вікно не потрапляє на ніжку (bottomIntakeCollisions).
  for (const x of [-intake.riserX, intake.riserX]) put(secondary, box(intake.holeW, steelT * 1.4, intake.holeDepth, holeM), x, steelT / 2, intake.holeZ, 'floorWindow');
  if (frame) return secondary;
  const R = riser.odCm / 2, y = riser.secTubeY, z = riser.tubeZ, holeR = Math.max(0.3, cfg.secondaryAir.holeDiameterCm) / 2;
  put(secondary, rod(R, holes.tubeLenCm, 16, stainlessM, 'x'), 0, y, z, 'secondaryTube');
  // Отвори - один або два ряди: велика піч потребує понад сотню Ø5 мм, у рядок вони не влазять (перемичка між ними - від 1,2 діаметра).
  for (let row = 0; row < holes.rows; row++) {
    const inRow = Math.min(holes.perRow, holes.count - row * holes.perRow);
    for (let i = 0; i < inRow; i++) put(secondary, rod(holeR, R * 3, 8, holeM), -((holes.perRow - 1) * holes.pitchCm) / 2 + i * holes.pitchCm, y - R * 0.6, z + (row === 0 ? 0 : R * 0.7));
  }
  return secondary;
}

// Третинне повітря (опція): труба з дрібними отворами вгорі ззаду, остаточне догорання CO.
function buildTertiary({ group, rod, put, cfg, M: { stainlessM, holeM }, G: { steelT } }) {
  const tertiary = group('tertiaryAir'), opt = cfg.combustion?.tertiary || {};
  tertiary.visible = Boolean(opt.enabled);
  if (!opt.enabled) return tertiary;
  const L = tertiaryLayout(cfg, steelT), count = clamp(Math.round(opt.holeCount || 8), 2, 30), dia = Math.max(0.3, +opt.holeDiameterCm || 0.5), step = L.lenCm / count;
  put(tertiary, rod(L.rCm, L.lenCm, 12, stainlessM, 'x'), 0, L.yCm, L.zCm, 'tertiaryTube');
  for (let i = 0; i < count; i++) put(tertiary, rod(dia / 2, dia * 3, 8, holeM), -((count - 1) * step) / 2 + i * step, L.yCm - dia * 0.5, L.zCm);
  return tertiary;
}

// Повітря на скло: щілина в панелі над дверцятами, за нею козирок, заслінка на осі крізь боковини печі, ручка праворуч (фіолетова).
// Дверцята без скла: wash = null, цього вузла немає взагалі.
function buildAirWash({ THREE, group, box, rod, put, cfg, M: { innerSteelM, stainlessM, ductM, holeM, airWashM }, G: { d, h, steelT, wash } }) {
  if (!wash) return null;
  const airWash = group('airWashChannel'), t = wash.wallTCm, wallZ = d / 2 - steelT; // внутрішня грань передньої панелі
  // Козирок - одна гнута деталь: полиця від панелі вглиб топки й стінка вниз (без нижньої губи); боковинки з отвором під вісь -
  // усередині профілю. Колір сталі, а не схемний: козирок видно крізь скло дверцят.
  const hood = put(airWash, group('airWashHood'), 0, 0, 0);
  put(hood, box(wash.hoodWCm, t, wash.hoodOutCm, innerSteelM), 0, wash.hoodInnerTopY + t / 2, wallZ - wash.hoodOutCm / 2, 'airWashHoodShelf');
  put(hood, box(wash.hoodWCm, wash.hoodInnerTopY - wash.hoodBottomY, t, innerSteelM), 0, (wash.hoodInnerTopY + wash.hoodBottomY) / 2, wallZ - wash.hoodOutCm + t / 2, 'airWashHoodWall');
  for (const s of [-1, 1]) put(airWash, box(t, wash.sideHCm, wash.sideWCm, innerSteelM), s * (wash.hoodWCm - t) / 2, wash.hoodBottomY + wash.sideHCm / 2, wallZ - wash.sideWCm / 2, 'airWashHoodSide');
  // Щілина й світлий кант навколо неї: на чорному корпусі її інакше не видно.
  put(airWash, box(wash.slotWCm, wash.slotHCm, steelT + 0.02, holeM), 0, wash.slotYCm, d / 2 - steelT / 2, 'airWashSlot');
  for (const k of [-1, 1]) {
    put(airWash, box(wash.slotWCm + 0.4, 0.2, 0.1, stainlessM), 0, wash.slotYCm + k * (wash.slotHCm / 2 + 0.1), d / 2 + 0.05);
    put(airWash, box(0.2, wash.slotHCm, 0.1, stainlessM), k * (wash.slotWCm / 2 + 0.1), wash.slotYCm, d / 2 + 0.05);
  }
  // Вісь крізь боковинки козирка й боковини печі; два кільця на ній не дають їй ковзати вбік. Заслінка приварена до осі: звисає - щілина
  // закрита, поворот відводить її назад, доки не впреться в стінку козирка (flapMaxDeg - це 100 % повзунка).
  const y = wash.rodYCm, z = wallZ - wash.rodBackCm, turn = clamp(cfg.airWash.intakePct / 100, 0, 1) * wash.flapMaxDeg * (Math.PI / 180);
  put(airWash, rod(wash.rodDCm / 2, wash.rodLenCm, 12, ductM, 'x'), wash.rodCenterXCm, y, z, 'airWashRod');
  for (const s of [-1, 1]) put(airWash, rod(wash.collarODCm / 2, wash.collarWCm, 16, stainlessM, 'x'), s * wash.collarXCm, y, z, 'airWashCollar');
  const flap = put(airWash, group('airWashFlapPivot'), 0, y, z), lever = put(airWash, group('airWashLeverPivot'), wash.handleXCm, y, z);
  flap.rotation.x = lever.rotation.x = turn;
  put(flap, box(wash.flapWCm, wash.flapHCm, t, innerSteelM), 0, -wash.flapHCm / 2, wash.rodDCm / 2 + t / 2, 'airWashFlap');
  // Ручка на правому кінці осі дивиться назад: її вага притискає заслінку до щілини.
  put(lever, new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 5), airWashM), 0, 0, -2.5, 'airWashHandle');
  put(lever, new THREE.Mesh(new THREE.SphereGeometry(clamp(h * 0.02, 0.7, 1.2), 12, 12), airWashM), 0, 0, -5);
  return airWash;
}
