// Перевірка сайту у справжньому браузері (npm run smoke): натискає все, що може натиснути людина, і після кожної дії шукає
// помилки в консолі та «NaN» на екрані. Пакетів не потребує, лише Chrome або Edge. Без браузера: удома SKIPPED, на сервері (CI) - помилка.
//   npm run smoke                                                    сайт із цієї теки
//   npm run smoke -- "журнал|файл"                                   лише кроки, у назві яких є ці слова
//   SMOKE_URL=https://stovewright.com/ npm run smoke    опублікований сайт
//   SMOKE_SOFT=1 npm run smoke                                       без відеокарти, як на сервері GitHub (повільніше)
import { fileURLToPath } from 'node:url';
import { esc } from '../js/html.js';
import { STORAGE_KEY } from '../js/config.js';
import { LANG_KEY, STR, TB_TXT } from '../js/i18n.js';
import { JOURNAL_KEY, JOURNAL_MAX } from '../js/journal.js';
import { PhysicsModel } from '../js/physics-model.js';
import { importedNoticeText, safetyData, safetyShortLine, safetyUntested, sharedNoticeText } from '../js/safety.js';
import { MODEL_TEMPS, USER_TEMPS } from '../js/temperatures.js';
import { serve, openBrowser } from './smoke.helper.mjs';

// Виконується на сторінці до коду сайту.
const before = () => {
  // Кадр 3D малюється лише за командою frame(): без відеокарти він триває пів секунди й гальмував би кожну дію.
  // frame() - один кадр, і час стоїть (вогонь не мерехтить, тож картинки можна порівнювати); frame(12) - 12 кадрів руху.
  const frames = []; let now = 1000;
  performance.now = () => now;
  window.requestAnimationFrame = (f) => frames.push(f);
  window.frame = (n = 0) => { for (let i = 0; i < (n || 1); i++) { now += n && 16; for (const f of frames.splice(0)) f(now); } };
  // Перебудову 3D сайт відкладає на 120 мс, щоб повзунок не гальмував: тут вона одразу. waits - на скільки сайт щось відкладав.
  const later = window.setTimeout; window.waits = [];
  window.setTimeout = (f, ms, ...args) => { window.waits.push(ms); return later(f, ms <= 200 ? 0 : ms, ...args); };
  // Файли, друк і буфер обміну - у пам'ять, а не на диск і не в справжній буфер.
  Object.assign(window, { files: [], printed: [], copied: [], sent: [] });
  HTMLAnchorElement.prototype.click = function () { window.files.push({ name: this.download, text: this.href.startsWith('data:') ? this.href : fetch(this.href).then((r) => r.text()) }); };
  window.open = () => ({ document: { write: (html) => window.printed.push(html), close() {} } });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.copied.push(s); } } });
  // Лічильник (pages/counter.js) програму не рахує: тут він бачить людину, але його запити йдуть у пам'ять, а не в справжню статистику.
  Object.defineProperty(navigator, 'webdriver', { value: false }); navigator.sendBeacon = (to) => { window.sent.push(to); return true; };
  let no3d = null;
  try { no3d = sessionStorage.getItem('no3d'); } catch { /* порожня сторінка не має сховища */ }
  if (no3d) HTMLCanvasElement.prototype.getContext = () => null;

  const el = (id) => document.getElementById(id), rest = () => new Promise((r) => { setTimeout(r); });
  window.press = (id) => { el(id).focus(); el(id).click(); };
  // Значення повзунка чи списку, як від людини, і чекаємо на перебудову 3D.
  window.choose = async (id, value) => { el(id).value = value; for (const type of ['input', 'change']) el(id).dispatchEvent(new Event(type, { bubbles: true })); await rest(); };
  // Усі слова сторінки разом із підказками, і в згорнутих розділах; без схованого й закритих вікон (їх пишуть наново, коли показують).
  window.said = () => {
    const off = 'script, [hidden], dialog:not([open])', all = [...document.querySelectorAll('[title],[aria-label]')].filter((x) => !x.closest(off)).flatMap((x) => [x.title, x.ariaLabel]), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (!walk.currentNode.parentNode.closest(off)) all.push(walk.currentNode.data);
    return all.join(' ');
  };
  // Чекає, доки сайт покаже повідомлення.
  window.told = () => Promise.race([new Promise((r) => { new MutationObserver(r).observe(el('stack'), { childList: true, subtree: true }); }), new Promise((r) => { setTimeout(r, 9000); })]);
  // Стан усіх полів, що описують піч (без журналу тестів і камери).
  window.stove = () => [...document.querySelectorAll('#panel input, #panel select')].filter((x) => !x.closest('#testBurn') && !/^(camera|file|modelPreset|explode)/.test(x.id)).map((x) => `${x.id}=${x.type === 'checkbox' ? x.checked : x.value}`).join('\n');
  window.toast = (n) => document.querySelectorAll('#toasts button')[n].click();
};

const local = process.env.SMOKE_URL ? null : await serve(fileURLToPath(new URL('..', import.meta.url)));
const url = process.env.SMOKE_URL || local.url;
const page = await openBrowser({ before });
if (!page) { console.log('SMOKE SKIPPED'); process.exit(process.env.CI ? 1 : 0); }
const WINDOW = [480, 400]; // мале вікно: без відеокарти час кадру залежить від кількості точок
const uk = STR.uk;
const ok = (good, why) => { if (!good) throw new Error(why); };
const same = (got, want, what) => ok(got === want, `${what}: «${got}», а має бути «${want}»`);
const named = (name, start, ext) => ok(new RegExp(`^${start}-\\d{4}-\\d\\d-\\d\\d${ext}$`).test(name), `назва файлу ${name}`);

// ---------- дії ----------
// Дія на сторінці; label потрапляє в повідомлення, якщо після неї є помилка в консолі або зіпсоване число на екрані.
const act = async (label, fn, ...args) => {
  const result = await page.run(fn, ...args);
  // Зіпсоване число або назва ключа замість слова (undoPreset); jsDelivr - справжня назва.
  const broken = await page.run(() => /.{0,40}(NaN|undefined|Infinity|\[object|\$\{|\b(?!jsDelivr\b)[a-z]{2,}[A-Z][a-z]\w*).{0,20}/.exec(window.said())?.[0]);
  ok(!page.errors.length, `${label}: ${page.errors.join(' | ')}`);
  ok(!broken, `${label}: на екрані «${broken}»`);
  return result;
};
const press = (id) => act(`кнопка ${id}`, (i) => window.press(i), id);
const choose = (id, value) => act(`${id} = ${value}`, (i, v) => window.choose(i, v), id, String(value));
const inToast = (n, label) => act(label, (i) => window.toast(i), n);
const words = (id) => page.run((i) => document.getElementById(i).textContent.trim(), id);
const value = (id) => page.run((i) => document.getElementById(i).value, id);
const stove = () => page.run(() => window.stove());
const ids = (selector) => page.run((s) => [...document.querySelectorAll(s)].map((x) => x.id), selector);
const values = (id) => page.run((i) => [...document.getElementById(i).options].map((o) => o.value), id);
const toast = () => page.run(() => document.querySelector('#toasts .toast-text')?.textContent ?? '');
const notices = () => page.run(() => [...document.querySelectorAll('#notices .notice')].map((x) => `${x.className}: ${x.querySelector('span').textContent}`).join('\n'));
const saved = (key) => page.run((k) => localStorage.getItem(k), key);
const open = async (address = url, { clear = true, no3d = false, store = {} } = {}) => {
  await page.run((c, n, s) => { try { if (c) localStorage.clear(); Object.assign(localStorage, s); if (n) sessionStorage.setItem('no3d', '1'); else sessionStorage.removeItem('no3d'); } catch { /* порожня сторінка */ } }, clear, no3d, store);
  await page.goto(address);
  if (no3d) page.errors.splice(0, 99, ...page.errors.filter((e) => !/creating WebGL context/.test(e))); // так каже сама three.js, і тут це правильно
  await act('відкриття', () => window.frame());
};
// Нова піч без перезавантаження: на сервері воно триває кілька секунд.
const reset = async () => {
  await act('закрити повідомлення', () => { for (const x of document.querySelectorAll('#notices button')) x.click(); });
  await press('resetConfig'); await inToast(1, 'так, скинути');
};
// Картинка 3D під назвою name, щоб потім порівняти; повертає частку червоних точок у відсотках.
const look = (name) => act(`картинка «${name}»`, (n) => {
  const from = document.querySelector('#canvas-container canvas'), copy = document.createElement('canvas'), pen = copy.getContext('2d'); copy.width = from.width; copy.height = from.height;
  window.frame(); pen.drawImage(from, 0, 0);
  const p = (window.looks ??= {})[n] = pen.getImageData(0, 0, copy.width, copy.height).data; let red = 0;
  for (let i = 0; i < p.length; i += 4) if (p[i] > 60 && p[i] > 1.8 * Math.max(p[i + 1], p[i + 2])) red++;
  return red / p.length * 400;
}, name);
// Чи різні дві картинки: на скількох точках колір відрізняється більш як на min. Та сама піч - 0…6 точок, перефарбована ручка - 80, схожа модель - від 500.
const differ = (a, b, min = 12) => page.run((x, y, m) => { const p = window.looks[x], q = window.looks[y]; let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > m) n++; return n > 30; }, a, b, min);
// Натискає кнопку експорту й повертає [ім'я файлу, вміст].
const file = async (id) => {
  await act(`кнопка ${id}`, (i) => { window.files = []; window.press(i); }, id);
  await page.until(`файл від ${id}`, () => window.files.length > 0);
  return act(`файл ${id}`, async () => [window.files[0].name, await window.files[0].text]);
};
const openJson = (text) => act('відкрити файл', async (s) => {
  const input = document.getElementById('fileJson'), box = new DataTransfer(); box.items.add(new File([s], 'stove.json')); input.files = box.files;
  const answer = window.told(); input.dispatchEvent(new Event('change', { bubbles: true })); await answer;
}, text);

// Перемалювати всю сторінку тим самим кодом, що й після «Скасувати». Модулі ті самі, що вже працюють на сторінці.
const repaint = () => act('перемалювати все', async () => { const { EVERYTHING, paint } = await import(new URL('js/ui/state.js', location.href)); paint(EVERYTHING); });
// Клітинка на екрані -> числа моделі, які в ній стоять.
const CELLS = {
  'm-kw': 'heatOutputKw', 'm-eff': 'efficiencyPct', 'm-burn': 'burnTimeHours', 'm-draft': 'draftPa fireboxLiters', 'm-secondary-area': 'secondaryOpeningAreaCm2', 'm-secondary-velocity': 'secondaryVelocityMs',
  'm-airwash-area': 'airWashOpeningAreaCm2', 'm-airwash-velocity': 'airWashVelocityMs', 'm-residence': 'gasResidenceSeconds', 'm-flue-loss': 'flueLossPct', 'm-thermal-eff': 'combustionEfficiencyPct efficiencyPct',
  'm-equiv-ratio': 'lambda equivalenceRatio', 'm-tertiary-area': 'tertiaryAreaCm2', 'm-intake-area': 'secondaryIntakeOpenCm2 secondaryIntakeFullCm2', 'm-intake-path': 'secondaryPathAreaCm2', 'm-room-pipe': 'roomPipeGainPct efficiencyWithPipePct',
  ...Object.fromEntries(MODEL_TEMPS.filter((x) => x.cell).map((x) => [x.cell, x.metric])),
};

// ---------- кроки ----------
// Кожен крок сам приводить сторінку до початку, тож порядок неважливий.
const steps = {
  async 'сторінка відкрилась, піч намальовано'() {
    await open();
    const blank = await page.run((list) => list.filter((id) => !/[\p{L}\d]/u.test(document.getElementById(id).textContent)), ['m-kw', 'modeHint', 'phiStatus', 'roomResult', 'roomAdvice', 'outletVerdict', 'autoSummary', 'warnings', 'validationList', 'bomSummary', 'bomSpec', 'testBurnResult', 'loadRecommendation', 'testLog', 'calibrationResult', 'safetyShort', 'safetyUntested', 'safetyFull', 'tourList', 'langToggle']);
    same(blank.join(), '', 'порожньо');
    const usual = await look('звичайна'); await choose('steelColor', '#ff0000'); const red = await look('червона');
    ok(usual < 1 && red > 3, `пофарбована в червоне піч не почервоніла (${usual.toFixed(1)} -> ${red.toFixed(1)} %)`);
    // Дим усередині труби, тож без неї. Він прозорий, але вже при 1 % його видно, а при 0 % немає. Перевіряємо тут, де після відкриття ще ніщо не рухалося.
    await press('showChimney'); for (const pct of [0, 1]) { await choose('smokeOpacityPct', pct); await look(`дим ${pct} %`); }
    ok(await differ('дим 0 %', 'дим 1 %', 2), 'диму при 1 % не видно');
  },
  async 'усі моделі в усіх режимах, двома мовами'() {
    const models = await values('modelPreset'), modes = await values('operationMode'), cells = Object.entries(CELLS), units = { 'm-kw': uk.unitKw, 'm-eff': '%', 'm-secondary-area': uk.unitCm2, [MODEL_TEMPS.find((x) => x.cell).cell]: '°C' };
    ok(models.length >= 11 && modes.length === 5, `моделей ${models.length}, режимів ${modes.length}`);
    // Рядок під режимом: назва режиму мовою панелі, три заслінки; повертати повітря нічого, тож кнопка неактивна.
    const modeLine = async (what, wood) => { const [line, name, off] = await page.run(() => [document.getElementById('modeHint').textContent, document.getElementById('operationMode').selectedOptions[0].textContent, document.getElementById('airReset').disabled]); ok(line.startsWith(`${name} · ${wood} `) && off, `${what}: рядок режиму «${line}»`); };
    for (const model of models) {
      await act(model, (m) => { document.getElementById('modelPreset').value = m; window.press('applyPreset'); }, model);
      for (const mode of modes) {
        await choose('operationMode', mode); await modeLine(`${model}, ${mode}`, uk.airShortWood);
        // На екрані - саме ті числа, які дає модель для цієї печі.
        const { metrics: m } = PhysicsModel.evaluate(JSON.parse(await saved(STORAGE_KEY))), texts = await page.run((list) => list.map((id) => document.getElementById(id).textContent), Object.keys(CELLS));
        for (const [i, [id, names]] of cells.entries()) { same((texts[i].match(/-?\d+(\.\d+)?/g) ?? []).join(' '), names.split(' ').map((name) => m[name]).join(' '), `${model}, ${mode}: ${id}`); ok(texts[i].endsWith(units[id] ?? ''), `${id}: одиниця у «${texts[i]}»`); }
        ok(m.heatOutputKw > 0 && m.efficiencyPct > 0, `${model}, ${mode}: немає потужності чи ККД`);
        await press('langToggle'); await modeLine(`${model}, ${mode}, англійською`, STR.en.airShortWood);
        const alien = await page.run(() => /.{0,30}[а-яіїєґ].{0,30}/i.exec(window.said())?.[0]);
        ok(!alien, `${model}, ${mode}: в англійській версії є кирилиця: «${alien}»`);
        await press('langToggle');
      }
      await look(model);
      for (const other of models.slice(0, models.indexOf(model))) ok(await differ(model, other), `${model} і ${other} на вигляд однакові`);
    }
  },
  async 'кожен повзунок, колір, список і прапорець щось міняє'() {
    await reset();
    // Піч, у якій діє й видно все: розібрана, у розрізі, задній вихід, третинне повітря, стрілки (не рухаються), вимір у журнал.
    await press('toggleExplode'); await choose('loadMode', 'manual'); await choose('measuredBurnHours', '5'); await choose('measuredUsefulHeatKwh', '24');
    for (const id of ['tertiaryEnabled', 'showFlow', 'animateFlow', 'showSection']) await press(id);
    await choose('doorHingeSide', 'right'); await choose('chimneyOutlet', 'rear'); await choose('cameraDistance', '140');
    // Що бачить людина: картинка й текст панелі, крім підпису самого поля.
    const view = async (id, name) => { await look(name); await page.run((i, n) => { const own = document.getElementById(`${i}-v`)?.textContent || '\n'; (window.texts ??= {})[n] = document.getElementById('panel').textContent.replace(own, ''); }, id, name); };
    const same2 = async (a, b) => await page.run((x, y) => window.texts[x] === window.texts[y], a, b) && !await differ(a, b);
    // Поле мусить щось змінити і саме оновити все, чого воно стосується: перемальована сторінка виглядає так само. Точка погляду лише
    // повертає камеру, а відстань вирівнює аж повне перемалювання, тож її картинку після нього не порівнюємо.
    const changed = async (id, what) => { await view(id, 'після'); ok(!await same2('до', 'після'), `${id}: ${what} нічого не міняє`); if (id === 'cameraTargetYCm') return; await repaint(); await view(id, 'усе'); ok(await same2('після', 'усе'), `${id}: ${what} оновлює не все`); };
    await view('widthCm', 'до'); await view('widthCm', 'після'); ok(await same2('до', 'після'), 'та сама піч виглядає по-різному');
    // Цих на такій картинці не видно: рух стрілок, дрібні точки; excludeStartUp діє лише з журналом (нижче).
    const unseen = ['animateFlow', 'aeroFlow', 'excludeStartUp'], needs = { volumeM3: 'volume', areaM2: 'area', ceilingM: 'area' };
    const sliders = await ids('#panel input[type=range], #panel input[type=color]'), ticks = await ids('#panel input[type=checkbox]'), lists = (await ids('#panel select')).filter((id) => id !== 'modelPreset');
    ok(sliders.length >= 35 && lists.length >= 10 && ticks.length >= 15, `полів замало: ${sliders.length}, ${lists.length}, ${ticks.length}`);
    for (const id of ticks) { await view(id, 'до'); await press(id); if (unseen.includes(id)) await look('після'); else await changed(id, 'прапорець'); await press(id); }
    for (const id of sliders) {
      if (needs[id]) await choose('roomInputMode', needs[id]);
      const { min, max, value: now } = await page.run((i) => { const { min, max, value } = document.getElementById(i); return { min, max, value }; }, id), [from, to] = min === '' ? [now, '#ff0000'] : [min, max];
      await choose(id, from); await view(id, 'до'); await choose(id, to); await changed(id, `${from} -> ${to}`); await choose(id, now);
    }
    // Вид - останнім: після виду зверху камера й далі дивиться згори.
    for (const id of lists.sort((a, b) => (a === 'viewMode') - (b === 'viewMode'))) {
      const now = await value(id); await view(id, 'до');
      for (const v of (await values(id)).filter((x) => x !== now)) { await choose(id, v); await changed(id, v); }
      await choose(id, now);
    }
  },
  async 'число можна вписати руками'() {
    await reset();
    const type = async (id, text) => {
      await act(`вписати «${text}» у ${id}`, (i, s) => { const x = document.getElementById(`${i}-v`); x.value = s; x.dispatchEvent(new Event('change', { bubbles: true })); }, id, text);
      return page.run((i) => [document.getElementById(`${i}-v`).value, document.getElementById(i).value, document.getElementById(i).getAttribute('aria-valuetext'), document.querySelector('#toasts .toast-text')?.textContent ?? ''].join('|'), id);
    };
    // Кома й крапка, крок повзунка, порожнє й літери нічого не міняють; поза межами - крайнє число й підказка.
    for (const [id, text, want] of [['widthCm', '53', '53|53|53 см|'], ['ceilingM', '2,75', '2.8|2.8|2.8 м|'], ['ceilingM', '3.1', '3.1|3.1|3.1 м|'], ['widthCm', 'абв', '53|53|53 см|'], ['widthCm', '', '53|53|53 см|'],
      ['widthCm', '200', '140|140|140 см|Можна від 30 до 140 см.'], ['chimneyBends', '9', '4|4|4|Можна від 0 до 4.']]) same(await type(id, text), want, `вписано «${text}» у ${id}`);
  },
  async 'види з розмірами'() {
    await reset(); const { widthCm: w, depthCm: d, heightCm: bodyH, legHeightCm: legsH } = JSON.parse(await saved(STORAGE_KEY)).dimensions, sizes = { w, d, bodyH, legsH, totalH: bodyH + legsH };
    for (const [view, shown] of Object.entries({ 'drawing-front': 'w bodyH legsH totalH', 'drawing-side': 'd bodyH legsH totalH', 'drawing-top': 'w d' })) {
      const says = async (now, when) => same(await page.run(() => [...document.querySelectorAll('#drawing-overlay text')].map((x) => x.textContent).join('; ')), shown.split(' ').map((k) => `${uk[k]}: ${now[k]} ${uk.unitCm}`).join('; '), `${view}: написи${when}`);
      await choose('viewMode', view); await look(view); await says(sizes, '');
      // Повзунок туди й назад: написи йдуть за ним, а ні сітка, ні камера не мають змінитися.
      await choose('widthCm', '90'); await says({ ...sizes, w: 90 }, ' після повзунка'); await choose('widthCm', '70'); await look('назад'); ok(!await differ(view, 'назад'), `${view}: після повзунка вид інший`);
    }
    await press('showGrid'); await look('без сітки'); ok(!await differ('назад', 'без сітки'), 'у виді з розмірами видно сітку'); await press('showGrid');
    await choose('viewMode', '3d'); same(await page.run(() => document.getElementById('drawing-overlay').style.display), 'none', 'написи поверх 3D');
  },
  async 'мишка обертає піч, «Скасувати» повертає вид'() {
    await reset(); await look('початок');
    // Вільне місце полотна: повідомлення й легенда лежать поверх нього.
    const [x, y] = await page.run(() => { const free = (a, b) => document.elementFromPoint(a, b)?.tagName === 'CANVAS'; for (let b = 10; b < 170; b += 10) for (let a = 20; a < 300; a += 20) if (free(a, b) && free(a + 30, b)) return [a, b]; });
    const mouse = (type, right = 0, more = {}) => page.send('Input.dispatchMouseEvent', { type, x: x + right, y, button: 'left', buttons: 1, clickCount: 1, ...more });
    // Камера зупиняється плавно, за сотню кадрів: рахуємо їх без малювання (без відеокарти кадр триває пів секунди).
    const still = async (name) => { await act('камера зупиняється', async () => { const { controls } = await import(new URL('js/ui/scene.js', location.href)); for (let i = 0; i < 200; i++) controls.update(); }); await look(name); };
    await mouse('mousePressed'); for (const right of [10, 20, 30]) await mouse('mouseMoved', right); await mouse('mouseReleased', 30, { buttons: 0 }); await still('моя'); ok(await differ('початок', 'моя'), 'мишка не обернула піч');
    await reset(); await look('нова'); ok(!await differ('початок', 'нова'), '«Скинути» не повернуло камеру на початок'); await inToast(0, 'скасувати'); await look('назад'); ok(!await differ('моя', 'назад'), '«Скасувати» не повернуло вид');
    await mouse('mouseWheel', 0, { button: 'none', buttons: 0, deltaX: 0, deltaY: 400 }); await still('далі'); ok(await differ('назад', 'далі'), 'коліщатко не відсунуло піч');
  },
  async 'легенда кольорів показує лише те, що видно'() {
    await reset();
    const legend = () => page.run(() => { const box = document.getElementById('legend3d'); return box.hidden ? 'немає' : [...box.children].filter((x) => !x.hidden).map((x) => x.className).join(' '); });
    same(await legend(), 'wood baffle glass', 'легенда');
    for (const [id, want] of [['showFlow', 'wood baffle glass gas'], ['doorGlass', 'wood baffle'], ['bottomIntake', 'wood glass'], ['showAirChannels', 'немає']]) { await press(id); same(await legend(), want, `легенда після ${id}`); await press(id); }
    await choose('viewMode', 'drawing-front'); same(await legend(), 'немає', 'легенда у виді спереду');
    const zones = () => page.run(() => document.getElementById('thermalZonesHint').hidden); ok(await zones(), 'пояснення температурних зон видно без зон'); await press('showThermal'); ok(!await zones(), 'немає пояснення температурних зон');
  },
  async 'файли й друк, двома мовами'() {
    await reset();
    const csv = await file('exportBom'); named(csv[0], 'WS-6-деталі', '\\.csv'); ok(/^\ufeff?№,Деталь,/.test(csv[1]) && csv[1].split('\n').length > 40, 'CSV неповний');
    const svg = await file('exportDrawing'); named(svg[0], 'WS-6-креслення', '\\.svg'); ok(/^<svg/.test(svg[1]) && svg[1].trim().endsWith('</svg>') && svg[1].split('data-dim').length > 30 && svg[1].split('WS-6').length === 3 && svg[1].includes(safetyUntested('uk')), 'SVG неповний');
    const dxf = await file('exportDxf'); named(dxf[0], 'WS-6-cut', '\\.dxf'); ok(/^999\s+ESTIMATE ONLY.*\s+999\s+NO STOVE FROM THIS SITE/.test(dxf[1]) && dxf[1].split('NO STOVE FROM THIS SITE').length === 3 && /EOF\s*$/.test(dxf[1]) && !/[^ -~\r\n]/.test(dxf[1]), 'DXF неповний, без застереження або не латиницею');
    const json = await file('saveJson'); named(json[0], 'WS-6-проєкт', '\\.json'); ok(JSON.parse(json[1]).dimensions.widthCm === 70 && !JSON.parse(json[1]).calibration && json[1] === JSON.stringify(JSON.parse(json[1]), null, 2), 'JSON без розмірів або з калібруванням');
    ok(![csv[1], json[1]].some((text) => text.includes(safetyShortLine('uk').slice(0, 30))), 'у CSV чи JSON потрапив текст безпеки (рішення власника: не чіпати)');
    const gltf = await file('exportGltf'); named(gltf[0], 'WS-6-model', '\\.gltf'); ok(JSON.parse(gltf[1]).meshes.length > 50, 'GLTF без деталей');
    // Розріз - лише для ока: у файл іде ціла піч, а на екрані розріз лишається.
    await press('showSection'); await look('розріз'); ok((await file('exportGltf'))[1] === gltf[1], 'розріз потрапив у GLTF'); await look('після файлу'); ok(!await differ('розріз', 'після файлу'), 'після збереження GLTF розріз зник з екрана'); await press('showSection');
    const stl = await file('exportStl'); named(stl[0], 'WS-6-model', '\\.stl'); ok(stl[1].split('endfacet').length > 1000 && !stl[1].includes('NaN'), 'STL без деталей');
    const png = await file('screenshot'); named(png[0], 'WS-6-знімок', '\\.png'); ok(png[1].startsWith('data:image/png') && png[1].length > 9999, 'знімок порожній');
    await choose('operationMode', 'low'); await choose('roomPurpose', 'sauna'); // щоб було про що попередити
    for (const lang of ['uk', 'en']) {
      const paper = await act('друк', () => { window.printed = []; window.press('printPdf'); return window.printed[0]; }), t = STR[lang];
      named(/<title>(.*?)<\/title>/.exec(paper)[1], lang === 'uk' ? 'WS-6-звіт' : 'WS-6-report', '');
      // Порядок звіту: застереження, картинка, вердикт, показники, повна інструкція з безпеки, і лише тоді друк.
      const order = [safetyShortLine(lang), safetyUntested(lang), '<img id="repImg" src="data:image/png', `${t.secValidation}: `, '<table>', `>${t.calcNote}</p>`, ...safetyData(lang).sections.map((x) => x.title), '<script>'].map((s) => paper.indexOf(/^[<>]/.test(s) ? s : esc(s)));
      ok(order.every((at, i) => at > (order[i - 1] ?? 0)), `звіт (${lang}): щось пропало або не на своєму місці: ${order}`);
      const seen = await page.run(() => [...document.querySelectorAll('#validationList li:not(:first-child), #warnings li:not(.info)')].map((x) => x.textContent.replace(/^[!✕] /, '')));
      ok(seen.length > 1 && seen.every((s) => paper.includes(esc(s))), `звіт (${lang}): на екрані попереджень ${seen.length}, у звіті не всі`);
      await press('langToggle');
    }
    await reset(); await press('langToggle');
    for (const [id, start, ext] of [['exportBom', 'WS-6-parts', '\\.csv'], ['exportDrawing', 'WS-6-drawing', '\\.svg'], ['exportDxf', 'WS-6-cut', '\\.dxf'], ['saveJson', 'WS-6-project', '\\.json'], ['screenshot', 'WS-6-screenshot', '\\.png']]) named((await file(id))[0], start, ext);
    await press('langToggle'); await choose('steelThicknessMm', '4'); named((await file('exportDxf'))[0], 'WS-6-modified-cut', '\\.dxf');
  },
  async 'посилання «Поділитися» відкриває ту саму піч'() {
    await reset(); await choose('widthCm', '64'); await choose('chimneyOutlet', 'rear'); await choose('baffleType', 'frame'); await press('shareConfig');
    const sent = await stove(), power = await words('m-kw'), link = await page.run(() => window.copied.at(-1));
    ok(link.startsWith(url) && link.length < 400, `посилання: ${link}`);
    await reset(); await choose('widthCm', '81'); const mine = await stove();
    await open(link, { clear: false }); ok(await stove() === sent && await words('m-kw') === power, 'за посиланням відкрилась інша піч'); same(await page.run(() => location.hash), '', 'адреса після відкриття');
    same(await notices(), `notice warn: ${sharedNoticeText('uk')}`, 'застереження про чужу піч');
    await inToast(0, 'скасувати'); ok(await stove() === mine, 'власна піч не повернулась'); same(await notices(), '', 'застереження після «Скасувати»');
    await open(`${url}#s=1~zz9`, { clear: false }); ok(await stove() === mine, 'зіпсоване посилання змінило піч'); const broken = `notice error: ${uk.shareErr_parse}`; same(await notices(), broken, 'повідомлення про зіпсоване посилання');
    // Файл додає своє застереження, а «Скасувати» знімає лише його.
    await openJson(JSON.stringify({ dimensions: { widthCm: 58 } })); same(await notices(), `${broken}\nnotice warn: ${importedNoticeText('uk')}`, 'повідомлення після файлу'); await inToast(0, 'скасувати'); same(await notices(), broken, 'повідомлення після «Скасувати»');
    // Піч, у якій змінено кожне поле, доїжджає вся: і посиланням, і після перезавантаження (калібрування своє, його не передаємо).
    const flat = (x, at = '') => Object.entries(x).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${at}${k}.`) : [`${at}${k}=${v}`]));
    const whole = async () => flat({ ...JSON.parse(await saved(STORAGE_KEY)), calibration: null }), missing = async (list) => { const now = await whole(); return list.filter((x) => !now.includes(x)).join(); };
    await reset(); const usual = await whole(), [lists, sizes, rest] = [await ids('#panel select[data-path]'), await ids('#panel [data-redesign]'), await ids('#panel input[data-path]:not([data-redesign])')];
    for (const id of [...lists, ...sizes, ...rest.filter((x) => x !== 'doorGlass'), 'doorGlass']) { // без скла частина полів вимкнена, тож скло - останнім
      const next = await page.run((i) => { const x = document.getElementById(i); return x.type === 'checkbox' ? null : x.type === 'color' ? '#123456' : x.type === 'range' ? String(+x.value + +x.step * (+x.value < +x.max ? 1 : -1)) : [...x.options].find((o) => !o.selected).value; }, id);
      if (next === null) await press(id); else await choose(id, next);
    }
    await press('toggleDoor'); await press('toggleExplode'); await press('shareConfig'); const all = await whole(), carry = await page.run(() => window.copied.at(-1));
    const fields = await page.run(() => [...document.querySelectorAll('#panel [data-path]')].map((x) => `${x.dataset.path.split(' ')[0]}=`)); same(usual.filter((x) => all.includes(x) && fields.some((f) => x.startsWith(f))).join(), '', 'поля, які не змінились');
    await reset(); await open(carry, { clear: false }); same(await missing(all), '', 'загублено в посиланні'); await open(url, { clear: false }); same(await missing(all), '', 'загублено після перезавантаження');
  },
  async 'файл проєкту: чужий із застереженням, зіпсований ні'() {
    await reset(); const mine = await stove(), [, text] = await file('saveJson'), wide = (cm, more = {}) => JSON.stringify({ ...JSON.parse(text), dimensions: { widthCm: cm, depthCm: 55, heightCm: 95, legHeightCm: 15 }, ...more });
    const warn = `notice warn: ${importedNoticeText('uk')}`;
    await openJson(wide(58)); const first = await stove(); same(await value('widthCm'), '58', 'ширина з файлу'); same(await notices(), warn, 'застереження про файл');
    // Мова перекладає відкрите повідомлення разом із підписом кнопки ×.
    await press('langToggle'); same(await notices(), `notice warn: ${importedNoticeText('en')}`, 'застереження англійською'); same(await page.run(() => { const x = document.querySelector('#notices button'); return `${x.ariaLabel}|${x.title}`; }), `${STR.en.noticeClose}|${STR.en.noticeClose}`, 'підпис кнопки ×'); await press('langToggle');
    // Другий файл: застереження одне, і «Скасувати» лишає його, бо попередня піч теж із файлу. Закрите - з'являється знову й тоді знімається.
    await openJson(wide(59)); same(await notices(), warn, 'застереження про другий файл'); await inToast(0, 'скасувати'); ok(await stove() === first, 'не та піч після «Скасувати»'); same(await notices(), warn, 'застереження після «Скасувати»');
    await act('закрити ×', () => document.querySelector('#notices button').click()); same(await notices(), '', 'кнопка ×');
    await openJson(wide(60)); same(await notices(), warn, 'застереження про третій файл'); await inToast(0, 'скасувати'); same(await notices(), '', 'застереження знято');
    await openJson(wide(61, { calibration: { enabled: true, globalScale: 1.1, samples: 3, modeScale: { medium: 1.1 } }, explode: { enabled: true, distanceCm: 18 } }));
    same(await notices(), `notice: ${uk.calibrationIgnoredFile}\n${warn}`, 'калібрування з файлу відкинуто'); same(await words('toggleExplode'), uk.assemble, 'кнопка розібраної печі');
    await act('закрити ×', () => document.querySelector('#notices button').click()); same(await notices(), warn, 'кнопка × першого з двох повідомлень');
    // Зіпсоване нічого не міняє і не дає ні застереження, ні «Скасувати».
    await reset(); await inToast(0, 'скасувати'); await reset(); await choose('steelColor', '#303030'); const now = await stove();
    for (const [bad, why] of [['{"dimensions":', 'parse'], ['[1, 2]', 'notStove'], [' '.repeat(210 * 1024), 'tooLarge']]) { await openJson(bad); same(await notices(), `notice error: ${uk[`importErr_${why}`]}`, `зіпсований файл (${why})`); same(await toast(), '', 'тост'); await act('закрити ×', () => document.querySelector('#notices button').click()); }
    // Навмисний збій під час відкриття доброго файлу.
    await page.run((t) => { const real = Math.round; Math.round = () => { throw new Error('навмисно'); }; const input = document.getElementById('fileJson'), box = new DataTransfer(); box.items.add(new File([t], 'stove.json')); input.files = box.files; const answer = window.told(); input.dispatchEvent(new Event('change')); return answer.then(() => { Math.round = real; }); }, text);
    ok(page.errors.length === 1 && /import failed/.test(page.errors[0]), `збій не помічено: ${page.errors.join(' | ')}`); page.errors.length = 0; same(await notices(), `notice error: ${uk.importErr_notStove}`, 'повідомлення про збій'); same(await toast(), '', 'тост після збою');
    ok(await stove() === now, 'зіпсований файл змінив піч'); await openJson(text); ok(await stove() === mine, 'із файлу відкрилась інша піч');
  },
  async 'перезавантаження зберігає піч, модель у списку й журнал'() {
    await act('WS-3', () => { document.getElementById('modelPreset').value = 'ws3'; window.press('applyPreset'); }); const mine = await stove();
    await open(url, { clear: false }); ok(await stove() === mine, 'після перезавантаження інша піч'); same(await value('modelPreset'), 'ws3', 'модель у списку');
    await choose('widthCm', '60'); await open(url, { clear: false }); same(await value('modelPreset'), 'ws6', 'модель у списку для власного розміру'); await openJson(JSON.stringify({ dimensions: { widthCm: 71 } })); await inToast(0, 'скасувати'); same(await value('widthCm'), '60', 'власний розмір після «Скасувати»');
    await reset(); same(await value('modelPreset'), 'ws6', 'модель після «Скинути»');
  },
  async '«Скасувати» повертає все, як було'() {
    await reset(); await choose('widthCm', '64'); await choose('roomPurpose', 'sauna'); const [, text] = await file('saveJson');
    const all = () => page.run(() => JSON.stringify([localStorage.getItem('woodstove2ConfigV1'), localStorage.getItem('woodstove2TestLogV1'), document.getElementById('modelPreset').value, window.stove()]));
    const other = JSON.stringify({ ...JSON.parse(text), baffle: { heightCm: 40 } });
    for (const [what, run] of Object.entries({ 'готова модель': () => press('applyPreset'), 'підбір під приміщення': () => press('fitRoom'), 'порада': () => press('useModel'), 'бафль': () => choose('baffleType', 'frame'), 'дверцята': () => choose('doorType', 'tube'), 'скинути': reset, 'файл': () => openJson(other) })) {
      const was = await all(); await run(); ok(await all() !== was, `${what}: нічого не змінилось`);
      await inToast(0, `скасувати: ${what}`); ok(await all() === was, `«Скасувати» після «${what}» повернуло не все`); same(await toast(), uk.undoRestored, 'тост після «Скасувати»');
    }
    await openJson(other); const crooked = await all(); await press('redesignInternals'); ok(await all() !== crooked, 'перепроєктування нічого не змінило'); await inToast(0, 'скасувати'); ok(await all() === crooked, '«Скасувати» після перепроєктування');
  },
  async 'вікно «Скасувати» закриває будь-яка правка, запитання - ні'() {
    await reset(); await press('applyPreset'); same(await toast(), uk.undoPreset, 'тост'); ok(await page.run(() => window.waits.includes(9000) && document.querySelector('#toasts button').classList.contains('primary')), '«Скасувати» живе не 9 секунд або не головна кнопка');
    await choose('steelColor', '#303030'); same(await toast(), '', 'тост після правки');
    await press('applyPreset'); await press('redesignInternals'); same(await toast(), uk.undoRedesign, 'другий тост'); await choose('steelColor', '#313131'); same(await toast(), '', 'другий тост після правки');
    // Запитання стає на місце відкритого «Скасувати».
    await press('applyPreset'); const mine = await stove(); await press('resetConfig'); same(await page.run(() => document.activeElement.textContent), uk.confirmCancel, 'фокус у запитанні');
    const color = await value('steelColor'); await choose('steelColor', '#323232'); same(await toast(), uk.confirmResetMsg, 'запитання після правки'); await choose('steelColor', color);
    await inToast(0, 'ні, лишити'); ok(await stove() === mine, '«Ні» скинуло піч'); same(await page.run(() => document.activeElement.id), 'resetConfig', 'фокус після «Ні»');
  },
  async 'двері, розбирання, приміщення, повітря'() {
    // Щоразу нова піч: інакше на другій картинці ще зачинялися б дверцята з першої.
    for (const id of ['toggleDoor', 'toggleExplode']) { await reset(); await look('зібрана'); await press(id); await act(`${id}: рух`, () => window.frame(12)); await look(id); ok(await differ('зібрана', id), `${id}: картинка не змінилась`); }
    await reset();
    await choose('roomPurpose', 'workshop'); ok(!(await words('validationList')).includes('✓') && (await words('validationList')).includes(uk.secPurpose), 'завелика піч, а перевірка каже «добре»');
    await choose('roomPurpose', 'sauna'); await choose('areaM2', '8'); await press('fitRoom'); ok((await words('roomResult')).endsWith(uk.roomEnough), `підібрана піч: ${await words('roomResult')}`);
    await reset(); await choose('areaM2', '30'); await press('useModel'); same(await value('modelPreset'), 'ws7', 'модель за порадою'); same(await words('roomAdvice'), uk.roomFits, 'порада після вибору');
    const idle = () => page.run(() => document.getElementById('airReset').disabled);
    await reset(); ok(await idle(), 'повертати повітря нічого, а кнопка активна'); await choose('primaryAirOpenPct', '90'); ok(!await idle(), 'повітря змінено, а кнопка неактивна'); await press('airReset'); ok(await value('primaryAirOpenPct') !== '90' && await idle(), 'повітря не повернулось як у режимі');
    // Порада й стан повітря: читач екрана чує їх лише тоді, коли текст справді змінився.
    const writes = (id, v) => act(`${id} = ${v}`, async (i, x) => { let n = 0; const eye = new MutationObserver((list) => { n += list.length; }); for (const q of ['roomAdvice', 'phiStatus']) eye.observe(document.getElementById(q), { childList: true, characterData: true, subtree: true }); await window.choose(i, x); eye.disconnect(); return n; }, id, v);
    ok(await writes('legHeightCm', '16') === 0 && await writes('primaryAirOpenPct', '95') > 0, 'порада переписується без потреби');
  },
  async 'бафль із рами й задній вихід: туди й назад'() {
    await reset(); await choose('operationMode', 'start-up'); same(await words('modeHint'), 'Розпал · під дрова 95% · бафль 85% · скло 85%', 'рядок режиму');
    // Рама при розпалі має інше повітря бафля; вписане руками лишається.
    await choose('baffleType', 'frame'); same(await value('operationSecondaryAirPct'), '20', 'повітря рами при розпалі'); await choose('baffleType', 'plate'); same(await value('operationSecondaryAirPct'), '85', 'повітря бафля при розпалі');
    await choose('operationSecondaryAirPct', '40'); await choose('baffleType', 'frame'); same(await value('operationSecondaryAirPct'), '40', 'повітря, вписане руками');
    await act('прототип', () => { document.getElementById('modelPreset').value = 'ws3p'; window.press('applyPreset'); }); const baffle = async () => JSON.stringify(JSON.parse(await saved('woodstove2ConfigV1')).baffle), top = await baffle();
    await choose('chimneyOutlet', 'rear'); ok(await baffle() !== top, 'задній вихід не опустив раму'); await choose('chimneyOutlet', 'top'); same(await baffle(), top, 'рама після повернення');
  },
  async 'дверцята без скла'() {
    await reset(); const look2 = () => page.run((all) => all.filter((id) => document.getElementById(id).disabled).join(' '), ['airWashIntakePct', 'airWashIntakePct-v', 'glassColor', 'glassTempC', 'glassTempC-v']);
    same(await look2(), '', 'вимкнено зі склом'); ok((await words('modeHint')).includes(` ${uk.airShortGlass} `) && (await words('testBurnResult')).includes(uk.tbShortGlass), 'зі склом немає повітря чи температури скла');
    // Скло гарячіше за верх печі - дивний вимір; без скла про нього не йдеться.
    const odd = TB_TXT.uk.TB_TEMP_ORDER({ glass: 600, top: 300 }), seen = async () => (await words('testBurnResult')).includes(odd); await choose('stoveTopTempC', '300'); await choose('glassTempC', '600'); ok(await seen(), 'немає зауваження про T скла');
    await press('doorGlass'); ok(!await seen(), 'зауваження про T скла без скла'); same(await look2(), 'airWashIntakePct airWashIntakePct-v glassColor glassTempC glassTempC-v', 'вимкнено без скла');
    ok(!(await words('modeHint')).includes(uk.airShortGlass) && !(await words('testBurnResult')).includes(uk.tbShortGlass) && await page.run(() => !document.getElementById('airNoGlass').hidden && document.getElementById('m-airwash-area').textContent === '—'), 'без скла лишилось повітря чи температура скла');
    await press('doorGlass');
  },
  async 'журнал тестів і калібрування'() {
    await reset(); const rows = async () => JSON.parse(await saved(JOURNAL_KEY) || '[]');
    // «Авто»: поле показує масу, з якою рахує модель, і вимкнене; «Ручне» повертає вписану.
    const load = () => page.run(() => { const f = document.getElementById('loadKg-v'); return `${f.value}|${f.disabled}|${document.getElementById('loadKg').disabled}`; });
    same(await load(), `${/[\d.]+/.exec(await words('loadRecommendation'))[0]}|true|true`, 'закладка «Авто»'); await choose('loadMode', 'manual'); same(await load(), '8|false|false', 'закладка «Ручна»');
    // Доки температур не міняли, це приклад, а не ваш вимір.
    ok((await words('testBurnResult')).includes(`${uk.tbExampleReadings}: `), 'початкові температури не названо прикладом'); await choose('flueTempC', '300'); const stove = JSON.parse(await saved(STORAGE_KEY)), { testBurn } = stove, mine = `${uk.tbYourReadings}: ${USER_TEMPS.map((r) => `${uk[r.short]} ${testBurn[r.field]}°C`).join(' · ')}; `;
    ok(testBurn.flueTempC === 300 && (await words('testBurnResult')).includes(mine), `немає вписаних температур: «${mine}»`);
    await press('saveTestBurn'); same((await rows()).length, 0, 'записів без виміру');
    // Тепло - частка енергії закладки за моделлю, а не вписане число: інакше нова теплота дров тихо зробить сумнівний вимір звичайним.
    const heat = (pct) => (testBurn.loadKg * PhysicsModel.evaluate(stove).metrics.woodEnergyKwhKg * pct / 100).toFixed(1);
    await choose('measuredBurnHours', '5'); await choose('measuredUsefulHeatKwh', heat(150)); await press('saveTestBurn'); same(await toast(), uk.testSaveBlocked, 'понад 100 %'); same((await rows()).length, 0, 'записів понад 100 %');
    await choose('measuredUsefulHeatKwh', heat(95)); await press('saveTestBurn'); same(await toast(), uk.tbConfirmSaveMsg, 'сумнівний вимір'); await inToast(0, 'ні'); same((await rows()).length, 0, 'записів після «Ні»');
    await press('saveTestBurn'); await inToast(1, 'так'); ok((await rows())[0]?.suspect === true && (await words('testLog')).startsWith('⚠'), 'сумнівний запис без позначки');
    await press('clearTestLog'); await inToast(1, 'так, очистити'); same((await rows()).length, 0, 'записів після очищення'); await inToast(0, 'скасувати'); same((await rows()).length, 1, 'записів після «Скасувати»'); await press('clearTestLog'); await inToast(1, 'так, очистити');
    await choose('measuredUsefulHeatKwh', heat(70)); await press('saveTestBurn'); const [row] = await rows(); ok(row && !row.suspect && Math.abs(row.measuredKw - heat(70) / 5) < 0.006 && Math.abs(row.measuredEffPct - 70) < 0.3 && row.config?.testBurn?.flueTempC === 300, 'запис не збережено або без знімка печі');
    const names = await page.run(() => ['operationMode', 'woodSpecies'].map((id) => document.getElementById(id).selectedOptions[0].textContent)); ok(names.every((name) => name && !/[a-z]/i.test(name)) && (await words('testLog')).includes(names.join(' · ')), `у журналі немає назв «${names}»`);
    const [name, csv] = await file('exportTestCsv'); named(name, 'журнал-тестів', '\\.csv'); same(csv.split('\n')[0], 'date,mode,species,moisturePct,loadKg,burnHours,usefulHeatKwh,predictedKw,predictedEffPct,measuredKw,measuredEffPct,deviationPct', 'шапка CSV'); same(csv.split('\n').length, 2, 'рядків CSV');
    await press('langToggle'); named((await file('exportTestCsv'))[0], 'test-log', '\\.csv'); await press('langToggle');
    const power = await words('m-kw'); await press('calibrateModel'); const fixed = await words('m-kw'); ok(fixed !== power, 'калібрування нічого не змінило');
    await inToast(0, 'скасувати'); same(await words('m-kw'), power, 'потужність після «Скасувати»'); await press('calibrateModel');
    for (const on of [false, true]) { await press('excludeStartUp'); ok((await words('calibrationResult')).includes(uk.calExcludeStartUp) === on, `«без розпалу» ${on ? 'увімкнено' : 'вимкнено'}, а в підсумку навпаки`); }
    await press('resetCalibration'); same(await words('m-kw'), power, 'потужність без калібрування'); await inToast(0, 'скасувати'); same(await words('m-kw'), fixed, 'калібрування повернуто');
    // Чужий журнал (у пам'яті браузера може лежати що завгодно) показується текстом, старий запис зі 100 % - із позначкою; найстаріший запис повного журналу відкидається не мовчки.
    const alien = Array.from({ length: JOURNAL_MAX }, (_, i) => ({ ts: 1798000000000 + i * 1000, mode: 'чужий', species: '<img src=x onerror=window.hacked=1>', moisturePct: 15, loadKg: 8, burnHours: 5, usefulHeatKwh: 24, predictedKw: 5, predictedEffPct: 70, measuredKw: 4.8, measuredEffPct: i === JOURNAL_MAX - 1 ? 100 : 71, deviationPct: -4 }));
    await open(url, { store: { [JOURNAL_KEY]: JSON.stringify(alien) } }); const shown = await words('testLog'); ok(shown.startsWith('⚠') && shown.split('⚠').length === 2, 'старий запис зі 100 % без позначки'); ok(shown.includes('чужий') && shown.includes('<img src=x') && await page.run(() => !document.querySelector('#testLog img') && !window.hacked), 'чужий запис журналу став розміткою');
    await choose('loadMode', 'manual'); await choose('measuredBurnHours', '5'); await choose('measuredUsefulHeatKwh', heat(70)); await press('saveTestBurn'); same((await rows()).length, JOURNAL_MAX, 'записів у повному журналі'); same(await toast(), uk.journalTruncated.replace('${max}', JOURNAL_MAX), 'про обрізаний журнал');
    await act('весь CSV', () => { window.files = []; window.toast(1); }); same((await page.run(() => window.files[0].text)).split('\n').length, JOURNAL_MAX + 2, 'рядків повного CSV'); await choose('widthCm', '64'); await inToast(0, 'скасувати'); same((await rows()).at(-1).mode, 'чужий', 'останній запис після «Скасувати»'); same(await value('widthCm'), '64', '«Скасувати» запису забрало пізнішу правку печі');
  },
  async 'порівняння, тур і меню'() {
    await reset(); await press('saveCompare'); await choose('widthCm', '58'); await press('openCompare'); const table = await words('compareContent'); ok(await page.run(() => document.getElementById('compareModal').open) && table.includes('70 см') && table.includes('58 см') && table.endsWith(uk.calcNote), 'порівняння порожнє або без примітки');
    await press('clearCompare'); same(await words('compareContent'), uk.compareNone, 'очищене порівняння'); await press('closeCompare');
    for (const id of ['openCompare', 'showTour']) { await press(id); ok(await page.run(() => !!document.querySelector('dialog:modal')), `${id}: вікно не поверх сторінки`); await act('клац повз вікно', () => document.querySelector('dialog[open]').click()); ok(await page.run(() => !document.querySelector('dialog[open]')), `${id}: вікно не закрилось`); }
    await press('showTour'); ok((await words('tourList')).length > 100, 'тур порожній'); await press('closeTour');
    const shown = () => page.run(() => document.getElementById('moreMenu').classList.contains('open') && document.getElementById('moreToggle').ariaExpanded === 'true');
    for (const [how, away] of Object.entries({ 'Escape': () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 'дотик повз меню': () => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) })) { await press('moreToggle'); ok(await shown(), 'меню не відкрилось'); await act(how, away); ok(!await shown(), `${how}: меню не закрилось`); }
  },
  async 'телефон і комп’ютер: усе влазить, панель згортається'() {
    await page.size(375, 700, true); await open();
    for (const width of [375, 320, 1280]) {
      await page.size(width, 700, width < 1000); await page.sleep(100);
      for (const lang of ['українською', 'англійською']) { const wide = await page.run(() => document.documentElement.scrollWidth); ok(wide <= width, `${width} px, ${lang}: сторінка ширша за екран (${wide})`); await press('langToggle'); }
      if (width > 1000) break;
      // Шторка повертається на те саме місце прокрутки й каже свій стан читачеві екрана.
      const sheet = () => page.run(() => { const b = document.getElementById('sheetToggle'), p = document.getElementById('panel'); return { top: p.getBoundingClientRect().top, says: `${b.textContent}|${b.ariaExpanded}|${p.scrollTop}` }; });
      await page.run(() => { document.getElementById('panel').scrollTop = 420; }); const up = await sheet(); await press('sheetToggle'); await page.sleep(400); const down = await sheet(); await press('sheetToggle'); await page.sleep(400); const back = await sheet();
      ok(down.top > up.top + 100 && down.says.startsWith(`▴ ${uk.sheetShow}|false`), `${width} px: панель не згорнулась`); same(back.says, `▾ ${uk.sheetHide}|true|420`, `${width} px: панель після повернення`);
    }
    await page.size(...WINDOW);
  },
  async 'телефон: «Поділитися» відкриває системне вікно'() {
    // Закрили вікно самі - посилання мовчки не копіюємо; вікна немає чи збій - копіюємо; з мишкою - одразу копіюємо.
    const share = (finger, answer) => act('поділитися', async (f, a) => {
      const log = [], media = window.matchMedia; window.copied = []; window.matchMedia = () => ({ matches: f });
      Object.defineProperty(navigator, 'share', { configurable: true, value: a && (async (x) => { log.push(x.url.includes('#s=1') ? 'вікно' : 'не те'); if (a !== 'так') throw Object.assign(new Error(a), { name: a }); }) });
      window.press('shareConfig'); await new Promise((r) => { setTimeout(r); }); window.matchMedia = media; return [...log, ...window.copied.map(() => 'копія')].join(' + ');
    }, finger, answer);
    same([await share(true, 'так'), await share(true, 'AbortError'), await share(true, 'NotAllowedError'), await share(true, null), await share(false, 'так')].join(', '), 'вікно, вікно, вікно + копія, копія, копія', '«Поділитися»');
  },
  async 'без 3D усе інше працює'() {
    await open(url, { no3d: true }); ok(await page.run(() => !!document.getElementById('no-webgl') && document.getElementById('legend3d').hidden), 'немає пояснення, чому немає 3D, або видно легенду 3D');
    for (const lang of ['англійською', 'українською']) {
      await press('langToggle'); const odd = await page.run(() => { const why = document.getElementById('screenshot').title; return [...document.querySelectorAll('[data-needs-3d]')].filter((x) => !x.disabled || !why.includes('WebGL') || x.title !== why).map((x) => x.id).join(); });
      ok(!odd, `без 3D, ${lang}: не вимкнено або не пояснено: ${odd}`);
    }
    await choose('widthCm', '60'); await choose('operationMode', 'high'); ok(parseFloat(await words('m-kw')) > 0, 'немає потужності'); ok((await file('exportBom'))[1].length > 999, 'немає CSV');
    await press('printPdf'); ok(await page.run(() => window.printed.length === 1 && !window.printed[0].includes('<img')), 'немає друку без картинки'); await open();
  },
  // Сторінка move/: показує, що прийшло, записує лише після кнопки, і сайт відкриває саме ту піч і журнал.
  async 'перенесення зі старої адреси'() {
    await reset(); await choose('widthCm', '64'); const stove = await saved(STORAGE_KEY), log = JSON.stringify([{ ts: 1, mode: 'medium', species: 'oak', moisturePct: 15, predictedKw: 5, measuredKw: 5, deviationPct: 0 }]);
    const packet = globalThis.Buffer.from(JSON.stringify({ [STORAGE_KEY]: stove, [JOURNAL_KEY]: log })).toString('base64url');
    await page.run(() => localStorage.clear()); await page.send('Page.navigate', { url: `${url}move/#1.${packet}` });
    await page.until('сторінка перенесення', () => location.pathname.endsWith('/move/') && !!document.getElementById('go') && !document.getElementById('go').hidden);
    same(await saved(STORAGE_KEY), null, 'записано до кнопки'); await page.run(() => document.getElementById('go').click());
    same(await page.run(() => document.querySelectorAll('#text li').length + location.hash), '2', 'рядків звіту'); same(await saved(STORAGE_KEY), stove, 'піч'); same(await saved(JOURNAL_KEY), log, 'журнал');
    await page.send('Page.navigate', { url: await page.run(() => document.getElementById('open').href) }); await page.until('сайт', () => document.getElementById('widthCm')?.value === '64' && document.querySelectorAll('#testLog b').length === 1); await open();
  },
  // Сторінки за посиланнями внизу панелі: мова та сама, що в застосунку, вибір мови йде за людиною в обидва боки, усе влазить.
  async 'сторінки «Новачкам», «Як це зроблено з Claude», «Застереження»'() {
    const go = async (to) => { await page.send('Page.navigate', { url: to }); await page.until(to, (x) => location.href === x && document.readyState === 'complete', to); };
    const app = async (to) => { await page.goto(to); return page.run(() => document.documentElement.lang); };
    const seen = () => page.run(() => `${[...document.querySelectorAll('h1')].filter((x) => x.checkVisibility()).map((x) => x.textContent)}|${document.title}|${location.search}`);
    await open();
    for (const lang of ['uk', 'en']) {
      const links = await page.run(() => [...document.querySelectorAll('.pages a')].map((a) => [a.href, a.textContent])), query = lang === 'en' ? '?lang=en' : '';
      same(links.map(([, name]) => name).join(), ['pageBeginners', 'pageStory', 'pageDisclaimer'].map((key) => STR[lang][key]).join(), 'посилання внизу панелі');
      for (const [address, name] of links) {
        await go(address); await act(name, () => {}); same(await seen(), `${name}|${name} · Stovewright|${query}`, 'сторінка');
        for (const width of [375, 320, 1280]) { await page.size(width, 700, width < 1000); const wide = await page.run(() => document.documentElement.scrollWidth); ok(wide <= width, `${name}, ${width} px: сторінка ширша за екран (${wide})`); }
        ok(lang === 'uk' || !await page.run(() => /[а-яіїєґ]/i.test(document.body.innerText)), `${name}: кирилиця в англійській`);
        // На папері чорним по білому, разом із номерами кроків.
        await page.send('Emulation.setEmulatedMedia', { media: 'print' });
        same(await page.run(() => [...new Set([...document.querySelectorAll('body, main *')].flatMap((x) => [null, '::before'].map((part) => getComputedStyle(x, part))).map((s) => `${s.color} ${s.backgroundColor}`))].join()), 'rgb(0, 0, 0) rgba(0, 0, 0, 0)', `${name}: друк`);
        await page.send('Emulation.setEmulatedMedia', { media: '' });
      }
      // Повна інструкція стоїть на «Застереженні» словами застосунку, і посилання з «Новачкам» відкриває саме її. Натискає миша: click() вище перехоплено заради файлів.
      await page.size(375, 700, true); await go(links[0][0]);
      const [x, y] = await page.run(() => { const a = [...document.querySelectorAll('a[href*="#safety"]')].find((el) => el.checkVisibility()); a.scrollIntoView({ block: 'center' }); const r = a.getClientRects()[0]; return [r.x + r.width / 2, r.y + r.height / 2]; });
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await page.until('інструкція з безпеки', (body) => { const x = document.getElementById('safety'); return x.offsetHeight > 700 && x.innerText.includes(body) && Math.abs(x.getBoundingClientRect().top) < 2; }, safetyData(lang).sections.at(-1).body);
      await page.size(...WINDOW);
      // Кнопка мови на сторінці міняє її і для застосунку.
      const other = lang === 'en' ? 'uk' : 'en'; await page.run(() => document.getElementById('langToggle').click()); same(await saved(LANG_KEY), other, 'збережена мова');
      same(await app(await page.run(() => document.querySelector('header a').href)), other, 'мова застосунку після сторінки');
    }
    // Надіслане англійське посилання: застосунок відкриється англійською, а вибір кнопкою лишиться й після F5.
    await page.run(() => localStorage.clear()); await go(`${url}claude/?lang=en`); same(await seen(), `${STR.en.pageStory}|${STR.en.pageStory} · Stovewright|?lang=en`, 'надіслане посилання');
    same(await app(await page.run(() => document.querySelector('.buttons a').href)), 'en', 'мова застосунку з посилання');
    same(await page.run(() => [...document.querySelectorAll('.pages a')].map((a) => a.search).join()), '?lang=en,?lang=en,?lang=en', 'мова в посиланнях панелі'); await press('langToggle'); same(await app(await page.run(() => location.href)), 'uk', 'мова після F5'); await open();
  },
  // Рахує лише справжня адреса, тож сайт із цієї теки відкриваємо ще й під нею (pretend).
  async 'лічильник знає про сторінку й DXF, а про піч ні'() {
    const sent = () => page.run(() => window.sent.splice(0).map((to) => { const { origin, pathname, searchParams } = new URL(to); return [origin + pathname, ...[...searchParams].map((x) => x.join('='))].join(' '); }).join(' | '));
    await open(); await choose('widthCm', '64'); await press('shareConfig'); await page.until('посилання', () => window.copied.length > 0);
    await file('exportDxf'); if (local) same(await sent(), '', 'копія сайту в статистиці');
    const home = 'https://stovewright.com/', stove = new URL(await page.run(() => window.copied[0])).hash; if (local) await page.pretend(home, url);
    for (const lang of ['uk', 'en']) {
      const query = lang === 'en' ? '?lang=en' : '', seen = async (path, title) => same(await sent(), `https://stovewright.goatcounter.com/count p=${path}${query} t=${title} s=${await page.run(() => screen.width)} r=`, 'відкриття в статистиці');
      await open(home + query + stove); same(await value('widthCm'), '64', 'піч із посилання'); await seen('/', STR[lang].title);
      ok((await file('exportDxf'))[1].length > 999, 'немає DXF'); same(await sent(), 'https://stovewright.goatcounter.com/count p=dxf t=Завантаження DXF e=true ns=true', 'DXF у статистиці');
      for (const [path, key] of [['beginners/', 'pageBeginners'], ['claude/', 'pageStory'], ['disclaimer/', 'pageDisclaimer']]) {
        await page.send('Page.navigate', { url: home + path + query }); await page.until(path, (p) => location.pathname === `/${p}` && document.readyState === 'complete', path); await seen(`/${path}`, `${STR[lang][key]} · Stovewright`);
      }
    }
    await open();
  },
  // Ламає сторінку навмисно. Застереження перекладається першим, тож збій інших текстів його не ховає; решта сайту живе.
  async 'збій однієї частини не ховає решту'() {
    await open(); await page.run(() => { document.getElementById('tourList').remove(); window.press('langToggle'); });
    ok(page.errors.length === 1 && /step failed \[words\]/.test(page.errors[0]), `збій не помічено: ${page.errors.join(' | ')}`); page.errors.length = 0;
    same(`${await words('safetyShort')} ${await words('safetyUntested')}`, `${safetyShortLine('en')} ${safetyUntested('en')}`, 'застереження після збою'); ok(safetyData('en').sections.every((x, i, all) => all.length === 11 && x.body) && (await words('safetyFull')).includes(safetyData('en').sections.at(-1).body), 'немає повної інструкції');
    await choose('widthCm', '66'); ok(parseFloat(await words('m-kw')) > 0, 'після збою не рахує'); await open();
  },
};

const chosen = Object.entries(steps).filter(([name]) => new RegExp(process.argv[2] ?? '').test(name));
let failed = chosen.length ? 0 : 1;
await page.size(...WINDOW); if (process.argv[2]) await open().catch(() => {}); // не відкрився - це скаже перший же крок
for (const [name, run] of chosen) {
  const start = Date.now();
  try { await run(); console.log(`  ✓ ${name} (${Math.round((Date.now() - start) / 1000)} с)`); } catch (e) { failed++; console.error(`  ✗ ${name}\n      ${e.message}`); page.errors.length = 0; try { await page.size(...WINDOW); await open(); } catch { console.error('  Сайт не відкривається, далі не перевіряю.'); break; } }
}
await page.close(); local?.close();
console.log(failed ? `SMOKE FAILED: ${failed} з ${chosen.length}` : `SMOKE PASSED: ${chosen.length}`);
process.exit(failed ? 1 : 0);
