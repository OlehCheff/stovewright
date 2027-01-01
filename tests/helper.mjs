// Спільне для тестів: перевірка ok(), типова піч, набори печей, файли застосунку, 3D без three.js.
// Усі тести разом (npm test) друкують лише збої й підсумок, один файл (node tests/bom.test.js) - кожну перевірку.
import { readdirSync, readFileSync } from 'node:fs';
import { PhysicsModel } from '../js/physics-model.js';
import { MODEL_PRESETS, OPERATION_MODES, applyModePreset, applyModelPreset, defaultConfig, normalizeConfig } from '../js/config.js';
import { designInternals } from '../js/autodesign.js';

let passed = 0, failed = 0;
const quiet = Boolean(process.env.NODE_TEST_CONTEXT); // є лише тоді, коли файл запустив node --test
export function ok(cond, msg, extra = '') {
  if (cond) { passed++; if (!quiet) console.log(`PASS ${msg} ${extra}`); } else { failed++; console.error(`FAIL ${msg} ${extra}`); }
}
// Файл, який не перевірив нічого, - теж збій: інакше загублений тест виглядав би зеленим.
process.on('exit', () => {
  console.log(`${passed} перевірок, збоїв ${failed}`);
  if (failed || !passed) process.exitCode ||= 1;
});

export const clone = (o) => JSON.parse(JSON.stringify(o));
export const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const once = (make) => { let made; return () => (made ||= make()); };

// ---- Печі ----
export const base = normalizeConfig(clone(defaultConfig));
// Готові моделі зі звичайним бафлем (пластина на кутниках). Прототип ws3p має інші деталі, його перевіряє «Нова конструкція» в assemblies.test.js.
export const PLATE_PRESETS = Object.keys(MODEL_PRESETS).filter((n) => MODEL_PRESETS[n].patch.baffle?.type !== 'frame');
// Типова піч зі змінами change після автопроєкту.
export const mk = (change) => { const c = normalizeConfig(clone(defaultConfig)); change(c); return designInternals(c); };
// Шлях людини: модель + режим + автопроєкт. Повний designInternals ≈ 12 мс, тому кожну клітинку «модель × режим» рахуємо один раз.
const cells = new Map();
export function uiCell(name, mode) {
  const key = `${name}/${mode}`;
  if (!cells.has(key)) {
    const cfg = designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode));
    cells.set(key, { cfg, e: PhysicsModel.evaluate(cfg) });
  }
  return cells.get(key);
}
// Печі для різу, 3D і специфікації: типова, найменша, із заднім виходом, найбільша й усі готові моделі.
export const stoveCases = once(() => ({
  default: mk(() => {}),
  tiny: mk((c) => { Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; }),
  rear150: mk((c) => { c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 150; }),
  big: mk((c) => { Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 40 }); }),
  ...Object.fromEntries(Object.keys(MODEL_PRESETS).map((n) => [n, designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), n))])),
}));
// Матриця: 10 моделей x 5 режимів x 2 виходи.
export const stoveMatrix = once(() => PLATE_PRESETS.flatMap((pn) => OPERATION_MODES.flatMap((mode) => ['top', 'rear'].map((outlet) => {
  const c = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), pn), mode);
  c.chimney.outlet = outlet;
  return { pn, mode, outlet, label: `${pn}/${mode}/${outlet}`, cfg: designInternals(normalizeConfig(c)) };
}))));

// Печі для заслінок і козирка: типова, готові моделі й крайні корпуси з крайніми дверцятами.
export const gateStoves = once(() => {
  const list = [['default', stoveCases().default], ...PLATE_PRESETS.map((n) => [n, stoveCases()[n]])];
  const extra = [[30, 30, 40, 20, 20, 3], [140, 120, 180, 90, 100, 8], [60, 50, 80, 35, 40, 4], [100, 60, 120, 15, 60, 6], [46, 43, 47, 40, 20, 3], [75, 55, 100, 60, 35, 5], [38, 33, 52, 25, 28, 7]];
  for (const w of [30, 140]) for (const d of [30, 120]) for (const h of [40, 180]) for (const door of [20, 70]) for (const st of [3, 8]) extra.push([w, d, h, door, door, st]);
  for (const [w, d, h, dw, dh, st] of extra) {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h });
    Object.assign(c.door, { widthCm: dw, heightCm: dh, preferredWidthCm: dw, preferredHeightCm: dh });
    c.materials.steelThicknessMm = st;
    list.push([`${w}x${d}x${h}/door${dw}x${dh}/steel${st}`, designInternals(normalizeConfig(c))]);
  }
  return list;
});

// ---- Файли застосунку. UI - код екрана разом (js/app.js і js/ui/*.js) ----
// Що бачить і чує людина, перевіряє справжній браузер (npm run smoke); тут про екран - лише те, чого в коді бути не може, і таблиці
// зв'язків (поле - config - хто малює).
export const readApp = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
export const JS_FILES = readdirSync(new URL('../js/', import.meta.url), { recursive: true }).map((f) => `js/${f.replaceAll('\\', '/')}`).filter((f) => f.endsWith('.js'));
// Сторінки з текстами за посиланнями внизу панелі (tests/pages.test.js).
export const PAGE_FILES = ['beginners', 'claude', 'disclaimer'].map((dir) => `${dir}/index.html`);
export const UI_FILES = JS_FILES.filter((f) => f === 'js/app.js' || f.startsWith('js/ui/'));
export const UI = UI_FILES.map(readApp).join('\n');
// Код 3D разом (js/stove-*.js) і код списку деталей разом (js/bom*.js).
export const CODE_3D = JS_FILES.filter((f) => f.startsWith('js/stove-')).map(readApp).join('\n');
export const CODE_BOM = JS_FILES.filter((f) => f.startsWith('js/bom')).map(readApp).join('\n');

// ---- 3D без three.js: stove-builder.js виконується з мінімальною підміною THREE, яка лише зберігає розміри геометрії й положення мешів.
// Решта stove-*.js беруть THREE від нього, тож їх підміняти не треба ----
export const threeStub = once(async () => {
  class V { constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } setScalar(v) { return this.set(v, v, v); } clone() { return new V(this.x, this.y, this.z); } normalize() { return this; } }
  class Obj { constructor() { this.position = new V(); this.rotation = new V(); this.scale = new V(1, 1, 1); this.children = []; this.userData = {}; this.name = ''; this.visible = true; } add(...o) { this.children.push(...o); return this; } clone() { const c = new this.constructor(this.geometry, this.material); c.position.set(this.position.x, this.position.y, this.position.z); c.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z); c.name = this.name; c.children = this.children.map((k) => k.clone()); return c; } traverse(f) { f(this); this.children.forEach((c) => c.traverse(f)); } }
  class Mesh extends Obj { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; } }
  class Mat { constructor(p) { Object.assign(this, p); this.color = { setHex() {} }; } clone() { return new Mat(this); } }
  class Geo { constructor(...args) { this.args = args; } clone() { return this; } }
  class Box extends Geo {}
  class Arrow extends Obj { constructor() { super(); this.line = Object.assign(new Obj(), { material: new Mat() }); this.cone = Object.assign(new Obj(), { material: new Mat() }); } }
  globalThis.__THREE_STUB__ = { Group: class extends Obj {}, Mesh, MeshStandardMaterial: Mat, MeshBasicMaterial: Mat, BoxGeometry: Box, CylinderGeometry: class extends Geo {}, SphereGeometry: class extends Geo {}, TorusGeometry: class extends Geo {}, ArrowHelper: Arrow, Vector3: V, DoubleSide: 2, MathUtils: { degToRad: (v) => v * Math.PI / 180 } };
  const stubbed = readFileSync(new URL('../js/stove-builder.js', import.meta.url), 'utf8')
    .replace("import * as THREE from 'three';", 'const THREE = globalThis.__THREE_STUB__;')
    .replace(/ from '\.\/([^']+)'/g, (_, f) => ` from '${new URL(`../js/${f}`, import.meta.url).href}'`);
  const { buildStove, AIR_COLORS } = await import(`data:text/javascript,${encodeURIComponent(stubbed)}`);
  return { buildStove, AIR_COLORS, Box, Arrow };
});
// Перша деталь 3D з таким іменем (імена кореня читаємо один раз), прямокутні деталі вузла й товщина сталі, з якою 3D малює піч.
const names = new WeakMap();
export function find(root, name) {
  if (!names.has(root)) { const map = new Map(); root.traverse((n) => { if (!map.has(n.name)) map.set(n.name, n); }); names.set(root, map); }
  return names.get(root).get(name) || null;
}
export const boxes = (g) => g.children.filter((c) => c.geometry?.constructor.name === 'Box').map((m) => ({ w: m.geometry.args[0], h: m.geometry.args[1], d: m.geometry.args[2], x: m.position.x, y: m.position.y, z: m.position.z, name: m.name, rx: m.rotation.x }));
export const steel3d = (c) => Math.min(c.materials.steelThicknessMm / 10, c.dimensions.widthCm / 6, c.dimensions.depthCm / 6, c.dimensions.heightCm / 8);
