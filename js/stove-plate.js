// 3D старої конструкції (десять моделей серії): бафль із пластини на кутниках, газові канали над ним, дверцята з планок. Нова
// конструкція - js/stove-frame.js. Розміри - з js/config.js, ті самі, що в BOM; S - js/stove-builder.js.
import { baffleAngleSizeCm, gasPathLayout, cleanoutPortLayout, flueBellLayout, doorOpening, doorCenterY, stripDoorLayout, doorGlassSize, hasDoorGlass, STRIP_DOOR } from './config.js';

// Пластина лежить вільно на двох кутниках, знімна. Переднього дефлектора немає (рішення власника): він ховався б у вогнетривкій плиті
// над бафлем, не над проходом газів, і дублював димову полицю.
export function buildPlateBaffle({ group, box, put, cfg, M: { innerSteelM }, G: { steelT, innerW, innerD, baffleGap, baffleDepth, baffleY, tilt } }) {
  // Кутник - справжній профіль (baffleAngleSizeCm), а не смужка завтовшки з лист: полиця мусить тримати пластину й після того, як та
  // стиснеться на тепловий зазор (F2 у production.js).
  const { legCm: leg, tCm: t } = baffleAngleSizeCm(cfg), len = Math.max(6, Math.min(24, innerD * 0.5));
  const baffleAngles = group('baffleAngles'), baffle = box(innerW - 2 * t, steelT, baffleDepth, innerSteelM); baffle.name = 'bafflePlate';
  for (const node of [baffleAngles, baffle]) { node.position.set(0, baffleY, -baffleGap / 2); node.rotation.x = tilt; }
  for (const s of [-1, 1]) {
    // Верх полиці - це низ пластини, а не її середина; друга полиця - вгору, до стінки: пластина лежить між двома такими.
    put(baffleAngles, box(leg, t, len, innerSteelM), s * (innerW / 2 - leg / 2), -steelT / 2 - t / 2, 0);
    put(baffleAngles, box(t, leg, len, innerSteelM), s * (innerW / 2 - t / 2), -steelT / 2 + leg / 2 - t, 0);
    // Передній упор, приварений до бокової стінки: пластина не з'їде вперед, росте вона назад.
    put(baffleAngles, box(2, 2, steelT, innerSteelM), s * (innerW / 2 - 1), 0, baffleDepth / 2 + steelT / 2, 'baffleStop');
  }
  return { baffle, baffleAngles };
}

// Газові канали - частина корпусу (йдуть у STL). Бічних напрямних немає (рішення власника): стояли за 2,5 мм від стінок і нічого не
// давали. З рамою з труби цього вузла немає зовсім: газ веде сам нахилений бафль, а чистять піч крізь дверцята.
export function buildGasChannels({ group, box, rod, put, cfg, M: { innerSteelM, darkM, ductM, holeM }, G: { d, steelT, innerW, frame, chimZ } }) {
  const gasChannels = group('gasChannels');
  if (!frame) {
    const { shelfY, shelfDCm, wallHCm, wallZ } = gasPathLayout(cfg, steelT), hatch = cleanoutPortLayout(cfg, steelT);
    put(gasChannels, box(innerW, steelT, shelfDCm, innerSteelM), 0, shelfY, d / 2 - shelfDCm / 2 - steelT, 'smokeHood');
    put(gasChannels, box(innerW, wallHCm, steelT, innerSteelM), 0, shelfY - wallHCm / 2, wallZ, 'smokeWall');
    // Люк чистки - над плитою бафля; у заднього виходу його немає, там чистять крізь сам вихід.
    if (hatch) for (const [r, [z0, z1], m, name] of [[hatch.rCm, hatch.tubeZ, holeM, 'cleanoutPort'], [hatch.capRCm, hatch.capZ, darkM, 'cleanoutPortCap']]) {
      put(gasChannels, rod(r, z1 - z0, 20, m, 'z'), 0, hatch.yCm, (z0 + z1) / 2, name);
    }
  }
  // Внутрішня димова труба від кришки донизу; її край вищий за плиту бафля, щоб газам було де пройти. У заднього виходу кришка
  // суцільна, тож і труби немає.
  const bell = flueBellLayout(cfg, steelT);
  if (bell) put(gasChannels, rod(bell.rCm, bell.hCm, 28, ductM), 0, bell.bottomCm + bell.hCm / 2, chimZ, 'flueBell');
  return { gasChannels };
}

// Дверцята: рама з чотирьох планок, скло (без нього - суцільна сталева панель), важіль із пружинною ручкою. doorPivot повертається
// навколо петель; doorFixed - те, що лишається на корпусі.
export function buildStripDoor({ THREE, group, box, rod, put, cfg, M: { steel, darkM, handleM, glassM }, G: { d, steelT } }) {
  const SD = stripDoorLayout(cfg, steelT), { doorW, doorH } = doorOpening(cfg, steelT), y = doorCenterY(cfg, steelT), t = cfg.door.frameThicknessCm;
  const side = cfg.door.hingeSide === 'right' ? 1 : -1, free = -side, glazed = hasDoorGlass(cfg), pane = doorGlassSize(cfg, steelT);
  const at = (q) => q - SD.gapCm - t / 2; // q - відстань від передньої стінки
  const doorPivot = group('doorPivot'), leaf = put(doorPivot, group(), -side * SD.hinge.x, 0, SD.gapCm + t / 2 - SD.hinge.q);
  doorPivot.position.set(side * SD.hinge.x, y, d / 2 + SD.hinge.q);
  for (const k of [1, -1]) put(leaf, box(doorW, t, t, darkM), 0, k * (doorH / 2 - t / 2), 0);
  for (const k of [-1, 1]) put(leaf, box(t, doorH - t * 2, t, darkM), k * (doorW / 2 - t / 2), 0, 0);
  put(leaf, new THREE.Mesh(new THREE.BoxGeometry(pane.wCm, pane.hCm, glazed ? STRIP_DOOR.glassTCm : steelT), glazed ? glassM : steel), 0, 0, glazed ? at(SD.glassQ) : t / 2 + steelT / 2, glazed ? 'doorGlass' : 'doorPanel');
  // Важіль із ручкою висить на осі, що стоїть на вільній вертикальній планці рами (не «на склі»). Ручка: вал, витки, наконечник.
  const spring = group('springHandle'), len = SD.handle.lenCm;
  spring.add(rod(0.4, len, 14, handleM, 'x'));
  for (let i = 0; i < 5; i++) {
    const coil = put(spring, new THREE.Mesh(new THREE.TorusGeometry(SD.handle.rCm - 0.3, 0.3, 8, 16), handleM), len / 2 - 0.7 - i * (len * 0.11), 0, 0);
    coil.rotation.y = Math.PI / 2;
  }
  put(spring, new THREE.Mesh(new THREE.SphereGeometry(SD.handle.rCm, 14, 14), handleM), len / 2 + 0.5, 0, 0);
  spring.rotation.z = -Math.PI / 2;
  put(leaf, box(SD.mount.w, SD.mount.h, SD.mount.t, darkM), free * SD.mount.x, 0, t / 2 + SD.mount.t / 2, 'handleMount');
  put(leaf, spring, free * SD.handle.x, SD.handle.y, at(SD.handle.q));
  put(leaf, box(SD.lever.w, SD.lever.h, SD.lever.t, darkM), free * SD.lever.x, SD.lever.y, at(SD.lever.q), 'latchLever');
  put(leaf, rod(0.65, 1.3, 6, handleM, 'z'), free * SD.mount.x, 0, at(SD.lever.q + SD.lever.t / 2 + 0.65), 'latchPivot');
  if (glazed) {
    // Притиски скла на вертикальних планках і упори під його нижнім краєм.
    const row = SD.clips / 2, clipZ = at(SD.glassQ) + STRIP_DOOR.glassTCm / 2 + STRIP_DOOR.tapeCm + STRIP_DOOR.clipT / 2;
    for (const k of [-1, 1]) for (let i = 0; i < row; i++) put(leaf, box(STRIP_DOOR.clipH, STRIP_DOOR.clipW, STRIP_DOOR.clipT, darkM), k * (pane.wCm / 2 + 0.2), pane.hCm * ((i + 0.5) / row - 0.5), clipZ, 'glassClip');
    for (const k of [-1, 1]) put(leaf, box(2, 0.3, 0.8, darkM), k * pane.wCm * 0.3, -pane.hCm / 2 - 0.2 - 0.15, t / 2 + 0.4, 'doorGlassStop');
  }
  // На корпусі: скоба ЗБОКУ від дверцят (стояк назовні й полиця перед кінцем важеля), петлі й підставки під них.
  const fixed = group(), { catch: hook, hinge, pad } = SD;
  put(fixed, box(hook.t, hook.w, hook.out, darkM), free * hook.x, y + hook.y, d / 2 + hook.out / 2, 'doorCatch');
  put(fixed, box(hook.lip, hook.w, hook.t, darkM), free * (hook.x + hook.t / 2 - hook.lip / 2), y + hook.y, d / 2 + hook.out - hook.t / 2, 'doorCatchTongue');
  for (const v of [-doorH * 0.32, doorH * 0.32]) {
    put(fixed, rod(STRIP_DOOR.hingeRCm, STRIP_DOOR.hingeLenCm, 16, darkM), side * hinge.x, y + v, d / 2 + hinge.q, 'doorHinge');
    put(fixed, box(pad.w, pad.h, pad.d, darkM), side * hinge.x, y + v - pad.h / 2, d / 2 + pad.d / 2, 'hingePad'); // тримає нижню половину петлі
  }
  return { doorPivot, doorFixed: [...fixed.children] };
}
