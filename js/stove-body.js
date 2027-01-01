// 3D корпусу: панелі, футерування, теплові екрани, димохід із коміром, каталізатор, ніжки. Розміри - з js/config.js, ті самі, що в BOM.
// S - js/stove-builder.js; кожна функція повертає свої вузли за назвами.
import { shellLipCm, doorOpening, STRIP_DOOR, collarRCm, flueCollarLayout, frameLiningLayout, plateLiningLayout, baffleAngleSizeCm, rearShieldLayout, sideShieldHCm, SHIELD_Y0_CM, SHIELD_HATCH_R_CM, HEAT_SHIELD_OFFSET_CM, catalystLayout, legFootprints, LEG_SIZE_CM } from './config.js';

// Корпус: дно, боки, задня й передня стінки, верх.
export function buildShell(S) {
  const { group, box, put, M: { steel }, G: { w, d, h, legH, steelT, outlet, rl } } = S, lip = shellLipCm(steelT), backZ = -d / 2 + steelT / 2;
  const shell = group('shell'); shell.position.y = legH;
  put(shell, box(w + 2 * lip, steelT, d + 2 * lip, steel), 0, steelT / 2, 0);
  for (const s of [-1, 1]) put(shell, box(steelT, h, d + 2 * lip, steel), s * (w / 2 - steelT / 2), h / 2, 0);
  if (outlet === 'rear') {
    // Чотири панелі навколо круглого отвору, а не виріз у суцільній: так грані не мерехтять. Так само й на верху.
    const y = rl.yCm, R = rl.collarR, under = Math.max(1, y - R), over = Math.max(1, h - y - R), aside = Math.max(1, w / 2 - R);
    put(shell, box(w, under, steelT, steel), 0, under / 2, backZ);
    put(shell, box(w, over, steelT, steel), 0, h - over / 2, backZ);
    for (const s of [-1, 1]) put(shell, box(aside, R * 2, steelT, steel), s * (R + aside / 2), y, backZ);
    addFlange(S, shell, R, y, backZ);
  } else put(shell, box(w, h, steelT, steel), 0, h / 2, backZ);
  const frontPanel = addFront(S, shell);
  addLid(S, shell);
  return { shell, frontPanel };
}

// Круглий фланець і чотири кутові латки ховають квадратний отвір під круглу трубу: у задній стінці або в кришці.
function addFlange({ box, rod, put, M: { darkM }, G: { steelT, outlet } }, shell, R, y, z) {
  const rear = outlet === 'rear', side = R * 0.34, off = R - side * 0.5;
  put(shell, rod(R * 1.02, steelT * 1.6, 28, darkM, rear ? 'z' : 'y'), 0, y, z, rear ? 'rearFlange' : 'topFlange');
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    if (rear) put(shell, box(side, side, steelT, darkM), a * off, y + b * off, z);
    else put(shell, box(side, steelT, side, darkM), a * off, y, z + b * off);
  }
}

// Передня стінка з отвором під дверцята (doorOpening - та сама формула, що й у BOM: дверцята перекривають його з кожного боку) і шнур
// навколо нього. Бічні смуги - лише до верху отвору, панель над дверцятами - на всю ширину печі: щілина air-wash ширша за отвір.
function addFront({ group, box, put, cfg, M: { steel, gasketM }, G: { w, d, h, steelT, tubeDoor } }, shell) {
  const { openingW, openingH, openingBottom, openingTop, sideW } = doorOpening(cfg, steelT);
  const frontPanel = put(shell, group('frontPanel'), 0, 0, d / 2 - steelT / 2), panel = (pw, ph, x, y) => put(frontPanel, box(pw, ph, steelT, steel), x, y, 0);
  for (const s of [-1, 1]) panel(sideW, openingTop, s * (w / 2 - sideW / 2), openingTop / 2);
  panel(openingW, openingBottom, 0, openingBottom / 2);
  panel(w, h - openingTop, 0, openingTop + (h - openingTop) / 2);
  if (tubeDoor) return frontPanel; // у дверцят із труби шнур стоїть на самих дверцятах
  const seal = put(shell, group('doorSeal'), 0, 0, 0), ropeT = STRIP_DOOR.gapCm, ropeW = 1.2; // шнур стиснутий у щілині між стінкою й рамою
  const rope = (pw, ph, x, y) => put(seal, box(pw, ph, ropeT, gasketM), x, y, d / 2 + ropeT / 2);
  for (const s of [-1, 1]) rope(ropeW, openingH + ropeW * 2, s * (openingW / 2 + ropeW / 2), openingBottom + openingH / 2);
  rope(openingW, ropeW, 0, openingBottom - ropeW / 2);
  rope(openingW, ropeW, 0, openingTop + ropeW / 2);
  return frontPanel;
}

// Верх із виступом під зовнішній шов. Задній вихід лишає кришку суцільною (варильна поверхня), інакше - чотири планки навколо коміра.
function addLid(S, shell) {
  const { box, put, cfg, M: { steel }, G: { w, d, steelT, outlet, chimZ, topY } } = S, lip = shellLipCm(steelT);
  const lidW = w + 2 * lip, half = d / 2 + lip, strip = (pw, pd, x, z) => put(shell, box(pw, steelT, pd, steel), x, topY, z);
  if (outlet === 'rear') { strip(lidW, 2 * half, 0, 0); return; }
  const R = collarRCm(cfg.chimney.diameterCm), behind = Math.max(0.5, chimZ + half - R);
  strip(lidW, half - chimZ - R, 0, (half + chimZ + R) / 2);
  strip(lidW, behind, 0, -half + behind / 2);
  for (const s of [-1, 1]) strip(Math.max(1, lidW / 2 - R), Math.max(1, R * 2), s * (R + (lidW / 2 - R) / 2), chimZ);
  addFlange(S, shell, R, topY, chimZ);
}

// Футерування: шамот, за ним ізоляція. У старій конструкції ще й вогнетривка плита на пластині бафля; у новій легка цегла лежить на
// самих половинках бафля (stove-frame.js), а шамот починається перед стояками, що стоять у задніх кутах.
export function buildLining({ group, box, put, cfg, M: { brickM, thermalM }, G: { steelT, innerW, refractoryT, frame, baffleGap, baffleDepth, baffleY, tilt } }) {
  const N = frame ? frameLiningLayout(cfg) : plateLiningLayout(cfg), firebrick = group('firebrickLining');
  const flat = (p, m, name) => put(firebrick, box(p.w, p.t, p.d, m), p.x, p.y, p.z, name);
  const side = (p, m, name) => { for (const k of [-1, 1]) put(firebrick, box(p.t, p.h, p.w, m), k * p.x, p.y, p.z, name); };
  const rear = (p, m, name) => put(firebrick, box(p.w, p.h, p.t, m), p.x, p.y, p.z, name);
  flat(N.floorBrick, brickM, 'liningFloorBrick'); flat(N.lip, brickM, 'firebrickLip');
  side(N.sideBrick, brickM, 'liningSideBrick'); rear(N.rearBrick, brickM, 'liningRearBrick');
  if (N.floorIns) { flat(N.floorIns, thermalM, 'liningFloorIns'); side(N.sideIns, thermalM, 'liningSideIns'); rear(N.rearIns, thermalM, 'liningRearIns'); }
  let refractoryRoof = null;
  if (!frame && refractoryT > 0) {
    refractoryRoof = put(firebrick, box(innerW - 2 * baffleAngleSizeCm(cfg).tCm, refractoryT, baffleDepth, thermalM), 0, baffleY + steelT / 2 + refractoryT / 2, -baffleGap / 2, 'refractoryRoof');
    refractoryRoof.rotation.x = tilt;
  }
  return { firebrick, refractoryRoof };
}

// Теплові екрани (опція): безпека й розподіл тепла, не ККД. Задній обрізано під комір заднього виходу, навпроти люка чистки - виріз.
export function buildShields({ group, box, rod, put, cfg, M: { darkM, holeM }, G: { w, d, steelT } }) {
  if (!cfg.visibility?.shields) return { heatShield: null };
  const heatShield = group('heatShield'), off = HEAT_SHIELD_OFFSET_CM, sideH = sideShieldHCm(cfg), rear = rearShieldLayout(cfg, steelT);
  put(heatShield, box(rear.wCm, rear.hCm, 0.3, darkM), 0, SHIELD_Y0_CM + rear.hCm / 2, -d / 2 - off, 'rearShield');
  if (rear.hatchYCm != null) put(heatShield, rod(SHIELD_HATCH_R_CM, 0.34, 28, holeM, 'z'), 0, SHIELD_Y0_CM + rear.hatchYCm, -d / 2 - off, 'rearShieldCut');
  for (const s of [-1, 1]) put(heatShield, box(0.3, sideH, d - 4, darkM), s * (w / 2 + off), SHIELD_Y0_CM + sideH / 2, 0);
  for (const [x, z] of [[-w / 4, -d / 2], [w / 4, -d / 2], [-w / 2, -d / 4], [-w / 2, d / 4], [w / 2, -d / 4], [w / 2, d / 4]]) {
    const side = Math.abs(x) > w / 3;
    // Чотири втулки на екран: унизу й угорі, інакше високий лист висів би на одній лінії.
    for (const y of [6, SHIELD_Y0_CM + (side ? sideH : rear.hCm) - 4]) {
      put(heatShield, rod(0.6, off, 10, darkM, side ? 'x' : 'z'), x + (side ? Math.sign(x) * off / 2 : 0), y, z + (side ? 0 : -off / 2), 'shieldPost');
    }
  }
  return { heatShield };
}

// Димохід і комір. Труба - з кількох ділянок, але js/ui/scene.js керує нею як одним вузлом (видимість, розбирання).
export function buildChimney({ group, rod, put, cfg, M: { steel, darkM }, G: { d, h, steelT, outlet, route, rl, chimR, chimZ, wallRiseCm, topY, topAbs, flueRiserZ, flueRiserY0 } }) {
  const chimney = group('chimney'), collar = group('flueCollar'), sleeve = flueCollarLayout(cfg.chimney.diameterCm);
  const pipe = (len, y, z, axis) => { put(chimney, rod(chimR, Math.max(1, len), 32, steel, axis), 0, y, z).castShadow = true; };
  if (outlet === 'rear') {
    pipe(rl.connectorCm, rl.yCm, -d / 2 - rl.connectorCm / 2, 'z'); // від задньої стінки до трійника
    put(chimney, rod(chimR * 1.04, rl.teeH, 28, steel), 0, rl.yCm, rl.teeZ, 'flueTee');
    put(chimney, rod(chimR * 1.1, 1.6, 24, darkM), 0, rl.yCm - rl.teeH / 2 - 0.8, rl.teeZ, 'cleanoutCap'); // звідси вимітають горизонталь
    pipe(topAbs - flueRiserY0, flueRiserY0 + (topAbs - flueRiserY0) / 2, flueRiserZ);
    put(collar, rod(sleeve.odCm / 2, sleeve.hCm, 28, darkM, 'z'), 0, rl.yCm, -d / 2 + steelT - sleeve.hCm / 2);
    return { chimney, collar };
  }
  if (route === 'wall') {
    // Підйом над кришкою, коліно, горизонталь назад над піччю, коліно вгору: ці 2 повороти й зайву трубу в кімнаті рахує фізика.
    const rise = Math.max(10, topAbs - flueRiserY0);
    pipe(wallRiseCm, topY + wallRiseCm / 2, chimZ);
    pipe(Math.abs(chimZ - flueRiserZ), flueRiserY0, (chimZ + flueRiserZ) / 2, 'z');
    pipe(rise, flueRiserY0 + rise / 2, flueRiserZ);
  } else pipe(cfg.chimney.heightCm, topY + cfg.chimney.heightCm / 2, chimZ);
  put(collar, rod(sleeve.odCm / 2, sleeve.hCm, 28, darkM), 0, h - steelT + sleeve.hCm / 2, chimZ);
  return { chimney, collar };
}

// Каталітичний стільник (опція) у потоці газів перед димоходом: лежить під кришкою, а в заднього виходу стоїть впритул до коміра.
export function buildCatalyst({ THREE, group, rod, put, cfg, M: { darkM, ductM }, G: { steelT } }) {
  const cat = catalystLayout(cfg, steelT);
  if (!cat) return { catalyst: null };
  const catalyst = group('catalyst'), { rCm: R, tCm: t, yCm: y, zCm: z, upright } = cat;
  put(catalyst, rod(R, t, 24, darkM, upright ? 'z' : 'y'), 0, y, z, 'catalystDisc');
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.4, R * 0.8 - i * R * 0.24), 0.22, 6, 20), ductM);
    if (!upright) ring.rotation.x = Math.PI / 2;
    put(catalyst, ring, 0, upright ? y : y + t / 2 + 0.1, upright ? z + t / 2 + 0.3 : z);
  }
  return { catalyst };
}

// Ніжки на повну висоту просвіту, приварені до днища: нижній повітряний канал проходить між ними, а не під ними.
export function buildLegs({ box, cfg, M: { darkM }, G: { legH } }) {
  if (!(legH > 0)) return [];
  const one = box(LEG_SIZE_CM, legH, LEG_SIZE_CM, darkM);
  return legFootprints(cfg).map((f) => {
    const leg = one.clone();
    leg.position.set((f.x0 + f.x1) / 2, legH / 2, (f.z0 + f.z1) / 2); leg.name = 'leg';
    return leg;
  });
}
