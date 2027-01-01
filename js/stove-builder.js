// Побудова печі: чиста функція cfg → { group, refs }. Тут матеріали, спільні розміри й порядок складання, а самі вузли - за темами:
// stove-body.js (корпус, футерування, екрани, димохід, ніжки), stove-plate.js і stove-frame.js (бафль і дверцята старої та нової
// конструкції), stove-air.js (повітря), stove-flow.js (потоки, вогонь, зони, дим - те, чого не роблять із металу).
// Кожен вузол бере один аргумент S = { THREE, group, box, rod, put, cfg, M, G }: M - матеріали, G - розміри, решта - цеглинки
// нижче. three.js вантажить лише цей файл: у тестах його підміняють.
import * as THREE from 'three';
import { isFrameBaffle, isTubeDoor, baffleFrameLayout, doorOpening, rearOutletLayout, wallFlueLayout, flueAxisZ, primaryOvalLayout, secondaryRiserLayout, secondaryHolePattern, bottomIntakeGeometry, airWashLayout } from './config.js';
import { buildShell, buildLining, buildShields, buildChimney, buildCatalyst, buildLegs } from './stove-body.js';
import { buildPlateBaffle, buildGasChannels, buildStripDoor } from './stove-plate.js';
import { buildFrameBaffle, buildTubeDoor } from './stove-frame.js';
import { buildBottomIntake, buildAirSystems } from './stove-air.js';
import { AIR_COLORS, buildFlow, buildFire, buildZones, buildSmoke } from './stove-flow.js';

export { AIR_COLORS };

export function disposeGroup(root) {
  root.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (n.userData.ownedMaterial && n.material?.dispose) n.material.dispose();
  });
}

// ---------- цеглинки ----------
const group = (name = '') => { const g = new THREE.Group(); g.name = name; return g; };
// Коробка з тінню: майже всі деталі печі - з неї.
function box(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
// Круглий пруток, труба чи отвір уздовж осі x, y або z.
function rod(r, len, sides, material, axis = 'y') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, sides), material);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  return m;
}
// Поставити деталь на місце. Назва потрібна тестам, легенді й експорту.
function put(parent, node, x, y, z, name) {
  node.position.set(x, y, z);
  if (name) node.name = name;
  parent.add(node);
  return node;
}

// ---------- матеріали ----------
// Живуть у cache між перебудовами: ключ містить колір. Черга створення стала: за нею three.js малює деталі, що збіглися гранями.
function materials(cfg, cache) {
  const c = cfg.colors;
  const of = (key, params, Type = THREE.MeshStandardMaterial) => {
    if (!cache.has(key)) cache.set(key, new Type(params));
    return cache.get(key);
  };
  return {
    steel: of(`steel|${c.steel}|${c.steelRoughness}|${c.steelMetalness}`, { color: c.steel, roughness: c.steelRoughness, metalness: c.steelMetalness }),
    brickM: of(`brick|${c.brick}`, { color: c.brick, roughness: 0.95, metalness: 0.04 }),
    thermalM: of('thermal', { color: 0x8f8172, roughness: 0.98, metalness: 0.02 }),
    darkM: of('dark', { color: 0x2b2f36, roughness: 0.45, metalness: 0.6 }),
    ductM: of('duct', { color: 0x616872, roughness: 0.4, metalness: 0.58 }),
    // Внутрішня сталь (бафль, кутники, полиця, стояки) - окалина, а не рама дверцят; нержавійка - для труб повітря. Схемні кольори
    // лишаються тільки на зовнішніх ручках і стрілках потоків.
    innerSteelM: of('inner-steel', { color: 0x5b554d, roughness: 0.72, metalness: 0.45 }),
    stainlessM: of('stainless', { color: 0xb9bec4, roughness: 0.28, metalness: 0.9 }),
    handleM: of(`handle|${c.handle}`, { color: c.handle, metalness: 0.85, roughness: 0.25 }),
    primaryAirM: of('primary-air', { color: AIR_COLORS.wood, roughness: 0.35, metalness: 0.45 }),
    airWashM: of('air-wash', { color: AIR_COLORS.glass, roughness: 0.35, metalness: 0.45 }),
    secondaryAirM: of('secondary-air', { color: AIR_COLORS.baffle, roughness: 0.45, metalness: 0.4 }),
    holeM: of('hole', { color: 0x0b0c0e, roughness: 0.95 }),
    gasketM: of('gasket', { color: 0x16181c, roughness: 0.9, metalness: 0.1 }),
    glassM: of(`glass|${c.glass}`, { color: c.glass, transparent: true, opacity: 0.42, roughness: 0.06, metalness: 0.15 }),
    smokeM: of('smoke', { color: 0x9aa3b2, transparent: true, opacity: 0.22, depthWrite: false }, THREE.MeshBasicMaterial),
  };
}

// ---------- розміри, потрібні кільком вузлам одразу ----------
// Розкладки - з config.js, ті самі, що й у списку деталей. Осі: x від осі печі, y від низу корпусу (без ніжок), z від середини до дверцят.
function sizes(cfg) {
  const { widthCm: w, depthCm: d, heightCm: h, legHeightCm: legH } = cfg.dimensions, thermal = cfg.thermal || {};
  const steelT = Math.min(cfg.materials.steelThicknessMm / 10, w / 6, d / 6, h / 8), brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const layerT = (cm) => Math.min(Math.max(cm == null ? 3 : +cm, 0), 8);
  const innerW = Math.max(10, w - steelT * 2), innerD = Math.max(10, d - steelT * 2);
  // Нова конструкція: порожнистий бафль (рама з труби) і дверцята з труби. Вмикаються незалежно.
  const frame = isFrameBaffle(cfg), tubeDoor = isTubeDoor(cfg), frameL = frame ? baffleFrameLayout(cfg) : null;
  // Пластина бафля перекриває всю топку до переднього проходу газів: прохід - уздовж глибини, а не за рахунок ширини.
  const baffleGap = Math.min(cfg.baffle.frontGapCm, innerD * 0.45), baffleDepth = Math.max(8, innerD - baffleGap);
  const baffleY = Math.max(steelT * 4, Math.min(h - steelT * 2, cfg.baffle.heightCm)), tilt = THREE.MathUtils.degToRad(cfg.baffle.angleDeg);
  // Вихід труби: 'top' - комір у кришці, 'rear' - у задній стінці. Маршрут 'wall' у верхнього виходу додає підйом, коліно й горизонталь
  // назад до стінного димоходу (ті самі 2 повороти, що й у фізиці).
  const outlet = cfg.chimney?.outlet === 'rear' ? 'rear' : 'top', route = cfg.chimney?.route === 'wall' ? 'wall' : 'up';
  const rl = rearOutletLayout(cfg), chimR = cfg.chimney.diameterCm / 2, chimZ = flueAxisZ(cfg), wallRiseCm = wallFlueLayout(cfg).riseCm;
  // Вісь і низ ВЕРТИКАЛЬНОЇ ділянки труби - спільні для самої труби, стрілок, диму й теплової зони. Верх труби однаковий для всіх
  // виходів і маршрутів: лише так порівняння варіантів чесне.
  const topY = h - steelT / 2, topAbs = topY + cfg.chimney.heightCm;
  const flueRiserZ = outlet === 'rear' ? rl.teeZ : (route === 'wall' ? -d / 2 - rl.connectorCm : chimZ);
  const flueRiserY0 = outlet === 'rear' ? rl.yCm + rl.teeH / 2 : (route === 'wall' ? topY + wallRiseCm : topY);
  return {
    w, d, h, legH, steelT, brickT, insulationT: layerT(thermal.insulationThicknessCm), refractoryT: layerT(thermal.baffleRefractoryThicknessCm), innerW, innerD,
    frame, tubeDoor, doorH: doorOpening(cfg, steelT).doorH, frameL, baffleGap, baffleDepth, baffleY, tilt,
    outlet, route, rl, chimR, chimZ, wallRiseCm, topY, topAbs, flueRiserZ, flueRiserY0,
    gate: primaryOvalLayout(cfg, steelT), riser: secondaryRiserLayout(cfg), holes: secondaryHolePattern(cfg), intake: bottomIntakeGeometry(cfg), wash: airWashLayout(cfg, steelT),
  };
}

// ---------- складання ----------
export function buildStove(cfg, cache = new Map()) {
  const S = { THREE, group, box, rod, put, cfg, M: materials(cfg, cache), G: sizes(cfg) };
  const refs = {
    ...buildShell(S), ...(S.G.frame ? buildFrameBaffle(S) : buildPlateBaffle(S)), ...buildBottomIntake(S), ...buildAirSystems(S), ...buildGasChannels(S),
    ...buildFlow(S), ...buildFire(S), ...buildLining(S), ...buildShields(S), ...(S.G.tubeDoor ? buildTubeDoor(S) : buildStripDoor(S)),
    ...buildChimney(S), ...buildCatalyst(S), ...buildZones(S), ...buildSmoke(S),
  };
  // Той самий порядок вузлів - у файлах STL і GLTF.
  refs.shell.add(...[
    refs.baffleAngles, refs.baffle, refs.bottomIntake, refs.airSystems, refs.gasChannels, refs.flow, refs.aeroFlow, refs.chamber, refs.firebrick, refs.heatShield,
    refs.doorPivot, ...refs.doorFixed, refs.chimney, refs.collar, refs.catalyst, refs.thermalZones, refs.smoke,
  ].filter(Boolean));
  // Місце до розбирання: js/ui/scene.js відсуває ці вузли й повертає назад.
  for (const name of ['chimney', 'collar', 'doorPivot', 'frontPanel', 'firebrick', 'baffle', 'airSystems', 'gasChannels', 'chamber', 'flow']) refs[name].userData.basePosition = refs[name].position.clone();
  const stove = group('stove');
  stove.add(...buildLegs(S), refs.shell);
  return { group: stove, refs };
}
