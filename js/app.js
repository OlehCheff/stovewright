// Старт Stovewright: під'єднати кнопки, показати тексти, числа й піч. Самі частини - у js/ui/:
//   state.js - спільний стан і «що перемалювати», panel.js - поля й мови, notices.js - повідомлення та «Скасувати»,
//   scene.js і views.js - 3D і види з розмірами, results.js - розрахунок, air.js - повітря, model.js - яка піч відкрита,
//   room-card.js - приміщення, burn.js - тестове горіння й калібрування, documents.js - файли, друк і посилання,
//   compare.js - порівняння, phone.js - шторка й меню телефона.
import { boot, lang, paint, safe, takeSnapshot } from './ui/state.js';
import { offerUndo, showNotice, startNotices } from './ui/notices.js';
import { startScene } from './ui/scene.js';
import { startPanel } from './ui/panel.js';
import { startAir } from './ui/air.js';
import { startModel } from './ui/model.js';
import { startRoomCard } from './ui/room-card.js';
import { startBurn } from './ui/burn.js';
import { startCompare } from './ui/compare.js';
import { startDocuments } from './ui/documents.js';
import { startPhone } from './ui/phone.js';
import './ui/views.js';
import './ui/results.js';
import { SAFETY_SHARED_NOTICE_KEY, sharedNotice } from './safety.js';

// Кожен крок окремо: збій однієї частини не має ховати решту.
for (const start of [startPanel, startAir, startModel, startRoomCard, startBurn, startCompare, startDocuments, startPhone, startNotices]) safe(start, start.name);
paint('words model controls numbers journal');

const isError = (key) => key.startsWith('importErr_') || key.startsWith('shareErr_') || key === 'bootFailed';
for (const key of boot.notices) safe(() => showNotice(key, isError(key) ? 'error' : 'info'), 'notice');
// Поділена піч відкрита і збережена одразу; попередній проєкт повертається «Скасувати», і застереження про чуже
// посилання знімається разом із нею.
if (boot.previous) safe(() => offerUndo('shareOpened', { ...takeSnapshot(), config: boot.previous, dropNotice: SAFETY_SHARED_NOTICE_KEY }), 'shareOpened');
// Конфіг із чужого посилання не перевірений: окреме повідомлення, що лишається до закриття (тост «Скасувати» зникає
// за 9 с або після першої правки). Звичайний старт і зіпсоване посилання повідомлення не дають (js/safety.js).
safe(() => { const n = sharedNotice(boot, lang); if (n) showNotice(n.key, n.kind); }, 'safetyShared');

paint('stove view');
safe(startScene, 'startScene');
