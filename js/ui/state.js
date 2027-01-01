// Спільний стан екрана: відкрита піч, мова і те, що перемалювати після зміни. Хто малює, реєструє себе через painter(), а хто
// змінив піч, кличе change() чи paint() з назвами, тож модулі js/ui/ не імпортують одне одного по колу (тест). Назви:
//   controls - поля панелі; numbers - розрахунки й висновки; burn - підсумок тестового горіння; journal - журнал і калібрування;
//   stove - 3D (stove-soon - коли повзунок зупиниться); view - вид і камера; sizes - розміри поверх виду;
//   visibility, section, grid, zones, explode, camera, focus - лише ця частина 3D;
//   words - тексти, які ставить код (зміна мови); model - готова модель у списку.
import { saveConfig } from '../config.js';
import { STR, getLang, setLang } from '../i18n.js';
import { bootState } from '../persist.js';

// Ізолює будь-який крок ініціалізації/рендеру: помилка в одній панелі не повинна
// зривати побудову 3D-сцени (інцидент: один ReferenceError ховав піч повністю).
export const safe = (fn, label = '') => { try { return fn(); } catch (e) { console.error('step failed' + (label ? ' [' + label + ']' : '') + ':', e); } };

// Старт: збережений конфіг / share-лінк -> санітизація -> міграція -> designInternals.
// Усе в try-catch (persist.js): збій дає типову піч і повідомлення, а не порожню панель.
// Збережена або поділена піч авторитетна: бафль НЕ перепідбираємо (інакше F5 мовчки
// давав іншу піч, ніж у сесії).
export const boot = bootState({ hash: location.hash });
// Прибираємо #s / #config з адреси завжди (і після помилки): інакше він перекриватиме
// подальші правки та «Скинути» після F5.
if (boot.clearHash) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ } }

export let config = boot.config; // міняє його лише change(): нову піч одразу бачать усі модулі

export let lang = getLang();
export const switchLang = () => {
  lang = lang === 'en' ? 'uk' : 'en'; setLang(lang);
  if (location.search) history.replaceState(null, '', location.pathname + location.hash); // інакше ?lang= з адреси перекрив би вибір після F5
};
// Текст за ключем; values - значення для місць ${…} у ньому.
export const t = (key, values = {}) => (STR[lang][key] || STR.uk[key] || key).replace(/\$\{(\w+)\}/g, (_, name) => values[name]);

const painters = {};
export const painter = (name, fn) => { (painters[name] ??= []).push(fn); };
export function paint(names) {
  for (const name of names.split(' ')) for (const fn of name ? painters[name] : []) safe(fn, name);
}
export const EVERYTHING = 'controls stove numbers journal view'; // піч замінено цілком
// Змінити піч: fn міняє config або повертає нову; далі зберегти й перемалювати.
export function change(fn, names = EVERYTHING) {
  config = fn(config) || config;
  saveConfig(config); paint(names);
}

// Знімок для «Скасувати»: піч і те, що модулі тримають поза нею (журнал тестів, положення камери): keeper(прочитати, повернути).
const keepers = [];
export const keeper = (read, write) => { keepers.push([read, write]); };
export const takeSnapshot = () => ({ config: structuredClone(config), kept: keepers.map(([read]) => read()) });
export function restoreSnapshot(snap) {
  keepers.forEach(([, write], i) => write(snap.kept[i]));
  change(() => snap.config, `${EVERYTHING} model`);
}

export const byId = (id) => document.getElementById(id);
export const onClick = (id, fn) => byId(id).addEventListener('click', fn);
// Рядки, які читач екрана озвучує сам (role="status"): без змін не чіпаємо, інакше він повторював би те саме на кожен рух повзунка.
export function setLive(id, text) { const el = byId(id); if (el.textContent !== text) el.textContent = text; }
// Назва режиму чи породи дров така, як у списку на панелі, мовою інтерфейсу. Невідоме значення з чужого журналу показуємо як є.
export const optionText = (id, value) => [...byId(id).options].find((o) => o.value === value)?.textContent ?? value;
export const modeText = (mode) => optionText('operationMode', mode);
