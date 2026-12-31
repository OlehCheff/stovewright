// Порівняння: запамʼятована піч поруч із відкритою.
import { normalizeConfig } from '../config.js';
import { PhysicsModel } from '../physics-model.js';
import { html, setHtml } from '../html.js';
import { byId, config, onClick, t } from './state.js';

const COMPARE_KEY = 'woodstove2CompareV1';
// Запамʼятована піч - недовірені дані (localStorage): доповнюємо й обмежуємо, як будь-який чужий конфіг.
function savedStove() {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPARE_KEY));
    return saved && normalizeConfig(saved);
  } catch { return null; }
}
// Головні показники печі: [назва, значення]. Той самий перелік - на друку.
export function mainFigures(cfg) {
  const m = PhysicsModel.evaluate(cfg).metrics, { widthCm, depthCm, heightCm } = cfg.dimensions;
  return [
    [t('metricPower'), `${m.heatOutputKw} ${t('unitKw')}`], [t('metricEfficiency'), `${m.efficiencyPct}%`],
    [t('metricBurn'), `${m.burnTimeHours} ${t('unitH')}`], [t('metricDraft'), `${m.draftPa} ${t('unitPa')}`],
    [t('flueOutlet'), t(cfg.chimney.outlet === 'rear' ? 'outletRear' : 'outletTop')],
    [t('metricWidth'), `${widthCm} ${t('unitCm')}`], [t('metricDepth'), `${depthCm} ${t('unitCm')}`], [t('metricHeight'), `${heightCm} ${t('unitCm')}`],
  ];
}
function showCompare() {
  const saved = savedStove(), target = byId('compareContent');
  if (!saved) { setHtml(target, html`<p class="sub">${t('compareNone')}</p>`); return; }
  const before = mainFigures(saved), rows = mainFigures(config).map(([name, value], i) => html`<tr><td>${name}</td><td>${before[i][1]}</td><td>${value}</td></tr>`);
  // Під таблицею - та сама підказка «розрахункове значення», що біля ККД на екрані (calcNote, одне джерело в i18n.js).
  setHtml(target, html`<table class="compare-table"><thead><tr><th></th><th>${t('compareSaved')}</th><th>${t('compareCurrent')}</th></tr></thead><tbody>${rows}</tbody></table><p class="calc-note">${t('calcNote')}</p>`);
}
export function startCompare() {
  onClick('saveCompare', () => { try { localStorage.setItem(COMPARE_KEY, JSON.stringify(config)); } catch { /* сховище недоступне */ } });
  onClick('openCompare', () => { showCompare(); byId('compareModal').showModal(); });
  onClick('closeCompare', () => byId('compareModal').close());
  onClick('clearCompare', () => { localStorage.removeItem(COMPARE_KEY); showCompare(); });
}
