// Панель: поля, тексти двома мовами, вікна. Поля описано в index.html, тож новий повзунок - це рядок розмітки, підпис у
// i18n.js і поле в config.js:
//   data-path     - що міняє в config (кілька місць - через пробіл; показуємо перше);
//   data-unit     - одиниця: ключ STR або сам знак;
//   data-then     - що перемалювати (назви - у state.js); без нього - 3D і всі розрахунки;
//   data-redesign - новий розмір міняє й усе всередині печі;
//   data-own      - зміну робить власний обробник (model.js), панель лише показує значення.
import { getByPath, hasDoorGlass, normalizeConfig, setByPath } from '../config.js';
import { designInternals } from '../autodesign.js';
import { TOUR } from '../i18n.js';
import { html, raw, setHtml } from '../html.js';
import { safetyHtml, safetyShortLine, safetyUntested } from '../safety.js';
import { byId, change, config, lang, onClick, paint, painter, switchLang, t } from './state.js';
import { toaster } from './notices.js';

const fields = [...document.querySelectorAll('#panel [data-path]')];
const paths = (el) => el.dataset.path.split(' ');
const valueOf = (el) => getByPath(config, paths(el)[0]);

painter('controls', () => {
  for (const el of fields) {
    const value = valueOf(el);
    if (el.type === 'checkbox') el.checked = value; else el.value = value;
    showValue(el, value);
  }
  byId('toggleDoor').textContent = t(config.door.isOpen ? 'closeDoor' : 'openDoor');
  byId('toggleExplode').textContent = t(config.explode.enabled ? 'assemble' : 'explode');
  // Дверцята без скла: повітря на скло, колір скла й вимір T скла нічого не змінюють, тож вимкнені.
  const glass = hasDoorGlass(config);
  for (const id of ['airWashIntakePct', 'airWashIntakePct-v', 'glassColor', 'glassTempC', 'glassTempC-v']) byId(id).disabled = !glass;
  byId('airNoGlass').hidden = glass;
});
// Значення біля повзунка: число в полі, одиниця поруч; для кольору - його код текстом.
export function showValue(el, value) {
  if (el.type === 'color') { byId(`${el.id}-v`).textContent = value; return; }
  if (el.type !== 'range') return;
  const number = +el.step < 0.1 ? value.toFixed(2) : value, unit = t(el.dataset.unit || ''), field = byId(`${el.id}-v`);
  field.value = number; field.nextElementSibling.textContent = unit;
  el.setAttribute('aria-valuetext', `${number}${unit === '%' || unit === '°' ? '' : ' '}${unit}`.trim());
}
// Число можна вписати: пальцем повзунок на 53 см точно не поставиш. Далі все робить сам повзунок (межі, крок, перерахунок).
// Поле текстове, а не number: там «2,7» з комою залежно від браузера ставало б 27.
function addNumberField(el) {
  const box = document.createElement('label'), field = document.createElement('input'), unit = document.createElement('span');
  box.className = 'num'; field.id = `${el.id}-v`; unit.id = `${el.id}-u`;
  field.type = 'text'; field.inputMode = 'decimal'; field.autocomplete = 'off';
  document.querySelector(`label[for="${el.id}"]`).id = `${el.id}-l`;
  field.setAttribute('aria-labelledby', `${el.id}-l ${unit.id}`);
  field.toggleAttribute('data-needs-3d', el.hasAttribute('data-needs-3d'));
  box.append(field, unit); byId(field.id).replaceWith(box);
  const enter = () => {
    const v = parseFloat(field.value.replace(',', '.')), was = valueOf(el);
    if (!Number.isFinite(v) || v === was) { showValue(el, was); return; }
    el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
    if (v < +el.min || v > +el.max) toaster.show({ message: () => t('numRange', { min: el.min, max: `${el.max} ${unit.textContent}`.trim() }), autoMs: 5000 });
  };
  field.addEventListener('change', enter);
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
  field.addEventListener('focus', () => field.select());
}
function bindField(el) {
  const slider = el.type === 'range', { then = slider ? 'stove-soon numbers sizes' : 'stove numbers' } = el.dataset;
  el.addEventListener(slider || el.type === 'color' ? 'input' : 'change', () => change((cfg) => {
    const value = el.type === 'checkbox' ? el.checked : slider ? +el.value : el.value;
    for (const path of paths(el)) setByPath(cfg, path, value);
    normalizeConfig(cfg);
    if ('redesign' in el.dataset) designInternals(cfg);
  }, `controls ${then}`));
}

// Застереження - першим із текстів і окремо: збій будь-якого іншого не має лишити екран без нього.
// Самих слів немає ні в index.html, ні тут: лише в SAFETY_TXT (i18n.js).
painter('words', () => { byId('safetyShort').textContent = safetyShortLine(lang); byId('safetyUntested').textContent = safetyUntested(lang); setHtml(byId('safetyFull'), safetyHtml(lang)); });
painter('words', () => {
  document.documentElement.lang = lang; document.title = t('title');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  byId('langToggle').textContent = lang === 'en' ? 'UA' : 'EN';
  for (const a of document.querySelectorAll('.pages a')) a.search = lang === 'en' ? '?lang=en' : ''; // ті сторінки відкриються цією ж мовою
  for (const [id, key] of Object.entries({ redesignInternals: 'redesignTip', exportGltf: 'exportGltfTip', exportStl: 'exportStlTip', moreToggle: 'moreActions' })) byId(id).title = t(key);
  for (const [id, key] of Object.entries({ closeCompare: 'noticeClose', moreToggle: 'moreActions' })) byId(id).setAttribute('aria-label', t(key));
  // TOUR - статичні константи з i18n.js із <b>; єдине місце, де raw() виправданий.
  setHtml(byId('tourList'), html`${TOUR[lang].map((li) => html`<li>${raw(li)}</li>`)}`);
});

export function startPanel() {
  for (const el of fields) {
    if (el.type === 'range') addNumberField(el);
    if (!('own' in el.dataset)) bindField(el);
  }
  onClick('toggleDoor', () => change((cfg) => { cfg.door.isOpen = !cfg.door.isOpen; }, 'controls'));
  onClick('toggleExplode', () => change((cfg) => { cfg.explode.enabled = !cfg.explode.enabled; }, 'controls'));
  onClick('langToggle', () => { switchLang(); paint('words controls numbers journal sizes'); });
  onClick('showTour', () => byId('tour').showModal());
  onClick('closeTour', () => byId('tour').close());
  // Клац повз картку закриває вікно; Escape і повернення фокуса - справа самого <dialog>.
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}
