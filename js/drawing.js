// Види креслення (спереду, розріз збоку посередині, зверху) з розмірами в мм. Чиста функція: повертає SVG-фрагмент і його межі.
// Розміри лише з розкладок config.js (g - bomGeometry з bom.js): тут їх тільки малюють. Аркуш, шви, посадки й штамп - у bom.js.
// Мітки для тестів: data-dim - напис із числом, data-line - його розмірна лінія, data-part="body" - корпус, від якого відлік виду.
import {
  isFrameBaffle, isTubeDoor, hasDoorGlass, baffleFrameLayout, bottomIntakeGeometry, plateBaffleLayout, secondaryRiserLayout, cleanoutPortLayout,
  primaryOvalLayout, airWashLayout, doorCenterY, doorGlassSize, stripDoorLayout, tubeDoorLayout, legFootprints, shellLipCm, intakeSlideLayout,
  tertiaryLayout, catalystLayout, wallFlueLayout, secondaryHolePattern, rearShieldLayout, sideShieldHCm, STRIP_DOOR, SHIELD_Y0_CM, SHIELD_HATCH_R_CM, HEAT_SHIELD_OFFSET_CM,
} from './config.js';
import { ISO13920_B, tolFor } from './production.js';
import { DRAW_TXT } from './i18n.js';

const LANE = 26, FONT = 11, INK = '#172033', BLUE = '#1d4ed8', GREEN = '#15803d', BROWN = '#9a4d16';
const r1 = (v) => Math.round(v * 10) / 10;
const mm = (cm) => Math.round(cm * 10 + 1e-6); // рівно пів міліметра завжди вгору
const scaleOf = (cfg) => {
  const { widthCm: w, depthCm: d, heightCm: h, legHeightCm: l } = cfg.dimensions;
  return Math.min(8, r1(Math.min(520 / (h + l), 360 / Math.max(w, d)))); // px на см
};
const lanes = (at, step) => () => (at += step) - step; // наступна вільна доріжка для розмірної лінії
const textW = (s) => String(s).length * FONT * 0.56;

export function buildDrawingViews(cfg, lang, g, { x0, y0 }) {
  const tx = DRAW_TXT[lang] || DRAW_TXT.uk, S = scaleOf(cfg), px = (v) => r1(v * S);
  const { w: W, d: D, h: H, legH: L, steelCm: s, isRear } = g, lip = shellLipCm(s), out = [], halos = [], labels = [];
  const tol = (cm) => ` ±${tolFor(ISO13920_B, cm * 10)}`;
  const rect = (x, y, w, h, a) => { if (w > 0 && h > 0) out.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" ${a}/>`); }; // отвір може з'їсти всю смужку стінки
  const line = (x1, y1, x2, y2, a = `stroke="${INK}" stroke-width="1"`) => out.push(`<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" ${a}/>`);
  const poly = (pts, a) => out.push(`<polygon points="${pts.map((p) => p.map(r1).join(',')).join(' ')}" ${a}/>`);
  const circ = (x, y, r, a) => out.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" ${a}/>`);
  // Напис іде двічі: спершу білий обідок поверх усіх ліній, тоді сам текст. Обідок одним атрибутом (paint-order) розуміють не всі
  // програми: MuPDF зафарбовував ним літери, і розміри зникали.
  const text = (x, y, t, { fill = INK, anchor = 'middle', rot = false, size = FONT, key = '' } = {}) => {
    const at = `<text x="${r1(x)}" y="${r1(y)}"${rot ? ` transform="rotate(-90 ${r1(x)} ${r1(y)})"` : ''} text-anchor="${anchor}" font-size="${size}"`;
    halos.push(`${at}>${t}</text>`); labels.push(`${at} fill="${fill}"${key ? ` data-dim="${key}"` : ''}>${t}</text>`);
  };
  const EXT = 'stroke="#94a3b8" stroke-width="0.7"', AXIS = 'stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="10 3 2 3"';
  // Стрілка - звичайний трикутник із вістрям у (x, y), напрям (ux, uy): позначок <marker> MuPDF не малює.
  const head = (x, y, ux, uy, fill = '#333') => out.push(`<path d="M${r1(x)},${r1(y)} L${r1(x - 9 * ux - 3 * uy)},${r1(y - 9 * uy + 3 * ux)} L${r1(x - 9 * ux + 3 * uy)},${r1(y - 9 * uy - 3 * ux)} Z" fill="${fill}"/>`);
  const LINE = 'stroke="#333" stroke-width="0.9"', TIGHT = 24, OUT = 15, dimLine = (key, xa, ya, xb, yb) => {
    const len = Math.hypot(xb - xa, yb - ya) || 1, ux = (xb - xa) / len, uy = (yb - ya) / len, out1 = len < TIGHT ? OUT : 0, k = out1 ? -1 : 1;
    line(xa, ya, xb, yb, `${LINE} data-line="${key}"`);
    if (out1) { line(xa - ux * OUT, ya - uy * OUT, xa, ya, LINE); line(xb + ux * OUT, yb + uy * OUT, xb, yb, LINE); } // короткий розмір: стрілки ззовні
    head(xa, ya, -k * ux, -k * uy); head(xb, yb, k * ux, k * uy);
    return out1;
  };
  // Розмір по горизонталі: виносні лінії від точок (ya, yb) до рівня y. Короткий розмір - напис збоку (side).
  const hd = (key, xa, xb, y, ya, yb, label, side = 'right') => {
    const dir = (from) => (y > from ? 4 : -4);
    if (ya != null) line(xa, ya, xa, y + dir(ya), EXT);
    if (yb != null) line(xb, yb, xb, y + dir(yb), EXT);
    const gap = 7 + dimLine(key, xa, y, xb, y), fit = (t) => Math.abs(xb - xa) >= textW(t) + 20, num = (label.match(/\d+( ±\d+)?$/) || [label])[0];
    if (!fit(label) && fit(num)) label = num; // слово є в підписі поруч
    if (fit(label)) text((xa + xb) / 2, y - 4, label, { key });
    else text(side === 'right' ? Math.max(xa, xb) + gap : Math.min(xa, xb) - gap, y + 4, label, { key, anchor: side === 'right' ? 'start' : 'end' });
  };
  // Розмір по вертикалі: напис уздовж лінії; короткий - над верхньою стрілкою.
  const vd = (key, ya, yb, x, xa, xb, label) => {
    const dir = (from) => (x > from ? 4 : -4);
    if (xa != null) line(xa, ya, x + dir(xa), ya, EXT);
    if (xb != null) line(xb, yb, x + dir(xb), yb, EXT);
    const gap = 8 + dimLine(key, x, ya, x, yb), fits = Math.abs(yb - ya) >= textW(label) + 20, top = Math.min(ya, yb);
    text(fits ? x - 4 : x + 4, fits ? (ya + yb) / 2 : top - gap, label, { key, rot: true, anchor: fits ? 'middle' : 'start' });
  };
  const STEEL = `fill="#c3cad6" stroke="${INK}" stroke-width="0.8"`, AIR = `fill="#e7f8ee" stroke="${GREEN}" stroke-width="1"`, HID = `fill="none" stroke="${GREEN}" stroke-width="1" stroke-dasharray="5 3"`;
  const SHIELD = `fill="#e2e8f0" stroke="${INK}" stroke-width="0.6"`, LEG = `fill="#e5e8ee" stroke="${INK}"`, BODY = `data-part="body" stroke="${INK}"`;

  const FL = isFrameBaffle(cfg) ? baffleFrameLayout(cfg) : null, tube = isTubeDoor(cfg), glass = hasDoorGlass(cfg);
  const bi = bottomIntakeGeometry(cfg), wash = airWashLayout(cfg, s), oval = primaryOvalLayout(cfg, s), pane = doorGlassSize(cfg, s);
  const door = tube ? tubeDoorLayout(cfg, s) : stripDoorLayout(cfg, s), bar = tube ? door.T : +cfg.door.frameThicknessCm, doorMid = doorCenterY(cfg, s), doorLow = doorMid - g.doorH / 2;
  // Комір починається від нижнього боку верху (внутрішнього боку задньої панелі), тож над ним видно на товщину листа менше.
  const COLLAR = g.sleeve.hCm, collarOut = COLLAR - s, stubCm = isRear ? 0 : COLLAR + 7;
  const shields = Boolean(cfg.visibility?.shields), off = HEAT_SHIELD_OFFSET_CM, ex = Math.max(lip, shields ? off + 0.3 : 0); // ex - що виступає за стінку збоку
  const topY = y0 + Math.max(2 * LANE + 22, px(stubCm) + 40, Math.min(200, 400 - px(H))), floorY = topY + px(H + L), Y = (cm) => floorY - px(L + cm); // cm - від низу корпусу; у низьких широких печей угорі лишено місце на вертикальні написи

  // ---- ВИД СПЕРЕДУ ----
  const fx = x0 + 4 * LANE + 14 + px(ex - lip), fr = fx + px(W), cx = fx + px(W / 2), front = (x, y, w, h, a) => rect(cx + px(x - w / 2), Y(y + h / 2), px(w), px(h), a); // x, y - центр деталі
  out.push('<g id="view-front">');
  text(cx, y0 - 8, tx.front, { size: 13 });
  if (L > 0) for (const f of legFootprints(cfg)) if (f.z0 > 0) front((f.x0 + f.x1) / 2, -L / 2, f.x1 - f.x0, L, `${LEG} stroke-width="1"`);
  if (shields) for (const k of [-1, 1]) front(k * (W / 2 + off), SHIELD_Y0_CM + sideShieldHCm(cfg) / 2, 0.3, sideShieldHCm(cfg), SHIELD);
  rect(fx, Y(H), px(W), px(H), `fill="#f8f9fb" stroke-width="1.5" ${BODY}`);
  if (isRear) circ(cx, Y(g.rl.yCm), px(g.chimR), `fill="none" stroke="${BLUE}" stroke-width="1" stroke-dasharray="4 2"`);
  else front(0, H - s + COLLAR / 2, g.sleeve.odCm, COLLAR, `fill="#eef3fa" stroke="${INK}" stroke-width="1"`);
  for (const y of [0, H - s]) front(0, y + s / 2, W + 2 * lip, s, STEEL); // край верху стоїть перед коміром
  line(cx, Y(H) - 10, cx, floorY + 8, AXIS);
  front(0, doorMid, g.doorW, g.doorH, `fill="#eef3fa" stroke="${BLUE}" stroke-width="1.4"`);
  front(0, (g.openingBottom + g.openingTop) / 2, g.openingW, g.openingH, `fill="none" stroke="${INK}" stroke-width="0.8" stroke-dasharray="4 3"`);
  // Скло (або лист дверцят без скла): у дверцят із труби стоїть за рамою, видно лише вікно; у дверцят із планок лежить зовні на рамі.
  const paneBox = (seen) => front(0, doorMid, pane.wCm, pane.hCm, seen), windowBox = (seen) => front(0, doorMid, g.doorW - 2 * bar, g.doorH - 2 * bar, seen);
  const FACE = `fill="${glass ? '#dbeafe' : '#e2e6ee'}" fill-opacity="0.6" stroke="${BLUE}" stroke-width="0.8"`, EDGE = `fill="none" stroke="${BLUE}" stroke-width="0.8"`, BEHIND = `${EDGE} stroke-dasharray="4 3"`;
  if (tube) { windowBox(FACE); paneBox(BEHIND); } else { paneBox(FACE); windowBox(glass ? EDGE : BEHIND); }
  const doorLines = [tx.door(mm(g.doorW), mm(g.doorH), mm(bar)), tx.opening(mm(g.openingW), mm(g.openingH)), glass ? tx.glass(mm(pane.wCm), mm(pane.hCm)) : tx.panel];
  const doorKeys = ['doorSize', 'openingSize', glass ? 'glassSize' : ''], inDoor = px(g.openingW) >= Math.max(...doorLines.map((t) => textW(t))) + 8 && px(g.openingH) >= 52;
  if (inDoor) doorLines.forEach((t, i) => text(cx, Y(doorMid) + (i - 1) * 15 + 4, t, { fill: BLUE, key: doorKeys[i] }));
  const rib = tube ? { ...door.rib, y: doorMid + door.rib.v } : null; // ребро над дверцятами з труби
  if (rib) front(0, rib.y, rib.len, rib.t, STEEL);
  if (wash) front(0, wash.slotBottomY + wash.slotHCm / 2, wash.slotWCm, wash.slotHCm, `fill="#fff" stroke="${GREEN}" stroke-width="1"`);
  for (const k of [-1, 1]) {
    if (oval.round) front(k * oval.xCm, oval.yCm, oval.ovalWCm, oval.ovalHCm, `rx="${px(oval.ovalHCm / 2)}" fill="#fff" stroke="${GREEN}" stroke-width="1"`);
    else out.push(`<ellipse cx="${r1(cx + px(k * oval.xCm))}" cy="${r1(Y(oval.yCm))}" rx="${px(oval.ovalWCm / 2)}" ry="${px(oval.ovalHCm / 2)}" fill="#fff" stroke="${GREEN}" stroke-width="1"/>`);
    front(k * oval.guideXCm, oval.guideYCm, oval.guideWCm, oval.guideHCm, STEEL);
  }
  front(0, oval.stopYCm, oval.stopWCm, oval.stopHCm, STEEL);
  front(0, oval.yCm, oval.gateWCm, oval.gateHCm, HID); // заслінка до дров закрита: лежить на упорі
  if (bi.buildable) {
    const P = intakeSlideLayout(bi);
    front(P.plateX, -bi.ductH / 2, P.plateW, P.plateH, `fill="#fff" stroke="${GREEN}" stroke-width="0.8"`);
    front(0, -bi.ductH / 2, bi.ductW, bi.ductH, AIR);
    front(0, -bi.ductH / 2, bi.slotW, bi.slotH, `fill="#fff" stroke="${GREEN}" stroke-width="1" stroke-dasharray="3 2"`);
  }
  // Ліворуч: висоти від низу корпусу; праворуч: дверцята й габарити.
  const lx = lanes(fx - px(ex) - 18, -LANE), rx = lanes(fr + px(ex) + 18, LANE);
  if (L > 0) vd('legs', floorY, Y(0), lx(), fx, fx, tx.legs(mm(L)) + tol(L));
  vd('primaryY', Y(0), Y(oval.yCm), lx(), fx, cx - px(oval.xCm + oval.ovalWCm / 2), tx.primaryY(mm(oval.yCm)));
  vd('openingY', Y(0), Y(g.openingBottom), lx(), fx, cx - px(g.openingW / 2), tx.openingY(mm(g.openingBottom)));
  if (wash) vd('slotY', Y(0), Y(wash.slotBottomY), lx(), fx, cx - px(wash.slotWCm / 2), tx.slotY(mm(wash.slotBottomY)));
  vd('doorLow', Y(0), Y(doorLow), rx(), fr, cx + px(g.doorW / 2), tx.doorLow(mm(doorLow)));
  vd('doorH', Y(doorLow), Y(doorLow + g.doorH), rx(), cx + px(g.doorW / 2), cx + px(g.doorW / 2), tx.doorDim(mm(g.doorH)));
  vd('H', Y(0), Y(H), rx(), fr, fr, `${tx.bodyH} ${mm(H)}${tol(H)}`);
  if (L > 0) vd('total', floorY, Y(H), rx(), fr, fr, `${tx.totalH} ${mm(H + L)}${tol(H + L)}`);
  const frontRight = rx();
  hd('doorW', cx - px(g.doorW / 2), cx + px(g.doorW / 2), topY - (isRear ? LANE : px(COLLAR) + 14), Y(doorMid + g.doorH / 2), Y(doorMid + g.doorH / 2), tx.doorDim(mm(g.doorW)));
  hd('W', fx, fr, floorY + 24, Y(0), Y(0), `W ${mm(W)}${tol(W)}`);
  // Підписи отворів - рядками під видом: на малих печах усередині їм замало місця.
  let ny = floorY + 44, notesRight = 0; const note = (t, key, fill = GREEN) => { text(fx, ny, t, { anchor: 'start', key, fill }); ny += 15; notesRight = Math.max(notesRight, fx + textW(t)); };
  if (!inDoor) doorLines.forEach((t, i) => note(t, doorKeys[i], BLUE));
  if (wash) note(tx.slot(mm(wash.slotWCm), mm(wash.slotHCm)), 'slot');
  note(tx.primary(mm(oval.ovalWCm), mm(oval.ovalHCm), mm(2 * oval.xCm)), 'primary');
  note(tx.gate(mm(oval.stopYCm + oval.stopHCm / 2), mm(oval.guideYCm - oval.guideHCm / 2)), 'gate');
  if (bi.buildable) note(tx.intakeSlot(mm(bi.ductW), mm(bi.ductH), mm(bi.slotW), mm(bi.slotH)), 'intakeSlot');
  note(cfg.door.hingeSide === 'right' ? tx.hingesRight : tx.hingesLeft, '', BLUE);
  if (shields) note(tx.shields, '', INK);
  const frontBottom = ny;

  // ---- РОЗРІЗ ЗБОКУ ---- (ліворуч зад, праворуч перед)
  const conn = isRear ? g.rl.connectorCm : 0, dia = cfg.chimney.diameterCm, clean = cleanoutPortLayout(cfg, s), exRear = Math.max(ex, clean ? -D / 2 - clean.capZ[0] : 0);
  const sx = Math.max(frontRight + 24 + (isRear ? px(conn + dia) : 3 * LANE + 10 + px(exRear)), notesRight + 30), sr = sx + px(D), Z = (z) => sx + px(z + D / 2);
  out.push('</g><g id="view-side">');
  text((sx + sr) / 2, y0 - 8, tx.side, { size: 13 });
  const box = (z0, z1, a, b, st) => rect(Z(z0), Y(b), px(z1 - z0), px(b - a), st), BRICK = `fill="#f3dfc9" stroke="${BROWN}" stroke-width="0.7"`, INS = 'fill="#fdf6d8" stroke="#a08a3c" stroke-width="0.7"';
  if (L > 0) for (const f of legFootprints(cfg)) if (f.x0 > 0) box(f.z0, f.z1, -L, 0, `${LEG} stroke-width="1"`);
  box(-D / 2, D / 2, 0, H, `fill="#fff" stroke-width="0.6" ${BODY}`);
  const ln = g.lining, rf = (p, st) => p && box(p.z - p.d / 2, p.z + p.d / 2, p.y - p.t / 2, p.y + p.t / 2, st), rr = (p, st) => p && box(p.z - p.t / 2, p.z + p.t / 2, p.y - p.h / 2, p.y + p.h / 2, st);
  rf(ln.floorIns, INS); rr(ln.rearIns, INS); rf(ln.floorBrick, BRICK); rr(ln.rearBrick, BRICK); rf(ln.lip, BRICK);
  // Стінки, розрізані отворами: труба - у верху або в задній панелі, люк чистки - ззаду, дверцята й щілина air-wash - спереду.
  const holeR = g.sleeve.holeCm / 2, wall = (z0, holes) => { let y = s; for (const [a, b] of [...holes, [H - s, H]]) { box(z0, z0 + s, y, a, STEEL); y = b; } }; // holes - [низ, верх], знизу вгору
  box(-D / 2 - lip, D / 2 + lip, 0, s, STEEL);
  if (isRear) box(-D / 2 - lip, D / 2 + lip, H - s, H, STEEL); else { box(-D / 2 - lip, g.chimZ - holeR, H - s, H, STEEL); box(g.chimZ + holeR, D / 2 + lip, H - s, H, STEEL); }
  wall(-D / 2, isRear ? [[g.rl.yCm - holeR, g.rl.yCm + holeR]] : clean ? [[clean.yCm - clean.rCm, clean.yCm + clean.rCm]] : []);
  wall(D / 2 - s, [[g.openingBottom, g.openingTop], ...(wash ? [[wash.slotBottomY, wash.slotBottomY + wash.slotHCm]] : [])]);
  if (wash) {
    const zi = D / 2 - s;
    box(zi - wash.hoodOutCm, zi, wash.hoodInnerTopY, wash.hoodTopY, STEEL); box(zi - wash.hoodOutCm, zi - wash.hoodInnerDCm, wash.hoodBottomY, wash.hoodTopY, STEEL);
    circ(Z(zi - wash.rodBackCm), Y(wash.rodYCm), px(wash.rodDCm / 2), STEEL);
  }
  // Заслінка до дров (закрита), її упор і ребро над дверцятами - зовні на передній стінці.
  if (rib) box(D / 2, D / 2 + rib.w, rib.y - rib.t / 2, rib.y + rib.t / 2, STEEL);
  box(D / 2 + 0.02, D / 2 + 0.02 + oval.gateTCm, oval.yCm - oval.gateHCm / 2, oval.yCm + oval.gateHCm / 2, STEEL);
  box(D / 2, D / 2 + oval.stopTCm, oval.stopYCm - oval.stopHCm / 2, oval.stopYCm + oval.stopHCm / 2, STEEL);
  // Дверцята: рама згори й знизу, скло. Без скла: у планок лист печі зовні на рамі, у дверцят із труби - на місці скла.
  const q0 = D / 2 + (tube ? door.back : door.gapCm), q1 = D / 2 + (tube ? door.front : door.frontQ);
  for (const y of [doorLow, doorLow + g.doorH - bar]) box(q0, q1, y, y + bar, `fill="#dbe4f5" stroke="${BLUE}" stroke-width="0.8"`);
  const gt = tube ? door.glass.t : glass ? STRIP_DOOR.glassTCm : s, gq = D / 2 + (tube ? door.glass.q : glass ? door.glassQ : door.frontQ + s / 2);
  box(gq - gt / 2, gq + gt / 2, doorMid - pane.hCm / 2, doorMid + pane.hCm / 2, `fill="${glass ? '#93c5fd' : '#c3cad6'}" stroke="${BLUE}" stroke-width="0.8"`);
  let rearY, frontY, frontEndZ, holeZ, holeY;
  if (FL) {
    const Q = (a0, a1, n0, n1) => [[a0, n0], [a1, n0], [a1, n1], [a0, n1]].map(([u, n]) => { const p = FL.at(u, n); return [Z(p.z), Y(p.y)]; });
    const slab = (at, len, n, t, st) => poly(Q(at - len / 2, at + len / 2, n - t / 2, n + t / 2), st), T = FL.tray;
    slab(FL.wallStrip.s, FL.wallStrip.len, FL.wallStrip.n, FL.wallStrip.t, STEEL); // смуга на стінці під рамою
    box(FL.riserZ - FL.T / 2, FL.riserZ + FL.T / 2, s, FL.y0, HID); // стояк у кутку, за ізоляцією
    // Бокова труба: ззаду зрізана по стояку, а не по нахилу.
    const zb = FL.riserZ - FL.T / 2, yb = FL.y0 + (zb - FL.zRear) * FL.tg, [, f0, f1] = Q(0, FL.sIn, 0, FL.T);
    poly([[Z(zb), Y(yb)], f0, f1, [Z(zb), Y(yb + FL.T / FL.cs)]], AIR);
    if (T.brickT > 0) slab(T.s, T.brickLen, T.brickN, T.brickT, BRICK);
    slab(T.s, T.len, T.n, T.t, STEEL);
    poly(Q(FL.sIn, FL.SF, 0, FL.T), `fill="#fff" stroke="${GREEN}" stroke-width="1.6"`);
    line(Z(FL.holes.z), Y(FL.holes.y), Z(FL.holes.z), Y(FL.holes.y - 6), `stroke="${GREEN}" stroke-width="1.4"`); head(Z(FL.holes.z), Y(FL.holes.y - 6), 0, 1, GREEN);
    rearY = FL.y0; frontY = FL.yFrontLow; frontEndZ = FL.zRear + FL.edge; holeZ = FL.holes.z; holeY = FL.holes.y - 6;
  } else {
    const B = plateBaffleLayout(cfg, s), c = Math.cos(B.a), n = Math.sin(B.a), R = secondaryRiserLayout(cfg), hl = B.lenCm / 2;
    const P = (u, v) => [Z(B.zCm + u * c + v * n), Y(B.yCm - u * n + v * c)], slab = (v0, v1, st, u = hl) => poly([P(-u, v0), P(u, v0), P(u, v1), P(-u, v1)], st);
    slab(-s / 2 - g.angleTCm, -s / 2 - g.angleTCm + g.angleLegCm, STEEL, g.angleLen / 2); // кутник під пластиною, на дальній стінці
    if (B.refrT > 0) slab(s / 2, s / 2 + B.refrT, INS);
    slab(-s / 2, s / 2, STEEL);
    box(R.z - R.chD / 2, R.z + R.chD / 2, R.y0, R.y0 + R.lenCm, HID);
    box(R.arm.z0, R.arm.z1, R.arm.yCm - R.arm.hCm / 2, R.arm.yCm + R.arm.hCm / 2, HID);
    circ(Z(R.tubeZ), Y(R.secTubeY), px(R.odCm / 2), `fill="#fff" stroke="${GREEN}" stroke-width="1.6"`);
    const G = g.gas;
    box(D / 2 - s - G.shelfDCm, D / 2 - s, G.shelfY - s / 2, G.shelfY + s / 2, STEEL); box(G.wallZ - s / 2, G.wallZ + s / 2, G.shelfY - G.wallHCm, G.shelfY, STEEL);
    if (g.bell) for (const e of [-1, 1]) box(g.chimZ + e * (g.bell.rCm - 0.15) - 0.15, g.chimZ + e * (g.bell.rCm - 0.15) + 0.15, g.bell.bottomCm, H - s, STEEL);
    rearY = B.rearLowCm; frontY = B.frontLowCm; frontEndZ = B.frontEndZ; holeZ = R.tubeZ; holeY = R.secTubeY - R.odCm / 2;
  }
  const ductZ0 = -D / 2 + (FL ? bi.rearEdgeCm : 0);
  if (bi.buildable) { box(ductZ0 + bi.ductD, ductZ0 + bi.ductD + bi.ductLenCm, -bi.ductH, 0, AIR); box(ductZ0, ductZ0 + bi.ductD, -bi.ductH, 0, AIR); }
  const tert = tertiaryLayout(cfg, s), cat = catalystLayout(cfg, s), [catZ, catY] = !cat ? [0, 0] : cat.upright ? [cat.tCm / 2, cat.rCm] : [cat.rCm, cat.tCm / 2];
  if (tert) circ(Z(tert.zCm), Y(tert.yCm), px(tert.rCm), `fill="#fff" stroke="${GREEN}" stroke-width="1.4"`);
  if (cat) box(cat.zCm - catZ, cat.zCm + catZ, cat.yCm - catY, cat.yCm + catY, `fill="#e2e8f0" stroke="${INK}" stroke-width="1" stroke-dasharray="2 1.5"`);
  if (clean) { box(...clean.tubeZ, clean.yCm - clean.rCm, clean.yCm + clean.rCm, `fill="#fff" stroke="${INK}" stroke-width="1"`); box(...clean.capZ, clean.yCm - clean.capRCm, clean.yCm + clean.capRCm, STEEL); }
  if (shields) {
    const R = rearShieldLayout(cfg, s), y1 = SHIELD_Y0_CM + R.hCm, zs = [-D / 2 - off - 0.15, -D / 2 - off + 0.15], hatch = SHIELD_Y0_CM + R.hatchYCm;
    if (R.hatchYCm == null) box(...zs, SHIELD_Y0_CM, y1, SHIELD); else { box(...zs, SHIELD_Y0_CM, hatch - SHIELD_HATCH_R_CM, SHIELD); box(...zs, hatch + SHIELD_HATCH_R_CM, y1, SHIELD); }
  }
  if (isRear) {
    const cy = Y(g.rl.yCm), PIPE = `fill="#eef3fa" stroke="${BLUE}" stroke-width="1"`, tz = sx - px(conn);
    rect(tz, cy - px(dia / 2), px(conn), px(dia), PIPE); rect(tz - px(dia / 2), cy - px(g.rl.teeH / 2), px(dia), px(g.rl.teeH), PIPE);
    box(-D / 2 - collarOut, -D / 2 + s, g.rl.yCm - g.sleeve.odCm / 2, g.rl.yCm + g.sleeve.odCm / 2, `fill="none" stroke="${INK}" stroke-width="1"`);
    text(tz, cy + px(g.rl.teeH / 2) + 14, tx.tee, { fill: BLUE });
    hd('connector', tz, sx, cy - px(g.rl.teeH / 2) - 12, cy, cy, tx.connector(mm(conn)), 'left');
    line(tz, cy - px(g.rl.teeH / 2), tz, cy + px(g.rl.teeH / 2), AXIS);
  } else {
    box(g.chimZ - g.sleeve.odCm / 2, g.chimZ + g.sleeve.odCm / 2, H - s, H + collarOut, `fill="#fff" stroke="${INK}" stroke-width="1.2"`);
    box(g.chimZ - dia / 2, g.chimZ + dia / 2, H, H + stubCm, `fill="#eef3fa" fill-opacity="0.7" stroke="${BLUE}" stroke-width="1"`);
    line(Z(g.chimZ), Y(H + stubCm) - 6, Z(g.chimZ), Y(H - s) + 10, AXIS);
    text(Z(g.chimZ), Y(H + stubCm) - 10, tx.pipe(mm(dia)), { fill: BLUE, key: 'flue' });
    vd('collarH', Y(H), Y(H + collarOut), Z(g.chimZ) + Math.max(px(g.sleeve.odCm / 2), textW(tx.pipe(mm(dia))) / 2) + 16, null, Z(g.chimZ + g.sleeve.odCm / 2), String(mm(collarOut)));
  }
  // Розміри розрізу. Усередині топки: від задньої панелі до отворів повітря й прохід для газів перед бафлем.
  let holesAt = Y(holeY) + 18; if (isRear && holesAt > Y(rearY) - 5 && holesAt < Y(rearY) + 15) holesAt = Y(rearY) + 17; // не поруч із виносною лінією низу бафля
  hd('holesZ', Z(-D / 2), Z(holeZ), holesAt, null, Y(holeY), String(mm(holeZ + D / 2)));
  hd('frontGap', Z(frontEndZ), Z(D / 2 - s), Math.min(Y(s) - 12, Math.max(Y(Math.min(rearY, frontY)) + 40, Y(holeY) + 40)), Y(frontY), null, String(mm(D / 2 - s - frontEndZ)), 'left');
  const rightX = lanes(Z(Math.max(D / 2 + lip, q1, gq + gt / 2)) + 18, LANE), leftX = isRear ? rightX : lanes(sx - px(exRear) - 18, -LANE);
  if (!FL) vd('tubeY', Y(0), Y(secondaryRiserLayout(cfg).secTubeY), leftX(), Z(-D / 2), Z(holeZ), tx.tubeY(mm(secondaryRiserLayout(cfg).secTubeY)));
  vd('baffleRear', Y(0), Y(rearY), leftX(), Z(-D / 2), Z(-D / 2 + s), tx.baffleRear(mm(rearY)));
  if (clean) vd('cleanY', Y(0), Y(clean.yCm), leftX(), Z(-D / 2), Z(clean.capZ[0]), tx.cleanY(mm(clean.yCm)));
  vd('baffleFront', Y(0), Y(frontY), rightX(), Z(D / 2), Z(frontEndZ), tx.baffleFront(mm(frontY)));
  if (g.gas) vd('shelfY', Y(0), Y(g.gas.shelfY - s / 2), rightX(), Z(D / 2), Z(D / 2 - s), tx.shelfY(mm(g.gas.shelfY - s / 2)));
  if (g.bell) vd('bellY', Y(0), Y(g.bell.bottomCm), rightX(), Z(D / 2), Z(g.chimZ + g.bell.rCm), tx.bellY(mm(g.bell.bottomCm)));
  if (isRear) vd('outletY', Y(0), Y(g.rl.yCm), rightX(), Z(D / 2), Z(-D / 2), tx.outletY(mm(g.rl.yCm)));
  const sideRight = rightX();
  hd('D', sx, sr, floorY + 24, Y(0), Y(0), `D ${mm(D)}${tol(D)}`);
  let sy = floorY + 44, noteRight = 0; const sNote = (t, key) => { noteRight = Math.max(noteRight, sx + textW(t)); text(sx, sy, t, { anchor: 'start', key }); sy += 15; };
  sNote((FL ? (FL.holes.rows > 1 ? tx.holeRowsZ : tx.holesZ) : tx.tubeZ)(mm(holeZ + D / 2)), 'holesZText');
  const holes = secondaryHolePattern(cfg); sNote(tx.airHoles(holes.count, mm(holes.diaCm), Math.abs(r1(FL ? FL.slopeDeg : cfg.baffle.angleDeg))), 'airHoles');
  sNote(tx.frontGap(mm(D / 2 - s - frontEndZ)), 'frontGapText');
  if (clean) sNote(tx.clean(mm(2 * clean.rCm), mm(2 * clean.capRCm)), 'clean');
  if (tert) sNote(tx.tertiary(mm(tert.yCm), mm(tert.zCm + D / 2)), 'tertiary');
  if (cat) sNote(tx.catalyst(mm(cat.yCm - catY)), 'catalyst');
  if (isRear) sNote(tx.rearHole(mm(dia), mm(g.sleeve.holeCm)), 'rearHole');
  sNote((isRear ? tx.collarRear : tx.collar)(mm(COLLAR), mm(collarOut)), 'collar');
  if (!isRear && cfg.chimney.route === 'wall') { const run = wallFlueLayout(cfg); sNote(tx.wallFlue(mm(run.riseCm), mm(run.runCm)), 'wallFlue'); }

  // ---- ВИД ЗВЕРХУ ---- (зад угорі, перед унизу)
  const ty = Math.max(frontBottom, sy) + 78 + (isRear ? px(conn + dia) : 0), TX = (x) => cx + px(x), TZ = (z) => ty + px(z + D / 2), tb = ty + px(D), plan = (x0c, x1c, z0c, z1c, a) => rect(TX(x0c), TZ(z0c), px(x1c - x0c), px(z1c - z0c), a);
  out.push('</g><g id="view-top">');
  text(cx, (isRear ? ty - px(conn + dia) : ty) - 42, tx.top(mm(W + 2 * lip), mm(D + 2 * lip)), { size: 13, key: 'lidSize' });
  if (shields) { const R = rearShieldLayout(cfg, s); plan(-R.wCm / 2, R.wCm / 2, -D / 2 - off - 0.15, -D / 2 - off + 0.15, SHIELD); for (const e of [-1, 1]) plan(e * (W / 2 + off) - 0.15, e * (W / 2 + off) + 0.15, 2 - D / 2, D / 2 - 2, SHIELD); }
  const PIPE_TOP = `stroke="${BLUE}" stroke-width="1"`;
  if (isRear) { // труба й комір виходять із-під верху
    plan(-dia / 2, dia / 2, -D / 2 - conn, -D / 2, `fill="#eef3fa" ${PIPE_TOP}`); circ(TX(0), TZ(-D / 2 - conn), px(dia / 2), `fill="#fff" ${PIPE_TOP}`);
    plan(-g.sleeve.odCm / 2, g.sleeve.odCm / 2, -D / 2 - collarOut, -D / 2 + s, `fill="#fff" stroke="${INK}" stroke-width="1"`);
  }
  plan(-W / 2 - lip, W / 2 + lip, -D / 2 - lip, D / 2 + lip, `fill="#f8f9fb" stroke="${INK}" stroke-width="1.5"`);
  plan(-W / 2, W / 2, -D / 2, D / 2, `fill="none" stroke-width="0.8" stroke-dasharray="4 3" ${BODY}`);
  const legs = L > 0 ? legFootprints(cfg) : [];
  for (const f of legs) plan(f.x0, f.x1, f.z0, f.z1, `${LEG} stroke-width="0.8" stroke-dasharray="4 2"`);
  if (bi.buildable) { plan(-bi.ductW / 2, bi.ductW / 2, ductZ0 + bi.ductD, ductZ0 + bi.ductD + bi.ductLenCm, HID); plan(-bi.armSpanCm / 2, bi.armSpanCm / 2, ductZ0, ductZ0 + bi.ductD, HID); }
  // Вікна в дні під стояками є завжди: без каналу стояки беруть повітря просто з-під печі.
  for (const h of [-bi.riserX, bi.riserX]) plan(h - bi.holeW / 2, h + bi.holeW / 2, bi.holeZ - bi.holeDepth / 2, bi.holeZ + bi.holeDepth / 2, `fill="#bbf7d0" stroke="${GREEN}" stroke-width="0.8"`);
  const topX = lanes(fr + px(ex) + 18, LANE); // доріжки розмірів праворуч
  let by = tb + 64, topNotes = 0; const tNote = (t, key, fill) => { text(fx, by, t, { anchor: 'start', key, fill }); by += 15; topNotes = Math.max(topNotes, fx + textW(t)); };
  if (legs.length) tNote(tx.legsEdge);
  tNote(tx.windows(mm(bi.holeW), mm(bi.holeDepth), mm(W / 2 + lip - bi.riserX), mm(D / 2 + lip + bi.holeZ)), 'windows', GREEN);
  if (isRear) text(TX(0), TZ(-D / 2 - conn) + 4, `Ø${mm(dia)}`, { fill: BLUE, key: 'pipeD' });
  else {
    circ(TX(0), TZ(g.chimZ), px(g.sleeve.odCm / 2), `fill="#fff" stroke="${INK}" stroke-width="1.2"`); circ(TX(0), TZ(g.chimZ), px(dia / 2), `fill="#eef3fa" ${PIPE_TOP}`);
    // Підписи - у колі труби, а в малому колі вони закрили б ніжку: тоді рядками під видом.
    [[tx.pipe(mm(dia)), 'pipeD'], [tx.hole(mm(g.sleeve.holeCm)), 'holeD']].forEach(([t, key], i) => (px(dia) >= textW(t) ? text(TX(0), TZ(g.chimZ) - 3 + 15 * i, t, { fill: BLUE, key }) : tNote(t, key, BLUE)));
    vd('flueZ', TZ(-D / 2), TZ(g.chimZ), fx - px(ex) - 18, TX(-W / 2), TX(-g.sleeve.odCm / 2), String(mm(g.chimZ + D / 2)));
  }
  text(TX(-W / 2) + 6, tb + px(lip) + 13, tx.frontEdge, { anchor: 'start', fill: '#555', size: 10 });
  if (legs.length) { // ніжки варять до дна, тож і міряють їх від його краю, а не від стінок
    const rear = legs.find((f) => f.x0 > 0 && f.z1 < 0), frontLeg = legs.find((f) => f.x0 > 0 && f.z0 > 0), x = topX(), ez = D / 2 + lip, ew = W / 2 + lip;
    vd('legRear', TZ(-ez), TZ(rear.z0), x, TX(ew), TX(rear.x1), String(mm(rear.z0 + ez)));
    vd('legFront', TZ(frontLeg.z1), TZ(ez), x, TX(frontLeg.x1), TX(ew), String(mm(ez - frontLeg.z1)));
    hd('legSide', TX(frontLeg.x1), TX(ew), tb + 22, TZ(frontLeg.z1), TZ(ez), String(mm(ew - frontLeg.x1)));
  }
  vd('topD', TZ(-D / 2), TZ(D / 2), topX(), TX(W / 2), TX(W / 2), `D ${mm(D)}`);
  hd('topW', TX(-W / 2), TX(W / 2), tb + 46, tb, tb, `W ${mm(W)}`);
  out.push('</g>');
  return { svg: [...out, '<g id="halo" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round" aria-hidden="true">', ...halos, '</g>', ...labels].join('\n'), right: Math.max(sideRight, noteRight, topNotes), bottom: by - 3, scale: S };
}
