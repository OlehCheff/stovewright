// Імена файлів, які віддає застосунок: <піч>-<що у файлі>-<дата>.<розширення>. Чиста логіка без DOM, щоб тестувалась у node.
import { MODEL_PRESETS, defaultConfig, normalizeConfig, applyModelPreset, applyModePreset } from './config.js';
import { designInternals } from './autodesign.js';
import { buildBOM, bomToCsv, buildDrawingSVG } from './bom.js';
import { STR, FILE_TXT } from './i18n.js';

// Ці файли відкривають програми верстатів і 3D-редактори, а частина програм не відкриває файл із неанглійськими літерами в імені.
const LATIN_EXT = ['dxf', 'gltf', 'stl'];
const SIZES = ['widthCm', 'depthCm', 'heightCm'];

// Готова модель такою, якою її робить кнопка «Застосувати».
function readyStove(id) {
  const cfg = applyModelPreset(normalizeConfig(structuredClone(defaultConfig)), id);
  return designInternals(applyModePreset(cfg, cfg.operation.mode));
}
// Папери, за якими піч роблять, без дати. Заслінки, вигляд, кімната й дрова на них не впливають, а сталь, скло чи вихід труби - так.
const papers = (cfg) => buildDrawingSVG(cfg, 'en', '') + bomToCsv(buildBOM(cfg, null, 'en'), 'en');

// Яка це готова модель: { id, changed } або null, коли корпус іншого розміру. Вибору моделі застосунок не зберігає
// (після F5 у списку знову WS-6), тож упізнаємо її за самою піччю: ті самі папери - та сама модель.
export function modelOf(cfg) {
  const ids = Object.keys(MODEL_PRESETS).filter((id) => SIZES.every((k) => MODEL_PRESETS[id].patch.dimensions[k] === cfg.dimensions[k]));
  if (!ids.length) return null;
  const mine = papers(cfg), same = ids.find((id) => papers(readyStove(id)) === mine);
  if (same) return { id: same, changed: false };
  // WS-3 і її прототип мають один корпус: змінену піч відносимо до тієї, чий бафль у ній стоїть.
  return { id: ids.find((id) => (MODEL_PRESETS[id].patch.baffle.type || 'plate') === cfg.baffle.type) || ids[0], changed: true };
}

// Назва печі словами: «WS-7», «WS-3 прототип зі змінами», «піч 60x50x80». Та сама на аркуші креслення, у звіті й у файлі (там через дефіс).
export function stoveName(cfg, lang, unit = '') {
  const tx = FILE_TXT[lang];
  let model = null;
  try { model = modelOf(cfg); } catch (e) { console.error('model name failed:', e); } // ім'я не має зривати збереження: лишаються розміри
  if (!model) return `${tx.own} ${SIZES.map((k) => Math.round(cfg.dimensions[k] * 10) / 10).join('x')}${unit && ` ${unit}`}`;
  const label = STR[lang][MODEL_PRESETS[model.id].labelKey].split(' · ')[0]; // «WS-3 прототип · ~3.1 кВт»: лише назва
  return model.changed ? `${label} ${tx.changed}` : label;
}

// cfg = null - у файлі не одна піч (журнал тестів), тож моделі в імені немає. Без ext - заголовок друкованого звіту: браузер
// пропонує його як ім'я PDF. Дата місцева, а не UTC: інакше вночі файл мав би вчорашню.
export function fileName(cfg, lang, what, ext = '', now = new Date()) {
  const l = lang === 'en' || LATIN_EXT.includes(ext) ? 'en' : 'uk';
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  return [...(cfg ? [stoveName(cfg, l).replace(/\s+/g, '-')] : []), FILE_TXT[l][what], day].join('-') + (ext && `.${ext}`);
}
