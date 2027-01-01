// Креслення в міліметрах (SVG).
// Лише цей файл: node tests/drawing.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, base, threeStub } from './helper.mjs';
import { baffleFrameLayout, MODEL_PRESETS, defaultConfig, normalizeConfig, shellLipCm, applyModelPreset, validateConfig } from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { bomGeometry, buildWeldPlan, buildFitPlan, buildBOM, buildDrawingSVG } from '../js/bom.js';
import { tolFor } from '../js/production.js';
import { PROD_TXT } from '../js/i18n.js';

// Знахідка «Креслення не відкрило оверлею» - хибна: exportDrawing завантажує SVG-файл, а #drawing-overlay - лише
// розмірні підписи 3D-сцени. Тут - сам файл; що кнопка його віддає, перевіряє браузер.
{
  const svgText = buildDrawingSVG(base, 'uk');
  ok(/^<svg/.test(svgText.trim()) && svgText.includes(String(base.dimensions.widthCm * 10)) && svgText.length > 2000, 'buildDrawingSVG: непорожній SVG із шириною печі в мм');
}

// Креслення в мм (js/drawing.js): кожне число, кожна розмірна лінія й кожна намальована деталь звіряються з 3D і розкладками config.js;
// написи не налазять один на одного й не виходять за аркуш.
{
  const { DRAW_TXT } = await import('../js/i18n.js'), { ISO13920_B } = await import('../js/production.js'), { buildStove, Box } = await threeStub();
  const { plateBaffleLayout, secondaryRiserLayout, gasPathLayout, flueBellLayout, cleanoutPortLayout, flueCollarLayout, doorCenterY, airWashLayout, tertiaryLayout, catalystLayout, primaryOvalLayout, bottomIntakeGeometry, doorGlassSize, hasDoorGlass, legFootprints, rearShieldLayout, secondaryHolePattern, TUBE_DOOR, SHIELD_HATCH_R_CM } = await import('../js/config.js');
  ok(Object.keys(DRAW_TXT.uk).join() === Object.keys(DRAW_TXT.en).join(), 'DRAW_TXT: однакові ключі uk і en');
  // Переплутані слова біля правильного числа (отвір і кришка, зад і перед) жодна геометрія не покаже, тому написи закріплено сумою.
  // Змінився напис - звірте кожне слово з його числом на аркуші, покажіть новий текст власнику й оновіть суму.
  const wording = JSON.stringify(['uk', 'en'].map((l) => [Object.entries(DRAW_TXT[l]).map(([k, v]) => [k, typeof v === 'string' ? v : v(1, 2, 3, 4)]), PROD_TXT[l].notes.slice(0, 2)])), sum = (await import('node:crypto')).createHash('sha256').update(wording).digest('hex').slice(0, 16);
  ok(sum === 'b1f66e86b67c6464', 'Написи на кресленні ті самі, що показано власнику', sum);
  const mk = (p, f = () => {}) => { const c = normalizeConfig(clone(defaultConfig)), q = p === 'default' ? c : applyModelPreset(c, p); f(q); return designInternals(normalizeConfig(q)); };
  const cases = ['default', ...Object.keys(MODEL_PRESETS)].flatMap((p) => ['top', 'rear'].map((o) => [`${p}/${o}`, mk(p, (c) => { c.chimney.outlet = o; })]));
  for (const p of ['ws3', 'ws6', 'ws3p']) for (const o of ['top', 'rear']) cases.push([`${p}/${o}/options`, mk(p, (c) => { c.chimney.outlet = o; c.combustion.tertiary.enabled = c.combustion.catalyst.enabled = c.visibility.shields = true; c.door.hingeSide = 'right'; })]);
  for (const w of [30, 140]) for (const h of [40, 180]) for (const l of [0, 15]) for (const o of ['top', 'rear']) for (const frame of [false, true]) {
    cases.push([`${w}x${h}/${l}/${o}/${frame}`, mk('ws6', (c) => { Object.assign(c.dimensions, { widthCm: w, heightCm: h, legHeightCm: l }); c.chimney.outlet = o; if (frame) { c.baffle.type = 'frame'; c.door.type = 'tube'; } if (h === 40) c.door.glass = false; })]);
  }
  for (const p of ['ws6', 'ws3p']) for (const o of ['top', 'rear']) for (const [b, t] of [['frame', 'strip'], ['plate', 'tube']]) cases.push([`${p}/${o}/${b}+${t}`, mk(p, (c) => { c.chimney.outlet = o; c.baffle.type = b; c.door.type = t; })]);
  cases.push(['ws6/стінний димохід', mk('ws6', (c) => { c.chimney.route = 'wall'; c.chimney.connectorLengthCm = 80; })]);
  // Деталі 3D: точки кожного меша у світових координатах (кути three.js: спершу z, тоді y, тоді x), висота - від низу корпусу.
  const cube = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => [x, y, z]))), ring = [0, 1, 2, 3].flatMap((i) => [-0.5, 0.5].map((y) => [Math.sin(i * Math.PI / 2), y, Math.cos(i * Math.PI / 2)]));
  const meshesOf = (cfg) => {
    const out = [], walk = (o, up, family) => {
      const { position: p, rotation: r, scale: k } = o, name = o.name || family, a = o.geometry?.args, box = o.geometry instanceof Box;
      const at = ([x, y, z]) => {
        [x, y, z] = [x * k.x, y * k.y, z * k.z];
        [x, y] = [x * Math.cos(r.z) - y * Math.sin(r.z), x * Math.sin(r.z) + y * Math.cos(r.z)];
        [x, z] = [x * Math.cos(r.y) + z * Math.sin(r.y), z * Math.cos(r.y) - x * Math.sin(r.y)];
        [y, z] = [y * Math.cos(r.x) - z * Math.sin(r.x), y * Math.sin(r.x) + z * Math.cos(r.x)];
        return up([x + p.x, y + p.y, z + p.z]);
      };
      if (box) out.push({ name, own: o.name, pts: cube.map((q) => at(q.map((v, i) => v * a[i]))) });
      else if (/Cylinder/.test(o.geometry?.constructor.name)) out.push({ name, own: o.name, pts: ring.map(([x, y, z]) => at([x * a[0], y * a[2], z * a[0]])) });
      o.children.forEach((c) => walk(c, at, name));
    };
    walk(buildStove(cfg).group, ([x, y, z]) => [x, y - cfg.dimensions.legHeightCm, z], ''); return out;
  };
  const edges = (pts) => [0, 1].flatMap((i) => [Math.min(...pts.map((q) => q[i])), Math.max(...pts.map((q) => q[i]))]); // [u0, u1, v0, v1]
  const PLANE = { front: ([x, y]) => [x, y], side: ([, y, z]) => [z, y], top: ([x, , z]) => [x, z] };
  // Що з 3D має бути на кожному виді, якщо воно є в печі.
  const MUST = {
    front: ['leg', 'primaryStop', 'primaryShutter', 'airWashSlot', 'doorGlass', 'doorPanel', 'doorRib', 'intakePlate', 'bottomIntakeDuct', 'bottomIntakeSlot'],
    side: ['leg', 'liningFloorIns', 'liningRearIns', 'liningFloorBrick', 'liningRearBrick', 'firebrickLip', 'doorGlass', 'doorPanel', 'doorRib', 'airWashHoodShelf', 'airWashRod', 'primaryStop', 'primaryShutter', 'bottomIntakeDuct', 'bottomIntakeCollector', 'tertiaryTube', 'catalystDisc',
      'bafflePlate', 'refractoryRoof', 'secondaryRiser', 'secondaryArm', 'secondaryTube', 'smokeHood', 'smokeWall', 'cleanoutPort', 'cleanoutPortCap', 'baffleWallStrip', 'baffleTrayPlate', 'baffleBrick', 'baffleFrontCap'],
    top: ['leg', 'floorWindow', 'bottomIntakeDuct', 'bottomIntakeCollector', 'rearShield'],
  };
  // Деталі без власної назви в 3D упізнаємо за групою й шириною: напрямні заслінки до дров, комір, полиця кутника під бафлем.
  const width = (m) => { const x = m.pts.map((q) => q[0]); return Math.round((Math.max(...x) - Math.min(...x)) * 100) / 100; };
  const NAMELESS = { top: (m) => m.name === 'flueCollar', front: (m) => m.name === 'airSystems' && width(m) === 1.5, side: (m) => m.name === 'flueCollar' || (m.name === 'baffleAngles' && width(m) === 0.3) };
  // Вигляд: скло й отвори - не сталь, сховане за стінкою - пунктиром.
  const LOOK = { doorGlass: /#dbeafe|#93c5fd|fill="none"/, doorPanel: /#e2e6ee|#c3cad6|fill="none"/, airWashSlot: /fill="#fff"/, secondaryTube: /fill="#fff"/, tertiaryTube: /fill="#fff"/, floorWindow: /#bbf7d0/, secondaryRiser: /dasharray/, secondaryArm: /dasharray/, bottomIntakeSlot: /dasharray/,
    liningFloorIns: /#fdf6d8/, liningRearIns: /#fdf6d8/, liningFloorBrick: /#f3dfc9/, liningRearBrick: /#f3dfc9/, firebrickLip: /#f3dfc9/, 'top/leg': /dasharray/, 'top/bottomIntakeDuct': /dasharray/, 'top/bottomIntakeCollector': /dasharray/ };
  const chW = (ch) => (/[il.,:' |]/.test(ch) ? 0.28 : /[шжмщюфШЖМЩЮФWmMØ×]/.test(ch) ? 0.83 : /[A-ZА-ЯІЇЄ]/.test(ch) ? 0.68 : 0.556);
  const badN = [], badL = [], badP = [], badBox = [], outside = []; let numbers = 0, lines = 0, shapesSeen = 0;
  for (const [id, c] of cases) for (const lang of ['uk', 'en']) {
    const svg = buildDrawingSVG(c, lang), g = bomGeometry(c), s = g.steelCm, { w, d, h, legH: L } = g, lip = shellLipCm(s), T = DRAW_TXT[lang], frame = c.baffle.type === 'frame';
    const wash = airWashLayout(c, s), oval = primaryOvalLayout(c, s), pane = doorGlassSize(c, s), bi = bottomIntakeGeometry(c), collar = flueCollarLayout(c.chimney.diameterCm), dia = c.chimney.diameterCm, doorLow = doorCenterY(c, s) - g.doorH / 2;
    const ter = tertiaryLayout(c, s), cat = catalystLayout(c, s), clean = cleanoutPortLayout(c, s), bell = flueBellLayout(c, s), feet = L > 0 ? legFootprints(c) : [], F = frame ? baffleFrameLayout(c) : null, B = frame ? null : plateBaffleLayout(c, s), R = frame ? null : secondaryRiserLayout(c);
    const air = secondaryHolePattern(c), toWall = !g.isRear && c.chimney.route === 'wall';
    const low = (k) => B.yCm - k * B.lenCm / 2 * Math.sin(B.a) - s / 2 * Math.cos(B.a), rearY = F ? F.y0 : low(-1), frontY = F ? F.yFrontLow : low(1), frontZ = F ? F.zRear + F.edge : B.zCm + B.lenCm / 2 * Math.cos(B.a), holeZ = F ? F.holes.z : R.tubeZ, above = collar.hCm - s;
    // Розмірні лінії: [вид, вісь, від, до] у сантиметрах. Вид спереду - від середини печі й низу корпусу, розріз і вид зверху - глибина від середини.
    const LINES = {
      W: ['front', 0, -w / 2, w / 2], H: ['front', 1, 0, h], doorW: ['front', 0, -g.doorW / 2, g.doorW / 2], doorH: ['front', 1, doorLow, doorLow + g.doorH], doorLow: ['front', 1, 0, doorLow], openingY: ['front', 1, 0, g.openingBottom], primaryY: ['front', 1, 0, oval.yCm],
      ...(wash && { slotY: ['front', 1, 0, wash.slotBottomY] }), ...(L > 0 && { legs: ['front', 1, -L, 0], total: ['front', 1, -L, h] }),
      D: ['side', 0, -d / 2, d / 2], baffleRear: ['side', 1, 0, rearY], baffleFront: ['side', 1, 0, frontY], holesZ: ['side', 0, -d / 2, holeZ], frontGap: ['side', 0, frontZ, d / 2 - s],
      ...(R && { tubeY: ['side', 1, 0, R.secTubeY], shelfY: ['side', 1, 0, gasPathLayout(c, s).shelfY - s / 2] }), ...(clean && { cleanY: ['side', 1, 0, clean.yCm] }), ...(bell && { bellY: ['side', 1, 0, bell.bottomCm] }),
      ...(g.isRear ? { outletY: ['side', 1, 0, g.rl.yCm], connector: ['side', 0, -d / 2 - g.rl.connectorCm, -d / 2] } : { collarH: ['side', 1, h, h + above], flueZ: ['top', 1, -d / 2, g.chimZ] }),
      topW: ['top', 0, -w / 2, w / 2], topD: ['top', 1, -d / 2, d / 2],
      ...(L > 0 && { legRear: ['top', 1, -d / 2 - lip, Math.min(...feet.map((f) => f.z0))], legFront: ['top', 1, Math.max(...feet.map((f) => f.z1)), d / 2 + lip], legSide: ['top', 0, Math.max(...feet.map((f) => f.x1)), w / 2 + lip] }),
    };
    // Усі числа на видах: довжина своєї лінії або розміри з розкладок (у сантиметрах).
    const want = { ...Object.fromEntries(Object.entries(LINES).map(([k, [, , a, b]]) => [k, [b - a]])),
      doorSize: [g.doorW, g.doorH, c.door.type === 'tube' ? TUBE_DOOR.tubeCm : c.door.frameThicknessCm], openingSize: [g.openingW, g.openingH], ...(hasDoorGlass(c) && { glassSize: [pane.wCm, pane.hCm] }), ...(wash && { slot: [wash.slotWCm, wash.slotHCm] }), primary: [0.2, oval.ovalWCm, oval.ovalHCm, 2 * oval.xCm],
      gate: [oval.stopYCm + oval.stopHCm / 2, oval.guideYCm - oval.guideHCm / 2], ...(bi.buildable && { intakeSlot: [bi.ductW, bi.ductH, bi.slotW, bi.slotH] }), windows: [0.2, bi.holeW, bi.holeDepth, w / 2 + lip - bi.riserX, d / 2 + lip + bi.holeZ], lidSize: [g.panels.plate.w, g.panels.plate.h], pipeD: [dia], collar: [collar.hCm, above],
      airHoles: [air.count / 10, air.diaCm, (F ? F.slopeDeg : Math.abs(c.baffle.angleDeg)) / 10], ...(clean && { clean: [2 * clean.rCm, 2 * clean.capRCm] }), ...(toWall && { wallFlue: [Math.min(c.chimney.heightCm / 2, 40), g.chimZ + d / 2 + c.chimney.connectorLengthCm] }),
      holesZText: [holeZ + d / 2], frontGapText: [d / 2 - s - frontZ], ...(ter && { tertiary: [ter.yCm, ter.zCm + d / 2] }), ...(cat && { catalyst: [cat.yCm - (cat.upright ? cat.rCm : cat.tCm / 2)] }), ...(g.isRear ? { rearHole: [dia, collar.holeCm] } : { flue: [dia], holeD: [collar.holeCm] }) };
    const TOL = ['W', 'D', 'H', 'total', 'legs'], seen = {}, LEAD = { W: 'W', topW: 'W', D: 'D', topD: 'D', H: T.bodyH, total: T.totalH }, BARE = ['holesZ', 'frontGap', 'collarH', 'flueZ', 'legRear', 'legFront', 'legSide', 'pipeD', 'doorW', 'connector', 'W', 'D', 'topW'];
    const NAME = { doorSize: 'door', openingSize: 'opening', glassSize: 'glass', doorW: 'doorDim', doorH: 'doorDim', lidSize: 'top', flue: 'pipe', pipeD: 'pipe', holeD: 'hole', frontGapText: 'frontGap', holesZText: R ? 'tubeZ' : F.holes.rows > 1 ? 'holeRowsZ' : 'holesZ', collar: g.isRear ? 'collarRear' : 'collar' };
    for (const [, key, txt] of svg.matchAll(/data-dim="(\w+)">([^<]*)</g)) {
      const [, main, tol] = txt.match(/^(.*?)(?: ±(\d+))?$/), n = (main.match(/\d+(\.\d+)?/g) || []).map(Number), cm = want[key], f = T[NAME[key] || key]; numbers += n.length; seen[key] = (seen[key] || 0) + 1;
      if (!cm || n.length !== cm.length || n.some((v, i) => Math.abs(v - cm[i] * 10) > 0.51)) badN.push(`${id}/${lang} ${key}: "${txt}", має бути ${cm && cm.map((v) => (v * 10).toFixed(1))}`);
      const words = LEAD[key] ? `${LEAD[key]} ${n[0]}` : f && f(...(['primary', 'windows'].includes(key) ? n.slice(1) : n)); // без слова (саме число) - лише там, де лінія коротка або слово є в рядку поруч
      if (main !== words && !(main === `${key === 'pipeD' ? 'Ø' : ''}${n[0]}` && BARE.includes(key))) badN.push(`${id}/${lang} ${key}: написано «${main}», має бути «${words}»`);
      if (TOL.includes(key) ? +tol !== tolFor(ISO13920_B, cm[0] * 10) : tol != null) badN.push(`${id}/${lang} ${key}: допуск ±${tol}`);
    }
    for (const k of Object.keys(want)) if (seen[k] !== 1) badN.push(`${id}/${lang} ${k}: написів ${seen[k] || 0}`);
    if (B && Math.abs(buildFitPlan(c).rows.find((r) => r.key === 'baffleRear').frontGapMm - want.frontGapText[0] * 10) > 0.51) badN.push(`${id}/${lang}: прохід перед бафлем у таблиці посадок не той, що на розрізі`);
    if (!svg.includes(`>${c.door.hingeSide === 'right' ? T.hingesRight : T.hingesLeft}<`) || svg.includes(`>${T.shields}<`) !== c.visibility.shields) badN.push(`${id}/${lang}: петлі або екрани в підписі`);
    for (const [k, on] of Object.entries({ legsEdge: L > 0, tee: g.isRear, frontEdge: true, panel: !hasDoorGlass(c) })) if (svg.includes(`>${T[k]}<`) !== on) badN.push(`${id}/${lang}: напис ${k}`);
    const P = PROD_TXT[lang], plan = buildWeldPlan(c), steel = `${P.tb.steel} ${c.materials.steelThicknessMm} ${P.tolUnit} · `; // поза видами: сталь і шамот у заголовку й штампі, шви
    if (!svg.includes(`>${steel.toLowerCase()}${lang === 'uk' ? 'шамот' : 'firebrick'} ${Math.round(Math.min(c.materials.firebrickThicknessCm, 12) * 10)} ${P.tolUnit} · `) || !svg.includes(`>${steel}${P.tb.mass} `) || !svg.includes(`>${P.total}: ${plan.totalM} ${P.unitM}<`)) badN.push(`${id}/${lang}: сталь, шамот або сума швів`);
    if (!svg.replace(/<[^>]+>/g, ' ').replace(/[\s\u00a0]+/g, ' ').includes(P.notes.find((n) => n.includes('{lip}')).replaceAll('{lip}', Math.round(lip * 10)))) badN.push(`${id}/${lang}: уступ під шов у вказівках`);
    for (const r of plan.rows) { // номер, катет, переривчастий шов, назва й довжина в одному рядку
      const at = svg.indexOf(`>${r.id}<`), nm = svg.indexOf(`>${P.weld[r.key]}</text>`, at), len = parseFloat(svg.slice(svg.indexOf('fill="#555">', nm) + 12)), row = svg.slice(at, nm), size = r.type === 'fillet' ? `>a${r.a}<` : r.type === 'butt-V' ? `>s${r.s}<` : '';
      if (at < 0 || nm < 0 || Math.abs(len - r.lengthCm / 100) > 0.006 || !row.includes(size) || (r.stitch && !row.includes(`>${r.stitch.n}×${r.stitch.l} (${r.stitch.e})<`))) badN.push(`${id}/${lang}: рядок шва ${r.id}`);
    }
    // Написи видів: білий обідок - окрема група точно таких самих написів під ними. Те, що розуміють не всі програми (paint-order, marker), заборонено.
    const [, halo, labels] = svg.match(/<g id="halo"[^>]*>([\s\S]*?)<\/g>([\s\S]*?)<\/g>/), listed = (q) => [...q.matchAll(/<text x="(\S+)" y="(\S+)"[^>]*>([^<]*)</g)].map((m) => m.slice(1).join()).join('\n');
    if (/\d ?(см|cm)/.test(labels) || !svg.includes(lang === 'uk' ? 'розміри в мм<' : 'sizes in mm<') || /paint-order|marker|rotate\((?!-90 )/.test(svg) || !listed(halo) || listed(halo) !== listed(labels) || !svg.includes('<g id="halo" fill="#fff" stroke="#fff" stroke-width="3"') || /fill="#fff"/.test(labels)) badN.push(`${id}/${lang}: сантиметри, обідок не під своїм написом або те, що розуміють не всі програми`);
    // Види: кожну фігуру й розмірну лінію переведено в сантиметри від корпусу (data-part="body").
    const S = +svg.match(/data-scale="([\d.]+)"/)[1], eps = 0.1 + 0.11 / S, near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= eps), drawn = {}, lineSeen = {};
    for (const [, view, inner] of svg.matchAll(/<g id="view-(\w+)">([\s\S]*?)<\/g>/g)) {
      const els = [...inner.matchAll(/<(rect|polygon|circle|ellipse|line) ([^>]*)\/>/g)].map(([, kind, at]) => {
        const v = (k) => +(` ${at}`.match(new RegExp(` ${k}="(-?[\\d.]+)"`)) || [])[1], [x, y, rx, ry] = kind === 'circle' ? [v('cx'), v('cy'), v('r'), v('r')] : [v('cx'), v('cy'), v('rx'), v('ry')];
        const pts = kind === 'rect' ? [[v('x'), v('y')], [v('x') + v('width'), v('y') + v('height')]] : kind === 'line' ? [[v('x1'), v('y1')], [v('x2'), v('y2')]] : kind === 'polygon' ? at.match(/points="([^"]*)"/)[1].split(' ').map((q) => q.split(',').map(Number)) : [[x - rx, y - ry], [x + rx, y + ry]];
        return { kind, at, pts };
      });
      const [bx0, bx1, by0, by1] = edges(els.find((e) => e.at.includes('data-part="body"')).pts), cm = ([x, y]) => [(x - (bx0 + bx1) / 2) / S, view === 'top' ? (y - (by0 + by1) / 2) / S : (by1 - y) / S];
      const title = [...labels.matchAll(/<text x="([\d.]+)"[^>]*font-size="13"[^>]*>([^<]*)</g)].find((m) => m[2].startsWith(view === 'top' ? T.top(0, 0).split(',')[0] : T[view])); if (!title || Math.abs(title[1] - (bx0 + bx1) / 2) > 0.3) badN.push(`${id}/${lang}: назва виду ${view} не над ним`);
      const word = view === 'top' && labels.match(new RegExp(`y="([\\d.]+)"[^>]*>${T.frontEdge}<`)); if (word && +word[1] < by1) badN.push(`${id}/${lang}: «${T.frontEdge}» не біля переднього краю`);
      const flow = inner.match(/<path d="M(\S+),(\S+) L\S+,(\S+) [^>]*fill="#15803d"/); if ((view === 'side' && Boolean(flow) !== Boolean(F)) || (flow && (+flow[2] <= +flow[3] || Math.abs(cm([+flow[1], 0])[0] - F.holes.z) > eps))) badN.push(`${id}/${lang}: стрілка повітря з рами бафля має йти від отворів донизу`);
      if (view === 'side' && els.slice(els.findIndex((e) => e.kind === 'polygon')).some((e) => e.kind === 'rect' && /#fdf6d8|#f3dfc9/.test(e.at))) badP.push(`${id}: футерування намальовано поверх бафля`);
      if (view === 'front' && els.filter((e) => (oval.round ? Math.abs(+(e.at.match(/ rx="([\d.]+)"/) || [])[1] - oval.ovalHCm / 2 * S) < 0.11 : e.kind === 'ellipse')).length !== 2) badP.push(`${id}: форма отворів до дров`);
      const solid = els.filter((e) => e.kind !== 'line'), inside = (a, b) => { const [p, q] = [edges(a.pts), edges(b.pts)]; return p[0] >= q[0] - 0.2 && p[1] <= q[1] + 0.2 && p[2] >= q[2] - 0.2 && p[3] <= q[3] + 0.2; }, hidden = solid.find((a, i) => solid.slice(i + 1).some((b) => b.kind === 'rect' && !/fill="none"|fill-opacity/.test(b.at) && inside(a, b))); if (hidden) badP.push(`${id} ${view}: деталь цілком закрита намальованою пізніше ${hidden.at.slice(0, 60)}`);
      const axis = view === 'front' ? 0 : g.isRear ? -d / 2 - g.rl.connectorCm : g.chimZ; if (view !== 'top' && !els.some((e) => e.at.includes('stroke-dasharray="10 3 2 3"') && e.pts.every((q) => Math.abs(cm(q)[0] - axis) <= eps))) badP.push(`${id} ${view}: немає осьової лінії`);
      const tips = [...inner.matchAll(/<path d="M(\S+),(\S+) L(\S+),(\S+) L(\S+),(\S+) Z"/g)].map((m) => m.slice(1).map(Number));
      drawn[view] = els.filter((e) => e.kind !== 'line').map((e) => ({ poly: e.kind === 'polygon', at: e.at, pts: e.pts.map(cm) }));
      for (const e of els) {
        const key = (e.at.match(/data-line="(\w+)"/) || [])[1], l = LINES[key]; if (!key) continue;
        lines++; lineSeen[key] = (lineSeen[key] || 0) + 1; const ends = l && e.pts.map((q) => cm(q)[l[1]]).sort((a, b) => a - b);
        // На кожному кінці стрілка: у довгої лінії вістрям назовні, у короткої - ззовні вістрям до лінії. Напис і виносна лінія - біля своєї лінії.
        const [p, q] = e.pts, long = Math.hypot(q[0] - p[0], q[1] - p[1]) >= 24, tip = (a, b) => tips.some(([x, y, x1, y1, x2, y2]) => Math.hypot(x - a[0], y - a[1]) < 0.3 && ((((x1 + x2) / 2 - x) * (b[0] - x) + ((y1 + y2) / 2 - y) * (b[1] - y)) > 0) === long);
        const at = labels.match(new RegExp(`<text x="(\\S+)" y="(\\S+)"[^>]*data-dim="${key}"`)), i = Math.abs(p[0] - q[0]) < 0.1 ? 0 : 1; if (!tip(p, q) || !tip(q, p) || !at || Math.abs(at[i + 1] - p[i]) > 5 || !els.some((m) => m.at.includes('stroke="#94a3b8" stroke-width="0.7"') && [p, q].some((a) => m.pts.some((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 4.5)))) badL.push(`${id}/${lang} ${key}: стрілки, напис або виносна лінія не біля своєї лінії`);
        if (e.pts.every(([x, y]) => x > bx0 - 0.2 && x < bx1 + 0.2 && y > by0 && y < by1) !== ['holesZ', 'frontGap'].includes(key)) badL.push(`${id}/${lang} ${key}: лінія стоїть не з того боку корпусу`);
        if (!l || l[0] !== view || !near(ends, [l[2], l[3]])) badL.push(`${id}/${lang} ${key}: лінія ${ends && ends.map((v) => v.toFixed(2))}, має бути ${l && l.slice(2).map((v) => v.toFixed(2))}`);
      }
    }
    for (const k of Object.keys(LINES)) if (lineSeen[k] !== 1) badL.push(`${id}/${lang} ${k}: ліній ${lineSeen[k] || 0}`);
    if (lang === 'uk') {
      const shut = clone(c); shut.primaryAir.openPct = 0; // на кресленні заслінка до дров закрита
      const M = meshesOf(shut), one = (n) => M.filter((m) => m.own === n || (m.name === n && !m.own)), hull = (ms, view) => edges(ms.flatMap((m) => m.pts.map(PLANE[view]))), hr = collar.holeCm / 2, wall = [d / 2 - s, d / 2], back = [-d / 2, -d / 2 + s];
      const bars = c.door.type === 'tube' ? M.filter((m) => /doorFrameTube/.test(m.name)) : one('doorPivot').filter((m) => !m.own), across = bars.filter((m) => { const x = m.pts.map((q) => q[0]); return Math.min(...x) < -1 && Math.max(...x) > 1; }), mid = doorLow + g.doorH / 2, isLow = (m) => m.pts.every((q) => q[1] < mid);
      const [wx] = hull(bars.filter((m) => !across.includes(m) && m.pts.every((q) => q[0] > 0)), 'front'), win = [-wx, wx, hull(across.filter(isLow), 'front')[3], hull(across.filter((m) => !isLow(m)), 'front')[2]]; // вікно в рамі дверцят
      const port = clean && [clean.yCm - clean.rCm, clean.yCm + clean.rCm];
      // Розрізані отвором або складені з кількох деталей 3D: тут місце дають розкладки.
      const cuts = {
        front: [[-w / 2, w / 2, 0, h], [-w / 2 - lip, w / 2 + lip, 0, s], [-w / 2 - lip, w / 2 + lip, h - s, h], hull(bars, 'front'), ...(win[1] > win[0] && win[3] > win[2] ? [win] : []), [-g.openingW / 2, g.openingW / 2, g.openingBottom, g.openingTop], ...[-1, 1].map((k) => [k * oval.xCm - oval.ovalWCm / 2, k * oval.xCm + oval.ovalWCm / 2, oval.yCm - oval.ovalHCm / 2, oval.yCm + oval.ovalHCm / 2])],
        side: [[-d / 2, d / 2, 0, h], [-d / 2 - lip, d / 2 + lip, 0, s], [...wall, s, g.openingBottom], hull(across.filter(isLow), 'side'), hull(across.filter((m) => !isLow(m)), 'side'),
          ...(wash ? [[...wall, g.openingTop, wash.slotBottomY], [...wall, wash.slotBottomY + wash.slotHCm, h - s], hull([...one('airWashHoodWall'), ...one('airWashHoodWall').map((m) => ({ pts: m.pts.map((q) => [q[0], q[1] + 0.3, q[2]]) }))], 'side')] : [[...wall, g.openingTop, h - s]]),
          ...(g.isRear ? [[-d / 2 - lip, d / 2 + lip, h - s, h], [...back, s, g.rl.yCm - hr], ...(g.rl.yCm + hr < h - s ? [[...back, g.rl.yCm + hr, h - s]] : []), [-d / 2 - g.rl.connectorCm - dia / 2, -d / 2 - g.rl.connectorCm + dia / 2, g.rl.yCm - g.rl.teeH / 2, g.rl.yCm + g.rl.teeH / 2], [-d / 2 - g.rl.connectorCm, -d / 2, g.rl.yCm - dia / 2, g.rl.yCm + dia / 2]]
            : [[-d / 2 - lip, g.chimZ - hr, h - s, h], [g.chimZ + hr, d / 2 + lip, h - s, h], ...(port ? [[...back, s, port[0]], [...back, port[1], h - s]] : [[...back, s, h - s]]), [g.chimZ - dia / 2, g.chimZ + dia / 2, h, h + 13]]),
          ...(bell ? [-1, 1].map((k) => [g.chimZ + k * bell.rCm - (k > 0 ? 0.3 : 0), g.chimZ + k * bell.rCm + (k > 0 ? 0 : 0.3), bell.bottomCm, h - s]) : []), ...(F ? [[...hull(one('baffleRiser'), 'side').slice(0, 3), F.y0]] : [])],
        top: [[-w / 2, w / 2, -d / 2, d / 2], [-w / 2 - lip, w / 2 + lip, -d / 2 - lip, d / 2 + lip], ...(g.isRear ? [[-collar.odCm / 2, collar.odCm / 2, -d / 2 - above, -d / 2 + s], [-dia / 2, dia / 2, -d / 2 - g.rl.connectorCm, -d / 2], [-dia / 2, dia / 2, -d / 2 - g.rl.connectorCm - dia / 2, -d / 2 - g.rl.connectorCm + dia / 2]] : [[-dia / 2, dia / 2, g.chimZ - dia / 2, g.chimZ + dia / 2], [-collar.odCm / 2, collar.odCm / 2, g.chimZ - collar.odCm / 2, g.chimZ + collar.odCm / 2]])],
      };
      if (!g.isRear) cuts.front.push([-collar.odCm / 2, collar.odCm / 2, h - s, h + above]); else cuts.front.push([-dia / 2, dia / 2, g.rl.yCm - dia / 2, g.rl.yCm + dia / 2]);
      if (c.visibility.shields) { const [z0, z1, y0, y1] = hull(one('rearShield'), 'side'), hatch = rearShieldLayout(c, s).hatchYCm; if (hatch == null) cuts.side.push([z0, z1, y0, y1]); else cuts.side.push([z0, z1, y0, y0 + hatch - SHIELD_HATCH_R_CM], [z0, z1, y0 + hatch + SHIELD_HATCH_R_CM, y1]); for (const v of ['front', 'top']) cuts[v].push(...one('heatShield').map((m) => edges(m.pts.map(PLANE[v])))); }
      for (const [view, list] of Object.entries(drawn)) {
        shapesSeen += list.length; const flat = M.map((m) => ({ ...m, p: m.pts.map(PLANE[view]) })), meets = (a, b) => a.every((q) => b.some((r2) => near(q, r2)));
        // Скло в рамі з труби стоїть за нею (пунктир), у планок - зовні.
        const looks = (n, at) => (LOOK[`${view}/${n}`] || LOOK[n] || /./).test(at) && (view !== 'front' || n !== 'doorGlass' || /dasharray/.test(at) === (c.door.type === 'tube'));
        const same = (e, p) => (e.poly ? meets(e.pts, p) && meets(p, e.pts) : near(edges(e.pts), edges(p)));
        for (const e of list) if (!cuts[view].some((q) => !e.poly && near(edges(e.pts), q)) && !flat.some((m) => same(e, m.p))) outside.push([id, view, e]);
        for (const q of cuts[view]) if (!list.some((e) => !e.poly && near(edges(e.pts), q))) badP.push(`${id} ${view}: немає деталі ${q.map((v) => v.toFixed(1))}`);
        for (const m of flat) if ((m.own ? MUST[view].includes(m.own) : NAMELESS[view]?.(m)) && !list.some((e) => (same(e, m.p) || (!e.poly && near(edges(e.pts), edges(m.p)))) && looks(m.own, e.at))) badP.push(`${id} ${view}: ${m.name} не намальовано на місці ${edges(m.p).map((v) => v.toFixed(1))}`);
      }
      // Бокова труба рами: спереду як у 3D, ззаду зрізана прямовисно по стояку. Більше нічого зайвого на видах немає.
      const sideTube = ([, view, e]) => F && view === 'side' && e.poly && [e.pts[1], e.pts[2]].every((q) => M.some((m) => m.name === 'baffleSideTube' && m.pts.some((r2) => near(q, PLANE.side(r2))))) && [e.pts[0], e.pts[3]].every((q) => Math.abs(q[0] - (F.riserZ - F.T / 2)) <= eps);
      const extra = outside.splice(0), rest = extra.filter((e) => !sideTube(e)); if (extra.length - rest.length !== (F ? 1 : 0)) badP.push(`${id} side: бокових труб рами ${extra.length - rest.length}`);
      if (rest.length) badP.push(`${id} ${rest[0][1]}: у 3D немає ${rest[0][2].pts.map((q) => q.map((v) => v.toFixed(1)))} (${rest.length})`);
    }
    // Прямокутники всіх написів аркуша (ширини літер Arial): без накладань і в межах полотна.
    const [vw, vh] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
    const b = [...svg.replace(halo, '').matchAll(/<text x="(-?[\d.]+)" y="(-?[\d.]+)"([^>]*)>([^<]*)<\/text>/g)].map((m) => {
      const x = +m[1], y = +m[2], f = +m[3].match(/font-size="([\d.]+)"/)[1], a = (m[3].match(/text-anchor="(\w+)"/) || [])[1], t = m[4].replace(/&\w+;/g, 'x'), tw = [...t].reduce((q, ch) => q + chW(ch), 0) * f, o = a === 'middle' ? -tw / 2 : a === 'end' ? -tw : 0;
      return /rotate/.test(m[3]) ? [t, x - f * 0.72, x + 1, y - o - tw, y - o] : [t, x + o, x + o + tw, y - f * 0.72, y + 1];
    });
    b.forEach((p, i) => { if (p[1] < 0 || p[3] < 0 || p[2] > vw || p[4] > vh) badBox.push(`${id}/${lang} out: ${p[0]}`); for (const q of b.slice(i + 1)) if (Math.min(p[2], q[2]) - Math.max(p[1], q[1]) > 1 && Math.min(p[4], q[4]) - Math.max(p[3], q[3]) > 1) badBox.push(`${id}/${lang}: ${p[0]} ## ${q[0]}`); });
  }
  // Збережена чи надіслана піч може мати інший нахил бафля: прохід спереду на розрізі, у таблиці посадок і в 3D той самий.
  for (const a of [-15, 6, 15]) {
    const c = mk('ws6'); c.baffle.angleDeg = a; const s = c.materials.steelThicknessMm / 10, svg = buildDrawingSVG(c, 'uk'), [said, onLine] = ['frontGapText', 'frontGap'].map((k) => +svg.match(new RegExp(`data-dim="${k}">\\D*(\\d+)`))[1]), row = buildFitPlan(c).rows.find((r) => r.key === 'baffleRear').frontGapMm;
    const real = (c.dimensions.depthCm / 2 - s - Math.max(...meshesOf(c).find((m) => m.own === 'bafflePlate').pts.map((q) => q[2]))) * 10; if (said !== row || said !== onLine || Math.abs(said - real) > 1.2 || !svg.includes(`${Math.abs(a)}°`)) badN.push(`нахил ${a}: розріз ${said}, таблиця ${row}, у 3D ${real.toFixed(1)}`);
  }
  // 3D, BOM і креслення беруть третинну трубу, стільник і люк чистки з одних розкладок, тож самі розкладки перевіряють прості правила.
  const badR = []; let options = 0;
  for (const p of ['default', ...Object.keys(MODEL_PRESETS)]) for (const o of ['top', 'rear']) for (const [w, h, d] of [[], [45, 60, 40], [110, 150, 80]]) {
    const c = mk(p, (q) => { if (w) Object.assign(q.dimensions, { widthCm: w, heightCm: h, depthCm: d }); q.chimney.outlet = o; q.combustion.tertiary.enabled = q.combustion.catalyst.enabled = true; }); if (!validateConfig(c).valid) continue; options++;
    const s = c.materials.steelThicknessMm / 10, { widthCm: W, heightCm: H, depthCm: D } = c.dimensions, top = c.baffle.type === 'frame' ? baffleFrameLayout(c) : plateBaffleLayout(c, s), t = tertiaryLayout(c, s), k = catalystLayout(c, s), port = cleanoutPortLayout(c, s), bell = flueBellLayout(c, s), gate = primaryOvalLayout(c, s), [kz, ky] = k.upright ? [k.tCm / 2, k.rCm] : [k.rCm, k.tCm / 2];
    const tube = buildBOM(c, null, 'uk').parts.find((q) => q.name === 'Третинна труба (tertiary)'), rule = (good, what) => { if (!good) badR.push(`${p}/${o}/${w || ''}: ${what}`); };
    const gap = t.yCm - t.rCm - top.topYAt(t.zCm), hole = buildFitPlan(c).rows.find((r) => r.key === 'tertiary').holeMm;
    rule(t.lenCm <= W - 2 * s && t.zCm < 0 && t.zCm > -D / 2 && gap >= 0 && gap < 1 && t.yCm + t.rCm <= H - s, 'третинна труба не між стінками або не впритул над бафлем ззаду'); rule(Math.abs(Math.min(tube.wCm, tube.hCm) - 2 * Math.PI * t.rCm) < 0.06 && hole === Math.round(20 * t.rCm) + 1, 'третинна труба: інший діаметр або отвір у BOM');
    rule(2 * k.rCm === c.chimney.diameterCm && k.zCm - kz >= s - D / 2 && k.zCm + kz <= D / 2 - s, 'стільник не за розміром труби або не всередині печі'); rule(k.yCm + ky <= (bell ? bell.bottomCm : H - s) && [-kz, kz].every((z) => k.yCm - ky >= top.topYAt(k.zCm + z)), 'стільник не між бафлем і трубою');
    rule(Math.abs(gate.guideXCm - gate.gateWCm / 2) < gate.guideWCm / 2, 'напрямні не накривають край заслінки до дров');
    c.visibility.shields = true; const sheet = edges(meshesOf(c).find((m) => m.name === 'heatShield').pts.map(PLANE.front)); rule(sheet[2] <= 3 && sheet[3] >= 0.75 * H && sheet[3] <= H, 'боковий екран не на висоту стінки');
    if (port) rule(port.tubeZ[0] < -D / 2 && port.tubeZ[1] > -D / 2 && port.capZ[0] < port.tubeZ[0] && port.capZ[1] >= port.tubeZ[0] && port.yCm - port.rCm >= top.topYAt(s - D / 2), 'люк чистки не в панелі або не над бафлем');
  }
  ok(options > 40 && badR.length === 0, `Третинна труба, стільник, люк чистки, напрямні й екрани стоять на своїх місцях (${options} печей)`, JSON.stringify(badR.slice(0, 4)));
  const said = (list) => JSON.stringify(list.slice(0, 4)), many = `${cases.length} печей`;
  ok(numbers > 5000 && badN.length === 0, `Креслення в мм: усі числа на видах (${numbers}) збігаються з розкладками деталей (${many}, uk і en)`, said(badN));
  ok(lines > 2000 && badL.length === 0, `Креслення: кожна з ${lines} розмірних ліній починається й закінчується там, що й каже її число`, said(badL));
  ok(shapesSeen > 3000 && badP.length === 0, `Креслення: ${shapesSeen} намальованих деталей стоять там, де в 3D, і жодної важливої не пропущено (${many})`, said(badP));
  ok(badBox.length === 0, `Креслення: жоден напис не накладається на інший і не виходить за аркуш (${many}, uk і en)`, said(badBox));
  // Третинна труба: довжина в BOM і в 3D з однієї функції (раніше 3D зупинялося на 110 см). Стільник: розмір у BOM той самий, що в 3D і на кресленні.
  const wide = mk('ws6', (c) => { c.dimensions.widthCm = 140; c.combustion.tertiary.enabled = c.combustion.catalyst.enabled = true; }), row = (n) => buildBOM(wide, null, 'uk').parts.find((q) => q.name === n), tube = row('Третинна труба (tertiary)'), comb = row('Каталітичний стільник'), M3 = meshesOf(wide), size = (n, i) => { const v = M3.find((m) => m.own === n).pts.map((q) => q[i]); return Math.max(...v) - Math.min(...v); };
  ok(Math.abs(size('tertiaryTube', 0) - Math.max(tube.wCm, tube.hCm)) < 0.06 && Math.abs(size('catalystDisc', 0) - comb.wCm) < 0.06 && Math.abs(size('catalystDisc', 1) - comb.tCm) < 0.06, 'Третинна труба й стільник: у BOM і в 3D однакові розміри', JSON.stringify([size('tertiaryTube', 0), tube.wCm, tube.hCm, comb.wCm, comb.tCm]));
}
