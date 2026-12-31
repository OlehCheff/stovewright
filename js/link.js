// Коротке посилання «Поділитися»: #s=1~<ключ><значення>~... Сервера немає, тож посилання саме несе піч, але лише те, чим вона
// відрізняється від опорної печі (LINK_FIELDS, js/config.js). Ключ - номер рядка у двох знаках (основа 36). Старі посилання #config= читаються далі (persist.js).
import { getByPath, LINK_FIELDS, setByPath } from './config.js';

export function encodeLink(cfg) {
  const parts = LINK_FIELDS.flatMap(([path, base], i) => {
    const v = getByPath(cfg, path);
    if (v === undefined || v === base) return [];
    return [i.toString(36).padStart(2, '0') + (typeof v === 'boolean' ? +v : encodeURIComponent(String(v).replace(/^#/, '')))];
  });
  return ['1', ...parts].join('~');
}

// Текст після «#s=» -> повний об'єкт печі. Кидає на чужому чи обрізаному записі. Межі значень перевіряє sanitize.js.
export function decodeLink(text) {
  const [version, ...parts] = text.split('~');
  if (version !== '1') throw new Error('link version');
  const out = {};
  for (const [path, base] of LINK_FIELDS) setByPath(out, path, base);
  for (const part of parts) {
    const field = /^[0-9a-z]{2}./.test(part) && LINK_FIELDS[parseInt(part.slice(0, 2), 36)];
    if (!field) throw new Error('link field');
    const [path, base] = field, raw = decodeURIComponent(part.slice(2));
    const v = typeof base === 'boolean' ? raw === '1' : typeof base === 'number' ? Number(raw) : base.startsWith('#') ? `#${raw}` : raw;
    if (Number.isNaN(v)) throw new Error('link number');
    setByPath(out, path, v);
  }
  return out;
}
