// Повідомлення, підтвердження і «Скасувати».
import { safetyNoticeText } from '../safety.js';
import { createToaster } from '../toast.js';
import { byId, lang, painter, restoreSnapshot, t, takeSnapshot } from './state.js';

// Неблокуючі повідомлення (#notices). Текст береться за ключем і перекладається
// при зміні мови (data-notice), тож uk/en завжди актуальні. Ключі безпеки (js/safety.js) мають складений
// текст, якого немає в STR (інакше короткий рядок дублювався б): його віддає safetyNoticeText().
const noticeText = (key) => safetyNoticeText(key, lang) ?? t(key);
const findNotice = (key) => [...byId('notices').children].find((n) => n.dataset.notice === key);
function nameCloseButton(button) { button.title = t('noticeClose'); button.setAttribute('aria-label', t('noticeClose')); }
export function showNotice(key, kind = 'info') {
  if (findNotice(key)) return; // без дублів
  const el = document.createElement('div'), text = document.createElement('span'), close = document.createElement('button');
  el.className = 'notice' + (kind === 'info' ? '' : ` ${kind}`);
  el.dataset.notice = key;
  text.textContent = noticeText(key);
  close.type = 'button'; close.className = 'ghost'; close.textContent = '×'; nameCloseButton(close);
  close.addEventListener('click', () => el.remove());
  el.append(text, close);
  byId('notices').appendChild(el);
}
export const hasNotice = (key) => !!findNotice(key);

// Тости (js/toast.js): підтвердження небезпечної дії і 9-секундне «Скасувати», що відновлює знімок ЦІЛКОМ - піч, журнал,
// камеру (state.js, takeSnapshot). Знімок один і живе в памʼяті: нова дія замінює попередній.
const UNDO_MS = 9000;
export const toaster = createToaster(byId('toasts'));
painter('words', () => {
  for (const el of byId('notices').children) { el.querySelector('span').textContent = noticeText(el.dataset.notice); nameCloseButton(el.querySelector('button')); }
  toaster.retranslate();
});

function undo(snap) {
  if (snap.dropNotice) findNotice(snap.dropNotice)?.remove();
  restoreSnapshot(snap);
  toaster.show({ message: () => t('undoRestored'), autoMs: 3500 });
}
// «Скасувати» повертає знімок на момент дії, тож пізніші правки загубились би мовчки.
// Тому будь-яка наступна правка в панелі (input/change у фазі перехоплення, ще ДО обробника
// нової дії) закриває вікно скасування: що видно на екрані, те й можна повернути.
let undoOpen = false;
export function startNotices() {
  for (const type of ['input', 'change']) byId('panel').addEventListener(type, () => { if (undoOpen) toaster.dismiss('edit'); }, true);
}
export function offerUndo(msgKey, snap) {
  toaster.show({
    message: () => t(msgKey), autoMs: UNDO_MS,
    onClose: () => { undoOpen = false; },
    actions: [{ label: () => t('undoBtn'), primary: true, onClick: () => undo(snap) }],
  });
  // Прапорець - ПІСЛЯ show(): show() першим кроком закриває попередній тост, а його onClose скидає undoOpen. Виставлений
  // раніше, прапорець губився б, коли другий тост «Скасувати» замінює перший, і правка вже не закривала б вікно скасування.
  undoOpen = true;
}
// Дія, що змінює проєкт: знімок до, виконати, показати «Скасувати».
export function withUndo(msgKey, action) {
  const snap = takeSnapshot();
  action();
  offerUndo(msgKey, snap);
}
// Крок підтвердження: тост без таймера з двома кнопками. Фокус - на безпечній «Ні».
export function confirmThen(msgKey, yesKey, action) {
  const opener = document.activeElement; // після закриття тосту фокус вертається на кнопку-ініціатор
  toaster.show({
    message: () => t(msgKey), kind: 'warn', autoMs: 0, focusFirst: true,
    onClose: (reason) => { if (reason !== 'replaced' && opener?.isConnected) opener.focus(); },
    actions: [{ label: () => t('confirmCancel') }, { label: () => t(yesKey), primary: true, onClick: action }],
  });
}
