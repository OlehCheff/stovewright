// 3D: полотно, камера, світло й сама піч; що видно, розріз, температурні зони, розбирання, анімація, модель для експорту.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hasDoorGlass, OPERATION_PRESETS } from '../config.js';
import { PhysicsModel } from '../physics-model.js';
import { buildStove, disposeGroup } from '../stove-builder.js';
import { MODEL_TEMPS } from '../temperatures.js';
import { byId, config, keeper, paint, painter, t } from './state.js';

const container = byId('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f1115);
// Розмір 3D - це розмір його контейнера: на телефоні він закінчується над панеллю-шторкою (css), а не на весь екран.
export const viewSize = () => ({ w: container.clientWidth || innerWidth, h: container.clientHeight || innerHeight });
export const camera = new THREE.PerspectiveCamera(config.camera.fov, viewSize().w / viewSize().h, 0.5, 4000);
// fov у three - вертикальний. На екрані, вищому за ширину, піч обрізало б з боків, тож там цей кут дістає ширина.
export function fitCamera() {
  const { w, h } = viewSize(), a = w / h, half = THREE.MathUtils.degToRad(config.camera.fov / 2);
  camera.aspect = a;
  camera.fov = a < 1 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / a)) : config.camera.fov;
  camera.updateProjectionMatrix();
}
export const resetCamera = () => { camera.position.set(190, 170, 220); };
resetCamera();
keeper(() => camera.position.toArray(), (position) => camera.position.fromArray(position)); // «Скасувати» повертає бік, з якого дивились; відстань - з панелі

// WebGL може бути недоступним (вимкнене апаратне прискорення, старий пристрій, віддалений
// стіл, політика браузера): конструктор тоді кидає виняток. Раніше це валило весь модуль -
// порожня сторінка, хоча фізика, BOM і калькулятор приміщення WebGL не потребують.
// Тепер renderer = null, а все 3D-залежне вимикається (див. HAS_3D нижче).
function createRenderer() {
  try {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(viewSize().w, viewSize().h);
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.domElement.setAttribute('role', 'img');
    container.appendChild(r.domElement);
    return r;
  } catch (e) { console.warn('WebGL unavailable, 3D disabled:', e && e.message); return null; }
}
const renderer = createRenderer();
export const HAS_3D = renderer !== null;

export let controls = null;
if (HAS_3D) {
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 80; controls.maxDistance = 800;
  // Метал відбиває оточення, а без нього стінки й дверцята чорні на чорному: рівне світло з усіх боків робить їх видимими.
  const sky = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  sky.background = new THREE.Color(0xffffff);
  scene.environment = pmrem.fromScene(sky).texture; pmrem.dispose();
}
painter('words', () => renderer?.domElement.setAttribute('aria-label', t('canvasLabel'))); // для читача екрана
// Без WebGL на місці полотна - зрозуміле повідомлення, а 3D-елементи керування (позначені data-needs-3d) вимикаються
// з поясненням замість своєї звичайної підказки.
function explainNo3d() {
  let msg = byId('no-webgl');
  if (!msg) {
    msg = document.createElement('div'); msg.id = 'no-webgl'; msg.setAttribute('role', 'alert');
    container.appendChild(msg);
  }
  msg.textContent = t('webglUnavailable');
  document.querySelectorAll('[data-needs-3d]').forEach((el) => {
    el.disabled = true; el.setAttribute('aria-disabled', 'true'); el.title = t('webglDisabledReason');
  });
}

// ---------- світло й підлога ----------
scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(150, 230, 130); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -250; key.shadow.camera.right = 250;
key.shadow.camera.top = 300; key.shadow.camera.bottom = -100;
scene.add(key);
const rim = new THREE.DirectionalLight(0x88aaff, 0.5); rim.position.set(-140, 120, -160); scene.add(rim);
// P1: підсвітка для розрізу — світить із камери, щоб «фальш-кришки» зрізу
// (onBeforeCompile у applySection) не тонули в чорному ambient 0.55 на фоні
// 0x0f1115 (виміряно на скрінах дослідження internals-3d).
const sectionFill = new THREE.PointLight(0xfff1e0, 0.9, 0, 0);
camera.add(sectionFill); scene.add(camera);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400),
  new THREE.MeshStandardMaterial({ color: config.colors.floor, roughness: 0.92, envMapIntensity: 0.25 })); // підлога темніша за піч
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(1200, 120, 0x3a4150, 0x232833); grid.position.y = 0.05; scene.add(grid);
const axes = new THREE.AxesHelper(80); scene.add(axes);
// Сітка/осі — орієнтир для 3D-виду; на технічному кресленні вони не мають сенсу і, гірше, дають діагональ через увесь
// кадр поверх виносок, тож там сховані незалежно від чекбокса.
function showGrid() { grid.visible = axes.visible = config.visibility.grid && config.viewMode === '3d'; }
painter('grid', showGrid); painter('view', showGrid);

// ---------- піч ----------
const materials = new Map(); // кеш stove-builder.js: ключ містить колір, тож чистити його не треба
let stove = null, refs = {};
// Дверцята і відстань між деталями рухаються плавно: *Now доганяє те, що каже config.
const doorAngle = () => (config.door.isOpen ? (config.door.hingeSide === 'right' ? 1 : -1) * THREE.MathUtils.degToRad(config.door.openAngleDeg) : 0);
const apart = () => (config.explode.enabled ? 1 : 0);
let doorNow = 0, apartNow = apart();

function rebuildStove() {
  if (!HAS_3D) return; // без WebGL сцену не будуємо (фізика/BOM від неї не залежать)
  if (stove) { scene.remove(stove); disposeGroup(stove); }
  ({ group: stove, refs } = buildStove(config, materials));
  scene.add(stove);
  doorNow = refs.doorPivot.rotation.y = doorAngle();
  floor.material.color.set(config.colors.floor);
  paint('visibility section grid explode zones focus');
}
painter('stove', rebuildStove);
let rebuildTimer = 0;
painter('stove-soon', () => { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuildStove, 120); });

painter('visibility', () => {
  if (stove) {
    refs.firebrick.visible = config.visibility.firebrick;
    refs.baffle.visible = config.visibility.baffle;
    if (refs.refractoryRoof) refs.refractoryRoof.visible = config.visibility.baffle;
    refs.airSystems.visible = config.visibility.airChannels;
    refs.chimney.visible = refs.collar.visible = config.visibility.chimney;
    if (refs.flow) refs.flow.visible = config.flow.visible;
  }
  syncLegend();
});
// Легенда кольорів: лише те, що зараз справді видно, - ручки заслінок і стрілки потоків.
function syncLegend() {
  const box = byId('legend3d'), flow = config.flow.visible, knobs = config.visibility.airChannels;
  box.hidden = !HAS_3D || config.viewMode !== '3d' || !(knobs || flow);
  for (const [name, on] of Object.entries({ baffle: flow || config.secondaryAir.bottomIntake, glass: hasDoorGlass(config), gas: flow })) box.querySelector(`.${name}`).hidden = !on;
}
painter('view', syncLegend);

// ---------- розріз ----------
const sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
// P1: фальш-кришки розрізу. Замість порожнистих зрізаних боксів (просто
// clippingPlanes на FrontSide) непрозорі матеріали при розрізі стають
// DoubleSide + shadowSide BackSide (без цього — shadow acne на шамоті,
// перевірено скріном у дослідженні) і отримують один патч onBeforeCompile,
// що фарбує «зворотні» грані суцільним світлим кольором — тоді видно
// перетин стінки/полиці/труби, а не дірку. Прозорі й MeshBasicMaterial
// (скло, innerChamber, зони, дим, стрілки потоків) пропускаємо: інакше
// напівпрозора зона innerChamber заливається кольором зрізу.
function patchSectionCap(m) {
  if (m.userData.sectionCapPatched) return;
  m.userData.sectionCapPatched = true;
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) gl_FragColor = vec4(mix(diffuse, vec3(1.0), 0.35) * 0.85, 1.0);\n#endif',
    );
  };
  m.customProgramCacheKey = () => 'section-cap';
}
function applySection(on = config.visibility.section) {
  sectionFill.visible = on;
  stove?.traverse((n) => {
    for (const m of [n.material ?? []].flat()) {
      m.clippingPlanes = on ? [sectionPlane] : []; m.clipShadows = true;
      if (!m.transparent && m.type !== 'MeshBasicMaterial') {
        patchSectionCap(m);
        m.side = on ? THREE.DoubleSide : THREE.FrontSide;
        m.shadowSide = on ? THREE.BackSide : null;
      }
      m.needsUpdate = true;
    }
  });
}
painter('section', () => applySection());

// ---------- температурні зони ----------
function heatColor(temp, lo, hi) {
  const k = THREE.MathUtils.clamp((temp - lo) / Math.max(1, hi - lo), 0, 1);
  return new THREE.Color().setHSL((1 - k) * 0.62, 0.9, 0.5); // синій → червоний
}
function paintZones() {
  const on = config.visibility.thermal;
  // Легенда зон (текст) видна лише при увімкненому чекбоксі: кольори — модельна оцінка, у кожної зони своя шкала.
  byId('thermalZonesHint').hidden = !on;
  if (!stove) return;
  refs.thermalZones.visible = on;
  // Яка температура фарбує яку зону й у якій шкалі — у реєстрі температур (js/temperatures.js, поле zone).
  if (!on) return;
  const { metrics } = PhysicsModel.evaluate(config);
  for (const { metric, zone } of MODEL_TEMPS) if (zone) refs[zone.mesh].material.color.copy(heatColor(metrics[metric], zone.lo, zone.hi));
}
painter('zones', paintZones);
painter('numbers', paintZones);

// ---------- розбирання ----------
function moveApart() {
  const dist = config.explode.distanceCm;
  // Задній вихід від'єднується НАЗАД і трохи вгору — уздовж власної осі
  // патрубка, а не вертикально крізь суцільну кришку.
  const flue = config.chimney.outlet === 'rear' ? [0, dist * 0.4, -dist * 1.2] : [0, dist * 1.2, 0];
  const shifts = {
    chimney: flue, collar: flue,
    doorPivot: [0, 0, dist * 0.9], firebrick: [-dist * 0.4, 0, 0],
    baffle: [dist * 0.35, dist * 0.2, 0], airSystems: [0, 0, dist * 0.65], chamber: [0, 0, -dist * 0.35],
  };
  for (const [name, [x, y, z]] of Object.entries(shifts)) {
    const part = refs[name], base = part?.userData.basePosition;
    if (base) part.position.set(base.x + x * apartNow, base.y + y * apartNow, base.z + z * apartNow);
  }
}
painter('explode', () => { apartNow = apart(); moveApart(); });

// ---------- камера ----------
function syncCamera(reposition) {
  fitCamera();
  const ty = THREE.MathUtils.clamp(config.camera.targetY, config.dimensions.legHeightCm + 10, config.dimensions.legHeightCm + config.dimensions.heightCm);
  controls.target.set(0, ty, 0);
  if (reposition) {
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1) dir.set(1, 0.7, 1);
    dir.normalize().multiplyScalar(config.camera.distance);
    camera.position.copy(controls.target.clone().add(dir));
  }
  controls.update();
}
// Вид із розмірами має власну нерухому камеру (views.js), тож там замість повзунків камери діє він.
painter('camera', () => { if (config.viewMode === '3d') syncCamera(true); else paint('view'); }); // відстань - з панелі
painter('focus', () => { if (config.viewMode === '3d') syncCamera(false); else paint('view'); }); // відстань, вибрану мишкою, не чіпаємо

// ---------- рух ----------
// Полум'я: чим сильніший вогонь режиму, тим вище й частіше воно коливається.
function moveFlame(time) {
  const base = config.operation.flameIntensity;
  const pulse = (Math.sin(time * (4 + base * 5)) + 1) * 0.5;
  const inten = Math.max(0.05, base * (0.75 + pulse * 0.5));
  refs.flame.visible = inten > 0.04;
  refs.flame.scale.y = 0.65 + inten * 1.1;
  refs.core.material.color.setHex(OPERATION_PRESETS[config.operation.mode].flameColor);
  refs.core.material.opacity = 0.25 + inten * 0.45;
  refs.outer.material.opacity = 0.12 + inten * 0.28;
  refs.sparks.forEach((s, i) => { s.position.y = 1 + ((time * (2 + i * 0.4) + i) % 7); });
}
function moveArrows(time) {
  if (!refs.flow?.visible || !config.flow.animated) return;
  const pulse = 0.58 + (Math.sin(time * 5) + 1) * 0.12;
  refs.flowArrows.forEach((arrow, i) => {
    arrow.line.material.opacity = pulse + (i % 2) * 0.08;
    arrow.cone.material.opacity = Math.min(1, pulse + 0.2);
  });
}
// Точки повітря й дим пливуть за часом, а не за кадрами: інакше на екрані 120 Гц вони бігли б удвічі швидше. speed - частка шляху за секунду.
function moveAir(time) {
  const on = config.flow.aero && config.flow.visible, speed = 0.24 + config.operation.flameIntensity * 0.48;
  refs.aeroParticles?.forEach((dot, i) => {
    dot.visible = on;
    if (!on) return;
    const { path: { pts }, t } = dot.userData, at = ((t + time * speed * (1 + (i % 2) * 0.25)) % 1) * (pts.length - 1), from = Math.min(pts.length - 2, Math.floor(at));
    dot.position.lerpVectors(pts[from], pts[from + 1], at - from);
  });
}
function moveSmoke(time) {
  const share = config.testBurn.smokeOpacityPct / 100, speed = 0.24 + config.operation.flameIntensity * 0.6;
  refs.smoke.visible = share > 0;
  if (!refs.smoke.visible) return;
  for (const puff of refs.smokeParticles) {
    const { t, x0, y0, y1, phase } = puff.userData, k = (t + time * speed) % 1;
    puff.position.y = y0 + k * (y1 - y0);
    puff.position.x = x0 + Math.sin(time * 2 + phase) * 1.2 * k;
    puff.scale.setScalar(0.6 + k * 1.4);
    puff.material.opacity = 0.06 + share * 0.35;
  }
}
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const time = clock.getElapsedTime();
  if (stove) {
    doorNow += (doorAngle() - doorNow) * 0.12;
    refs.doorPivot.rotation.y = doorNow;
    apartNow += (apart() - apartNow) * 0.1;
    moveApart(); moveFlame(time); moveArrows(time); moveAir(time); moveSmoke(time);
  }
  controls.update();
  renderer.render(scene, camera);
  if ((time * 10 | 0) % 10 === 0) paint('sizes');
}
export function startScene() {
  if (!HAS_3D) { painter('words', explainNo3d); explainNo3d(); return; } // останнім із текстів: він міняє підказки кнопок
  // Контейнер міняє розмір і від вікна, і від шторки.
  new ResizeObserver(() => {
    fitCamera();
    renderer.setSize(viewSize().w, viewSize().h);
    if (config.viewMode !== '3d') paint('view');
    renderer.render(scene, camera); // setSize очищає полотно: без цього кадр блимає
  }).observe(container);
  animate();
}

// ---------- для файлів ----------
export const snapshotUrl = () => (HAS_3D ? renderer.domElement.toDataURL('image/png') : '');
export function exportModel() {
  const model = stove.clone(true);
  // clone() лишає ті самі матеріали, що й на екрані, а розріз показує їх з обох боків. Файл пишеться пізніше, тож із розрізом він
  // отримує власні копії, зняті, поки розріз на мить вимкнено (на екрані цього не видно: код синхронний).
  if (config.visibility.section) {
    const copies = new Map();
    applySection(false);
    model.traverse((n) => { if (n.material) { if (!copies.has(n.material)) copies.set(n.material, n.material.clone()); n.material = copies.get(n.material); } });
    applySection(true);
  }
  const strip = (root) => {
    for (const child of root.children.slice()) {
      if (['flowVisualization', 'aeroFlow', 'innerChamber', 'doorSeal', 'thermalZones', 'smoke'].includes(child.name)) root.remove(child);
      else strip(child);
    }
  };
  strip(model);
  return model;
}
