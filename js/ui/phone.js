// Телефон: панель-шторка і меню «⋯».
import { byId, onClick, painter, t } from './state.js';

const sheetClosed = () => document.body.classList.contains('sheet-closed');
function nameSheetButton() {
  const button = byId('sheetToggle');
  button.textContent = sheetClosed() ? `▴ ${t('sheetShow')}` : `▾ ${t('sheetHide')}`;
  button.setAttribute('aria-expanded', String(!sheetClosed()));
}
painter('words', nameSheetButton);

const menuOpen = () => byId('moreMenu').classList.contains('open');
function setMenu(open) {
  byId('moreMenu').classList.toggle('open', open);
  byId('moreToggle').setAttribute('aria-expanded', String(open));
}
const closeMenu = () => { setMenu(false); byId('moreToggle').focus(); };

export function startPhone() {
  // Шторка: сховати панель, щоб бачити всю піч, і повернути її на те саме місце прокрутки.
  let scroll = 0;
  onClick('sheetToggle', () => {
    const panel = byId('panel');
    if (!sheetClosed()) scroll = panel.scrollTop;
    document.body.classList.toggle('sheet-closed'); nameSheetButton();
    panel.scrollTop = scroll;
  });
  // Меню закривається вибором, дотиком повз нього й Escape.
  byId('moreToggle').addEventListener('click', (e) => { e.stopPropagation(); setMenu(!menuOpen()); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#moreMenu, #moreToggle')) setMenu(false); });
  // Закриваємо до дії пункту: вікно, відкрите з меню, тоді поверне фокус на «⋯», а не на схований пункт.
  byId('moreMenu').addEventListener('click', closeMenu, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuOpen()) closeMenu(); });
}
