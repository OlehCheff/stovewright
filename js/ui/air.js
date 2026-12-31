// Повітря для горіння: рядок під режимом, шкала «мало - добре - забагато» і «Повернути як у режимі».
import { applyModeAir, getByPath, hasDoorGlass, modeAir } from '../config.js';
import { PhysicsModel } from '../physics-model.js';
import { phiGaugeState } from '../thresholds.js';
import { byId, change, config, modeText, onClick, painter, setLive, t } from './state.js';

// Де зараз стоять три повзунки повітря. Дверцята без скла повітря на скло не мають.
painter('controls', () => {
  const pct = (key, path) => `${t(key)} ${Math.round(getByPath(config, path))}%`;
  byId('modeHint').textContent = [modeText(config.operation.mode), pct('airShortWood', 'primaryAir.openPct'), pct('airShortBaffle', 'operation.secondaryAirPct'),
    ...(hasDoorGlass(config) ? [pct('airShortGlass', 'airWash.intakePct')] : [])].join(' · ');
  byId('airReset').disabled = Object.entries(modeAir(config)).every(([path, v]) => getByPath(config, path) === v);
});

const TONES = { ok: '#22c55e', soft: '#eab308', warn: '#f97316' };
painter('numbers', () => {
  const { metrics, mode } = PhysicsModel.evaluate(config), marker = byId('phiMarker');
  // Шкала - у скільки разів повітря більше за мінімум (λ від 1 до 3.5): додали повітря - позначка йде праворуч, «добре» посередині.
  marker.style.left = `${Math.max(0, Math.min(1, (metrics.lambda - 1) / 2.5)) * 100}%`;
  // Стан за тим самим округленим Φ, що й MIX_RICH/MIX_LEAN у «Проблемах» (phiGaugeState, thresholds.js).
  const { key, tone } = phiGaugeState(metrics.equivalenceRatio2, mode);
  marker.style.background = TONES[tone];
  byId('phiStatus').style.color = tone === 'ok' ? '#86efac' : '';
  // Поради радять повітря на скло; дверцята без скла його не мають - там окремий текст.
  setLive('phiStatus', t(!hasDoorGlass(config) && (key === 'phiRich' || key === 'phiLean') ? `${key}NoWash` : key));
});

export function startAir() {
  onClick('airReset', () => change(applyModeAir, 'controls stove numbers'));
}
