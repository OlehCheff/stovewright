// Підбір печі під приміщення: потрібна потужність з об'єму/площі та призначення,
// далі автопідбір габаритів (з внутрішньою геометрією під макс. ККД).
import { normalizeConfig, applyModePreset, applyModelPreset, MODEL_PRESETS, isFrameBaffle } from './config.js';
import { ROOM_ENOUGH, ROOM_KW, ROOM_NEED } from './estimates.js';
import { OVERSIZE_RATIO } from './thresholds.js';
import { PhysicsModel } from './physics-model.js';
import { designInternals } from './autodesign.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

// Скільки тепла треба на 1 м³ і який запас (ROOM_NEED) - у estimates.js; тут - режим, у якому піч гріє це приміщення.
export const PURPOSES = {
  sauna:    { labelKey: 'purposeSauna',    ...ROOM_NEED.sauna,    mode: 'high',   minVol: 4,  maxVol: 60 },
  room:     { labelKey: 'purposeRoom',     ...ROOM_NEED.room,     mode: 'medium', minVol: 20, maxVol: 500 },
  workshop: { labelKey: 'purposeWorkshop', ...ROOM_NEED.workshop, mode: 'high',   minVol: 30, maxVol: 1000 },
};

// Поріг «піч завелика» (OVERSIZE_RATIO) живе в thresholds.js разом з іншими порогами.
export { OVERSIZE_RATIO };

export function roomVolume(room) {
  if (!room) return 60;
  return room.inputMode === 'area'
    ? (+room.areaM2 || 30) * (+room.ceilingM || 2.7)
    : (+room.volumeM3 || 60);
}

// Потреба приміщення, а не можливості печі. Колишні межі 1…20 кВт просто
// повторювали штучні межі моделі: майстерня на 1000 м³ «потребувала» 20 кВт
// замість 65, а кімната на 3 м³ — 1 кВт замість 0.26. Лишаємо тільки
// санітарні межі, щоб число не було нулем чи абсурдом.
export function requiredPowerKw(purpose, volumeM3) {
  const p = PURPOSES[purpose] || PURPOSES.room;
  return clamp(volumeM3 * p.kwPerM3 * p.reserve, ROOM_KW.min, ROOM_KW.max);
}

// Підбір габаритів: масштабуємо пропорційну форму і беремо найближчу потужність.
// Двофазний пошук: грубий скан (крок 0.05, як раніше) + точний прохід лише
// навколо найкращого грубого кандидата. Суцільний дрібний крок на всьому
// діапазоні майже потроїв час одного кліку (кожен designInternals() сам
// запускає перебір бафля), а вузький другий прохід ловить ту саму точність
// (сусідні grid-точки коарс-скану інколи давали розрив 1.34→2.62 кВт при
// цілі 1.95 кВт — майстерня 30 м³, похибка −31%) майже без втрати швидкодії.
export function sizeStoveForPower(targetKw, baseCfg) {
  const shape = { w: 70, d: 55, h: 95 };
  const evalScale = (s) => {
    const c = normalizeConfig(JSON.parse(JSON.stringify(baseCfg)));
    c.dimensions.widthCm = clamp(Math.round(shape.w * s), 30, 140);
    c.dimensions.depthCm = clamp(Math.round(shape.d * s), 30, 120);
    c.dimensions.heightCm = clamp(Math.round(shape.h * s), 40, 180);
    const designed = designInternals(c);
    const kw = PhysicsModel.evaluate(designed).metrics.heatOutputKw;
    return { s, err: Math.abs(kw - targetKw), config: designed, kw: round(kw, 2) };
  };
  let best = null;
  for (let s = 0.55; s <= 1.95; s += 0.05) {
    const r = evalScale(s);
    if (!best || r.err < best.err) best = r;
  }
  for (let s = Math.max(0.5, best.s - 0.06); s <= Math.min(2.0, best.s + 0.06); s += 0.015) {
    if (Math.abs(s - best.s) < 1e-9) continue;
    const r = evalScale(s);
    if (r.err < best.err) best = r;
  }
  return best;
}

// Повертає рекомендацію для поточного призначення і приміщення. Потужність береться
// для РЕЖИМУ ПРИЗНАЧЕННЯ (PURPOSES[..].mode: той самий, що ставить «Підібрати під кімнату»),
// а не для поточного режиму перемикача: розпал (start-up) чи «на ніч» - короткочасні
// режими, їх нечесно порівнювати з постійною потребою кімнати.
export function evaluateRoom(cfg) {
  const volume = roomVolume(cfg.room);
  const purpose = PURPOSES[cfg.room.purpose] || PURPOSES.room;
  const target = requiredPowerKw(cfg.room.purpose, volume);
  let refCfg = cfg;
  if (cfg.operation.mode !== purpose.mode) {
    refCfg = JSON.parse(JSON.stringify(cfg));
    applyModePreset(refCfg, purpose.mode);
  }
  const actual = PhysicsModel.evaluate(refCfg).metrics.heatOutputKw;
  const ratio = target > 0 ? actual / target : 0;
  const enough = actual >= target * ROOM_ENOUGH;
  return {
    volume: round(volume, 1),
    targetKw: round(target, 2),
    actualKw: actual,
    mode: purpose.mode,
    enough,
    // 'low' | 'ok' | 'oversized' (enough лишено для зворотної сумісності)
    status: !enough ? 'low' : ratio > OVERSIZE_RATIO ? 'oversized' : 'ok',
    ratio: round(ratio, 2),
  };
}

// Готова модель такою, якою її поставить кнопка: з вашими димоходом і дровами та режимом призначення печі.
export function modelForRoom(cfg, id) {
  const c = applyModelPreset(structuredClone(cfg), id);
  applyModePreset(c, (PURPOSES[c.room.purpose] || PURPOSES.room).mode);
  return designInternals(c);
}
// Найменша готова модель, якої досить для приміщення: { id, room } або null, коли замала й найбільша.
// Прототип не радимо: його ще не випробувано. Приміщення печі не міняє, тож моделі рахуємо раз, а повзунок площі їх не перебудовує.
const ADVICE_IDS = Object.keys(MODEL_PRESETS).filter((id) => !isFrameBaffle(MODEL_PRESETS[id].patch));
let cached = { key: '', models: [] };
export function adviseModel(cfg) {
  const { room, camera, colors, ...rest } = modelForRoom(cfg, ADVICE_IDS[0]), key = JSON.stringify(rest);
  if (cached.key !== key) cached = { key, models: ADVICE_IDS.map((id) => ({ id, config: modelForRoom(cfg, id) })) };
  for (const { id, config } of cached.models) {
    const r = evaluateRoom({ ...config, room: cfg.room });
    if (r.enough) return { id, room: r };
  }
  return null;
}
