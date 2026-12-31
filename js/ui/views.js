// Вид спереду, збоку і зверху з розмірами: камера стає рівно, а поверх 3D лягають розмірні лінії з підписами.
import * as THREE from 'three';
import { camera, controls, fitCamera, HAS_3D, viewSize } from './scene.js';
import { byId, config, paint, painter, t } from './state.js';

const VIEWS = {
  'drawing-front': { pos: [0, 75, 380], up: [0, 1, 0] },
  'drawing-side': { pos: [380, 75, 0], up: [0, 1, 0] },
  'drawing-top': { pos: [0, 460, 0.01], up: [0, 0, -1] },
};
painter('view', () => {
  const view = VIEWS[config.viewMode];
  // Без WebGL видові режими (вони спираються на камеру/контроли) не працюють; збережений
  // viewMode не чіпаємо, щоб він повернувся на пристрої з WebGL.
  byId('drawing-overlay').style.display = HAS_3D && view ? 'block' : 'none';
  if (!HAS_3D) return;
  controls.enabled = !view;
  if (!view) { camera.up.set(0, 1, 0); paint('camera'); return; }
  const { widthCm: W, depthCm: D, heightCm: H, legHeightCm: L } = config.dimensions;
  camera.position.set(...view.pos); camera.up.set(...view.up);
  controls.target.set(0, L + H * 0.5, 0);
  fitCamera();
  // Телефон: камера ближче, щоб піч зайняла весь кадр і підписи розмірів не налазили один на одного.
  if (viewSize().w <= 760) {
    const side = config.viewMode === 'drawing-side', top = config.viewMode === 'drawing-top';
    const away = Math.max((top ? D : H + L) * 1.5, ((side ? D : W) + 70) / camera.aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    if (top) camera.position.y = Math.min(view.pos[1], L + H + away);
    else camera.position.set(side ? Math.min(380, W / 2 + away) : 0, controls.target.y, side ? 0 : Math.min(380, D / 2 + away));
  }
  camera.lookAt(controls.target);
  // updateProjectionMatrix() оновлює лише проєкцію; project() нижче
  // читає ще й СВІТОВУ матрицю (position/lookAt), яка інакше лишається
  // застарілою на один кадр — виноски малювались з NaN-координатами одразу
  // після зміни пресета/габаритів у режимі креслення.
  camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  paint('sizes');
});

// Розміри кожного виду: слово, число і два кінці лінії в просторі, см.
const SIZES = {
  'drawing-front': (W, D, H, L) => [
    ['w', W, [-W / 2, L + 4, D / 2 + 3], [W / 2, L + 4, D / 2 + 3]],
    ['bodyH', H, [W / 2 + 7, L, D / 2 + 3], [W / 2 + 7, L + H, D / 2 + 3]],
    ['legsH', L, [-W / 2 - 7, 0, D / 2 + 3], [-W / 2 - 7, L, D / 2 + 3]],
    ['totalH', H + L, [W / 2 + 22, 0, D / 2 + 3], [W / 2 + 22, L + H, D / 2 + 3]],
  ],
  'drawing-side': (W, D, H, L) => [
    ['d', D, [W / 2 + 3, L + 4, -D / 2], [W / 2 + 3, L + 4, D / 2]],
    ['bodyH', H, [W / 2 + 3, L, D / 2 + 8], [W / 2 + 3, L + H, D / 2 + 8]],
    ['legsH', L, [W / 2 + 3, 0, -D / 2 - 7], [W / 2 + 3, L, -D / 2 - 7]],
    ['totalH', H + L, [W / 2 + 18, 0, D / 2 + 8], [W / 2 + 18, L + H, D / 2 + 8]],
  ],
  'drawing-top': (W, D, H, L) => [
    ['w', W, [-W / 2, L + H + 4, D / 2 + 5], [W / 2, L + H + 4, D / 2 + 5]],
    ['d', D, [W / 2 + 5, L + H + 4, -D / 2], [W / 2 + 5, L + H + 4, D / 2]],
  ],
};
// Точка простору -> точка екрана.
function project(point) {
  const v = new THREE.Vector3(...point).project(camera), { w, h } = viewSize();
  return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
}
const svg = (tag, attrs, ...inside) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...inside); // текст - вузлом, а не розміткою: у ньому переклад і числа
  return el;
};
painter('sizes', () => {
  const sizes = SIZES[config.viewMode];
  if (!HAS_3D || !sizes) return;
  const { widthCm: W, depthCm: D, heightCm: H, legHeightCm: L } = config.dimensions, drawn = [], labels = [];
  for (const [word, value, from, to] of sizes(W, D, H, L)) {
    if (L === 0 && (word === 'legsH' || word === 'totalH')) continue; // без ніжок корпус і є вся висота
    const a = project(from), b = project(to);
    drawn.push(svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#e8ebf1', 'stroke-width': 2 }), ...[a, b].map((p) => svg('circle', { cx: p.x, cy: p.y, r: 4, fill: '#4f8cff' })));
    const x = Math.max(54, Math.min(viewSize().w - 54, (a.x + b.x) / 2));
    let y = (a.y + b.y) / 2 - 14;
    while (labels.some(([lx, ly]) => Math.abs(lx - x) < 106 && Math.abs(ly - y) < 26)) y += 2; // підписи не накладаються
    labels.push([x, y]);
    drawn.push(svg('g', {}, svg('rect', { x: x - 52, y: y - 12, width: 104, height: 24, rx: 6, fill: 'rgba(10,13,18,.9)', stroke: '#4f8cff' }),
      svg('text', { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 12, fill: '#fff' }, `${t(word)}: ${value} ${t('unitCm')}`)));
  }
  byId('drawing-overlay').replaceChildren(svg('svg', {}, ...drawn));
});
