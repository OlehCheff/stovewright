// Розрахунок на панелі: показники, «Проблеми», перевірка конфігурації, вихід труби, підсумок автопідбору, матеріали.
import { hasDoorGlass, validateConfig } from '../config.js';
import { compareOutlets, PhysicsModel } from '../physics-model.js';
import { evaluateRoom } from '../room.js';
import { buildBOM } from '../bom.js';
import { buildSpec } from '../spec.js';
import { configVerdict } from '../thresholds.js';
import { MODEL_TEMPS } from '../temperatures.js';
import { OUTLET_TXT, VALIDATION_TXT, WARN_ARG, WARN_TXT } from '../i18n.js';
import { html, setHtml } from '../html.js';
import { byId, config, lang, painter, safe, t } from './state.js';
import { roomStatusText } from './room-card.js';

// Усе, що можна сказати про відкриту піч: одна оцінка для екрана й для друку. Єдиний вердикт (thresholds.js) - геометрія,
// попередження фізики, посадки деталей і приміщення: «піч замала» не сумісна з банером «коректна».
export function assess() {
  const physics = PhysicsModel.evaluate(config), validation = validateConfig(config);
  // Збій списку деталей чи оцінки приміщення не має ховати решту.
  const bom = safe(() => buildBOM(config, physics, lang), 'bom'), room = safe(() => evaluateRoom(config), 'room');
  return { physics, validation, bom, room, verdict: configVerdict(validation, physics.warnings, bom?.fitIssues, room?.status) };
}
export const VERDICT = {
  ok: ['ok', '✓', 'validConfig'], warn: ['warning', '!', 'validConfigNotes'],
  danger: ['error', '✕', 'validConfigDanger'], error: ['error', '✕', 'validConfigErrors'],
};
export const geometryText = ({ code, values = {} }) => VALIDATION_TXT[lang][code]?.(values) ?? code;
// Число в тексті попередження - з поля, названого в таблиці WARN_ARG (i18n.js), а не «здогадкою»: та підставляла тягу
// в будь-який новий код. Поля немає - показуємо готове українське повідомлення з моделі.
export function warningText({ code, message }, metrics) {
  const text = WARN_TXT[lang][code];
  if (typeof text !== 'function') return text || message;
  const value = metrics[WARN_ARG[code]];
  return value === undefined ? message : text(value);
}
export const roomProblem = (room) => (!room || room.status === 'ok' ? [] : [`! ${t('secPurpose')}: ${roomStatusText(room)}`]);
export const fitText = (bom) => t('bomFitIssues', { count: bom.fitIssues });

// ---------- показники ----------
const CELLS = {
  'm-eff': (m) => `${m.efficiencyPct}%`,
  'm-kw': (m) => `${m.heatOutputKw} ${t('unitKw')}`,
  'm-burn': (m) => `${m.burnTimeHours} ${t('unitH')}`,
  'm-draft': (m) => `${m.draftPa} ${t('unitPa')} · ${m.fireboxLiters} ${t('unitL')}`,
  'm-secondary-area': (m) => `${m.secondaryOpeningAreaCm2} ${t('unitCm2')}`,
  'm-secondary-velocity': (m) => `${m.secondaryVelocityMs} ${t('unitMs')}`,
  'm-airwash-area': (m) => `${m.airWashOpeningAreaCm2} ${t('unitCm2')}`,
  'm-airwash-velocity': (m) => `${m.airWashVelocityMs} ${t('unitMs')}`,
  'm-residence': (m) => `${m.gasResidenceSeconds} ${t('unitS')}`,
  'm-flue-loss': (m) => `${m.flueLossPct}%`,
  'm-thermal-eff': (m) => `${m.combustionEfficiencyPct}% → ${m.efficiencyPct}%`,
  'm-secondary-active': (m) => t(m.secondaryActive ? 'secActive' : 'secInactive'),
  'm-equiv-ratio': (m) => `${m.lambda} (${m.equivalenceRatio})`,
  'm-tertiary-area': (m) => `${m.tertiaryAreaCm2} ${t('unitCm2')}`,
  // Нижній вхід: «відкрито / повна» і площа всього шляху. Прочерк - каналу немає (низькі ніжки або опцію вимкнено).
  'm-intake-area': (m) => (m.secondaryIntakeFullCm2 > 0 ? `${m.secondaryIntakeOpenCm2} / ${m.secondaryIntakeFullCm2} ${t('unitCm2')}` : '—'),
  'm-intake-path': (m) => `${m.secondaryPathAreaCm2} ${t('unitCm2')}`,
  'm-room-pipe': (m) => `${m.roomPipeGainPct}% (Σ ${m.efficiencyWithPipePct}%)`,
};
function showMetrics(m) {
  for (const [id, text] of Object.entries(CELLS)) byId(id).textContent = text(m);
  // Усі модельні температури - з реєстру js/temperatures.js: підпис, джерело й місце в тракті живуть там.
  for (const { cell, metric } of MODEL_TEMPS) if (cell) byId(cell).textContent = `${m[metric]} °C`;
  // Дверцята без скла: повітря на скло немає, тож замість нулів його клітинки показують прочерк.
  if (!hasDoorGlass(config)) for (const id of ['m-airwash-area', 'm-airwash-velocity', 'm-airwash-preheat']) byId(id).textContent = '—';
}

// ---------- проблеми ----------
function showProblems({ physics: { warnings, metrics }, validation, room, verdict: { level } }) {
  setHtml(byId('warnings'), warnings.length
    ? html`${warnings.map((w) => html`<li class="${w.level}" data-code="${w.code}">${warningText(w, metrics)}</li>`)}` // код - лише для розробника
    : html`<li>${t(level === 'ok' ? 'noIssues' : 'noPhysicsWarnings')}</li>`);
  // Банер - лише з вердикту: «коректна» тільки при 'ok'.
  const [look, mark, key] = VERDICT[level];
  setHtml(byId('validationList'), html`<li class="${look}">${mark} ${t(key)}</li>${[
    ...validation.errors.map((i) => html`<li class="error">✕ ${geometryText(i)}</li>`),
    ...validation.warnings.map((i) => html`<li class="warning">! ${geometryText(i)}</li>`),
    ...roomProblem(room).map((text) => html`<li class="warning">${text}</li>`)]}`);
}
// «Який вихід труби кращий саме тут»: 'ok' - обрано кращий, 'warn' - інший (це дозволено: проєкт, а не заборона).
function showOutlet() {
  const { winner, code, values } = compareOutlets(config), target = byId('outletVerdict');
  target.className = winner === config.chimney.outlet ? 'hint ok' : 'hint warn';
  target.textContent = `${t('outletRecommended')}: ${t(winner === 'rear' ? 'outletRear' : 'outletTop')} — ${OUTLET_TXT[lang][code](values)}`;
}

// ---------- підсумки ----------
function showAuto(m) {
  const { baffle, chimney, thermal, secondaryAir } = config;
  setHtml(byId('autoSummary'), html`<b>${t('autoTitle')}</b> · ${t('kEff')} <b>${m.efficiencyPct}%</b> · ${t('autoBaffle')} <b>${baffle.heightCm} ${t('unitCm')}</b> · ${t('autoChimney')} <b>Ø${chimney.diameterCm} ${t('unitCm')} × ${chimney.heightCm} ${t('unitCm')}</b> · ${t('autoInsulation')} <b>${thermal.insulationThicknessCm} ${t('unitCm')}</b> · ${t('autoSecondary')} <b>${secondaryAir.holeCount}×Ø${secondaryAir.holeDiameterCm}</b>`);
}
function showMaterials(bom) {
  const sum = bom.totals, row = (key, value, unit = '') => html`${t(key)}: <b>${value}${unit && ` ${t(unit)}`}</b>`;
  setHtml(byId('bomSummary'), html`${row('bomSteel', sum.steelMassKg, 'unitKg')} · ${row('bomArea', sum.steelAreaM2, 'unitM2')} · ${row('bomBrick', sum.brickMassKg, 'unitKg')} · ${row('bomInsulation', sum.insulationMassKg, 'unitKg')} · ${row('bomTotal', sum.totalMassKg, 'unitKg')}<br>
    ${row('bomCut', sum.cutAreaM2, 'unitM2')} · ${row('bomWeld', sum.weldMeters, 'unitM')} · ${row('bomPurchased', sum.purchasedCount)} · <span class="est">${t('bomEstimate')}</span>${bom.fitIssues ? html`<br><span class="bad">${fitText(bom)}</span>` : ''}`);
  setHtml(byId('bomSpec'), html`${buildSpec(bom, lang).map((s) => html`<div><b>${s.name}</b>: ${s.text}</div>`)}`);
}

painter('numbers', () => {
  const now = assess();
  safe(() => showMetrics(now.physics.metrics), 'metrics');
  safe(() => showProblems(now), 'problems');
  safe(showOutlet, 'outlet');
  safe(() => showAuto(now.physics.metrics), 'auto');
  safe(() => showMaterials(now.bom), 'materials');
});
