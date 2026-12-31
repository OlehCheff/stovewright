// Яка піч відкрита: готова модель, конструкція бафля й дверцят, режим, вихід труби, «Перепроєктувати» і «Скинути».
import { applyModelPreset, applyModePreset, defaultConfig, getByPath, isFrameBaffle, modeAir, MODEL_PRESETS, normalizeConfig, rearOutletLayout, setByPath } from '../config.js';
import { designInternals } from '../autodesign.js';
import { modelOf } from '../filenames.js';
import { html, setHtml } from '../html.js';
import { byId, change, config, EVERYTHING, onClick, painter, safe, t } from './state.js';
import { confirmThen, withUndo } from './notices.js';
import { resetCamera } from './scene.js';

painter('words', () => {
  const select = byId('modelPreset'), chosen = select.value;
  setHtml(select, html`${Object.entries(MODEL_PRESETS).map(([id, { labelKey }]) => html`<option value="${id}">${t(labelKey)}</option>`)}`);
  if (chosen) select.value = chosen;
});
// Готова модель, якою є відкрита піч (сам вибір не зберігається); для власного розміру - WS-6, як у нової печі.
painter('model', () => { byId('modelPreset').value = safe(() => modelOf(config)?.id, 'modelOf') || 'ws6'; });
// Патрубок має сенс лише там, де є горизонталь: верхній вихід прямо вгору її не має взагалі.
painter('controls', () => { byId('connectorRow').style.display = config.chimney.outlet === 'top' && config.chimney.route === 'up' ? 'none' : ''; });

const onPick = (id, fn) => byId(id).addEventListener('change', (e) => fn(e.target.value));
export function startModel() {
  // «Застосувати» замінює габарити й внутрішню геометрію: без підтвердження (дію явно обрано), але зі «Скасувати».
  onClick('applyPreset', () => withUndo('undoPreset', () => change((cfg) => {
    const next = applyModelPreset(cfg, byId('modelPreset').value);
    return designInternals(applyModePreset(next, next.operation.mode));
  })));
  // Збережена піч завантажується з keepBaffle (геометрія авторитетна), тож після оновлення фізики бафль, отвори й діаметр
  // труби лишаються старими. Ця кнопка - явне повне перепроєктування: один клік, жодних прихованих змін під час перетягування.
  onClick('redesignInternals', () => withUndo('undoRedesign', () => change((cfg) => designInternals(cfg))));
  // Конструкція бафля й дверцят: інші деталі, інша топка й інший шлях газів, тож усе всередині рахуємо заново.
  for (const [id, part] of [['baffleType', 'baffle'], ['doorType', 'door']]) {
    onPick(id, (type) => withUndo('undoRedesign', () => change((cfg) => {
      const baffleAir = 'operation.secondaryAirPct', byMode = getByPath(cfg, baffleAir) === modeAir(cfg)[baffleAir];
      cfg[part].type = type;
      if (byMode) setByPath(cfg, baffleAir, modeAir(cfg)[baffleAir]); // при розпалі в рами це повітря інше
      return designInternals(normalizeConfig(cfg));
    })));
  }
  // Режим ставить повітря й полум'я, а бафль підбирається під нього, як і після перезавантаження: інакше сесія і F5 давали різні числа.
  onPick('operationMode', (mode) => change((cfg) => designInternals(applyModePreset(cfg, mode)), 'controls stove numbers'));
  // Вихід і маршрут міняють геометрію (комір, патрубок, трійник) і тягу. Бафль при цьому НЕ перепідбирається, хіба що задній
  // комір над ним не влазить: тоді оптимізатор віддає перевагу місцю для коміра (немає й такого - REAR_OUTLET_NO_ROOM).
  // У рами з труби висоту задає конструкція, а не вибір, тож на зміну виходу рахуємо її щоразу: інакше після повернення
  // на верхній вихід вона лишилась би опущеною. Маршрут на раму не впливає.
  for (const part of ['outlet', 'route']) {
    onPick(part === 'outlet' ? 'chimneyOutlet' : 'chimneyRoute', (value) => change((cfg) => {
      cfg.chimney[part] = value;
      normalizeConfig(cfg);
      if ((part === 'outlet' && isFrameBaffle(cfg)) || (cfg.chimney.outlet === 'rear' && !rearOutletLayout(cfg).fits)) designInternals(cfg);
    }, 'controls stove numbers'));
  }
  // «Скинути» знищує весь поточний проєкт (і калібрування в ньому): спершу підтвердження, потім «Скасувати».
  onClick('resetConfig', () => confirmThen('confirmResetMsg', 'confirmResetYes', () => withUndo('undoReset', () => {
    resetCamera();
    change(() => designInternals(normalizeConfig(structuredClone(defaultConfig))), `${EVERYTHING} model`);
  })));
}
