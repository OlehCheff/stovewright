// 3D того, чого не роблять із металу: стрілки й рухомі точки потоків, вогонь із дровами, теплові зони, дим. У файли STL і GLTF це не йде
// (exportModel у js/ui/scene.js відсіює за назвою вузла); рухає все js/ui/scene.js. S - js/stove-builder.js.

// Кольори ручок і стрілок: у легенді 3D (css, #legend3d) ті самі. Повітря на скло фіолетове: блакитне губилось поруч із синім.
export const AIR_COLORS = { wood: 0x4f8cff, baffle: 0x22c55e, glass: 0xc084fc, gas: 0xef4444 };
const AIR_IN_FIRE = 0xf97316, HOT_GAS = 0xef7d32; // повітря бафля вже у вогні; газ над бафлем

// Схема потоків: нерухомі стрілки й шляхи, якими пливуть точки (кожен шлях - ламана).
export function buildFlow(S) {
  const { THREE, group, cfg } = S, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const flow = group('flowVisualization'), flowArrows = [];
  const arrow = (from, dir, length, color) => {
    const a = new THREE.ArrowHelper(dir.normalize(), from, length, color, Math.min(3, length * 0.2), Math.min(1.2, length * 0.08));
    for (const [part, opacity] of [[a.line, 0.85], [a.cone, 0.95]]) { part.material.transparent = true; part.material.opacity = opacity; part.userData.ownedMaterial = true; }
    flow.add(a); flowArrows.push(a);
  };
  addAirArrows(S, V, arrow);
  addGasArrows(S, V, arrow);
  flow.visible = cfg.flow.visible;
  const flowPaths = flowPathsOf(S, V), aeroFlow = group('aeroFlow'), dotM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  const aeroParticles = flowPaths.map((path) => {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8), dotM.clone());
    dot.material.color.setHex(path.color);
    dot.visible = false; dot.userData = { path, t: Math.random() };
    aeroFlow.add(dot);
    return dot;
  });
  return { flow, flowArrows, flowPaths, aeroFlow, aeroParticles };
}

// Рама: газ іде вгору спереду, між бафлем і дверцятами (z), і назад під кришкою, уздовж бафля (y).
const framePass = ({ h, steelT, innerD, frameL }) => ({ z: frameL.zRear + (frameL.edge + innerD) / 2, y: h - steelT - frameL.clearTopCm * 0.55 });

function addAirArrows({ G }, V, arrow) {
  const { d, steelT, frame, frameL: L, baffleY, gate, intake, riser, holes, wash } = G, primaryY = gate.yCm;
  // До дров (синій): крізь отвори під дверцятами, далі вгору в топку.
  arrow(V(0, primaryY, d / 2 + 4), V(0, 0, -1), Math.max(6, d * 0.2), AIR_COLORS.wood);
  arrow(V(0, primaryY + 1, d * 0.1), V(0, 1, 0), Math.max(6, (frame ? L.y0 : baffleY) * 0.35), AIR_COLORS.wood);
  // Повітря бафля (зелений): щілина спереду, канал під днищем, стояки вгору, труба, з її отворів донизу.
  if (intake.buildable) arrow(V(0, -intake.ductH / 2, d / 2 + 6), V(0, 0, -1), Math.max(8, d * 0.5), AIR_COLORS.baffle);
  if (frame) {
    // Рама: боковими трубами до передньої, з неї - рівно вниз у вогонь.
    const mid = L.at(L.frontS, L.T / 2), low = L.at(L.sideS0, L.T / 2);
    for (const k of [-1, 1]) {
      arrow(V(k * L.riserX, steelT + 1, L.riserZ), V(0, 1, 0), Math.max(8, L.riserShort * 0.9), AIR_COLORS.baffle);
      arrow(V(k * L.sideX, low.y, low.z), V(0, L.sn, L.cs), Math.max(6, L.sideLong * 0.9), AIR_COLORS.baffle);
      arrow(V(k * L.width * 0.45, mid.y, mid.z), V(-k, 0, 0), Math.max(6, L.width * 0.35), AIR_COLORS.baffle);
      arrow(V(k * L.width * 0.2, L.holes.y, L.holes.z), V(0, -1, 0), Math.max(6, (L.holes.y - primaryY) * 0.4), AIR_IN_FIRE);
    }
  } else {
    const { arm, secTubeY: y, tubeZ: z } = riser, R = riser.odCm / 2, len = holes.tubeLenCm;
    for (const x of [-riser.x, riser.x]) {
      arrow(V(x, riser.y0 + 1, riser.z), V(0, 1, 0), Math.max(8, riser.lenCm * 0.8), AIR_COLORS.baffle);
      arrow(V(x, arm.yCm, arm.z0), V(0, 0, 1), Math.max(6, arm.lenCm * 0.9), AIR_COLORS.baffle);
    }
    arrow(V(-len * 0.4, y + R, z), V(1, 0, 0), len * 0.8, AIR_COLORS.baffle);
    arrow(V(0, y - R, z), V(0, -1, 0), Math.max(4, (y - primaryY) * 0.3), AIR_IN_FIRE);
  }
  // На скло (фіолетовий): щілина, вниз по склу, під дрова.
  if (wash) {
    arrow(V(0, wash.hoodBottomY - 2, d / 2 + 3), V(0, -1, 0), Math.max(10, G.doorH * 0.7), AIR_COLORS.glass);
    arrow(V(0, primaryY + 2, d / 2 + 1), V(0, 0, -1), Math.max(8, d * 0.3), AIR_COLORS.glass);
  }
}

// Гарячі гази: вгору повз бафль, назад над ним і в димохід.
function addGasArrows({ G }, V, arrow) {
  const { d, h, steelT, innerD, frame, frameL, baffleY, baffleGap, outlet, rl, chimZ } = G, pass = frame ? framePass(G) : null;
  if (frame) {
    arrow(V(0, frameL.y0 - 6, pass.z), V(0, 1, 0), Math.max(8, pass.y - frameL.y0 + 6), AIR_COLORS.gas);
    arrow(V(0, pass.y, pass.z), V(0, 0, -1), Math.max(10, pass.z - (outlet === 'rear' ? -d / 2 + steelT + 3 : chimZ)), HOT_GAS);
  } else {
    arrow(V(0, baffleY - 8, 0), V(0, 1, 0), Math.max(8, baffleY - 8), AIR_COLORS.gas);
    arrow(V(0, baffleY + 4, d / 2 - baffleGap * 0.4), V(0, 0, -1), Math.max(10, d * 0.42), HOT_GAS);
  }
  // Останній відрізок: у заднього виходу - НАЗАД крізь комір, а не вгору крізь суцільну кришку.
  if (outlet === 'rear') arrow(V(0, rl.yCm, -d / 2 + innerD * 0.15), V(0, 0, -1), Math.max(10, rl.connectorCm + d * 0.15), AIR_COLORS.gas);
  else if (frame) arrow(V(0, pass.y, chimZ), V(0, 1, 0), Math.max(10, h - pass.y + 8), AIR_COLORS.gas);
  else arrow(V(0, baffleY + 5, chimZ), V(0, 1, 0), Math.max(10, h - baffleY - 8), AIR_COLORS.gas);
}

// Повітря бафля починається на фасаді внизу, де повзун, і лише потім іде каналом назад до стояків. Без каналу - просто на стояку.
function flowPathsOf({ G }, V) {
  const { d, h, steelT, frame, frameL: L, baffleY, baffleGap, gate, intake, riser, wash, outlet, rl, chimZ, flueRiserY0 } = G, primaryY = gate.yCm, intakeY = -intake.ductH / 2;
  const paths = [{ color: AIR_COLORS.wood, pts: [V(0, primaryY, d / 2 + 5), V(0, primaryY, d * 0.1), V(0, (primaryY + (frame ? L.y0 : baffleY)) / 2, d * 0.05)] }];
  if (wash) paths.push({ color: AIR_COLORS.glass, pts: [V(0, wash.hoodBottomY + 2, d / 2 - 1), V(0, wash.hoodBottomY, d / 2 + 0.5), V(0, primaryY + 2, d / 2 + 1), V(0, primaryY + 3, d * 0.15)] });
  for (const k of [-1, 1]) {
    const pts = intake.buildable ? [V(0, intakeY, d / 2 + 5)] : [];
    if (frame) {
      const a = L.at(L.sideS0, L.T / 2), b = L.at(L.frontS, L.T / 2), x = k * L.riserX;
      if (intake.buildable) pts.push(V(0, intakeY, L.riserZ), V(x, intakeY, L.riserZ)); else pts.push(V(x, -3, L.riserZ));
      pts.push(V(x, a.y, a.z), V(x, b.y, b.z), V(k * L.width * 0.2, b.y, b.z), V(k * L.width * 0.2, L.holes.y - (L.holes.y - primaryY) * 0.45, L.holes.z));
    } else {
      const x = k * riser.x, y = riser.secTubeY;
      if (intake.buildable) pts.push(V(x, intakeY, riser.z));
      pts.push(V(x, riser.y0 + 1, riser.z), V(x, y, riser.z), V(x, y, riser.tubeZ), V(0, y, riser.tubeZ), V(0, y - 3, riser.tubeZ));
    }
    paths.push({ color: AIR_COLORS.baffle, pts });
  }
  const pass = frame ? framePass(G) : null, passZ = d / 2 - baffleGap * 0.5;
  const pts = frame ? [V(0, L.y0 - 6, pass.z), V(0, pass.y, pass.z)] : [V(0, baffleY - 6, passZ), V(0, baffleY + 4, passZ)];
  if (outlet === 'rear') pts.push(V(0, rl.yCm, -d / 2 + steelT + 3), V(0, rl.yCm, rl.teeZ), V(0, flueRiserY0 + 12, rl.teeZ));
  else pts.push(V(0, frame ? pass.y : baffleY + 5, chimZ), V(0, h + 8, chimZ));
  return [...paths, { color: HOT_GAS, pts }];
}

// Камера згоряння: напівпрозорий об'єм, полум'я з іскрами, дрова на жару. Усе сидить на поду - верху шамотного дна.
export function buildFire({ THREE, group, box, put, cfg, G: { w, d, h, steelT, brickT, insulationT, innerW, innerD } }) {
  const chamber = group('innerChamber'), hearth = steelT + insulationT + brickT;
  const mesh = (geometry, params) => new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(params));
  put(chamber, mesh(new THREE.BoxGeometry(innerW, Math.max(10, h - steelT * 2), innerD), { color: 0x222222, transparent: true, opacity: 0.07, roughness: 1, depthWrite: false }), 0, h / 2, 0);
  const flame = put(chamber, group('flameGroup'), 0, hearth + 6, d * 0.05);
  const core = put(flame, mesh(new THREE.SphereGeometry(4.2, 20, 20), { color: cfg.colors.flameCore, emissive: 0xff5a26, emissiveIntensity: 0.7, transparent: true, opacity: 0.55 }), 0, 0, 0);
  const outer = put(flame, mesh(new THREE.SphereGeometry(6.6, 20, 20), { color: 0xff5a26, emissive: 0xff3a12, emissiveIntensity: 0.45, transparent: true, opacity: 0.28 }), 0, 1.4, 0);
  const sparks = [0, 1, 2, 3, 4, 5].map((i) => put(flame, mesh(new THREE.SphereGeometry(0.6, 10, 10), { color: 0xffc87a, emissive: 0xff7a2b, transparent: true, opacity: 0.35 }), (i - 2.5) * 1.1, i * 0.8, (i % 2 ? -1 : 1) * 1.1));
  // Три поліна: два на поду, одне зверху навхрест, під ними плаский жар.
  const logs = put(chamber, group('logsGroup'), 0, 0, 0), logM = new THREE.MeshStandardMaterial({ color: 0x3a2415, roughness: 0.9, metalness: 0 });
  const emberM = new THREE.MeshStandardMaterial({ color: 0x2a0a00, emissive: 0x5a1600, emissiveIntensity: 0.8, roughness: 0.85 });
  const R = Math.max(3, Math.min(6, innerW * 0.05)), len = Math.min(2 * (w / 2 - steelT - insulationT - brickT) * 0.8, 33), logGeom = new THREE.CylinderGeometry(R, R, len, 12);
  put(logs, box(len * 0.9, 0.6, R * 2.4, emberM), 0, hearth + 0.3, d * 0.02);
  for (const [geometry, x, y, z, turn, size] of [[logGeom, -R * 0.6, R, d * 0.04, 0.25, 1], [logGeom, R * 0.6, R, 0, -0.25, 1], [logGeom.clone(), 0, R * 2.5, d * 0.02, 0.6, 0.85]]) {
    const log = put(logs, new THREE.Mesh(geometry, logM), x, hearth + y, z);
    log.rotation.z = Math.PI / 2; log.rotation.y = turn; log.scale.setScalar(size);
  }
  return { chamber, flame, core, outer, sparks };
}

// Теплові зони - окремий напівпрозорий шар; колір дає модель (js/temperatures.js). Рама: топка - до її низу біля задньої стінки, зона
// догорання - від середини її верху до кришки.
export function buildZones({ THREE, group, put, G: { h, steelT, innerW, innerD, frame, frameL, baffleY, baffleGap, chimR, topAbs, flueRiserZ, flueRiserY0 } }) {
  const thermalZones = group('thermalZones'); thermalZones.visible = false;
  const zone = (geometry, x, y, z, name) => put(thermalZones, new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })), x, y, z, name);
  const fireTop = frame ? frameL.y0 : baffleY, low = frame ? frameL.topYAt(frameL.zRear + frameL.edge / 2) : baffleY;
  const high = frame ? h - steelT * 2 : Math.min(h - steelT * 2, Math.max(baffleY + steelT * 6, h * 0.82)), flueH = Math.max(6, topAbs - flueRiserY0), wide = Math.max(10, innerW * 0.9);
  const zoneFirebox = zone(new THREE.BoxGeometry(wide, Math.max(8, fireTop - steelT * 2), Math.max(10, innerD * 0.85)), 0, steelT + (fireTop - steelT) / 2, 0, 'zoneFirebox');
  const zoneAfterburn = zone(new THREE.BoxGeometry(wide, Math.max(6, high - low), Math.max(10, innerD * 0.8)), 0, low + (high - low) / 2, frame ? 0 : -baffleGap * 0.2, 'zoneAfterburn');
  const zoneChimney = zone(new THREE.CylinderGeometry(chimR * 1.06, chimR * 1.06, flueH, 20, 1, true), 0, flueRiserY0 + flueH / 2, flueRiserZ, 'zoneChimney');
  return { thermalZones, zoneFirebox, zoneAfterburn, zoneChimney };
}

// Дим виходить з ВЕРТИКАЛЬНОЇ ділянки труби: у заднього виходу це вісь трійника, а не кришка.
export function buildSmoke({ THREE, group, put, M: { smokeM }, G: { chimR, topAbs, flueRiserZ, flueRiserY0 } }) {
  const smoke = group('smoke'), smokeParticles = []; smoke.visible = false;
  for (let i = 0; i < 12; i++) {
    const x0 = ((i % 3) - 1) * chimR * 0.4, puff = put(smoke, new THREE.Mesh(new THREE.SphereGeometry(1.5 + (i % 3) * 0.5, 8, 8), smokeM), x0, flueRiserY0, flueRiserZ);
    Object.assign(puff.userData, { t: i / 12, x0, phase: i * 0.7, y0: flueRiserY0, y1: topAbs });
    smokeParticles.push(puff);
  }
  return { smoke, smokeParticles };
}
