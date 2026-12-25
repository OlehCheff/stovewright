// 3D нової конструкції: порожнистий бафль і дверцята з труби. Усі розміри й положення - з js/config.js (baffleFrameLayout,
// frameLiningLayout, tubeDoorLayout), власних формул тут немає: тест порівнює ці деталі з BOM.
// THREE передає stove-builder.js, тож модуль сам three.js не вантажить. add(w, h, d, material) - коробка з тінню.
import { baffleFrameLayout, frameLiningLayout, tubeDoorLayout, hasDoorGlass } from './config.js';

// Порожниста квадратна труба вздовж осі X, Y або Z: чотири стінки, щоб у розрізі було видно порожнину.
function squareTube(THREE, box, len, T, wall, material, axis) {
  const g = new THREE.Group(), k = (T - wall) / 2, inner = T - wall * 2;
  for (const s of [-1, 1]) {
    const cheek = axis === 'x' ? box(len, T, wall, material) : axis === 'y' ? box(wall, len, T, material) : box(wall, T, len, material);
    const web = axis === 'x' ? box(len, wall, inner, material) : axis === 'y' ? box(inner, len, wall, material) : box(inner, wall, len, material);
    if (axis === 'x') { cheek.position.set(0, 0, s * k); web.position.set(0, s * k, 0); } else if (axis === 'y') { cheek.position.set(s * k, 0, 0); web.position.set(0, 0, s * k); } else { cheek.position.set(s * k, 0, 0); web.position.set(0, s * k, 0); }
    g.add(cheek); g.add(web);
  }
  return g;
}

// Бафль: рама (труби, полички, тавр, отвори), вільні половинки з легкою цеглою; окремо - смуги на бокових стінках.
export function buildFrameBaffle(THREE, box, cfg, { tubeM, stainlessM, plateM, brickM, holeM }) {
  const L = baffleFrameLayout(cfg);
  const baffle = new THREE.Group(); baffle.name = 'baffleFrame';
  // Деталь у системі рами: s - уздовж низу рами від задньої стінки, n - перпендикулярно вгору.
  const put = (parent, mesh, x, s, n, name) => {
    const p = L.at(s, n);
    mesh.position.set(x, p.y, p.z); mesh.rotation.x = -L.a; mesh.name = name; parent.add(mesh);
    return mesh;
  };
  const sideStart = L.sIn - L.sideLong;
  for (const k of [-1, 1]) {
    // Стояк на довгу сторону косого різу й бокова труба від його задньої грані: разом вони дають рівно з'єднання на вус.
    const riser = squareTube(THREE, box, L.riserLong, L.T, L.wallT, tubeM, 'y');
    riser.position.set(k * L.riserX, L.y0 + L.T / L.cs + (L.riserZ - L.T / 2 - L.zRear) * L.tg - L.riserLong / 2, L.riserZ);
    riser.name = 'baffleRiser'; baffle.add(riser);
    put(baffle, squareTube(THREE, box, L.sideLong, L.T, L.wallT, tubeM, 'z'), k * L.sideX, sideStart + L.sideLong / 2, L.T / 2, 'baffleSideTube');
    put(baffle, box(L.wallT, L.T, L.T, stainlessM), k * (L.width - L.wallT) / 2, L.frontS, L.T / 2, 'baffleFrontCap');
    put(baffle, box(L.ledge.side, L.ledge.t, L.ledge.sideLen, tubeM), k * L.ledge.sideX, L.ledge.sideS, L.ledge.t / 2, 'baffleSideLedge');
  }
  put(baffle, squareTube(THREE, box, L.frontLen, L.T, L.wallT, stainlessM, 'x'), 0, L.frontS, L.T / 2, 'baffleFrontTube');
  put(baffle, box(L.ledge.crossLen, L.ledge.t, L.ledge.end, tubeM), 0, L.ledge.rearS, L.ledge.t / 2, 'baffleRearLedge');
  put(baffle, box(L.ledge.crossLen, L.ledge.t, L.ledge.end, stainlessM), 0, L.ledge.frontS, L.ledge.t / 2, 'baffleFrontLedge');
  for (const x of L.tee.x) {
    put(baffle, box(L.tee.w, L.ledge.t, L.tee.len, stainlessM), x, L.tee.s, L.ledge.t / 2, 'baffleTee');
    put(baffle, box(L.tee.webT, L.tee.webH, L.tee.webLen, stainlessM), x, L.tee.webS, L.ledge.t + L.tee.webH / 2, 'baffleTeeWeb');
  }
  // Вікна з бокових труб у передню (темні: без них повітря до отворів не дійде).
  for (const k of [-1, 1]) put(baffle, box(L.inlet.w, L.inlet.h, L.wallT * 1.2, holeM), k * L.inlet.x, L.inlet.s, L.T / 2, 'baffleInlet');
  // Отвори: прямовисні, крізь нижню стінку передньої труби.
  for (let row = 0; row < L.holes.rows; row++) {
    const inRow = Math.min(L.holes.perRow, L.holes.count - row * L.holes.perRow), p = L.at(L.frontS + L.holes.rowS[row], 0);
    for (let i = 0; i < inRow; i++) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(L.holes.diaCm / 2, L.holes.diaCm / 2, L.wallT * 2.2, 8), holeM);
      hole.position.set((i - (inRow - 1) / 2) * L.holes.pitchCm, p.y, p.z); hole.name = 'baffleHole'; baffle.add(hole);
    }
  }
  // Вільні половинки: лист, два бортики зверху, легка цегла між ними.
  const t = L.tray, top = t.n + t.t / 2;
  for (const x of t.x) {
    const tray = new THREE.Group(); tray.name = 'baffleTray'; baffle.add(tray);
    put(tray, box(t.w, t.t, t.len, plateM), x, t.s, t.n, 'baffleTrayPlate');
    for (const k of [-1, 1]) put(tray, box(t.w, t.lipH, t.lipT, plateM), x, t.s + k * (t.len - t.lipT) / 2, top + t.lipH / 2, 'baffleTrayLip');
    if (t.brickT > 0) for (let i = 0; i < t.brickCount; i++) put(tray, box(t.brickW - 0.05, t.brickT, t.brickLen, brickM), x + (i - (t.brickCount - 1) / 2) * t.brickW, t.s, t.brickN, 'baffleBrick');
  }
  const strips = new THREE.Group(); strips.name = 'baffleWallStrips';
  for (const k of [-1, 1]) put(strips, box(L.wallStrip.w, L.wallStrip.t, L.wallStrip.len, tubeM), k * L.wallStrip.x, L.wallStrip.s, L.wallStrip.n, 'baffleWallStrip');
  return { baffle, strips, layout: L };
}

// Футерування під рамою (стояки стоять у задніх кутах, тож воно починається перед ними).
export function buildFrameLining(THREE, box, cfg, { brickM, thermalM }) {
  const g = new THREE.Group(), N = frameLiningLayout(cfg); g.name = 'firebrickLining';
  const flat = (p, m, name) => { const b = box(p.w, p.t, p.d, m); b.position.set(p.x, p.y, p.z); b.name = name; g.add(b); };
  const side = (p, m, name) => { for (const k of [-1, 1]) { const b = box(p.t, p.h, p.w, m); b.position.set(k * p.x, p.y, p.z); b.name = name; g.add(b); } };
  const rear = (p, m, name) => { const b = box(p.w, p.h, p.t, m); b.position.set(p.x, p.y, p.z); b.name = name; g.add(b); };
  flat(N.floorBrick, brickM, 'liningFloorBrick'); flat(N.lip, brickM, 'firebrickLip');
  side(N.sideBrick, brickM, 'liningSideBrick'); rear(N.rearBrick, brickM, 'liningRearBrick');
  if (N.floorIns) { flat(N.floorIns, thermalM, 'liningFloorIns'); side(N.sideIns, thermalM, 'liningSideIns'); rear(N.rearIns, thermalM, 'liningRearIns'); }
  return g;
}

// Дверцята з труби. pivot повертається навколо осі петель; body - те, що лишається на корпусі (петлі, скоба, ребро).
export function buildTubeDoor(THREE, box, cfg, steelT, { darkM, steelM, glassM, handleM, gasketM }) {
  const D = tubeDoorLayout(cfg, steelT), d = cfg.dimensions.depthCm, withGlass = hasDoorGlass(cfg);
  const side = cfg.door.hingeSide === 'right' ? -1 : 1; // +1: петлі ліворуч, ручка праворуч
  const pivot = new THREE.Group(); pivot.name = 'doorPivot';
  pivot.position.set(side * D.hinge.u, D.centerY, d / 2 + D.hinge.q);
  const leaf = new THREE.Group(); leaf.name = 'doorLeaf'; leaf.position.set(-side * D.hinge.u, 0, -D.hinge.q); pivot.add(leaf);
  const body = new THREE.Group(); body.name = 'doorBody'; body.position.set(0, D.centerY, d / 2);
  const put = (parent, mesh, u, v, q, name) => { mesh.position.set(side * u, v, q); mesh.name = name; parent.add(mesh); return mesh; };
  const halfW = D.doorW / 2, halfH = D.doorH / 2;
  // Рама: чотири відрізки труби, зварені на вус (тут - горизонтальні на всю ширину, вертикальні між ними).
  for (const k of [-1, 1]) {
    put(leaf, squareTube(THREE, box, D.doorW, D.T, D.wallT, darkM, 'x'), 0, k * (halfH - D.T / 2), D.frame.q, 'doorFrameTube');
    put(leaf, squareTube(THREE, box, D.windowH, D.T, D.wallT, darkM, 'y'), k * (halfW - D.T / 2), 0, D.frame.q, 'doorFrameTube');
  }
  // Шнур між рамою й стінкою печі.
  const seal = new THREE.Group(); seal.name = 'doorSeal'; leaf.add(seal);
  for (const k of [-1, 1]) {
    put(seal, box(D.rope.w + D.rope.dCm * 0.8, D.rope.dCm * 0.8, D.back, gasketM), 0, k * D.rope.h / 2, D.back / 2, 'doorRope');
    put(seal, box(D.rope.dCm * 0.8, D.rope.h, D.back, gasketM), k * D.rope.w / 2, 0, D.back / 2, 'doorRope');
  }
  // Скло (без нього - суцільна сталева панель на тому самому місці), притиски й упори.
  put(leaf, box(D.glass.w, D.glass.h, D.glass.t, withGlass ? glassM : steelM), 0, 0, D.glass.q, withGlass ? 'doorGlass' : 'doorPanel');
  for (const k of [-1, 1]) {
    put(leaf, box(D.clip.shelfW, D.clip.len, D.clip.t, steelM), k * D.clip.u, 0, D.clip.q, 'doorClip');
    put(leaf, box(D.stop.len, D.stop.t, D.stop.w, steelM), k * D.stop.u, D.stop.v, D.stop.q, 'doorGlassStop');
  }
  // Важіль із ручкою: крутиться на шпильці, кінець заходить за скобу на корпусі.
  put(leaf, box(D.lever.w, D.lever.h, D.lever.t, darkM), D.lever.u, D.lever.v, D.lever.q, 'doorLever');
  const stud = put(leaf, new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.4, 6), handleM), D.lever.boltU, 0, D.lever.q + 0.6, 'doorStud');
  stud.rotation.x = Math.PI / 2;
  const pin = put(leaf, new THREE.Mesh(new THREE.CylinderGeometry(D.pin.d / 2, D.pin.d / 2, D.pin.len, 12), darkM), D.pin.u, D.pin.v, D.pin.q, 'doorLeverStop');
  pin.rotation.x = Math.PI / 2;
  const rodOut = put(leaf, new THREE.Mesh(new THREE.CylinderGeometry(D.rod.d / 2, D.rod.d / 2, D.rod.out, 14), handleM), D.rod.u, D.rod.v, D.rod.q0 + D.rod.out / 2, 'doorHandle');
  rodOut.rotation.x = Math.PI / 2;
  put(leaf, new THREE.Mesh(new THREE.CylinderGeometry(D.rod.d / 2, D.rod.d / 2, D.rod.down + D.rod.d / 2, 14), handleM), D.rod.u, D.rod.v - D.rod.down / 2 + D.rod.d / 4, D.rod.q0 + D.rod.out, 'doorHandleGrip');
  // Точені петлі: нижня половина на корпусі, верхня на дверцятах.
  for (const k of [-1, 1]) for (const [parent, dv] of [[body, -1], [leaf, 1]]) {
    put(parent, new THREE.Mesh(new THREE.CylinderGeometry(D.hinge.d / 2, D.hinge.d / 2, D.hinge.len / 2 - 0.05, 16), darkM), D.hinge.u, k * D.hinge.v + dv * D.hinge.len / 4, D.hinge.q, 'doorHinge');
  }
  // Скоба: стояк від стінки назовні й полиця перед важелем.
  put(body, box(D.hook.t, D.hook.w, D.hook.qOut, darkM), D.hook.u + D.hook.t / 2, D.hook.v, D.hook.qOut / 2, 'doorCatch');
  put(body, box(D.hook.lip, D.hook.w, D.hook.t, darkM), D.hook.u + D.hook.t - D.hook.lip / 2, D.hook.v, D.hook.qOut - D.hook.t / 2, 'doorCatchLip');
  // Ребро на ребрі над дверцятами: тримає передню стінку рівною між дверцятами й щілиною air-wash.
  put(body, box(D.rib.len, D.rib.t, D.rib.w, darkM), 0, D.rib.v, D.rib.w / 2, 'doorRib');
  return { pivot, body, layout: D };
}
