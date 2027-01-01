// Перенесення збереженого зі старої адреси (olehcheff.github.io) на нову. Дані приходять у частині адреси після «#», яку браузер
// нікому не надсилає. Вони недовірені: посилання міг скласти хто завгодно, тож усе перевіряється, а наявне тут не змінюється.
import { STORAGE_KEY, LEGACY_KEYS, decodeConfigText } from '../js/config.js';
import { loadStoredConfig } from '../js/persist.js';
import { parseConfigText } from '../js/sanitize.js';
import { encodeLink } from '../js/link.js';
import { JOURNAL_KEY, JOURNAL_MAX, parseJournal } from '../js/journal.js';
import { LANG_KEY } from '../js/i18n.js';

const COMPARE_KEY = 'woodstove2CompareV1', MAX_CHARS = 2_000_000;
const STOVE_KEYS = [STORAGE_KEY, ...LEGACY_KEYS];

// Піч, яку відкрив би сайт із таким сховищем; саме сховище не змінюється.
const stoveIn = (get) => loadStoredConfig({ getItem: get, setItem() {}, removeItem() {} }).config;
const validTests = (raw) => parseJournal(raw).filter((e) => Number.isFinite(e.ts) && JSON.stringify(e).length < 20_000);

// «#1.<base64url від JSON { ключ: текст }>» -> що в ньому придатне, або null.
export function readPacket(hash) {
  if (!hash.startsWith('#1.') || hash.length > MAX_CHARS) return null;
  let data;
  try { data = JSON.parse(decodeConfigText(hash.slice(3))); } catch { return null; }
  if (data === null || typeof data !== 'object') return null;
  const get = (key) => (Object.hasOwn(data, key) && typeof data[key] === 'string' ? data[key] : null);
  const stoveKey = STOVE_KEYS.find((key) => parseConfigText(get(key)).ok), compare = get(COMPARE_KEY), lang = get(LANG_KEY);
  const packet = {
    stove: stoveKey ? { key: stoveKey, raw: get(stoveKey), config: stoveIn((key) => (key === stoveKey ? get(key) : null)) } : null,
    compare: parseConfigText(compare).ok ? compare : null, tests: validTests(get(JOURNAL_KEY)), lang: ['uk', 'en'].includes(lang) ? lang : null,
  };
  return packet.stove || packet.compare || packet.tests.length ? packet : null;
}

// Дописує лише те, чого тут немає. Повертає, що сталося; повторний виклик нічого не дублює.
// stove і compare: moved - перенесено, same - вже є, kept - тут своя, її не чіпали, none - не було що переносити.
export function receive({ stove, compare, tests, lang }, storage) {
  const get = (key) => storage.getItem(key), out = { stove: 'none', compare: 'none', added: 0, left: 0, link: null };
  const here = parseJournal(get(JOURNAL_KEY)), known = new Set(here.map((e) => JSON.stringify(e)));
  const fresh = tests.filter((e) => !known.has(JSON.stringify(e))).sort((a, b) => a.ts - b.ts), room = Math.max(0, JOURNAL_MAX - here.length);
  const add = room ? fresh.slice(-room) : [];
  out.added = add.length; out.left = fresh.length - add.length;
  if (add.length) storage.setItem(JOURNAL_KEY, JSON.stringify([...here, ...add].sort((a, b) => a.ts - b.ts)));
  if (stove) {
    const mine = stoveIn(get), link = encodeLink(stove.config);
    if (!mine) { storage.setItem(stove.key, stove.raw); out.stove = 'moved'; } else if (encodeLink(mine) === link) out.stove = 'same'; else { out.stove = 'kept'; out.link = link; }
  }
  if (compare) {
    const mine = get(COMPARE_KEY);
    if (!mine) { storage.setItem(COMPARE_KEY, compare); out.compare = 'moved'; } else out.compare = mine === compare ? 'same' : 'kept';
  }
  if (lang && !get(LANG_KEY)) storage.setItem(LANG_KEY, lang);
  return out;
}

const STOVE = { moved: 'Піч перенесено.', same: 'Ця піч тут уже є.', kept: 'Тут уже є інша піч, її не змінено. Піч зі старої адреси можна відкрити кнопкою нижче.' };
const COMPARE = { moved: 'Піч для порівняння перенесено.', same: 'Ця піч для порівняння тут уже є.', kept: 'Тут уже є інша піч для порівняння, її не змінено.' };
export function report({ stove, compare, added, left }, { tests }) {
  return [STOVE[stove], COMPARE[compare],
    tests.length && (added ? `Записів журналу перенесено: ${added}.` : !left && 'Записи журналу тут уже є.'),
    left && `Не вмістилося найстаріших записів: ${left}. Журнал тримає ${JOURNAL_MAX}. Вони лишилися в цьому браузері за старою адресою.`,
    stove === 'kept' && added && 'Щоб калібрування врахувало перенесені записи, натисни в журналі «Калібрувати з журналу».'].filter(Boolean);
}
