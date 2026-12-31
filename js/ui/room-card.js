// Картка «Яка піч потрібна?»: скільки тепла треба приміщенню, порада з готовою моделлю і підбір розмірів.
import { applyModePreset, MODEL_PRESETS } from '../config.js';
import { designInternals } from '../autodesign.js';
import { adviseModel, evaluateRoom, modelForRoom, PURPOSES, requiredPowerKw, roomVolume, sizeStoveForPower } from '../room.js';
import { html, setHtml } from '../html.js';
import { byId, change, config, EVERYTHING, modeText, onClick, painter, setLive, t } from './state.js';
import { withUndo } from './notices.js';

// Підсумок одним реченням: тут, у перевірці конфігурації й на друку.
export const roomStatusText = ({ status, ratio }) => t({ low: 'roomNotEnough', oversized: 'roomOversized', ok: 'roomEnough' }[status], { ratio });

painter('controls', () => {
  const byArea = config.room.inputMode === 'area';
  for (const [id, on] of Object.entries({ volumeRow: !byArea, areaRow: byArea, ceilingRow: byArea })) byId(id).style.display = on ? '' : 'none';
});
painter('numbers', () => {
  const r = evaluateRoom(config);
  setHtml(byId('roomResult'), html`${t('roomVolume')}: <b>${r.volume} ${t('unitM3')}</b> · ${t('roomNeed')}: <b>${r.targetKw} ${t('unitKw')}</b> · ${t('roomActual')}: <b>${r.actualKw} ${t('unitKw')}</b> (${t('roomForMode', { mode: modeText(r.mode) })}) <span class="${{ low: 'bad', oversized: 'warn', ok: 'ok' }[r.status]}">${roomStatusText(r)}</span>`);
});
// Порада: відкрита піч підходить, або яку готову модель поставити.
painter('numbers', () => {
  const fits = evaluateRoom(config).status === 'ok', best = fits ? null : adviseModel(config), button = byId('useModel');
  const key = fits ? 'roomFits' : !best ? 'roomNone' : best.room.status === 'oversized' ? 'roomTooSmall' : 'roomAdvise';
  const model = best && t(MODEL_PRESETS[best.id].labelKey).split(' · ')[0];
  setLive('roomAdvice', t(key, { model, kw: best?.room.actualKw }));
  button.hidden = key !== 'roomAdvise';
  if (!button.hidden) { button.dataset.model = best.id; button.textContent = t('roomUse', { model }); }
});

function fitToRoom(cfg) {
  // Спочатку ставимо режим, що відповідає призначенню, і лише потім підбираємо габарити,
  // інакше підбір рахується для старого режиму і фактична потужність не збігається.
  applyModePreset(cfg, (PURPOSES[cfg.room.purpose] || PURPOSES.room).mode);
  designInternals(cfg);
  return sizeStoveForPower(requiredPowerKw(cfg.room.purpose, roomVolume(cfg.room)), cfg)?.config;
}
export function startRoomCard() {
  onClick('useModel', (e) => withUndo('undoPreset', () => change((cfg) => modelForRoom(cfg, e.target.dataset.model), `${EVERYTHING} model`)));
  onClick('fitRoom', () => withUndo('undoFitRoom', () => change(fitToRoom)));
}
