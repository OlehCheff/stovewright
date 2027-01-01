// Різ: файл DXF, розкладка деталей по листах, і чи каже REPORT §5 та §11 ті самі числа.
// Лише цей файл: node tests/dxf.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, round, PLATE_PRESETS, mk, stoveCases, stoveMatrix, readApp, CODE_3D, CODE_BOM } from './helper.mjs';
import {
  defaultConfig, OPERATION_MODES, normalizeConfig, doorOpening, rearOutletLayout, shellLipCm, cleanoutPortLayout, primaryOvalLayout, airWashLayout,
  intakeSlideLayout, bottomIntakeGeometry, applyModelPreset, validateConfig, applyModePreset,
} from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { bomGeometry, buildBOM, bomToCsv, buildDXFExport, buildDXF } from '../js/bom.js';
import {
  SHEET_LEN_MM, SHEET_WID_MM, SHEET_MARGIN_MM, PART_GAP_MM, SHEET_PITCH_GAP_MM, HOLE_EDGE_MIN_MM, ELLIPSE_SEGMENTS, buildCutLayout,
} from '../js/cutlayout.js';
import * as SF from '../js/safety.js';
import { SAFETY_DXF_NOTE, SAFETY_DXF_UNTESTED } from '../js/i18n.js';

// Числа з розкладки, які потім звіряємо з текстом REPORT.
const facts = {}, cases = stoveCases(), matrixCfgs = stoveMatrix();

const parse = (dxf) => {
  const lines = dxf.split('\n');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i], lines[i + 1]]);
  const ents = [], layers = []; let sec = null, cur = null;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === '0' && v === 'SECTION') { sec = pairs[i + 1] && pairs[i + 1][1]; cur = null; i++; continue; }
    if (c === '0' && v === 'ENDSEC') { sec = null; cur = null; continue; }
    if (!sec) continue;
    if (c === '0') {
      cur = null;
      if (sec === 'TABLES' && v === 'LAYER') { cur = { type: 'LAYER' }; layers.push(cur); }
      if (sec === 'ENTITIES') { cur = { type: v }; ents.push(cur); }
      continue;
    }
    if (cur) cur[c] = v;
  }
  return { lines, pairs, ents, layers };
};
const ALLOWED_LAYERS = ['CUT', 'HOLE', 'MARK', 'SHEET', 'NOTE'];
const ptsOf = (es) => es.flatMap((e) => [[+e['10'], +e['20']], [+e['11'], +e['21']]]);
// Перевірки розкладки (без DOM): поля, проміжки, отвори всередині деталі й попарно окремо.
const boxOfFeature = (f) => (f.type === 'circle' ? { x0: f.cx - f.r, x1: f.cx + f.r, y0: f.cy - f.r, y1: f.cy + f.r }
  : f.type === 'ellipse' ? { x0: f.cx - f.rx, x1: f.cx + f.rx, y0: f.cy - f.ry, y1: f.cy + f.ry }
    : { x0: f.cx - f.w / 2, x1: f.cx + f.w / 2, y0: f.cy - f.h / 2, y1: f.cy + f.h / 2 });
// Лінія згину (type 'line', не отвір): паралельна краю, від краю до краю деталі, відступ від паралельних кромок щонайменше 2 мм.
const bendLineOk = (f, p) => {
  const near = (a, b) => Math.abs(a - b) <= 1e-3;
  if (near(f.y1, f.y2)) return near(Math.min(f.x1, f.x2), p.xMm) && near(Math.max(f.x1, f.x2), p.xMm + p.wMm) && f.y1 >= p.yMm + 2 && f.y1 <= p.yMm + p.hMm - 2;
  return near(f.x1, f.x2) && near(Math.min(f.y1, f.y2), p.yMm) && near(Math.max(f.y1, f.y2), p.yMm + p.hMm) && f.x1 >= p.xMm + 2 && f.x1 <= p.xMm + p.wMm - 2;
};
// Вимоги до листа - ЛІТЕРАЛИ (лист 1250 x 2500, поле 10, проміжок 10, крок аркушів 3000 = 2500 + 500, перемичка отвору 2 мм, еліпс - 72-кутник),
// а не константи модуля: інакше помилкова зміна константи змінила б і розкладку, і її перевірку.
const SHEET_REF = { lenMm: 2500, widMm: 1250, marginMm: 10, gapMm: 10, pitchGapMm: 500 }, HOLE_MIN = 2, ELL_N = 72;
const layoutBad = (name, layout, ref = layout.sheet) => {
  const bad = []; const { lenMm: L, widMm: W, marginMm: M, gapMm: G, pitchGapMm: PG } = ref;
  layout.sheets.forEach((s, si) => {
    if (s.x0 !== si * (L + PG) || s.y0 !== 0) bad.push(`${name}:sheet-origin`);
    if (s.index !== si + 1 || s.wMm !== L || s.hMm !== W) bad.push(`${name}:sheet-geometry`);
    if (si > 0 && !(s.tMm >= layout.sheets[si - 1].tMm)) bad.push(`${name}:sheet-order`);
    const ps = s.placements;
    if (s.usedAreaMm2 !== ps.reduce((t, q) => t + q.wMm * q.hMm, 0)) bad.push(`${name}:used-area`);
    for (const p of ps) {
      if (p.tMm !== s.tMm) bad.push(`${name}:thickness-mix #${p.no}`);
      if (p.xMm < s.x0 + M - 1e-6 || p.xMm + p.wMm > s.x0 + L - M + 1e-6 || p.yMm < M - 1e-6 || p.yMm + p.hMm > W - M + 1e-6) bad.push(`${name}:bounds ${p.label}`);
      const fb = p.features.filter((f) => f.type !== 'line').map(boxOfFeature);
      if (!p.features.filter((f) => f.type === 'line').every((f) => bendLineOk(f, p))) bad.push(`${name}:bend-line ${p.label}`);
      fb.forEach((b, i) => {
        if (b.x0 < p.xMm + HOLE_MIN - 1e-6 || b.x1 > p.xMm + p.wMm - HOLE_MIN + 1e-6 || b.y0 < p.yMm + HOLE_MIN - 1e-6 || b.y1 > p.yMm + p.hMm - HOLE_MIN + 1e-6) bad.push(`${name}:hole-outside ${p.label}`);
        for (let j = i + 1; j < fb.length; j++) {
          const c = fb[j];
          if (!(b.x1 + HOLE_MIN <= c.x0 + 1e-6 || c.x1 + HOLE_MIN <= b.x0 + 1e-6 || b.y1 + HOLE_MIN <= c.y0 + 1e-6 || c.y1 + HOLE_MIN <= b.y0 + 1e-6)) bad.push(`${name}:hole-overlap ${p.label}`);
        }
      });
    }
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      const gx = Math.max(b.xMm - (a.xMm + a.wMm), a.xMm - (b.xMm + b.wMm)), gy = Math.max(b.yMm - (a.yMm + a.hMm), a.yMm - (b.yMm + b.hMm));
      if (Math.max(gx, gy) < G - 1e-6) bad.push(`${name}:gap ${a.label}/${b.label}`);
    }
  });
  return bad;
};
const SLOT_N = 74; // щілина із заокругленими кінцями: 2 × 36 відрізків півкіл + 2 прямі
const holeCounts = (layout) => {
  const fs = layout.sheets.flatMap((s) => s.placements.flatMap((p) => p.features));
  return { circles: fs.filter((f) => f.type === 'circle').length, lines: 4 * fs.filter((f) => f.type === 'rect').length + ELL_N * fs.filter((f) => f.type === 'ellipse').length + SLOT_N * fs.filter((f) => f.type === 'slot').length };
};
// Орієнтація й поворот. 'long': довга сторона деталі вздовж листа (X). 'tall': довга сторона вздовж Y, якщо вона вміщується в Y з полями
// (<= 1230 мм), інакше як 'long'. Поворот завжди чистий: 90 градусів за годинниковою стрілкою (не дзеркало), u' = v, v' = W - u (W - початкова
// ширина). Кожен розкладений отвір - образ отвору вхідної деталі за цим поворотом (чи тотожністю); решту відкинуто з попередженням FEATURE_*.
// Перевірка не користується кодом cutlayout.js: лише вхідними деталями (parts) і виходом розкладки.
const rotationBad = (name, parts, layout) => {
  const bad = [], near = (a, b) => Math.abs(a - b) <= 5e-4;
  for (const p of layout.sheets.flatMap((s) => s.placements)) {
    const bp = parts.find((q) => q.no === p.no), w0 = Math.round(bp.wCm * 10), h0 = Math.round(bp.hCm * 10);
    const standing = layout.orient === 'tall' && Math.max(w0, h0) <= 1230;
    if (standing ? p.hMm < p.wMm : p.wMm < p.hMm) bad.push(`${name}:orient-rule ${p.label}`);
    if (p.rotated ? !(p.wMm === h0 && p.hMm === w0 && w0 !== h0) : !(p.wMm === w0 && p.hMm === h0)) bad.push(`${name}:rotated-flag ${p.label}`);
    const dropped = layout.warnings.filter((w) => w.no === p.no && /^FEATURE_/.test(w.code)).length;
    if (p.features.length !== bp.features.length - dropped) bad.push(`${name}:feature-count ${p.label}`);
    const used = new Set();
    for (const f of p.features) {
      const i = bp.features.findIndex((g, k) => {
        if (used.has(k) || g.key !== f.key || g.type !== f.type) return false;
        if (g.type === 'line') { // обидва кінці лінії - той самий поворот (u, v) -> (v, w0 - u)
          const at = (u, v) => (p.rotated ? [p.xMm + v, p.yMm + w0 - u] : [p.xMm + u, p.yMm + v]);
          const [ax, ay] = at(g.x1Mm, g.y1Mm), [bx, by] = at(g.x2Mm, g.y2Mm);
          return near(f.x1, ax) && near(f.y1, ay) && near(f.x2, bx) && near(f.y2, by);
        }
        const cx = p.rotated ? p.xMm + g.cyMm : p.xMm + g.cxMm, cy = p.rotated ? p.yMm + w0 - g.cxMm : p.yMm + g.cyMm;
        if (!near(f.cx, cx) || !near(f.cy, cy)) return false;
        if (g.type === 'circle') return near(f.r, g.rMm);
        if (g.type === 'ellipse') return near(f.rx, p.rotated ? g.ryMm : g.rxMm) && near(f.ry, p.rotated ? g.rxMm : g.ryMm);
        return near(f.w, p.rotated ? g.hMm : g.wMm) && near(f.h, p.rotated ? g.wMm : g.hMm);
      });
      if (i < 0) bad.push(`${name}:feature-map ${p.label}/${f.key}`); else used.add(i);
    }
  }
  return bad;
};
// Склад не залежить від політики: кількості, площа (за wMm x hMm, а не за areaCm2), унікальні мітки, список «не ріжеться».
const conserveBad = (name, parts, layout) => {
  const bad = [], sp = parts.filter((p) => p.cutFromSheet), pl = layout.sheets.flatMap((s) => s.placements);
  if (pl.length + layout.oversize.length !== sp.reduce((s, p) => s + p.qty, 0)) bad.push(`${name}:qty`);
  if (Math.abs(layout.totals.placedAreaMm2 + layout.totals.oversizeAreaMm2 - sp.reduce((s, p) => s + Math.round(p.wCm * 10) * Math.round(p.hCm * 10) * p.qty, 0)) > 0.5) bad.push(`${name}:area`);
  if (new Set(pl.map((p) => p.label)).size !== pl.length) bad.push(`${name}:labels`);
  if (layout.notCut.length !== parts.length - sp.length) bad.push(`${name}:notCut`);
  return bad;
};
// orient: не задано - шлях застосунку (buildDXF, політика 'auto'); 'long' | 'tall' - примусова політика (buildDXFExport з opts).
const checkDxf = (name, cfg, orient) => {
  const bad = [];
  const opts = orient ? { orient } : {};
  const { text, layout } = buildDXFExport(cfg, opts);
  const dxf = orient ? text : buildDXF(cfg, 'uk');
  const bom = buildBOM(cfg, null, 'en');
  const { lines, pairs, ents, layers } = parse(dxf);
  if (orient ? dxf !== buildDXFExport(cfg, opts).text : (dxf !== buildDXF(cfg, 'en') || dxf !== text || dxf !== buildDXF(cfg, 'uk'))) bad.push(`${name}:uk!=en/determinism`);
  if (orient ? layout.orient !== orient : !['long', 'tall'].includes(layout.orient)) bad.push(`${name}:orient(${layout.orient})`);
  if (!/^[\x20-\x7E\n]+$/.test(dxf) || dxf.includes('%')) bad.push(`${name}:non-ascii`);
  if (lines.length % 2 !== 0 || !pairs.every(([c]) => /^\d+$/.test(c))) bad.push(`${name}:pairs`);
  // Структура R12: $ACADVER = AC1009; розділи HEADER, TABLES, ENTITIES по порядку, кожен закритий ENDSEC; таблиці закриті ENDTAB, число записів = коду 70 (LTYPE 1, LAYER 5);
  // запис типу лінії має коди 2, 70, 3, 72, 73, 40; кожен шар має колір (62) і тип лінії (6) CONTINUOUS; кольори шарів - літерали (за ними цех може зіставляти режими різу).
  {
    const secs = [], tabs = []; let open = null, tab = null, ver = null;
    pairs.forEach(([c, v], i) => {
      if (c === '9' && v === '$ACADVER') ver = pairs[i + 1].join('=');
      if (c !== '0') return;
      if (v === 'SECTION') { if (open) bad.push(`${name}:section-nested`); open = pairs[i + 1][1]; secs.push(open); }
      else if (v === 'ENDSEC') { if (!open) bad.push(`${name}:endsec-orphan`); open = null; }
      else if (v === 'TABLE') { if (tab) bad.push(`${name}:table-nested`); tab = { n: pairs[i + 1][1], c: +pairs[i + 2][1], r: 0 }; tabs.push(tab); }
      else if (v === 'ENDTAB') { if (!tab) bad.push(`${name}:endtab-orphan`); tab = null; }
      else if (tab && (v === 'LTYPE' || v === 'LAYER')) tab.r++;
    });
    if (ver !== '1=AC1009' || open || tab || secs.join() !== 'HEADER,TABLES,ENTITIES' || tabs.map((t) => `${t.n}:${t.c}:${t.r}`).join() !== 'LTYPE:1:1,LAYER:5:5') bad.push(`${name}:structure`);
    const lt = pairs.findIndex(([c, v], i) => c === '0' && v === 'LTYPE' && i > 1 && pairs[i - 1][0] === '70' && pairs[i - 2][1] === 'LTYPE'), rec = [];
    if (lt > 0) for (let k = lt + 1; k < pairs.length && pairs[k][0] !== '0'; k++) rec.push(pairs[k][0]);
    if (lt < 0 || rec.join() !== '2,70,3,72,73,40' || !layers.every((l) => l['6'] === 'CONTINUOUS') || layers.map((l) => `${l['2']}:${l['62']}`).join() !== 'CUT:1,HOLE:5,MARK:3,SHEET:8,NOTE:2') bad.push(`${name}:ltype-layer-records`);
    facts.layerColors = layers.map((l) => `${l['2']}:${l['62']}`).join();
  }
  const head = pairs.slice(0, 4).map((p) => p.join('='));
  if (head.join('|') !== `999=${SAFETY_DXF_NOTE}|999=${SAFETY_DXF_UNTESTED}|0=SECTION|2=HEADER`) bad.push(`${name}:head(${head.join('|')})`);
  if (pairs.filter(([c]) => c === '999').length !== 2) bad.push(`${name}:comments`);
  const tail = pairs.slice(-2).map((p) => p.join('='));
  if (tail.join('|') !== '0=ENDSEC|0=EOF' || !dxf.endsWith('EOF')) bad.push(`${name}:tail`);
  // Таблиця шарів: 70=5 і п'ять визначень; кожен використаний шар оголошено.
  const li = pairs.findIndex((p, i) => p[0] === '2' && p[1] === 'LAYER' && pairs[i - 1] && pairs[i - 1][1] === 'TABLE');
  if (li < 0 || pairs[li + 1].join('=') !== '70=5' || layers.length !== 5 || layers.map((l) => l['2']).join() !== ALLOWED_LAYERS.join()) bad.push(`${name}:layer-table`);
  const used = new Set(ents.map((e) => e['8']));
  if (![...used].every((l) => ALLOWED_LAYERS.includes(l)) || !['CUT', 'MARK', 'SHEET', 'NOTE'].every((l) => used.has(l))) bad.push(`${name}:layers(${[...used]})`);
  if (!ents.every((e) => ['LINE', 'CIRCLE', 'TEXT'].includes(e.type))) bad.push(`${name}:entity-types`);
  if (!ents.every((e) => e['30'] === '0.000' && (e.type !== 'LINE' || e['31'] === '0.000'))) bad.push(`${name}:z`);
  const note = ents.filter((e) => e.type === 'TEXT' && e['8'] === 'NOTE');
  const top = (e) => +e['20'] + +e['40'];
  if (note.map((e) => e['1']).join('|') !== `${SAFETY_DXF_NOTE}|${SAFETY_DXF_UNTESTED}` || !(top(note[0]) < 0 && top(note[1]) < +note[0]['20'])) bad.push(`${name}:note`);
  const cutLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'CUT');
  const holeLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'HOLE'), holeCircles = ents.filter((e) => e.type === 'CIRCLE');
  const sheetLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'SHEET');
  if (!holeCircles.every((e) => e['8'] === 'HOLE')) bad.push(`${name}:circle-layer`);
  const bendLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'MARK');
  const marks = ents.filter((e) => e.type === 'TEXT' && e['8'] === 'MARK');
  const partMarks = marks.filter((e) => +e['20'] >= 0), svc = marks.filter((e) => +e['20'] < 0);
  const placements = layout.sheets.flatMap((s) => s.placements);
  // Усе, що ріжеться чи позначає лист, лежить при y >= 0; нотатка й службові рядки - при y < 0 (поза листами).
  if (![...cutLines, ...holeLines, ...holeCircles, ...sheetLines, ...bendLines].every((e) => +e['20'] >= 0 && (e['21'] === undefined || +e['21'] >= 0))) bad.push(`${name}:negative-y`);
  if (svc.some((e) => top(e) >= +note.at(-1)['20']) || partMarks.length + svc.length !== marks.length) bad.push(`${name}:service-position`);
  if (cutLines.length !== 4 * placements.length || partMarks.length !== placements.length || sheetLines.length !== 4 * layout.sheets.length) bad.push(`${name}:counts(${cutLines.length}/${placements.length})`);
  // Контур кожного аркуша у файлі = прямокутник [x0, x0 + 2500] x [0, 1250]; підпис - над ним (y = 1270): номер, товщина, кількість деталей.
  const sheetTexts = ents.filter((e) => e.type === 'TEXT' && e['8'] === 'SHEET');
  if (sheetTexts.length !== layout.sheets.length) bad.push(`${name}:sheet-labels`);
  layout.sheets.forEach((s, k) => {
    const sp = ptsOf(sheetLines.slice(4 * k, 4 * k + 4)), sx = sp.map((q) => q[0]), sy = sp.map((q) => q[1]), st = sheetTexts[k];
    if (Math.min(...sx) !== k * 3000 || Math.max(...sx) !== k * 3000 + 2500 || Math.min(...sy) !== 0 || Math.max(...sy) !== 1250) bad.push(`${name}:sheet-outline ${k + 1}`);
    if (!st || st['1'] !== `SHEET ${k + 1} T${s.tMm} MM ${s.stainless ? 'STAINLESS ' : ''}2500X1250 PARTS ${s.placements.length}` || +st['10'] !== k * 3000 || +st['20'] !== 1270) bad.push(`${name}:sheet-label ${k + 1}`);
  });
  const hc = holeCounts(layout);
  if (holeCircles.length !== hc.circles || holeLines.length !== hc.lines) bad.push(`${name}:holes(${holeCircles.length}/${holeLines.length} vs ${hc.circles}/${hc.lines})`);
  // Геометрія отворів у ТЕКСТІ файлу = геометрія розкладки (а не лише кількість і «вершина всередині деталі»): центр і радіус кіл; прямокутник - замкнений контур із 4 ліній,
  // межі якого = центр +- половина розміру; еліпс - ELL_N замкнених відрізків з вершинами в точках 0, 5, ... градусів (перша праворуч від центра, півосі rx, ry).
  // Лінії HOLE йдуть у порядку features деталей (прямокутник - 4 лінії, еліпс - ELL_N). Допуск 6e-4 мм: значення у файлі округлені до 3 знаків.
  {
    const T = 6e-4, feats = placements.flatMap((p) => p.features);
    const circ = feats.filter((f) => f.type === 'circle'), got = holeCircles.map((e) => [+e['10'], +e['20'], +e['40']]);
    if (got.length !== circ.length || circ.some((f, i) => Math.abs(got[i][0] - f.cx) > T || Math.abs(got[i][1] - f.cy) > T || Math.abs(got[i][2] - f.r) > T)) bad.push(`${name}:hole-circles`);
    let at = 0;
    // Лінії згину - LINE на шарі MARK (не HOLE: це не різ) у порядку features деталей, плюс один службовий рядок INFO про них.
    const bends = feats.filter((q) => q.type === 'line');
    if (bendLines.length !== bends.length || bends.some((f, i) => { const e = bendLines[i]; return !e || [['10', f.x1], ['20', f.y1], ['11', f.x2], ['21', f.y2]].some(([c, v]) => Math.abs(+e[c] - v) > T); })) bad.push(`${name}:bend-lines`);
    if (svc.filter((e) => e['1'] === 'INFO A LINE ON LAYER MARK IS A BEND LINE: MARK IT, DO NOT CUT.').length !== (bends.length ? 1 : 0)) bad.push(`${name}:bend-info`);
    for (const f of feats.filter((q) => ['rect', 'ellipse', 'slot'].includes(q.type))) {
      const n = f.type === 'rect' ? 4 : f.type === 'slot' ? SLOT_N : ELL_N, seg = holeLines.slice(at, at + n); at += n;
      if (f.type === 'slot') {
        // Замкнений контур: кожна вершина - на відстані r від осьового відрізка щілини, габарит = w × h.
        const r = Math.min(f.w, f.h) / 2, ex = f.w / 2 - r, ey = f.h / 2 - r, xs = seg.map((e) => +e['10']), ys = seg.map((e) => +e['20']);
        const onEdge = seg.every((e) => { const dx = Math.max(0, Math.abs(+e['10'] - f.cx) - ex), dy = Math.max(0, Math.abs(+e['20'] - f.cy) - ey); return Math.abs(Math.hypot(dx, dy) - r) <= 2 * T; });
        const closed = seg.length === n && seg.every((e, k) => Math.abs(+e['11'] - +seg[(k + 1) % n]['10']) <= T && Math.abs(+e['21'] - +seg[(k + 1) % n]['20']) <= T);
        if (!onEdge || !closed || [Math.min(...xs) - f.cx + f.w / 2, Math.max(...xs) - f.cx - f.w / 2, Math.min(...ys) - f.cy + f.h / 2, Math.max(...ys) - f.cy - f.h / 2].some((v) => Math.abs(v) > 2 * T)) bad.push(`${name}:hole-slot ${f.key}`);
      } else if (f.type === 'rect') {
        const pts = ptsOf(seg), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), want = [f.cx - f.w / 2, f.cx + f.w / 2, f.cy - f.h / 2, f.cy + f.h / 2];
        const loop = seg.length === 4 && seg.every((e, k) => Math.abs(+e['11'] - +seg[(k + 1) % 4]['10']) <= T && Math.abs(+e['21'] - +seg[(k + 1) % 4]['20']) <= T && (Math.abs(+e['10'] - +e['11']) <= T || Math.abs(+e['20'] - +e['21']) <= T));
        if (!loop || [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].some((v, j) => Math.abs(v - want[j]) > T)) bad.push(`${name}:hole-rect ${f.key}`);
      } else {
        const vx = (k) => f.cx + f.rx * Math.cos((2 * Math.PI * (k % n)) / n), vy = (k) => f.cy + f.ry * Math.sin((2 * Math.PI * (k % n)) / n);
        if (seg.length !== n || !seg.every((e, k) => Math.abs(+e['10'] - vx(k)) <= T && Math.abs(+e['20'] - vy(k)) <= T && Math.abs(+e['11'] - vx(k + 1)) <= T && Math.abs(+e['21'] - vy(k + 1)) <= T)) bad.push(`${name}:hole-ellipse ${f.key}`);
      }
    }
    if (at !== holeLines.length) bad.push(`${name}:hole-lines-order`);
  }
  // Файл відповідає розкладці: контур k-ї деталі = її габарит.
  placements.forEach((p, k) => {
    const pts = ptsOf(cutLines.slice(4 * k, 4 * k + 4));
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    if (Math.abs(Math.min(...xs) - p.xMm) > 5e-4 || Math.abs(Math.max(...xs) - (p.xMm + p.wMm)) > 5e-4 || Math.abs(Math.min(...ys) - p.yMm) > 5e-4 || Math.abs(Math.max(...ys) - (p.yMm + p.hMm)) > 5e-4) bad.push(`${name}:cut-bbox ${p.label}`);
  });
  for (const e of holeLines) for (const q of ptsOf([e])) if (!placements.some((p) => q[0] >= p.xMm && q[0] <= p.xMm + p.wMm && q[1] >= p.yMm && q[1] <= p.yMm + p.hMm)) { bad.push(`${name}:hole-vertex-outside`); break; }
  bad.push(...layoutBad(name, layout, SHEET_REF), ...rotationBad(name, bom.parts, layout));
  if (Object.keys(SHEET_REF).some((k) => layout.sheet[k] !== SHEET_REF[k])) bad.push(`${name}:sheet-consts`);
  // Склад: сума qty = розкладено + більше за лист; площа зберігається; мітки = номери BOM.
  const sheetParts = bom.parts.filter((p) => p.cutFromSheet);
  const wantQty = sheetParts.reduce((s, p) => s + p.qty, 0);
  if (placements.length + layout.oversize.length !== wantQty) bad.push(`${name}:qty`);
  const wantArea = sheetParts.reduce((s, p) => s + Math.round(p.wCm * 10) * Math.round(p.hCm * 10) * p.qty, 0);
  if (Math.abs(layout.totals.placedAreaMm2 + layout.totals.oversizeAreaMm2 - wantArea) > 0.5) bad.push(`${name}:area`);
  const labels = partMarks.map((e) => e['1']);
  if (new Set(labels).size !== labels.length || labels.join() !== placements.map((p) => p.label).join()) bad.push(`${name}:labels`);
  // Мітка стоїть УСЕРЕДИНІ контуру своєї деталі (мітки й деталі йдуть в одному порядку; ширина тексту - 0.8 висоти на символ).
  partMarks.forEach((mk, k) => {
    const pl = placements[k], mx = +mk['10'], my = +mk['20'], mh = +mk['40'];
    if (!pl || mx < pl.xMm || my < pl.yMm || mx + 0.8 * mh * mk['1'].length > pl.xMm + pl.wMm + 0.05 || my + mh > pl.yMm + pl.hMm + 0.05) bad.push(`${name}:mark-outside ${mk['1']}`);
    // Напис у файлі = напис розкладки (положення й висота); над ним і під ним лишається щонайменше 2 мм (деталь заввишки від 7 мм: смуга коміра 7 мм не має напису на нижньому контурі).
    if (pl && (Math.abs(mx - pl.markX) > 5e-4 || Math.abs(my - pl.markY) > 5e-4 || Math.abs(mh - pl.markH) > 5e-4)) bad.push(`${name}:mark-geom ${mk['1']}`);
    if (pl && pl.hMm >= 7 && (my - pl.yMm < 2 - 1e-6 || pl.yMm + pl.hMm - (my + mh) < 2 - 1e-6)) bad.push(`${name}:mark-clearance ${mk['1']}`);
    // Лінія згину не проходить крізь напис своєї деталі.
    if (pl && pl.features.some((f) => f.type === 'line' && Math.min(f.x1, f.x2) < mx + 0.8 * mh * mk['1'].length && Math.max(f.x1, f.x2) > mx && Math.min(f.y1, f.y2) < my + mh && Math.max(f.y1, f.y2) > my)) bad.push(`${name}:mark-on-bend ${mk['1']}`);
  });
  for (const lb of labels) {
    const mm = /^#(\d+)(?:-(\d+))?$/.exec(lb); const bp = mm && bom.parts[+mm[1] - 1];
    if (!bp || bp.no !== +mm[1] || !bp.cutFromSheet || (bp.qty === 1) !== (mm[2] === undefined) || (mm[2] !== undefined && !(+mm[2] >= 1 && +mm[2] <= bp.qty))) bad.push(`${name}:label ${lb}`);
  }
  // Усе, що не ріжеться з листа, має службовий рядок INFO #N.
  // Рядок INFO: номер, кількість, причина, розмір і товщина в мм, АНГЛІЙСЬКА назва (кирилицю dxfAscii вирізав би, лишився б порожній хвіст).
  for (const bp of bom.parts.filter((p) => !p.cutFromSheet)) {
    const infos = svc.filter((e) => e['1'].startsWith(`INFO #${bp.no} `)), nm = SF.dxfAscii(bp.name);
    const want = SF.dxfAscii(`INFO #${bp.no} x${bp.qty} ${bp.kind === 'sheet' ? 'nonmetal' : bp.kind} ${Math.round(bp.wCm * 10)}x${Math.round(bp.hCm * 10)} t${bp.tMm} mm - ${bp.name.replace(/Ø/g, 'D').replace(/×/g, 'x').replace(/°/g, ' deg').replace(/[—–]/g, '-')}`);
    if (infos.length !== 1 || !nm || infos[0]['1'] !== want) bad.push(`${name}:info #${bp.no}`);
  }
  if (layout.notCut.length !== bom.parts.length - sheetParts.length) bad.push(`${name}:notCut`);
  if (svc.filter((e) => e['1'] === 'INFO UNITS MM. SHEET 2500X1250. MARGIN 10 GAP 10. NO KERF COMPENSATION, NO LEAD-INS. NUMBERS = BOM NO. SIMPLE SHELF LAYOUT, NOT OPTIMISED.').length !== 1) bad.push(`${name}:units-line`);
  if (!bom.parts.every((p, i) => p.no === i + 1)) bad.push(`${name}:bom-no`);
  // Отвори за описом BOM.
  const feat = (bp, key) => bp.features.filter((f) => f.key === key);
  const g = bomGeometry(cfg), intake = bottomIntakeGeometry(cfg);
  const back = bom.parts.find((p) => p.name.startsWith('Back panel')), floor = bom.parts.find((p) => p.name === 'Bottom'), under = bom.parts.find((p) => /below door/.test(p.name)), plate = bom.parts.find((p) => /slotted face plate/.test(p.name));
  if (!back || !floor || !under) bad.push(`${name}:named-parts`);
  else {
    const cl = cleanoutPortLayout(cfg, g.steelCm), frame = cfg.baffle.type === 'frame'; // рама з труби: люка чистки немає
    if ((frame && cl) || (!frame && !g.isRear && !cl && name !== 'big') || feat(back, 'cleanout').length !== (cl ? 1 : 0) || feat(back, 'rearOutlet').length !== (g.isRear ? 1 : 0)) bad.push(`${name}:back-features`);
    if (g.isRear && Math.abs(feat(back, 'rearOutlet')[0].rMm - g.sleeve.holeCm * 5) > 0.01) bad.push(`${name}:rearOutlet-r`);
    if (g.isRear && !(back.note || '').includes(`hole D${round(g.sleeve.holeCm * 10, 0)} mm`)) bad.push(`${name}:rearOutlet-note`);
    if (feat(floor, 'floorWindow').length !== 2) bad.push(`${name}:floor-windows`);
    if (feat(under, 'primaryOval').length !== 2) bad.push(`${name}:primary-ovals`);
    if (intake.buildable ? !plate || feat(plate, 'intakeSlot').length !== 1 : !!plate) bad.push(`${name}:intake-slot`);
    // Координати: центр і розміри з формул config.js (тих самих, що в 3D), а не з самого BOM; допуск 0.001 мм - округлення до 3 знаків.
    const near = (a, b) => Math.abs(a - b) <= 0.001;
    const po = primaryOvalLayout(cfg, g.steelCm), up = (y) => (y - g.steelCm) * 10; // стінки стоять на дні
    const co = feat(back, 'cleanout')[0], ro = feat(back, 'rearOutlet')[0], ov = feat(under, 'primaryOval');
    if (cl && (!co || !near(co.cxMm, back.wCm * 5) || !near(co.cyMm, up(cl.yCm)) || !near(co.rMm, cl.rCm * 10))) bad.push(`${name}:cleanout-pos`);
    if (g.isRear && (!ro || !near(ro.cxMm, back.wCm * 5) || !near(ro.cyMm, up(g.rl.yCm)) || !near(ro.rMm, g.sleeve.holeCm * 5))) bad.push(`${name}:rearOutlet-pos`);
    if (ov.length !== 2 || !ov.every((f) => near(f.cyMm, up(po.yCm)) && (cfg.door.type === 'tube' ? f.type === 'slot' && near(f.wMm, po.ovalWCm * 10) && near(f.hMm, po.ovalHCm * 10) : f.type === 'ellipse' && near(f.rxMm, po.ovalWCm * 5) && near(f.ryMm, po.ovalHCm * 5))) || !near(ov[0].cxMm, under.wCm * 5 - po.xCm * 10) || !near(ov[1].cxMm, under.wCm * 5 + po.xCm * 10)) bad.push(`${name}:primaryOval-pos`);
    if (intake.buildable) {
      const fw = feat(floor, 'floorWindow'), isl = feat(plate, 'intakeSlot')[0];
      if (fw.length !== 2 || !fw.every((f) => f.type === 'rect' && near(f.cyMm, (intake.holeZ + g.d / 2 + shellLipCm(g.steelCm)) * 10) && near(f.wMm, intake.holeW * 10) && near(f.hMm, intake.holeDepth * 10)) || !near(fw[0].cxMm, floor.wCm * 5 - intake.riserX * 10) || !near(fw[1].cxMm, floor.wCm * 5 + intake.riserX * 10)) bad.push(`${name}:floorWindow-pos`);
      if (!isl || !near(isl.cxMm, intakeSlideLayout(intake).slotX * 10) || !near(isl.cyMm, plate.hCm * 5) || !near(isl.wMm, intake.slotW * 10) || !near(isl.hMm, intake.slotH * 10)) bad.push(`${name}:intakeSlot-pos`);
    }
  }
  // На парних деталях (2 шт.) дозволено лише один круглий отвір під вісь air-wash: обидві копії однакові (друга перевертається).
  const lid = bom.parts.find((p) => /^Top/.test(p.name)), fh = lid && feat(lid, 'flueHole');
  if (!lid || fh.length !== (g.isRear ? 0 : 1) || (fh[0] && (Math.abs(fh[0].cxMm - lid.wCm * 5) > 0.001 || Math.abs(fh[0].cyMm - (g.chimZ + g.d / 2 + shellLipCm(g.steelCm)) * 10) > 0.001 || Math.abs(fh[0].rMm - g.sleeve.holeCm * 5) > 0.001))) bad.push(`${name}:lid-hole`);
  const rodHoleOnly = (p) => p.qty === 2 && p.features.length === 1 && p.features[0].key === 'airWashRod' && p.features[0].type === 'circle';
  // Притиски скла (дверцята з труби): два отвори симетрично від середини й лінія згину вздовж усієї деталі.
  const clipOnly = (p) => p.qty === 2 && p.features.map((f) => f.key).join() === 'clipHole,clipHole,clipBend' && Math.abs(p.features[0].cxMm + p.features[1].cxMm - p.wCm * 10) < 0.01 && p.features[0].cyMm === p.features[1].cyMm;
  const stripClip = (p) => p.name === 'Door — glass clips' && p.features.map((f) => f.key).join() === 'clipHole' && Math.abs(p.features[0].cxMm - p.wCm * 5) < 0.01;
  if (bom.parts.some((p) => p.features.length && p.qty !== 1 && !rodHoleOnly(p) && !clipOnly(p) && !stripClip(p)) || bom.parts.some((p) => !p.cutFromSheet && p.features.length)) bad.push(`${name}:feature-qty`);
  // Air-wash: щілина в панелі над дверцятами, отвори під вісь у боковинах печі та боковинках козирка й лінія згину
  // козирка - за формулами config.js.
  {
    const wa = airWashLayout(cfg, g.steelCm), { openingTop } = doorOpening(cfg, g.steelCm), near = (a, b) => Math.abs(a - b) <= 0.001;
    const over = bom.parts.find((p) => /above door/.test(p.name)), sideRow = bom.parts.find((p) => p.name === 'Side panel (L/R)'), washRow = bom.parts.find((p) => p.name === 'Air-wash hood — side plates (L/R)');
    const hoodRow = bom.parts.find((p) => p.name === 'Air-wash hood (bent)');
    const slot = over && feat(over, 'airWashSlot'), sh = sideRow && feat(sideRow, 'airWashRod'), wh = washRow && feat(washRow, 'airWashRod'), bl = hoodRow && feat(hoodRow, 'airWashBend');
    if (!slot || slot.length !== 1 || slot[0].type !== 'rect' || !near(slot[0].cxMm, over.wCm * 5) || !near(slot[0].cyMm, (wa.slotYCm - openingTop) * 10) || !near(slot[0].wMm, wa.slotWCm * 10) || !near(slot[0].hMm, wa.slotHCm * 10)) bad.push(`${name}:airWashSlot-pos`);
    if (!sh || sh.length !== 1 || sideRow.qty !== 2 || !near(sh[0].cxMm, (shellLipCm(g.steelCm) + g.steelCm + wa.rodBackCm) * 10) || !near(sh[0].cyMm, (wa.rodYCm - g.steelCm) * 10) || !near(sh[0].rMm, wa.holeRCm * 10)) bad.push(`${name}:side-rod-pos`);
    if (!wh || wh.length !== 1 || washRow.qty !== 2 || !near(wh[0].cxMm, wa.rodBackCm * 10) || !near(wh[0].cyMm, (wa.rodYCm - wa.hoodBottomY) * 10) || !near(wh[0].rMm, wa.holeRCm * 10)) bad.push(`${name}:hood-rod-pos`);
    // Лінія згину: через усю ширину козирка за hoodBendCm від краю заготовки, що приварюється до панелі; це не отвір.
    if (!bl || bl.length !== 1 || hoodRow.qty !== 1 || hoodRow.features.length !== 1 || bl[0].type !== 'line' || !near(bl[0].x1Mm, 0) || !near(bl[0].x2Mm, hoodRow.wCm * 10) || !near(bl[0].y1Mm, wa.hoodBendCm * 10) || !near(bl[0].y2Mm, wa.hoodBendCm * 10) || !near(bl[0].y1Mm, 22.393)) bad.push(`${name}:bend-line-pos`);
    if (!hoodRow || placements.filter((q) => q.no === hoodRow.no).some((q) => q.features.filter((f) => f.type === 'line').length !== 1) || (placements.every((q) => q.no !== hoodRow.no) && !layout.oversize.some((o) => o.no === hoodRow.no))) bad.push(`${name}:bend-line-dropped`);
    // Коли над дверцятами є місце (щілина й вісь у межах корпусу), жоден із цих отворів не пропущено в розкладці жодної копії.
    const fits = wa.aboveDoorOk && wa.rodYCm + wa.holeRCm + 0.2 <= cfg.dimensions.heightCm;
    for (const [row, key] of [[over, 'airWashSlot'], [sideRow, 'airWashRod'], [washRow, 'airWashRod']]) {
      if (!row) continue;
      const pl = placements.filter((q) => q.no === row.no), has = pl.length === row.qty && pl.every((q) => q.features.filter((f) => f.key === key).length === 1);
      const warned = layout.warnings.some((w) => w.no === row.no && w.key === key), big = layout.oversize.some((o) => o.no === row.no);
      if (!big && (fits ? !has || warned : !has && !warned)) bad.push(`${name}:${key}-dropped #${row.no}`);
    }
    if (!wa.aboveDoorOk && !/does not fit above the door/.test(hoodRow.note)) bad.push(`${name}:slot-no-room-silent`);
  }
  // З листа ріжуться листові деталі з металом і розгортки (прапорець flat, лише для kind 'tube'); профілі, труби, планки й покупні - ні.
  if (!bom.parts.every((p) => Number.isFinite(p.tMm) && typeof p.flat === 'boolean' && (!p.flat || p.kind === 'tube') && p.cutFromSheet === ((p.kind === 'sheet' || p.flat) && /steel|stainless/.test(p.mat)))) bad.push(`${name}:cutFromSheet`);
  return { bad, layout };
};
const bad = [];
const checked = [];
for (const [name, cfg] of Object.entries(cases)) { const r = checkDxf(name, cfg); bad.push(...r.bad); checked.push([name, r.layout]); }
ok(bad.length === 0, `DXF: ASCII, 999 першим, 5 шарів у TABLES, LINE/CIRCLE/TEXT, NOTE поза листами (y < 0), поля й проміжки, отвори, мітки = номери BOM, uk = en - ${Object.keys(cases).length} конфігів`, JSON.stringify(bad.slice(0, 6)));
// Нова конструкція: прототип, а також рама й дверцята з труби на найменшій і найбільшій моделі - той самий розбір файлу, 5 режимів x 2 виходи.
{
  const badNew = []; let n = 0;
  for (const pn of ['ws3p', 'ws1', 'ws10']) for (const mode of OPERATION_MODES) for (const outlet of ['top', 'rear']) {
    const c0 = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), pn), mode);
    c0.chimney.outlet = outlet; c0.baffle.type = 'frame'; c0.door.type = 'tube';
    badNew.push(...checkDxf(`${pn}+new/${mode}/${outlet}`, designInternals(normalizeConfig(c0))).bad); n++;
  }
  ok(n === 30 && badNew.length === 0, `DXF: ті самі інваріанти для порожнистого бафля й дверцят із труби, ${n} конфігів`, JSON.stringify(badNew.slice(0, 6)));
}

const matrixBad = []; const overlapKeys = []; let matrixCount = 0; let maxSheets = 0;
for (const { pn, outlet, label, cfg } of matrixCfgs) {
  const r = checkDxf(label, cfg);
  matrixBad.push(...r.bad); matrixCount++; maxSheets = Math.max(maxSheets, r.layout.totals.sheetCount);
  for (const w of r.layout.warnings) overlapKeys.push(`${pn}/${outlet}:${w.code}:${w.key || ''}`);
}
ok(matrixCount === 100 && matrixBad.length === 0, `DXF: інваріанти на матриці ${matrixCount} конфігів (10 пресетів x 5 режимів x 2 виходи)`, JSON.stringify(matrixBad.slice(0, 6)));
facts.overlap = overlapKeys.length;
ok(overlapKeys.length === 0, 'DXF: на матриці жодного попередження про отвори (люк чистки, якому немає місця поруч із заднім виходом, просто не ставиться)', JSON.stringify(overlapKeys.slice(0, 3)));
// Найменша перемичка отвір-край на матриці відносно товщини листа (числа для REPORT §11). Отвір під вісь air-wash у боковинках козирка - 2 мм
// на листі 3 мм (рівно поріг cutlayout); решта отворів - не менше 1.0 товщини (вікна днища нижнього входу). Поріг 2 мм на листі 8 мм - лише 0.25.
// Лінія згину козирка - не отвір, у перемичках не рахується.
{
  const fb = (f) => (f.type === 'circle' ? [f.cxMm - f.rMm, f.cxMm + f.rMm, f.cyMm - f.rMm, f.cyMm + f.rMm] : f.type === 'ellipse' ? [f.cxMm - f.rxMm, f.cxMm + f.rxMm, f.cyMm - f.ryMm, f.cyMm + f.ryMm] : [f.cxMm - f.wMm / 2, f.cxMm + f.wMm / 2, f.cyMm - f.hMm / 2, f.cyMm + f.hMm / 2]);
  let minRatio = Infinity, nFeat = 0, rodMm = Infinity, rodRatio = Infinity; const where = new Set();
  for (const m of matrixCfgs) for (const p of buildBOM(m.cfg, null, 'en').parts) {
    if (!p.cutFromSheet) continue;
    const W = Math.round(p.wCm * 10), H = Math.round(p.hCm * 10);
    for (const f of p.features.filter((q) => q.type !== 'line')) {
      const [x0, x1, y0, y1] = fb(f), webMm = Math.min(x0, y0, W - x1, H - y1), r = webMm / p.tMm; nFeat++;
      if (p.name === 'Air-wash hood — side plates (L/R)') { rodMm = Math.min(rodMm, webMm); rodRatio = Math.min(rodRatio, r); continue; }
      if (r < minRatio - 1e-9) { minRatio = r; where.clear(); }
      if (Math.abs(r - minRatio) < 1e-9) where.add(`${p.name}/${f.key}`);
    }
  }
  facts.web = { minRatio: round(minRatio, 3), where: [...where].sort(), ratio8: HOLE_MIN / 8, rodMm: round(rodMm, 3), rodRatio: round(rodRatio, 3), nFeat };
  ok(nFeat > 600 && facts.web.minRatio === 1.083 && facts.web.where.join() === 'Door — glass clips/clipHole' && facts.web.ratio8 === 0.25 && facts.web.rodMm === HOLE_MIN && facts.web.rodRatio === 0.667,
    `DXF: на матриці (${nFeat} отворів) перемичка отвір-край: отвір під вісь у боковинках козирка air-wash - ${facts.web.rodMm} мм (рівно поріг, ${facts.web.rodRatio} товщини), решта отворів - щонайменше ${facts.web.minRatio} товщини (притиски скла); поріг ${HOLE_MIN} мм на листі 8 мм - ${facts.web.ratio8} товщини`, JSON.stringify(facts.web));
}
const steel8 = (() => { const c0 = normalizeConfig(clone(defaultConfig)); c0.materials.steelThicknessMm = 8; return designInternals(c0); })();
const r8 = checkDxf('steel8', steel8);
ok(r8.bad.length === 0 && r8.layout.sheets.some((s) => s.tMm === 8), 'DXF: сталь 8 мм дає окремі аркуші 8 мм', JSON.stringify(r8.bad.slice(0, 3)));
// Найбільша піч: задня панель більша за лист - явне попередження, а не мовчазне обрізання.
const bigL = checked.find(([n]) => n === 'big')[1];
const bigDxf = buildDXF(cases.big);
ok(bigL.oversize.length >= 1 && bigL.oversize.every((o) => o.hMm > 1230 || o.wMm > 2480) && bigL.warnings.some((w) => w.code === 'OVERSIZE') && /\nWARN #\d+ does not fit sheet 2500x1250/.test(bigDxf), 'DXF: деталь більша за лист не малюється, а дає WARN у файлі й записується в oversize', JSON.stringify(bigL.oversize));
// Чисті тести buildCutLayout.
const mkPart = (o) => ({ no: 1, name: 'P', qty: 1, kind: 'sheet', mat: 'steel', cutFromSheet: true, wCm: 10, hCm: 10, tCm: 0.5, tMm: 5, features: [], ...o });
const bigPart = buildCutLayout([mkPart({ name: 'Big', qty: 2, wCm: 300, hCm: 140 })]);
ok(bigPart.oversize.length === 2 && bigPart.sheets.length === 0 && bigPart.warnings.filter((w) => w.code === 'OVERSIZE').length === 2 && bigPart.totals.placedParts === 0 && bigPart.warnings[0].text.startsWith('WARN #1-1 ') && bigPart.warnings[1].text.startsWith('WARN #1-2 '), 'buildCutLayout: 2 копії деталі більше за лист -> 2 oversize, 0 аркушів, WARN за кожну');
const fitsEdge = buildCutLayout([mkPart({ wCm: 248, hCm: 123 })]), noFit = buildCutLayout([mkPart({ wCm: 248.1, hCm: 123 })]), noFitRot = buildCutLayout([mkPart({ wCm: 123.1, hCm: 248 })]);
ok(fitsEdge.sheets.length === 1 && fitsEdge.oversize.length === 0 && noFit.oversize.length === 1 && noFitRot.oversize.length === 1, 'buildCutLayout: межа вміщення 2480 x 1230 (поле 10 мм з кожного боку)');
const small = buildCutLayout(Array.from({ length: 2 }, (_, i) => mkPart({ no: i + 1, qty: 4, wCm: 15, hCm: 10 })), { lenMm: 400, widMm: 300 });
ok(small.sheets.length === 2 && small.sheets.every((s) => s.placements.length === 4) && layoutBad('small', small).length === 0 && small.sheets[1].x0 === 900, 'buildCutLayout: перенесення на новий аркуш (лист 400 x 300, 8 деталей 150 x 100 -> 2 аркуші), поля й проміжки', JSON.stringify(layoutBad('small', small).slice(0, 3)));
const mixed = buildCutLayout([mkPart({ no: 1, tMm: 5 }), mkPart({ no: 2, tMm: 3, tCm: 0.3 }), mkPart({ no: 3, tMm: 5 })]);
ok(mixed.sheets.length === 2 && mixed.sheets[0].tMm === 3 && mixed.sheets[1].tMm === 5 && mixed.sheets[1].placements.length === 2 && layoutBad('mixed', mixed).length === 0, 'buildCutLayout: різні товщини - окремі аркуші за зростанням товщини');
const noT = buildCutLayout([mkPart({ tMm: NaN })]);
ok(noT.sheets.length === 0 && noT.warnings.length === 1 && noT.warnings[0].code === 'NO_THICKNESS', 'buildCutLayout: деталь без товщини не потрапляє на лист, є попередження');
// Поворот 90 градусів за годинниковою стрілкою: деталь 100 x 300 мм з отвором (u, v) = (20, 100) -> (v, W - u) = (100, 80).
const rot = buildCutLayout([mkPart({ wCm: 10, hCm: 30, features: [{ key: 'cleanout', type: 'circle', cxMm: 20, cyMm: 100, rMm: 10 }, { key: 'primaryOval', type: 'rect', cxMm: 60, cyMm: 200, wMm: 20, hMm: 40 }] })]);
const rp = rot.sheets[0].placements[0];
ok(rp.rotated && rp.wMm === 300 && rp.hMm === 100 && rp.xMm === 10 && rp.yMm === 10 && rp.features[0].cx === 110 && rp.features[0].cy === 90 && rp.features[0].r === 10 && rp.features[1].cx === 210 && rp.features[1].cy === 50 && rp.features[1].w === 40 && rp.features[1].h === 20, 'buildCutLayout: поворот на 90 градусів (чистий поворот, без дзеркала) переносить отвори та міняє місцями розміри прямокутника', JSON.stringify(rp.features));
const ovl = buildCutLayout([mkPart({ wCm: 30, hCm: 20, features: [{ key: 'rearOutlet', type: 'circle', cxMm: 100, cyMm: 100, rMm: 40 }, { key: 'cleanout', type: 'circle', cxMm: 100, cyMm: 150, rMm: 34 }, { key: 'floorWindow', type: 'rect', cxMm: 290, cyMm: 100, wMm: 40, hMm: 20 }] })]);
ok(ovl.sheets[0].placements[0].features.map((f) => f.key).join() === 'rearOutlet' && ovl.warnings.map((w) => `${w.code}:${w.key}`).join() === 'FEATURE_OVERLAP:cleanout,FEATURE_OUTSIDE:floorWindow', 'buildCutLayout: отвір, що перекриває інший чи виходить за деталь, не ріжеться й не зсувається, є попередження (пріоритет у заднього виходу)', JSON.stringify(ovl.warnings));
ok(SHEET_LEN_MM === 2500 && SHEET_WID_MM === 1250 && SHEET_MARGIN_MM === 10 && PART_GAP_MM === 10 && SHEET_PITCH_GAP_MM === 500 && HOLE_EDGE_MIN_MM === 2 && ELLIPSE_SEGMENTS === 72, 'cutlayout.js: сталі константи - лист 1250 x 2500 мм, поле й проміжок 10 мм, крок аркушів 3000 мм (2500 + 500), перемичка отвору 2 мм, еліпс 72 сегменти');
// Еліпс як багатокутник (у R12 немає сутності ELLIPSE): найбільший овал primary матриці (півосі 60 x 15 мм) відхиляється від справжнього еліпса менш ніж на 0.06 мм;
// 36-кутник давав 0.22 мм, а допуск ISO 2768-m для розмірів 30..120 мм - ±0.3 мм (майже весь запас). Відхилення рахується щільною вибіркою точок еліпса проти відрізків.
{
  const dev = (rx, ry, N) => {
    const v = (k) => [rx * Math.cos((2 * Math.PI * k) / N), ry * Math.sin((2 * Math.PI * k) / N)];
    let worst = 0;
    for (let i = 0; i < 2000; i++) {
      const a = (2 * Math.PI * i) / 2000, p = [rx * Math.cos(a), ry * Math.sin(a)];
      let best = Infinity;
      for (let k = 0; k < N; k++) {
        const A = v(k), B = v(k + 1), dx = B[0] - A[0], dy = B[1] - A[1], t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / (dx * dx + dy * dy)));
        best = Math.min(best, Math.hypot(p[0] - A[0] - t * dx, p[1] - A[1] - t * dy));
      }
      worst = Math.max(worst, best);
    }
    return worst;
  };
  let mxRx = 0, mxRy = 0;
  for (const m of matrixCfgs) for (const p of buildBOM(m.cfg, null, 'en').parts) for (const f of p.features) if (f.type === 'ellipse') { mxRx = Math.max(mxRx, f.rxMm); mxRy = Math.max(mxRy, f.ryMm); }
  const N_OLD = 36, d72 = dev(mxRx, mxRy, ELL_N), d36 = dev(mxRx, mxRy, N_OLD), up = (v) => Math.ceil(v * 100 - 1e-9) / 100;
  facts.ellipse = { rx: mxRx, ry: mxRy, n: ELL_N, nOld: N_OLD, d72: up(d72), d36: up(d36) };
  ok(mxRx === 60 && mxRy === 15 && d72 < 0.06 && d36 > 0.2 && d36 < 0.22 && d72 < d36 / 3, `DXF: найбільший овал primary матриці (півосі ${mxRx} x ${mxRy} мм) як ${ELL_N}-кутник відхиляється від еліпса на ${d72.toFixed(3)} мм (менше 0.06 мм), 36-кутник давав б ${d36.toFixed(3)} мм`, JSON.stringify(facts.ellipse));
}
// Поріг перемички: 2 мм ще можна, 1.9 мм вже ні (краї деталі 100 x 100 мм, коло r = 10 мм); так само між двома отворами.
{
  const circ = (cx, cy, key = 'cleanout') => ({ key, type: 'circle', cxMm: cx, cyMm: cy, rMm: 10 });
  const kept = (...fs) => buildCutLayout([mkPart({ wCm: 10, hCm: 10, features: fs })]).sheets[0].placements[0].features.length;
  ok(kept(circ(12, 50)) === 1 && kept(circ(11.9, 50)) === 0 && kept(circ(88, 50)) === 1 && kept(circ(88.1, 50)) === 0 && kept(circ(50, 12)) === 1 && kept(circ(50, 11.9)) === 0 && kept(circ(50, 88)) === 1 && kept(circ(50, 88.1)) === 0, 'buildCutLayout: перемичка отвір-край рівно 2 мм (2.0 мм приймається, 1.9 мм - попередження) з усіх чотирьох боків');
  ok(kept(circ(30, 50, 'rearOutlet'), circ(52, 50)) === 2 && kept(circ(30, 50, 'rearOutlet'), circ(51.9, 50)) === 1 && kept(circ(30, 50, 'rearOutlet'), circ(30, 72)) === 2 && kept(circ(30, 50, 'rearOutlet'), circ(30, 71.9)) === 1, 'buildCutLayout: перемичка отвір-отвір рівно 2 мм по обох осях');
  ok(kept(circ(NaN, 50)) === 0 && kept({ key: 'cleanout', type: 'circle', cxMm: 50, cyMm: 50, rMm: NaN }) === 0, 'buildCutLayout: отвір з NaN у координатах чи радіусі не ріжеться (попередження), а не потрапляє у файл');
}
const rnd = buildCutLayout([mkPart({ wCm: 12.37, hCm: 5.57 })]).sheets[0].placements[0];
ok(rnd.wMm === 124 && rnd.hMm === 56, 'buildCutLayout: розмір у мм округлюється до найближчого (а не відкидається): 12.37 x 5.57 см -> 124 x 56 мм');
{
  const cfg65 = clone(cases.default); cfg65.materials.steelThicknessMm = 6.5;
  const b65 = buildBOM(cfg65, null, 'en'), lay65 = buildCutLayout(b65.parts);
  ok(b65.parts[0].tCm === 0.65 && b65.parts[0].tMm === 6.5 && lay65.sheets.some((sh) => sh.tMm === 6.5) && !lay65.sheets.some((sh) => sh.tMm === 7), 'BOM: tMm береться з неокругленої товщини (6.5 мм), у CSV - 0.65 см, а не 0.7, аркуші за tMm');
}
// Чужий вхід: некоректні розміри чи кількість не дають ні NaN у файлі, ні нульової деталі, ні мовчазного зникнення - лише WARN.
const badIn = buildCutLayout([mkPart({ no: 1, wCm: NaN }), mkPart({ no: 2, hCm: 0 }), mkPart({ no: 3, wCm: -5 }), mkPart({ no: 4, hCm: Infinity }), mkPart({ no: 5, qty: NaN }), mkPart({ no: 6, qty: 0 }), mkPart({ no: 7, qty: undefined }), mkPart({ no: 8 })]);
ok(badIn.sheets.length === 1 && badIn.totals.placedParts === 1 && badIn.sheets[0].placements[0].no === 8 && badIn.oversize.length === 0
  && badIn.warnings.map((w) => `${w.code}:${w.no}`).join() === 'BAD_SIZE:1,BAD_SIZE:2,BAD_SIZE:3,BAD_SIZE:4,BAD_QTY:5,BAD_QTY:6,BAD_QTY:7' && badIn.warnings.every((w) => /^WARN #\d+ skipped \(bad (size|quantity)\)$/.test(w.text)),
'buildCutLayout: NaN, нуль, від\'ємні й нескінченні розміри та кількість NaN, 0, undefined - деталь не розкладається, а дає BAD_SIZE / BAD_QTY', JSON.stringify(badIn.warnings));
// Дробова кількість округлюється до найближчого цілого (2.6 -> 3 копії, 0.9 -> 1 копія), а менша за 0.5 після округлення стає нулем і дає BAD_QTY.
{
  const fq = buildCutLayout([mkPart({ no: 1, qty: 2.6 }), mkPart({ no: 2, qty: 0.9 }), mkPart({ no: 3, qty: 0.4 })]);
  ok(fq.sheets.flatMap((s) => s.placements).map((p) => p.label).sort().join() === '#1-1,#1-2,#1-3,#2' && fq.warnings.map((w) => `${w.code}:${w.no}`).join() === 'BAD_QTY:3',
    'buildCutLayout: дробова кількість округлюється до найближчого цілого (2.6 - три копії #1-1...#1-3, 0.9 - одна #2), 0.4 дає BAD_QTY', JSON.stringify(fq.sheets.flatMap((s) => s.placements).map((p) => p.label)));
}
// Задній вихід: центр кола в BOM = rl.yCm; у файлі - у повернутій системі координат (u' = v, v' = W - u) при політиці 'long' (задня панель
// 700 x 950 мм повертається, довга сторона вздовж листа) і без повороту при 'tall' (950 мм <= 1230, деталь стоїть як є).
{
  const cR = (() => { const c0 = normalizeConfig(clone(defaultConfig)); c0.chimney.outlet = 'rear'; return designInternals(c0); })();
  const bomR = buildBOM(cR, null, 'en'), gR = bomGeometry(cR);
  const backR = bomR.parts.find((p) => p.name.startsWith('Back panel')), ro = backR.features.find((f) => f.key === 'rearOutlet');
  const backOf = (lay) => { const pl = lay.sheets.flatMap((s) => s.placements).find((p) => p.no === backR.no); return { pl, fo: pl.features.find((f) => f.key === 'rearOutlet') }; };
  const { pl, fo } = backOf(buildDXFExport(cR, { orient: 'long' }).layout);
  ok(gR.rl.fits && Math.abs(ro.cyMm - (gR.rl.yCm - gR.steelCm) * 10) < 0.01 && Math.abs(ro.cxMm - backR.wCm * 5) < 0.01 && pl.rotated && Math.abs(fo.cx - (pl.xMm + ro.cyMm)) < 0.01 && Math.abs(fo.cy - (pl.yMm + backR.wCm * 10 - ro.cxMm)) < 0.01, "DXF ('long'): виріз заднього виходу на заданій висоті (rl.yCm від низу печі) по центру ширини, у файлі - після повороту деталі", JSON.stringify({ ro, fo }));
  const tl = backOf(buildDXFExport(cR, { orient: 'tall' }).layout);
  ok(!tl.pl.rotated && tl.pl.wMm === Math.round(backR.wCm * 10) && tl.pl.hMm === Math.round(backR.hCm * 10) && Math.abs(tl.fo.cx - (tl.pl.xMm + ro.cxMm)) < 0.01 && Math.abs(tl.fo.cy - (tl.pl.yMm + ro.cyMm)) < 0.01, "DXF ('tall'): задня панель стоїть без повороту, виріз заднього виходу в тих самих координатах, що в BOM", JSON.stringify({ ro, fo: tl.fo }));
}
// Мала піч із заднім виходом: комір не вміщується - валідатор дає помилку, а DXF не малює виріз виходу й пише WARN під нотаткою.
{
  const cT = (() => { const c0 = normalizeConfig(clone(defaultConfig)); Object.assign(c0.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c0.materials.steelThicknessMm = 3; c0.chimney.outlet = 'rear'; return designInternals(c0); })();
  facts.noRoomCode = (validateConfig(cT).errors.find((e) => e.code === 'REAR_OUTLET_NO_ROOM') || {}).code;
  const eT = buildDXFExport(cT), backT = eT.layout.sheets.flatMap((sh) => sh.placements).find((pl) => pl.name.startsWith('Back panel'));
  ok(!rearOutletLayout(cT).fits && validateConfig(cT).errors.some((e) => e.code === 'REAR_OUTLET_NO_ROOM') && eT.layout.warnings.some((w) => w.code === 'FEATURE_OUTSIDE' && w.key === 'rearOutlet') && /\nWARN #\d+ feature rearOutlet skipped \(outside the part\)\n/.test(eT.text) && backT && !backT.features.some((f) => f.key === 'rearOutlet'), 'DXF: у малій печі із заднім виходом (комір не вміщується) валідатор дає REAR_OUTLET_NO_ROOM, а DXF не малює виріз виходу й пише WARN', JSON.stringify(eT.layout.warnings));
}
// Єдине джерело координат: 3D і BOM беруть їх з config.js.
{
  const clSrc = readApp('js/cutlayout.js');
  const cfgD = designInternals(normalizeConfig(clone(defaultConfig))), sc = cfgD.materials.steelThicknessMm / 10;
  const clamp01 = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const po = primaryOvalLayout(cfgD, sc), dO = doorOpening(cfgD, sc);
  ok(cleanoutPortLayout(cfgD, sc).rCm === 3.4 && po.yCm === clamp01(dO.openingBottom * 0.45, sc * 3, 20) && po.xCm === dO.openingW * 0.2, 'config.js: primaryOvalLayout дає ті самі значення, що були в 3D');
  ok(/cleanoutPortLayout\(cfg, steelT\)/.test(CODE_3D) && /primaryOvalLayout\(cfg, steelT\)/.test(CODE_3D) && /cleanoutPortLayout\(cfg, steelCm\)/.test(CODE_BOM) && /primaryOvalLayout\(cfg, steelCm\)/.test(CODE_BOM), '3D і список деталей беруть координати люка чистки й овалів primary з config.js');
  ok(!/\b(Date|document|window|localStorage)\b|Math\.random/.test(clSrc.replace(/\/\/.*$/gm, '')) && !/^import /m.test(clSrc), 'js/cutlayout.js: чистий модуль без DOM, часу, випадковості й імпортів');
}
// CSV: перший стовпчик «№» = номер рядка BOM = мітка в DXF.
for (const l of ['uk', 'en']) {
  const bomC = buildBOM(cases.default, null, l), csv = bomToCsv(bomC, l).split('\n');
  ok(csv[0].startsWith(l === 'en' ? 'No,Part,' : '№,Деталь,') && bomC.parts.every((p, i) => csv[i + 1].startsWith(`${i + 1},`) && p.no === i + 1), `BOM CSV ${l}: перший стовпчик «№» = 1..${bomC.parts.length} за порядком рядків BOM`);
}
ok(SF.safetyDxfNotes().length === 2 && SF.safetyDxfNotes().every((s) => /^[\x20-\x7E]+$/.test(s) && !/%/.test(s) && s.length < 255), 'safetyDxfNotes(): друковний ASCII без %, довжина в межах рядка DXF R12 (255)');
ok(SF.dxfAscii('A%%dб\nB\r\nC') === 'Ad B C' && SF.dxfAscii('Привіт') === '' && SF.dxfAscii('  x  ') === 'x', 'dxfAscii: кирилиця, переноси й % не потрапляють у значення DXF (інакше ламають пари код/значення)');

// ======================= Фаза 4, раунд 2: розгортки з листа, заслінка primary, орієнтація «довгою стороною» / «стоячи» =======================
const normName = (s) => s.replace(/Ø\d+(\.\d+)?/g, 'Ø..');
const sheetsByT = (lay) => { const o = {}; for (const s of lay.sheets) o[s.tMm] = (o[s.tMm] || 0) + 1; return o; };

// ---- (1) Розгортки з листа: прапорець flat. Рішення по КОЖНІЙ назві рядка kind 'tube' і 'bar' (таблиця рішень у REPORT §11, тест документів звіряє
// її з цими списками). Діаметр у назві стерто (Ø15 -> Ø..). Тип kind розгортки лишається 'tube': у CSV стовпчик «Тип» не змінюється.
// Рішення власника (раунд 3): з листа ріжеться все, крім труб, - труби купують готовими (flue bell - теж труба, за назвою).
const FLAT_NAMES = ['Комір димоходу', 'Комір заднього виходу'];
const PIPE_NAMES = ['Внутрішня димова труба (flue bell)', 'Димохід Ø.. см', 'Димохід Ø.. см — підйом', 'Димохід Ø.. см — вертикаль', 'Горизонтальний патрубок', 'Горизонталь до стінного димоходу'];
const NOT_FLAT_NAMES = [...PIPE_NAMES, 'Secondary стояки (Л/П)', 'Secondary перемички до труби (Л/П)', 'Secondary труба впоперек (SS)', 'Третинна труба (tertiary)', 'Нижній вхід — канал поздовжній', 'Нижній вхід — колектор поперечний', 'Нижній вхід — прокладки напрямних', 'Ніжки 50×50',
  'Дверцята — планки рами гориз. (верх/низ)', 'Дверцята — планки рами верт. (Л/П)', 'Підставка петлі', 'Кріплення ручки дверцят', 'Засувка дверцят (клямка)', 'Зачіп засувки на корпусі', 'Екран — втулка', 'Уголки бафля (Л/П, 2 шт)', 'Вісь air-wash заслінки (пруток Ø..)', 'Air-wash ручка заслінки', 'Напрямні primary-заслінки (Л/П)', 'Упор primary-заслінки (нижній)',
  'Дверцята — труба рами гориз. (верх/низ)', 'Дверцята — труба рами верт. (Л/П)', 'Дверцята — ручка (пруток Ø..)', 'Дверцята — упор важеля (пруток Ø..)', 'Бафль — стояк (Л/П)', 'Бафль — бокова труба (Л/П)', 'Бафль — передня труба з отворами'];
facts.flatNames = FLAT_NAMES; facts.notFlatNames = NOT_FLAT_NAMES;
{
  const flatCfgs = [
    ...Object.values(cases), ...matrixCfgs.map((m) => m.cfg),
    mk((c) => { c.chimney.route = 'wall'; }), mk((c) => { c.chimney.route = 'wall'; c.chimney.outlet = 'rear'; }), mk((c) => { c.combustion.tertiary.enabled = true; }),
    mk((c) => { c.combustion.catalyst.enabled = true; }), mk((c) => { c.visibility.shields = true; }), mk((c) => { c.visibility.shields = true; c.chimney.outlet = 'rear'; }),
    mk((c) => { c.secondaryAir.bottomIntake = false; }), mk((c) => { c.dimensions.legHeightCm = 0; }), mk((c) => { c.materials.steelThicknessMm = 8; }),
    mk((c) => { c.thermal.insulationThicknessCm = 0; c.thermal.baffleRefractoryThicknessCm = 0; }),
  ];
  const seenFlat = new Set(), seenNot = new Set(), badF = [], decisions = {};
  for (const cfg of flatCfgs) {
    for (const p of buildBOM(cfg, null, 'uk').parts) {
      if (typeof p.flat !== 'boolean' || (p.flat && p.kind !== 'tube') || p.cutFromSheet !== ((p.kind === 'sheet' || p.flat) && /сталь|нерж/.test(p.mat))) badF.push(`flag:${p.name}`);
      if (p.kind !== 'tube' && p.kind !== 'bar') continue;
      const nm = normName(p.name);
      if (p.flat ? !FLAT_NAMES.includes(nm) : !NOT_FLAT_NAMES.includes(nm)) badF.push(`decision:${nm}`);
      (p.flat ? seenFlat : seenNot).add(nm); decisions[nm] = { kind: p.kind, flat: p.flat };
      if (p.flat && (p.features.length !== 0 || !/сталь/.test(p.mat))) badF.push(`flat-part:${nm}`);
    }
  }
  facts.decisions = decisions;
  ok(badF.length === 0 && FLAT_NAMES.every((n) => seenFlat.has(n)) && NOT_FLAT_NAMES.every((n) => seenNot.has(n)),
    `BOM: розгортки з листа мають прапорець flat (kind лишається tube), решта труб і планок - ні: ${FLAT_NAMES.length} розгорток і ${NOT_FLAT_NAMES.length} профілів, труб і прутків у ${flatCfgs.length} конфігах (rear, wall, up, нижній вхід, tertiary, каталізатор, екрани); розгортка ріжеться й без отворів, kind sheet і метал - як раніше`, JSON.stringify([...new Set(badF)].slice(0, 6)));
  // Розбір рядка CSV з лапками (назви з комою, як «Уголки бафля (Л/П, 2 шт)», беруться в лапки).
  const csvCells = (ln) => {
    const cells = []; let cur = '', q = false;
    for (let i = 0; i < ln.length; i++) {
      const ch = ln[i];
      if (q) { if (ch === '"') { if (ln[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
    }
    return [...cells, cur];
  };
  for (const l of ['uk', 'en']) {
    const b = buildBOM(cases.default, null, l), csv = bomToCsv(b, l).split('\n'), wordT = l === 'en' ? 'tube' : 'труба', wordF = l === 'en' ? 'developed' : 'розгортка', wordS = l === 'en' ? 'sheet' : 'лист', wordB = l === 'en' ? 'bar' : 'планка';
    const typeOf = (p) => { const c = csvCells(csv[p.no]); return c.length === 12 && c[0] === String(p.no) ? c[6] : null; };
    ok(b.parts.filter((p) => p.flat).length === 1 && b.parts.filter((p) => p.kind === 'tube').every((p) => typeOf(p) === (p.flat ? wordF : wordT)) && b.parts.filter((p) => p.kind === 'sheet').every((p) => typeOf(p) === wordS) && b.parts.filter((p) => p.kind === 'bar').every((p) => typeOf(p) === wordB),
      `BOM CSV ${l}: стовпчик «Тип»: готові труби - «${wordT}», розгортки з листа - «${wordF}», листові - «${wordS}», планки - «${wordB}»`);
  }
  // Розгортки лежать на листах своєї товщини з мітками, без отворів, і не згадані рядками INFO (default; далі те саме по всій матриці).
  const dBom = buildBOM(cases.default, null, 'en'), dLay = checked.find(([n]) => n === 'default')[1], dPl = dLay.sheets.flatMap((s) => s.placements), dFlat = dBom.parts.filter((p) => p.flat), dTxt = buildDXF(cases.default);
  ok(dFlat.length === 1 && dFlat.every((p) => dPl.filter((q) => q.no === p.no).length === p.qty && dPl.filter((q) => q.no === p.no).every((q) => q.features.length === 0 && q.tMm === p.tMm) && !dTxt.includes(`\nINFO #${p.no} `)) && dLay.notCut.every((n) => !dFlat.some((p) => p.no === n.no)),
    'DXF: розгортка (default: комір) розкладена на листі своєї товщини, без отворів, і не згадані рядками INFO');
  // Перероблені вузли: заслінки, козирок air-wash і його боковинки - листові 3 мм (на козирку лише лінія згину); напрямні primary - планка (INFO).
  {
    const REDONE = ['Primary — 2 oval holes + gate', 'Air-wash hood (bent)', 'Air-wash hood — side plates (L/R)', 'Air-wash flap'];
    const rows = REDONE.map((n) => dBom.parts.find((p) => p.name === n)), guide = dBom.parts.find((p) => p.name === 'Primary gate guides (L/R)');
    // Отвори: під вісь air-wash у боковинках козирка, під ручку в заслінці primary; на козирку лише лінія згину.
    const holesWant = (p) => ({ 'Primary — 2 oval holes + gate': 'knobHole', 'Air-wash hood — side plates (L/R)': 'airWashRod', 'Air-wash hood (bent)': 'airWashBend' }[p.name] || '');
    ok(rows.every((p) => p && p.kind === 'sheet' && p.cutFromSheet && !p.flat && p.tMm === 3 && p.features.map((f) => f.key).join() === holesWant(p) && dPl.filter((q) => q.no === p.no).length === p.qty && dPl.filter((q) => q.no === p.no).every((q) => q.tMm === 3) && !dTxt.includes(`\nINFO #${p.no} `))
      && guide && guide.kind === 'bar' && guide.qty === 2 && !guide.cutFromSheet && dPl.every((q) => q.no !== guide.no) && dTxt.includes(`\nINFO #${guide.no} x2 bar `) && !dBom.parts.some((p) => p.name === 'Air-wash slit + flap' || /Air-wash shroud|Secondary air damper/.test(p.name)),
    'DXF: заслінка primary, козирок air-wash, 2 боковинки й заслінка ріжуться з листа 3 мм (отвір лише під вісь у боковинках, на козирку лише лінія згину); напрямні primary - планка (рядок INFO); старих смуги й коробки air-wash і засувки вторинного повітря немає');
  }
  // Труби не ріжуться (купуються готовими): жодна не лежить на листі, кожна має рядок INFO - default, задній вихід, маршрут «у стінний димохід».
  const pipeBad = [];
  for (const [label, cfg] of [['default', cases.default], ['rear', mk((c) => { c.chimney.outlet = 'rear'; })], ['wall', mk((c) => { c.chimney.route = 'wall'; })]]) {
    const bom = buildBOM(cfg, null, 'uk'), en = buildBOM(cfg, null, 'en').parts, lay = buildCutLayout(en), txt = buildDXF(cfg);
    const pipes = bom.parts.filter((p) => PIPE_NAMES.includes(normName(p.name)));
    if (pipes.length < 1) pipeBad.push(`${label}:no-pipes`);
    for (const p of pipes) if (p.flat || p.cutFromSheet || lay.sheets.some((sh) => sh.placements.some((q) => q.no === p.no)) || !lay.notCut.some((q) => q.no === p.no) || !txt.includes(`\nINFO #${p.no} x${p.qty} tube `)) pipeBad.push(`${label}:${p.name}`);
  }
  ok(pipeBad.length === 0, 'DXF: труби (димохід, патрубок, горизонталь, flue bell) не ріжуться з листа - їх немає на аркушах, є рядки INFO (default, задній вихід, маршрут у стінний димохід)', JSON.stringify(pipeBad.slice(0, 5)));
  // Рядки INFO для покупних труб - те, за чим їх купують: товщина стінки 1,5 мм не округлюється до 2, а діаметр і переріз не губляться в ASCII.
  {
    const info = buildDXF(mk((c) => { c.combustion.tertiary.enabled = true; })).split('\n').filter((l) => /^INFO #\d+ /.test(l));
    const has = (re) => info.filter((l) => re.test(l)).length === 1;
    ok(has(/ t1\.5 mm - Secondary cross tube \(SS\)$/) && has(/ t1\.5 mm - Tertiary tube$/) && has(/ t3 mm - Flue D17\.5 cm$/) && has(/ t3 mm - Legs 50x50$/) && info.every((l) => !/ {2}/.test(l)),
      'DXF: у рядках INFO товщина труб 1,5 мм лишається 1.5, діаметр пишеться як D17.5, переріз як 50x50, без подвійних пробілів', JSON.stringify(info.filter((l) => /tube/i.test(l)).slice(0, 5)));
  }
  // Комір - 3 мм, як труба (рішення власника): серед товщин різу лише 3 мм і лист печі, окремого аркуша 4 мм немає.
  const SMALL_T = [[1.5, /притиски скла|підкладки під петлі/], [4, /^Дверцята — упори під скло|прокладки напрямних/]];
  const thickBad = [];
  for (const cfg of flatCfgs) {
    const parts = buildBOM(cfg, null, 'uk').parts, sheetMm = cfg.materials.steelThicknessMm;
    for (const p of parts) {
      if (/^Комір/.test(p.name) && (p.tCm !== 0.3 || p.tMm !== 3 || !p.flat)) thickBad.push(`collar ${p.tCm}`);
      if (p.cutFromSheet && p.tMm !== 3 && !SMALL_T.some(([t, re]) => p.tMm === t && re.test(p.name)) && Math.abs(p.tMm - sheetMm) > 0.051) thickBad.push(`${p.name} ${p.tMm}`);
    }
  }
  ok(thickBad.length === 0, `DXF: комір димоходу 3 мм, як труба; у ${flatCfgs.length} конфігах серед товщин різу лише 3 мм і лист печі (у дверцятах із труби дрібні деталі - 1,5 і 4 мм)`, JSON.stringify([...new Set(thickBad)].slice(0, 5)));
  const badP = [];
  for (const m of matrixCfgs) {
    const bom = buildBOM(m.cfg, null, 'en'), lay = buildCutLayout(bom.parts), pl = lay.sheets.flatMap((s) => s.placements);
    for (const p of bom.parts.filter((q) => q.flat)) if (pl.filter((q) => q.no === p.no).length + lay.oversize.filter((o) => o.no === p.no).length !== p.qty || lay.notCut.some((n) => n.no === p.no)) badP.push(`${m.label}:#${p.no}`);
  }
  ok(badP.length === 0, `DXF: у кожному з ${matrixCfgs.length} конфігів матриці всі копії кожної розгортки розкладені (чи в oversize) і жодна не лежить у списку «не ріжеться»`, JSON.stringify(badP.slice(0, 4)));
  // Довга розгортка: більша за лист не ділиться, а дає наявне попередження OVERSIZE і рядок WARN; решта файлу чинна. Комір Ø90 см існує
  // лише поза схемою (найбільший димохід 25 см): конфіг передано напряму.
  const longC = clone(cases.default); longC.chimney.diameterCm = 90;
  const eLong = buildDXFExport(longC), longParts = buildBOM(longC, null, 'en').parts, collarP = longParts.find((p) => p.name === 'Flue collar');
  const overR = eLong.layout.oversize.filter((o) => o.no === collarP.no), longMm = Math.round(collarP.wCm * 10);
  ok(collarP.flat && collarP.cutFromSheet && longMm > 2480 && overR.length === 1 && overR[0].wMm === longMm && overR[0].hMm === 60
    && eLong.layout.sheets.every((s) => s.placements.every((q) => q.no !== collarP.no)) && eLong.layout.warnings.filter((w) => w.code === 'OVERSIZE').length === 1
    && eLong.text.includes(`\nWARN #${collarP.no} does not fit sheet 2500x1250 (usable 2480x1230): ${longMm}x60 mm t3\n`) && layoutBad('collar90', eLong.layout, SHEET_REF).length === 0,
  'DXF: розгортка, довша за лист, не ділиться: oversize + WARN, решта файлу чинна', JSON.stringify([longMm, overR]));
  facts.longCollarMm = longMm;
  // Межі схеми (крайні значення беруться з normalizeConfig, а не з пам'яті): у крайніх комбінаціях (габарити, вихід, маршрут, димохід, патрубок), без теплових екранів і з ними,
  // жодна розгортка не перевищує лист; OVERSIZE дає задня панель (обидва її рядки), а з увімкненими екранами ще й задній тепловий екран.
  const lim = (v) => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: v, depthCm: v, heightCm: v }); Object.assign(c.chimney, { diameterCm: v, heightCm: v, connectorLengthCm: v }); return normalizeConfig(c); };
  const lo = lim(-1e9), hi = lim(1e9), Wb = [lo.dimensions.widthCm, hi.dimensions.widthCm], Db = [lo.dimensions.depthCm, hi.dimensions.depthCm], Hb = [lo.dimensions.heightCm, hi.dimensions.heightCm];
  const corners = [[Wb[0], Db[0], Hb[0]], [Wb[0], Db[1], Hb[1]], [Wb[1], Db[0], Hb[1]], [Wb[1], Db[1], Hb[0]], [Wb[1], Db[1], Hb[1]]], pipes = [hi, lo].map((b) => [b.chimney.diameterCm, b.chimney.heightCm, b.chimney.connectorLengthCm]);
  const exOver = { off: new Set(), on: new Set() }, exBad = [], shieldWhere = new Set(), backSizes = new Set(); let exCount = 0, exRuns = 0, exMax = 0, exMaxName = '', shield = null;
  for (const shields of [false, true]) for (const [w, d, h] of corners) for (const outlet of ['top', 'rear']) for (const route of ['up', 'wall']) for (const [cd, ch, cn] of pipes) {
    const cfg = mk((c) => { Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h }); Object.assign(c.chimney, { outlet, route, diameterCm: cd, heightCm: ch, connectorLengthCm: cn }); c.visibility.shields = shields; });
    const bom = buildBOM(cfg, null, 'uk'), lay = buildCutLayout(bom.parts); exRuns++; if (!shields) exCount++;
    for (const o of lay.oversize) {
      const bp = bom.parts[o.no - 1]; exOver[shields ? 'on' : 'off'].add(bp.name); if (bp.flat) exBad.push(`${w}x${d}x${h}/${outlet}/${route}: ${bp.name}`);
      if (/^Задня панель/.test(bp.name)) backSizes.add(`${Math.round(bp.wCm * 10)}x${Math.round(bp.hCm * 10)}`);
      if (bp.name === 'Тепловий екран — задній') { shield ={ wMm: Math.round(bp.wCm * 10), hMm: Math.round(bp.hCm * 10) }; shieldWhere.add(`${w}x${h}/${outlet}/${route}`); }
    }
    for (const p of bom.parts.filter((q) => q.flat)) { const len = Math.round(Math.max(p.wCm, p.hCm) * 10); if (len > exMax) { exMax = len; exMaxName = normName(p.name); } }
  }
  const backNames = 'Задня панель|Задня панель (виріз під задній вихід)';
  facts.extremes = {
    count: exCount, runs: exRuns, over: [...exOver.off].sort(), overShields: [...exOver.on].sort(), shield, shieldWhere: [...shieldWhere].sort(), backSizes: [...backSizes].sort(), maxFlatMm: exMax, maxFlatName: exMaxName, wHi: Wb[1], hHi: Hb[1],
    dims: `${Wb[0]}…${Wb[1]} × ${Db[0]}…${Db[1]} × ${Hb[0]}…${Hb[1]}`, dia: `${lo.chimney.diameterCm}…${hi.chimney.diameterCm}`, chH: `${lo.chimney.heightCm}…${hi.chimney.heightCm}`, conn: `${lo.chimney.connectorLengthCm}…${hi.chimney.connectorLengthCm}`,
  };
  ok(exBad.length === 0 && exCount === 40 && exRuns === 80 && [...exOver.off].sort().join('|') === backNames && [...exOver.on].sort().join('|') === `${backNames}|Тепловий екран — задній` && shield && shield.wMm === 1360 && shield.hMm === 1404 && facts.extremes.shieldWhere.join() === ['rear', 'top'].flatMap((o) => ['up', 'wall'].map((r) => `${Wb[1]}x${Hb[1]}/${o}/${r}`)).sort().join() && facts.extremes.backSizes.join() === `${Wb[1] * 10 - 10}x${Hb[1] * 10 - 10}` && exMax === 675 && exMaxName === 'Комір димоходу',
    `DXF: у ${exCount} крайніх комбінаціях меж схеми (габарити ${facts.extremes.dims}, вихід, маршрут, димохід Ø${facts.extremes.dia}, висота ${facts.extremes.chH}, патрубок ${facts.extremes.conn} см), без теплових екранів і з ними (${exRuns} прогонів), жоден flat не більший за лист (найдовша розгортка ${exMax} мм: ${exMaxName}); OVERSIZE дає задня панель, а з екранами ще й задній тепловий екран ${shield && shield.wMm} x ${shield && shield.hMm} мм`, JSON.stringify({ exBad: exBad.slice(0, 3), over: [...exOver.off], overShields: [...exOver.on], shield, exMax, exMaxName }));
  // Матриця з увімкненими тепловими екранами: теж жодної деталі більшої за лист (найбільший пресет 118 x 78 x 121 см, екрани влазять).
  facts.matrixShields = matrixCfgs.filter((m) => { const c = clone(m.cfg); c.visibility.shields = true; return buildCutLayout(buildBOM(c, null, 'en').parts).oversize.length > 0; }).length;
  ok(facts.matrixShields === 0, `DXF: у ${matrixCfgs.length} конфігах матриці з увімкненими тепловими екранами жодна деталь не більша за лист (OVERSIZE 0)`);
}

// ---- (3) Орієнтація: 'long' (довга сторона вздовж листа), 'tall' («стоячи»: довга сторона вздовж Y, якщо вміщується), 'auto' (краща з двох; при рівності 'long') ----
const mx = matrixCfgs.map((m) => { const parts = buildBOM(m.cfg, null, 'en').parts; return { ...m, parts, L: buildCutLayout(parts, { orient: 'long' }), T: buildCutLayout(parts, { orient: 'tall' }), A: buildCutLayout(parts) }; });
{
  // (а) Матриця 10 x 5 x 2: auto не гірший за long, береться краща з двох (при рівності long, результат тоді той самий, що давала лише ця політика).
  const bad3 = [];
  for (const m of mx) {
    const nL = m.L.sheets.length, nT = m.T.sheets.length, nA = m.A.sheets.length;
    if (nA !== Math.min(nL, nT) || nA > nL || m.A.orient !== (nT < nL ? 'tall' : 'long') || m.L.orient !== 'long' || m.T.orient !== 'tall' || JSON.stringify(m.A) !== JSON.stringify(nT < nL ? m.T : m.L)) bad3.push(`${m.label}:auto(${nL}/${nT}/${nA})`);
    for (const [pol, lay] of [['long', m.L], ['tall', m.T], ['auto', m.A]]) bad3.push(...layoutBad(`${m.label}/${pol}`, lay, SHEET_REF), ...rotationBad(`${m.label}/${pol}`, m.parts, lay), ...conserveBad(`${m.label}/${pol}`, m.parts, lay));
    // Попередження, oversize і список «не ріжеться» від політики не залежать.
    if (JSON.stringify([m.L.warnings, m.L.oversize, m.L.notCut]) !== JSON.stringify([m.T.warnings, m.T.oversize, m.T.notCut])) bad3.push(`${m.label}:policy-independent`);
  }
  const sumN = (k) => mx.reduce((s, m) => s + m[k].sheets.length, 0), strict = mx.filter((m) => m.A.sheets.length < m.L.sheets.length), byPreset = {};
  for (const m of strict) byPreset[m.pn] = (byPreset[m.pn] || 0) + 1;
  facts.matrix = { count: mx.length, long: sumN('L'), tall: sumN('T'), auto: sumN('A'), strict: strict.length, byPreset, tallChosen: mx.filter((m) => m.A.orient === 'tall').length, tallWorse: mx.filter((m) => m.T.sheets.length > m.L.sheets.length).length, oversizeConfigs: mx.filter((m) => m.A.oversize.length > 0).length };
  ok(bad3.length === 0 && mx.length === 100, `DXF: на матриці ${mx.length} конфігів політика auto = краща з long і tall (не гірша за long, при рівності long); обидві політики й auto дають чинну розкладку: поля, проміжки, отвори, кількості, площі, поворот на 90 градусів`, JSON.stringify(bad3.slice(0, 6)));
  const f = facts.matrix;
  ok(f.strict === 20 && JSON.stringify(f.byPreset) === '{"ws8":10,"ws9":10}' && f.long === 320 && f.tall === 300 && f.auto === 300 && f.tallChosen === 20 && f.tallWorse === 0 && f.oversizeConfigs === 0,
    `DXF: політика auto дає менше аркушів, ніж long, у ${f.strict} із ${f.count} конфігів (ws8, ws9) і ні в одному не більше: усього ${f.long} (long) -> ${f.auto} (auto) аркушів; на матриці tall ніде не гірший за long`, JSON.stringify(f));
  // Поза матрицею tall буває гіршим, тому береться краща з двох: піч 70 x 60 x 80 см (сталь 5 мм).
  const wide = mk((c) => { Object.assign(c.dimensions, { widthCm: 70, depthCm: 60, heightCm: 80 }); }), wp = buildBOM(wide, null, 'en').parts;
  const wl = buildCutLayout(wp, { orient: 'long' }), wt = buildCutLayout(wp, { orient: 'tall' }), wa = buildCutLayout(wp);
  facts.tallWorseExample = { dims: '70 × 60 × 80', long: wl.sheets.length, tall: wt.sheets.length };
  ok(wide.materials.steelThicknessMm === 5 && wl.sheets.length === 3 && wt.sheets.length === 4 && wa.sheets.length === 3 && wa.orient === 'long',
    'DXF: піч 70 x 60 x 80 см (сталь 5 мм): long 3 аркуші, tall 4 - auto бере long', JSON.stringify(facts.tallWorseExample));
  const row = (label) => { const m = mx.find((q) => q.label === label); return `${m.L.sheets.length}/${m.T.sheets.length}/${m.A.sheets.length}:${m.A.orient}`; };
  ok(row('ws9/medium/top') === '5/4/4:tall' && row('ws9/medium/rear') === '5/4/4:tall' && row('ws8/medium/top') === '5/4/4:tall' && row('ws10/medium/top') === '5/5/5:long' && row('ws1/medium/top') === '1/1/1:long', 'DXF: приклади клітинок матриці (long/tall/auto): ws9 верх і зад та ws8 верх 5/4/4 (tall), ws10 верх 5/5/5 (рівність - long), ws1 верх 1/1/1', [row('ws9/medium/top'), row('ws9/medium/rear'), row('ws8/medium/top'), row('ws10/medium/top'), row('ws1/medium/top')].join(' '));
  // Звідки 3 аркуші для default: що лежить на листі 3 мм, а що на листах 5 мм (обидві політики однакові).
  {
    const parts = buildBOM(cases.default, null, 'en').parts, byT = (o) => sheetsByT(buildCutLayout(parts, { orient: o }));
    const on3 = buildCutLayout(parts).sheets.filter((sh) => sh.tMm === 3).flatMap((sh) => sh.placements.map((q) => parts[q.no - 1].name));
    facts.sheet3 = [...new Set(on3)].sort();
    ok(JSON.stringify(byT('long')) === '{"3":1,"5":2}' && JSON.stringify(byT('tall')) === '{"3":1,"5":2}' && on3.length === 22
      && facts.sheet3.join('|') === ['Air-wash flap', 'Air-wash hood (bent)', 'Air-wash hood — side plates (L/R)', 'Bottom intake — collector end caps', 'Bottom intake — guide covers', 'Bottom intake — slider + knob', 'Bottom intake — slotted face plate', 'Door — glass clips', 'Door — glass rests', 'Flue collar', 'Primary — 2 oval holes + gate', 'Secondary arm caps', 'Secondary riser caps'].sort().join('|'),
    'DXF: default - 3 аркуші в обох політиках (1 для 3 мм і 2 для 5 мм); на листі 3 мм 22 дрібні заготовки: заслінки, козирок air-wash, комір, заглушки, притиски й упори скла, деталі нижнього входу', JSON.stringify({ n: on3.length, rows: facts.sheet3 }));
  }
  // Те саме на 14 іменованих конфігах (default, tiny, big, rear150, 10 пресетів) з повним розбором файлу, окремо для кожної політики.
  const polBad = [];
  for (const [name, cfg] of Object.entries(cases)) for (const pol of ['long', 'tall']) polBad.push(...checkDxf(`${name}/${pol}`, cfg, pol).bad);
  const r8t = checkDxf('steel8/tall', steel8, 'tall');
  ok(polBad.length === 0 && r8t.bad.length === 0, `DXF: розбір файлу (ASCII, 999 першим, шари, відсутність y < 0, мітки всередині контурів, отвори, номери BOM) окремо для 'long' і 'tall' - ${Object.keys(cases).length} конфігів x 2 політики, steel 8 мм`, JSON.stringify([...polBad, ...r8t.bad].slice(0, 6)));
  // default і найбільша піч: числа для REPORT.
  const sheetsOf = (cfg) => { const p = buildBOM(cfg, null, 'en').parts, L = buildCutLayout(p, { orient: 'long' }), T = buildCutLayout(p, { orient: 'tall' }), A = buildCutLayout(p); return { long: L.sheets.length, tall: T.sheets.length, auto: A.sheets.length, orient: A.orient, byT: sheetsByT(A), byTlong: sheetsByT(L), oversize: A.oversize.length, warnings: A.warnings.length }; };
  facts.sheets = { default: sheetsOf(cases.default), defaultRear: sheetsOf(mk((c) => { c.chimney.outlet = 'rear'; })), big: sheetsOf(cases.big) };
  ok(JSON.stringify(facts.sheets.default) === '{"long":3,"tall":3,"auto":3,"orient":"long","byT":{"3":1,"5":2},"byTlong":{"3":1,"5":2},"oversize":0,"warnings":0}'
    && facts.sheets.defaultRear.long === 3 && facts.sheets.defaultRear.tall === 3 && facts.sheets.defaultRear.auto === 3 && facts.sheets.big.long === 9 && facts.sheets.big.tall === 8 && facts.sheets.big.auto === 8 && facts.sheets.big.orient === 'tall' && facts.sheets.big.oversize === 1,
  'DXF: default (верхній і задній вихід) 3 аркуші (1 x 3 мм, 2 x 5 мм); найбільша піч 9 -> 8 аркушів (tall), 1 деталь більша за лист', JSON.stringify(facts.sheets));
}
{
  // (б) Детермінований псевдовипадковий набір деталей (зерно - константа, не Math.random): усі інваріанти на 'long', 'tall' і 'auto'.
  const mulberry32 = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const randParts = (seed, n) => {
    const rand = mulberry32(seed), pick = (a) => a[Math.floor(rand() * a.length)], between = (lo, hi) => Math.round(lo + rand() * (hi - lo)), parts = [];
    for (let i = 0; i < n; i++) {
      const roll = rand(); let wMm, hMm;
      if (roll < 0.15) { wMm = between(8, 60); hMm = between(150, 2400); } else if (roll < 0.3) { wMm = between(150, 2400); hMm = between(8, 60); }
      else if (roll < 0.5) { wMm = between(20, 250); hMm = between(20, 250); } else if (roll < 0.92) { wMm = between(100, 1250); hMm = between(100, 1250); } else { wMm = between(1000, 2700); hMm = between(1000, 1500); }
      const features = [];
      for (let k = Math.floor(rand() * 4); k > 0; k--) {
        const type = pick(['circle', 'rect', 'ellipse']), key = pick(['cleanout', 'rearOutlet', 'floorWindow', 'primaryOval', 'intakeSlot']);
        const cxMm = between(12, Math.max(12, wMm - 12)), cyMm = between(12, Math.max(12, hMm - 12));
        features.push(type === 'circle' ? { key, type, cxMm, cyMm, rMm: between(3, 40) } : type === 'rect' ? { key, type, cxMm, cyMm, wMm: between(5, 80), hMm: between(5, 80) } : { key, type, cxMm, cyMm, rxMm: between(5, 60), ryMm: between(3, 30) });
      }
      const tMm = pick([3, 4, 5, 8]), cut = rand() > 0.1;
      parts.push({ no: i + 1, name: `R${i + 1}`, qty: 1 + Math.floor(rand() * 3), kind: cut ? 'sheet' : pick(['bar', 'tube', 'purchased', 'sheet']), mat: cut ? 'steel' : 'firebrick', cutFromSheet: cut, wCm: wMm / 10, hCm: hMm / 10, tCm: tMm / 10, tMm, features });
    }
    return parts;
  };
  const rb = []; let tallWins = 0, longWins = 0, ties = 0, placedFeat = 0, oversizeAll = 0, rotAll = { long: 0, tall: 0 };
  for (const seed of [2, 3, 7, 18, 26, 34]) {
    const parts = randParts(seed, 45), snapshot = JSON.stringify(parts), lay = {};
    for (const pol of ['long', 'tall', 'auto']) {
      const name = `rand${seed}/${pol}`; lay[pol] = buildCutLayout(parts, { orient: pol });
      rb.push(...layoutBad(name, lay[pol], SHEET_REF), ...rotationBad(name, parts, lay[pol]), ...conserveBad(name, parts, lay[pol]));
      if (JSON.stringify(lay[pol]) !== JSON.stringify(buildCutLayout(parts, { orient: pol }))) rb.push(`${name}:determinism`);
      if (lay[pol].orient !== (pol === 'auto' ? lay.auto.orient : pol) || !['long', 'tall'].includes(lay[pol].orient)) rb.push(`${name}:orient-field`);
    }
    const nL = lay.long.sheets.length, nT = lay.tall.sheets.length;
    if (lay.auto.sheets.length !== Math.min(nL, nT) || lay.auto.orient !== (nT < nL ? 'tall' : 'long') || JSON.stringify(lay.auto) !== JSON.stringify(nT < nL ? lay.tall : lay.long)) rb.push(`rand${seed}:auto(${nL}/${nT})`);
    if (JSON.stringify(parts) !== snapshot) rb.push(`rand${seed}:input-mutated`);
    // 'long' лишає відступ мітки 4 мм завжди (результат 'long' збігається з алгоритмом раунду 1); мітки всередині контуру перевіряє розбір файлу (checkDxf).
    if (lay.long.sheets.some((s) => s.placements.some((p) => Math.abs(p.markX - (p.xMm + 4)) > 5e-4))) rb.push(`rand${seed}:long-mark-inset`);
    if (JSON.stringify([lay.long.warnings, lay.long.oversize, lay.long.notCut]) !== JSON.stringify([lay.tall.warnings, lay.tall.oversize, lay.tall.notCut])) rb.push(`rand${seed}:policy-independent`);
    if (nT < nL) tallWins++; else if (nL < nT) longWins++; else ties++;
    placedFeat += lay.auto.sheets.flatMap((s) => s.placements).reduce((s, p) => s + p.features.length, 0); oversizeAll += lay.auto.oversize.length;
    for (const pol of ['long', 'tall']) rotAll[pol] += lay[pol].sheets.flatMap((s) => s.placements).filter((p) => p.rotated).length;
  }
  ok(rb.length === 0 && tallWins >= 2 && longWins >= 2 && ties >= 1 && placedFeat > 100 && oversizeAll > 5 && rotAll.long > 50 && rotAll.tall > 50,
    `buildCutLayout: 6 детермінованих псевдовипадкових наборів по 45 деталей (зерна-константи; смуги, дрібниця, великі й більші за лист, 0..3 отвори, 3/4/5/8 мм, кількість 1..3) - інваріанти на 'long', 'tall', 'auto' (поля, проміжки, отвори, кількості, площі, поворот, детермінованість, вхід не змінюється); tall виграє в ${tallWins}, long у ${longWins}, нічия ${ties}`, JSON.stringify({ rb: rb.slice(0, 5), tallWins, longWins, ties, placedFeat, oversizeAll, rotAll }));
}
{
  // (в) Поворот отворів на асиметричному прикладі: чистий поворот на 90 градусів за годинниковою стрілкою (u' = v, v' = W - u), не дзеркало. Широка деталь
  // 300 x 100 мм повертається лише при 'tall' (широка сторона довша за висоту), висока 100 x 300 мм - лише при 'long'.
  const fx = (p) => p.features.map((f) => [f.key, f.type, f.cx, f.cy, ...(f.type === 'circle' ? [f.r] : f.type === 'ellipse' ? [f.rx, f.ry] : [f.w, f.h])].join(':')).join(' ');
  const wide = [{ key: 'cleanout', type: 'circle', cxMm: 50, cyMm: 20, rMm: 10 }, { key: 'primaryOval', type: 'ellipse', cxMm: 130, cyMm: 50, rxMm: 30, ryMm: 10 }, { key: 'floorWindow', type: 'rect', cxMm: 200, cyMm: 70, wMm: 40, hMm: 20 }];
  const high = [{ key: 'cleanout', type: 'circle', cxMm: 20, cyMm: 100, rMm: 10 }, { key: 'primaryOval', type: 'rect', cxMm: 60, cyMm: 200, wMm: 20, hMm: 40 }, { key: 'floorWindow', type: 'ellipse', cxMm: 50, cyMm: 260, rxMm: 30, ryMm: 10 }];
  const place = (wCm, hCm, features, orient) => buildCutLayout([mkPart({ wCm, hCm, features })], { orient }).sheets[0].placements[0];
  const wL = place(30, 10, wide, 'long'), wT = place(30, 10, wide, 'tall'), hL = place(10, 30, high, 'long'), hT = place(10, 30, high, 'tall');
  ok(!wL.rotated && wL.wMm === 300 && wL.hMm === 100 && fx(wL) === 'cleanout:circle:60:30:10 primaryOval:ellipse:140:60:30:10 floorWindow:rect:210:80:40:20', "'long': широка деталь 300 x 100 мм не повертається, отвори лишаються на місці (зсув лише на поле 10 мм)", fx(wL));
  ok(wT.rotated && wT.wMm === 100 && wT.hMm === 300 && wT.xMm === 10 && wT.yMm === 10 && fx(wT) === 'cleanout:circle:30:260:10 primaryOval:ellipse:60:180:10:30 floorWindow:rect:80:110:20:40',
    "'tall': широка деталь 300 x 100 мм стає 100 x 300 (поворот на 90 градусів за годинниковою стрілкою): (u, v) -> (v, W - u), півосі еліпса й сторони прямокутника міняються місцями", fx(wT));
  ok(hL.rotated && hL.wMm === 300 && hL.hMm === 100 && fx(hL) === 'cleanout:circle:110:90:10 primaryOval:rect:210:50:40:20 floorWindow:ellipse:270:60:10:30', "'long': висока деталь 100 x 300 мм повертається так само (чистий поворот, не дзеркало)", fx(hL));
  ok(!hT.rotated && hT.wMm === 100 && hT.hMm === 300 && fx(hT) === 'cleanout:circle:30:110:10 primaryOval:rect:70:210:20:40 floorWindow:ellipse:60:270:30:10', "'tall': висока деталь 100 x 300 мм стоїть як є, отвори лишаються на місці", fx(hT));
  // Не дзеркало: два отвори A (менші u, v) і B (більші u, v) після повороту мають B - A = (dv, -du): праворуч і вниз, як при повороті за годинниковою стрілкою.
  const A = place(30, 10, wide.slice(0, 1), 'tall').features[0], B = place(30, 10, wide.slice(2), 'tall').features[0];
  ok(B.cx - A.cx === 50 && B.cy - A.cy === -150, "'tall': (u, v) = (50, 20) -> (200, 70) після повороту дає зсув (+50, -150) = (dv, -du): поворот, а не дзеркало");
  // Лінія (type 'line', лінія згину): не отвір - не відсіюється ні біля краю, ні крізь отвір, і не заважає отворам; повертається обома кінцями.
  const bend = [{ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: 1, x2Mm: 300, y2Mm: 1 }, { key: 'cleanout', type: 'circle', cxMm: 50, cyMm: 20, rMm: 10 }];
  const bL = place(30, 10, bend, 'long'), bT = place(30, 10, bend, 'tall'), fl = (p) => p.features.map((f) => (f.type === 'line' ? [f.x1, f.y1, f.x2, f.y2] : [f.cx, f.cy, f.r]).join(':')).join(' ');
  const lineOnly = buildCutLayout([mkPart({ wCm: 30, hCm: 10, features: bend })]);
  ok(fl(bL) === '60:30:10 10:11:310:11' && fl(bT) === '30:260:10 11:310:11:10' && lineOnly.warnings.length === 0 && bend[0].x2Mm === 300,
    "buildCutLayout: лінія згину (type 'line') не перевіряється як отвір (1 мм від краю - без попереджень), повертається на 90 градусів обома кінцями, вхід не змінюється", `${fl(bL)} | ${fl(bT)}`);
  // Напис не лягає на лінію згину повернутої деталі: мітка зсувається праворуч від неї; без повороту (лінія горизонтальна) - на звичайному місці.
  const hoodish = (o) => buildCutLayout([mkPart({ no: 33, wCm: 43, hCm: 6.6, features: [{ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: 22.4, x2Mm: 430, y2Mm: 22.4 }] })], { orient: o }).sheets[0].placements[0];
  const hl = hoodish('long'), ht = hoodish('tall'), tw = (p) => 0.8 * p.markH * p.label.length;
  ok(!hl.rotated && hl.markX === hl.xMm + 4 && hl.markY > hl.features[0].y1 && ht.rotated && Math.abs(ht.features[0].x1 - ht.xMm - 22.4) < 1e-6 && Math.abs(ht.markX - ht.features[0].x1 - 2) < 1e-6 && ht.markX + tw(ht) <= ht.xMm + ht.wMm,
    "buildCutLayout: мітка деталі з лінією згину не перетинає її ('tall' - праворуч від лінії, 'long' - на звичайному місці над нею)", JSON.stringify([hl, ht]));
  // Межа «стоячи»: довга сторона <= 1230 (лист 1250 - поля 2 x 10); довша - як 'long' (лежить), короткі квадрати не повертаються.
  const stand = (wCm, hCm, o = 'tall') => { const p = place(wCm, hCm, [], o); return `${p.wMm}x${p.hMm}:${p.rotated}`; };
  ok(stand(123, 20) === '200x1230:true' && stand(123.1, 20) === '1231x200:false' && stand(20, 123) === '200x1230:false' && stand(20, 123.1) === '1231x200:true' && stand(150, 60) === '1500x600:false' && stand(60, 150) === '1500x600:true' && stand(40, 40) === '400x400:false' && stand(40, 40, 'long') === '400x400:false' && stand(123, 20, 'long') === '1230x200:false',
    "'tall': довга сторона 1230 мм ще стоїть, 1231 мм вже лежить (як 'long'); 1500 x 600 лишається 1500 x 600; квадрат не повертається в жодній політиці");
  // Мітка на вузькій деталі: смуга 340 x 7 мм у 'tall' стоїть (7 x 340), відступ мітки зменшується й текст лишається всередині контуру; у 'long' відступ завжди 4 мм.
  const strip = (o) => buildCutLayout([mkPart({ no: 37, wCm: 34, hCm: 0.7 })], { orient: o }).sheets[0].placements[0], sT = strip('tall'), sL = strip('long');
  ok(sT.rotated && sT.wMm === 7 && sT.hMm === 340 && sT.markX >= sT.xMm && sT.markX + 0.8 * sT.markH * sT.label.length <= sT.xMm + sT.wMm + 1e-6 && !sL.rotated && sL.wMm === 340 && sL.hMm === 7 && sL.markX === sL.xMm + 4,
    "'tall': мітка на вузькій стоячій деталі (смуга 340 x 7 мм) лишається всередині контуру, у 'long' відступ мітки завжди 4 мм", JSON.stringify({ sT, sL }));
  // Дрібні деталі (6..14 мм, 3 копії): у 'long' відступ мітки лишається 4 мм (як у раунді 1), у 'tall' він зменшується до 0.5..4 мм; обидві розкладки чинні.
  const tinySet = Array.from({ length: 12 }, (_, i) => mkPart({ no: 30 + i, qty: 3, wCm: (6 + ((i * 5) % 9)) / 10, hCm: (6 + ((i * 7) % 9)) / 10 }));
  const tinyL = buildCutLayout(tinySet, { orient: 'long' }), tinyT = buildCutLayout(tinySet, { orient: 'tall' }), tinyPlL = tinyL.sheets.flatMap((s) => s.placements), tinyPlT = tinyT.sheets.flatMap((s) => s.placements);
  ok(tinyPlL.length === 36 && tinyPlT.length === 36 && tinyPlL.every((p) => p.markX === p.xMm + 4) && tinyPlT.every((p) => p.markX >= p.xMm + 0.5 && p.markX <= p.xMm + 4) && tinyPlT.some((p) => p.markX < p.xMm + 4) && layoutBad('tiny-long', tinyL, SHEET_REF).length === 0 && layoutBad('tiny-tall', tinyT, SHEET_REF).length === 0,
    "дрібні деталі 6..14 мм: у 'long' відступ мітки завжди 4 мм, у 'tall' зменшується (0.5..4 мм), обидві розкладки чинні (поля, проміжки)", JSON.stringify(tinyPlT.slice(0, 2).map((p) => [p.label, p.wMm, p.hMm, p.markX - p.xMm])));
  // Мітка на вузькій смузі: верхній відступ 4 мм, а коли вільного місця менше 8 мм (смуга коміра заввишки 7..10 мм) - половина вільного місця, тож напис не сидить на нижньому
  // контурі (раніше для смуги 7 мм відступ знизу був 0); у вищих деталях відступ 4 мм, як було. Смуга довша за 1230 мм лежить в обох політиках.
  {
    const gaps = (hMm, o) => { const p = buildCutLayout([mkPart({ no: 38, wCm: 150, hCm: hMm / 10 })], { orient: o }).sheets[0].placements[0]; return { bottom: p.markY - p.yMm, top: p.yMm + p.hMm - (p.markY + p.markH), h: p.markH }; };
    const hs = [7, 8, 9, 10, 11, 12, 20, 100], got = ['long', 'tall'].map((o) => hs.map((h) => gaps(h, o)));
    const want = { bottom: [2, 2.5, 3, 3.5, 4, 5, 12, 81], top: [2, 2.5, 3, 3.5, 4, 4, 4, 4], h: [3, 3, 3, 3, 3, 3, 4, 15] };
    ok(got.every((g) => ['bottom', 'top', 'h'].every((k) => JSON.stringify(g.map((x) => x[k])) === JSON.stringify(want[k]))),
      "мітка на вузькій смузі (1500 x 7..12, 20 і 100 мм): верхній відступ min(4, (H - висота напису) / 2), тож під написом на смузі 7 мм лишається 2 мм (а не 0), для висоти 11 мм і більше відступ 4 мм; обидві політики", JSON.stringify(got[0]));
    // Коміри default при сталі 3 і 4 мм (смуги заввишки 7 і 9 мм, у 'long' лежать): над написом і під ним щонайменше 2 мм (числа для REPORT §11).
    facts.collars = [3, 4].map((st) => {
      const cfg = mk((c) => { c.materials.steelThicknessMm = st; }), parts = buildBOM(cfg, null, 'en').parts, p = parts.find((q) => q.name === 'Flue collar');
      const q = buildCutLayout(parts, { orient: 'long' }).sheets.flatMap((s) => s.placements).find((x) => x.no === p.no);
      return { st, h: Math.round(p.hCm * 10), lying: !q.rotated && q.hMm === Math.round(p.hCm * 10), gap: Math.min(q.markY - q.yMm, q.yMm + q.hMm - (q.markY + q.markH)) };
    });
    ok(facts.collars.every((c) => c.lying && c.gap >= 2 - 1e-9) && facts.collars.every((c) => c.h === 60), `мітка коміра димоходу: смуга 60 мм за сталі 3 і 4 мм, над написом і під ним щонайменше 2 мм`, JSON.stringify(facts.collars));
  }
  // Нічия -> 'long' (результат ідентичний політиці 'long'); 'tall' виграє там, де 5 деталей 1100 x 700 мм (long: 2 на лист -> 3 листи, tall: 3 на лист -> 2); невідоме значення = auto.
  const few = [mkPart({ no: 1, wCm: 30, hCm: 10 }), mkPart({ no: 2, wCm: 12, hCm: 40 })], five = Array.from({ length: 5 }, (_, i) => mkPart({ no: i + 1, wCm: 110, hCm: 70 }));
  const tieA = buildCutLayout(few), tieL = buildCutLayout(few, { orient: 'long' }), tieT = buildCutLayout(few, { orient: 'tall' }), fiveA = buildCutLayout(five), fiveL = buildCutLayout(five, { orient: 'long' }), fiveT = buildCutLayout(five, { orient: 'tall' });
  ok(tieL.sheets.length === 1 && tieT.sheets.length === 1 && tieA.orient === 'long' && JSON.stringify(tieA) === JSON.stringify(tieL) && JSON.stringify(tieA) !== JSON.stringify(tieT)
    && fiveL.sheets.length === 3 && fiveT.sheets.length === 2 && fiveA.orient === 'tall' && JSON.stringify(fiveA) === JSON.stringify(fiveT) && JSON.stringify(buildCutLayout(five, { orient: 'sideways' })) === JSON.stringify(fiveA) && JSON.stringify(buildCutLayout(few, {})) === JSON.stringify(tieA),
  "buildCutLayout: opts.orient 'auto' (за замовчуванням) - при рівності кількості аркушів результат ідентичний політиці 'long', коли 'tall' дає менше - береться він (5 деталей 1100 x 700 мм: 3 -> 2 аркуші); невідоме значення = auto");
}

// ---- REPORT, README, AGENTS: числа про різ у тексті - ті самі, що в коді ----
{

  const report = readApp('REPORT.md'), readme = readApp('README.md'), agents = readApp('AGENTS.md'), roadmap = readApp('docs/ROADMAP.md');
  const sec11 = report.slice(report.indexOf('## 11. Фаза 4'));
  ok(sec11.length > 500 && /cutlayout\.js/.test(sec11) && /1250 × 2500/.test(sec11) && /Чесні обмеження/.test(sec11) && /не оптимальна/.test(sec11) && /12 колонок|Додано перший стовпчик/.test(sec11) && /не відкривали/.test(sec11) && /cutlayout\.js\s+#/.test(report), 'REPORT §11: фаза 4 (DXF) - формат, розкладка, номери, отвори, CSV, тести й чесні обмеження; cutlayout.js у дереві');
  ok(/cutlayout\.js\s+#/.test(readme) && /12 колонок/.test(readme) && /1250 × 2500/.test(readme) && /розгортки з листа/.test(readme) && /двома політиками орієнтації/.test(readme), 'README: cutlayout.js у «Структурі», CSV 12 колонок, DXF по листах 1250 × 2500, розгортки з листа й дві політики орієнтації');
  ok(/js\/cutlayout\.js/.test(agents) && /js\/safety\.js/.test(agents) && /`no`/.test(agents) && /`flat = true`/.test(agents) && /`kind` лишається `'tube'`/.test(agents), 'AGENTS.md: вихід DXF/CSV з js/cutlayout.js і BOM, нотатка лише з js/safety.js, розгортки з листа додавати з flat = true');
  ok(report.includes('DXF для різу (листові сталеві деталі з отворами й розгортки з листа без отворів,') && readme.includes('листові сталеві деталі з отворами й розгортки з листа без отворів') && report.includes('CSV лишається рівно на 11 колонках (на момент блоку G; з фази 4 їх 12, див. §11)') && report.includes('CSV на 11 колонок з новими рядками (на той момент; з фази 4 їх 12, див. §11)'),
    'REPORT і README: отвори мають лише листові деталі (розгортки без отворів); у §8 число колонок CSV (11) позначено як стан на момент блоку G, з фази 4 їх 12');
  // Числа в тексті не віримо на слово: перераховуємо з коду (default 70 x 55 x 95, верхній вихід; найбільша піч 140 x 120 x 180).
  {
    const s11 = sec11.replace(/\s+/g, ' '), nm = (v, d) => v.toFixed(d).replace('.', ',');
    const cfgD = designInternals(normalizeConfig(clone(defaultConfig)));
    const bomD = buildBOM(cfgD, null, 'en'), cutD = bomD.parts.filter((p) => p.cutFromSheet), qtyT = (t) => cutD.filter((p) => p.tMm === t).reduce((a, p) => a + p.qty, 0), tt = bomD.totals;
    const pcsD = cutD.reduce((a, p) => a + p.qty, 0), layD = buildDXFExport(cfgD).layout;
    // §5: підсумки BOM для default (після зміни розміру рядка Primary) і скільки рядків та заготовок ріжеться.
    ok(report.includes(`≈${nm(tt.steelMassKg, 1)} кг, шамот ≈${nm(tt.brickMassKg, 1)} кг, ізоляція ≈${nm(tt.insulationMassKg, 1)} кг, скло ≈${nm(tt.glassMassKg, 2)} кг, разом ≈${nm(tt.totalMassKg, 1)} кг;`)
      && report.includes(`площа сталевих деталей ≈${nm(tt.steelAreaM2, 2)} м², площа заготовок із запасом +12 % (плоска надбавка \`BLANK_ALLOWANCE\`, не розкладка) ≈${nm(tt.cutAreaM2, 2)} м²;`)
      && report.includes(`зварні шви ≈${nm(tt.weldMeters, 1)} м`) && report.includes(`${bomD.parts.length} рядків специфікації, ${tt.partCount} деталей з урахуванням кількості (\`partCount\`), з них покупних ${tt.purchasedCount} (\`purchasedCount\`)`),
    'REPORT §5: підсумки BOM для default (метал, шамот, ізоляція, скло, разом, площі, шви, рядки, деталі) збігаються з buildBOM', JSON.stringify(tt));
    const m5 = /ріжеться (\d+) ряд\S* BOM \((\d+) заготов\S*: (\d+) шт\. сталі 5 мм і (\d+) шт\. 3 мм\): (\d+) листових і (\d+) розгорт\S*/.exec(report);
    ok(m5 && +m5[1] === cutD.length && +m5[2] === pcsD && +m5[3] === qtyT(5) && +m5[4] === qtyT(3) && qtyT(5) + qtyT(3) === pcsD && +m5[5] === cutD.filter((p) => !p.flat).length && +m5[6] === cutD.filter((p) => p.flat).length,
      'REPORT §5: скільки рядків BOM і заготовок ріжеться для default (листових і розгорток, штуки за товщинами 5 і 3 мм) збігається з buildBOM', JSON.stringify({ rows: cutD.length, pcs: pcsD, t5: qtyT(5), t3: qtyT(3), text: m5 && m5.slice(1) }));
    // §11: аркуші default і найбільшої печі.
    const mS = /Для default \(70 × 55 × 95 см, верхній вихід\): (\d+) аркуш\S* \((\d+) для 3 мм, (\d+) для 5 мм\)/.exec(sec11), sheetsOf = (lay, t) => lay.sheets.filter((sh) => sh.tMm === t).length;
    const layBig = buildDXFExport(designInternals((() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 40 }); return c; })())).layout;
    const mB = /Для цієї печі виходить (\d+) аркушів/.exec(sec11);
    ok(mS && +mS[1] === layD.sheets.length && +mS[2] === sheetsOf(layD, 3) && +mS[3] === sheetsOf(layD, 5) && +mS[2] + +mS[3] === layD.sheets.length && layD.warnings.length === 0 && mB && +mB[1] === layBig.sheets.length && layBig.oversize.length === 1 && layBig.oversize[0].wMm === 1790 && layBig.oversize[0].hMm === 1390 && /задня панель 1790 × 1390 мм на печі 140 × 120 × 180 см/.test(sec11), 'REPORT §11: аркуші для default (3 = 1 + 2, без попереджень) і для найбільшої печі (8 аркушів, задня панель 1790 x 1390 мм не влазить) збігаються з розкладкою', JSON.stringify({ d: layD.sheets.length, big: layBig.sheets.length, over: layBig.oversize }));
    // §11: «Що ріжеться» для default, формула матриці (пресети x режими x виходи) і її числа в кожному місці тексту, де вона названа.
    const nP = PLATE_PRESETS.length, nM = OPERATION_MODES.length;
    ok(s11.includes(`Для default із верхнім виходом це ${cutD.length} рядки BOM: ${cutD.filter((p) => !p.flat).length} листові й ${cutD.filter((p) => p.flat).length} розгортка.`) && cutD.filter((p) => p.flat).length === 1,
      'REPORT §11: «Що ріжеться» - скільки рядків BOM default ріжеться, з них листових і розгорток, збігається з buildBOM', JSON.stringify({ rows: cutD.length, flat: cutD.filter((p) => p.flat).length }));
    const matrixMentions = [...s11.matchAll(/(\d+) пресетів × (\d+) режимів × (\d+) виходи/g)];
    ok(matrixMentions.length === 4 && matrixMentions.every((m) => +m[1] === nP && +m[2] === nM && +m[3] === 2) && nP * nM * 2 === facts.matrix.count && s11.includes(`Матриця ${nP} пресетів × ${nM} режимів × 2 виходи (${facts.matrix.count} конфігів)`),
      `REPORT §11: усі чотири згадки матриці (${nP} пресетів x ${nM} режимів x 2 виходи, ${facts.matrix.count} конфігів) збігаються з кодом`, JSON.stringify(matrixMentions.map((m) => m[0])));
    // §11: політики орієнтації, матриця, пояснення, чому виграш default зник.
    const sh = facts.sheets, fM = facts.matrix, bp = fM.byPreset, on3 = cutD.filter((p) => p.tMm === 3).reduce((a, p) => a + p.qty, 0), collar = bomD.parts.find((p) => p.name === 'Flue collar');
    ok(s11.includes(`Для default із заднім виходом \`'long'\` дає ${sh.defaultRear.long}, \`'tall'\` — ${sh.defaultRear.tall} (береться \`'${sh.defaultRear.orient}'\`)`)
      && s11.includes(`Для default із верхнім виходом \`'long'\` дає ${sh.default.long}, \`'tall'\` — ${sh.default.tall} (береться \`'${sh.default.orient}'\`)`) && s11.includes(`Для цієї печі виходить ${sh.big.auto} аркушів (\`'long'\` дав би ${sh.big.long})`)
      && s11.includes(`(${fM.count} конфігів): \`'long'\` — ${fM.long} аркушів, \`'tall'\` — ${fM.tall}, \`'auto'\` — ${fM.auto}; \`'auto'\` менше за \`'long'\` у ${fM.strict} конфігах (${bp.ws8} — ws8, ${bp.ws9} — ws9), ні в одному не більше`)
      && s11.includes(`у печі ${facts.tallWorseExample.dims} см (сталь 5 мм) \`'long'\` дає ${facts.tallWorseExample.long} аркуші, а \`'tall'\` — ${facts.tallWorseExample.tall}`) && s11.includes(`строго кращий там, де це так (${fM.strict} конфігів)`)
      && s11.includes(`На листі 3 мм у default ${on3} заготовок`) && s11.includes(`смуга ${Math.round(collar.wCm * 10)} × ${Math.round(collar.hCm * 10)} мм з листа ${collar.tMm} мм`)
      && collar && Math.round(collar.wCm * 10) === 565 && Math.round(collar.hCm * 10) === 60 && collar.tMm === 3,
    'REPORT §11: числа політик орієнтації (default, default із заднім виходом, найбільша піч, матриця long / tall / auto, ws3, ws6...ws9, приклад де tall гірший), скільки заготовок на листі 3 мм і розмір та товщина коміра збігаються з кодом', JSON.stringify({ sh, fM, on3 }));

    // §11: числа розділу «Аркуші» - для печей після designInternals; без нього default має інший димохід і комір.
    const cfgRaw = normalizeConfig(clone(defaultConfig)), collarRaw = buildBOM(cfgRaw, null, 'en').parts.find((p) => p.name === 'Flue collar'), mmOf = (p) => `${Math.round(p.wCm * 10)} × ${Math.round(p.hCm * 10)} мм`;
    ok(collarRaw && s11.includes(`наприклад, у default димохід Ø${nm(cfgRaw.chimney.diameterCm, 0)} замість Ø${nm(cfgD.chimney.diameterCm, 1)}, а комір ${mmOf(collarRaw)} замість ${mmOf(collar)}`) && cfgRaw.chimney.diameterCm !== cfgD.chimney.diameterCm && s11.includes('для печей після `designInternals`, як їх будує застосунок'),
      'REPORT §11: «Аркуші» - числа для печей після designInternals; без нього default має інший димохід (Ø15 проти Ø17,5) і комір (487 x 60 проти 565 x 60 мм)', JSON.stringify({ raw: [cfgRaw.chimney.diameterCm, collarRaw && mmOf(collarRaw)], des: [cfgD.chimney.diameterCm, collar && mmOf(collar)] }));
    // §11: формат - кольори шарів з таблиці файлу (CUT 1, HOLE 5, MARK 3, SHEET 8, NOTE 2) і структура R12, які перевіряє тест.
    const docLayers = [...s11.matchAll(/`(CUT|HOLE|MARK|SHEET|NOTE)` \((\d+);/g)].map((m) => `${m[1]}:${m[2]}`).join();
    ok(docLayers === facts.layerColors && facts.layerColors === 'CUT:1,HOLE:5,MARK:3,SHEET:8,NOTE:2' && s11.includes('Шари (у дужках номер кольору)'),
      'REPORT §11: «Формат» - номери кольорів шарів у тексті збігаються з таблицею шарів файлу', JSON.stringify({ doc: docLayers, file: facts.layerColors }));
    // §11: еліпс як N-кутник, розмір відхилення й найбільший овал; мітка на вузькій смузі (коміри 7 і 9 мм); перемичка отвір-край відносно товщини листа.
    const el = facts.ellipse, cl = facts.collars, wb = facts.web;
    ok(s11.includes(`еліпс як ${el.n}-кутник: відхилення від еліпса до ${nm(el.d72, 2)} мм у найбільшого овала primary з півосями ${el.rx} × ${el.ry} мм, ${el.nOld}-кутник давав би до ${nm(el.d36, 2)} мм`) && el.n === ELLIPSE_SEGMENTS && s11.includes(`вершини ${ELLIPSE_SEGMENTS}-кутника еліпса`)
      && s11.includes('на вузькій смузі (нижчій за 11 мм) верхній відступ дорівнює половині вільного місця') && cl.every((c) => c.h === 60) && s11.includes('(під ним і над ним лишається щонайменше 2 мм)')
      && s11.includes(`на листі 8 мм вона становить лише ${nm(wb.ratio8, 2)} товщини листа, а найменша перемичка отвір-край на матриці (притиски скла) дорівнює ${nm(wb.minRatio, 2)} товщини листа`) && wb.where.join() === 'Door — glass clips/clipHole',
    'REPORT §11: еліпс як 72-кутник (відхилення 0,06 мм проти 0,22 мм у 36-кутника), відступ мітки на вузькій смузі, перемичка 0,25 і 1,08 товщини листа - збігаються з кодом', JSON.stringify({ el, cl, wb }));
    // §11: приклади в «Отворах»: перекриття люка в ws1 із заднім виходом (5 режимів із 100) і помилка валідатора для малих печей із заднім виходом.
    ok(s11.includes('Із заднім виходом люка чистки немає') && facts.overlap === 0
      && s11.includes(`(валідатор конфігу дає помилку \`${facts.noRoomCode}\`)`) && facts.noRoomCode === 'REAR_OUTLET_NO_ROOM',
    'REPORT §11: «Отвори» - із заднім виходом люка чистки немає, помилка REAR_OUTLET_NO_ROOM збігаються з кодом', JSON.stringify({ overlap: facts.overlap, code: facts.noRoomCode }));
    // §11: OVERSIZE у матриці (також з екранами) і на крайніх комбінаціях меж схеми: що саме дає OVERSIZE, межі й найдовша розгортка.
    const fE = facts.extremes;
    ok(fM.oversizeConfigs === 0 && facts.matrixShields === 0 && s11.includes(`\`OVERSIZE\` не виникає жодного разу (0 із ${fM.count}), також з увімкненими тепловими екранами.`)
      && s11.includes(`На ${fE.count} крайніх комбінаціях меж схеми (габарити ${fE.dims} см, вихід, маршрут, димохід Ø${fE.dia} см заввишки ${fE.chH} см, патрубок ${fE.conn} см), кожній без теплових екранів і з ними (усього ${fE.runs} прогонів; перевіряє тест)`)
      && s11.includes(`\`OVERSIZE\` дає задня панель (${fE.wHi} × ${fE.hHi} см, обидва її рядки), а з увімкненими екранами ще й задній тепловий екран ${fE.shield.wMm} × ${fE.shield.hMm} мм (піч ${fE.wHi} × ${fE.hHi} см, будь-який вихід і маршрут)`)
      && s11.includes(`«${fE.maxFlatName}» ${fE.maxFlatMm} мм`) && fE.over.length === 2 && fE.overShields.length === 3 && s11.includes(`(приклад: комір ${facts.longCollarMm} мм на трубу Ø90 см)`),
    'REPORT §11: OVERSIZE - 0 із 100 конфігів матриці (також з екранами), на крайніх комбінаціях (без екранів і з ними) задня панель, з екранами ще й задній тепловий екран, межі схеми, найдовша розгортка, приклад довгого коміра - збігаються з кодом', JSON.stringify(fE));
    // §11: таблиця рішень - один рядок на кожну назву kind tube і bar у BOM; kind і flat збігаються з кодом.
    const rows11 = [...sec11.matchAll(/^ {2}\| (.+?) \| (tube|bar) \| (так|ні) \| (.+?) \|$/gm)].map((m) => ({ name: m[1], kind: m[2], flat: m[3] === 'так', why: m[4] })), dec = facts.decisions;
    ok(rows11.length === Object.keys(dec).length && rows11.length === facts.flatNames.length + facts.notFlatNames.length && new Set(rows11.map((r) => r.name)).size === rows11.length && rows11.every((r) => dec[r.name] && dec[r.name].kind === r.kind && dec[r.name].flat === r.flat && r.why.length > 8)
      && facts.flatNames.every((n) => rows11.some((r) => r.name === n && r.flat)) && facts.notFlatNames.every((n) => rows11.some((r) => r.name === n && !r.flat)),
    `REPORT §11: таблиця рішень flat - ${rows11.length} рядків (по одному на кожну назву kind tube і bar у BOM), kind і flat збігаються з кодом, є причина`, JSON.stringify(rows11.filter((r) => !dec[r.name] || dec[r.name].flat !== r.flat).map((r) => r.name)));
  }

  ok(/4\. Для майстра \(\*\*шматок 1 \(DXF для різу\) виконано\*\*, див\. REPORT §11/.test(roadmap), 'ROADMAP: фаза 4 позначена «шматок 1 (DXF для різу) виконано»');

}
