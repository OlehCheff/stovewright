// Сторінка перенесення move/: збережене зі старої адреси доходить цілим, наявне на новій не змінюється, чуже посилання нічого не ламає.
// Лише цей файл: node tests/move.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, base } from './helper.mjs';
import { STORAGE_KEY } from '../js/config.js';
import { loadStoredConfig } from '../js/persist.js';
import { JOURNAL_KEY, JOURNAL_MAX, parseJournal } from '../js/journal.js';
import { LANG_KEY } from '../js/i18n.js';
import { parseLinkValue } from '../js/sanitize.js';
import { readPacket, receive, report } from '../move/move.js';

const COMPARE_KEY = 'woodstove2CompareV1';
const pack = (data) => `#1.${globalThis.Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64url')}`;
const store = (data = {}) => ({ data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } });
const stove = (widthCm, more = {}) => JSON.stringify({ ...base, dimensions: { ...base.dimensions, widthCm }, ...more });
const tests = (from, n) => Array.from({ length: n }, (_, i) => ({ ts: from + i, mode: 'medium', species: 'дуб', measuredKw: 5 }));
const calibration = { ...base.calibration, enabled: true, globalScale: 1.2, samples: 3 };
const old = { [STORAGE_KEY]: stove(64, { calibration }), [COMPARE_KEY]: stove(58), [JOURNAL_KEY]: JSON.stringify(tests(100, 3)), [LANG_KEY]: 'en' };

{
  const s = store(), packet = readPacket(pack(old)), r = receive(packet, s);
  ok(Object.keys(old).every((k) => s.data[k] === old[k]) && Object.keys(s.data).length === 4, 'Перенесення: на порожній новій адресі все таке саме, як на старій, разом із калібруванням');
  ok(r.stove === 'moved' && r.compare === 'moved' && r.added === 3 && r.left === 0 && report(r, packet).length === 3, 'Перенесення: звіт каже про піч, порівняння й журнал');
  const before = JSON.stringify(s.data), again = receive(packet, s);
  ok(JSON.stringify(s.data) === before && again.stove === 'same' && again.compare === 'same' && again.added === 0 && again.left === 0, 'Перенесення: вдруге нічого не дублює');
}
{
  const mine = { [STORAGE_KEY]: stove(70), [COMPARE_KEY]: stove(72), [JOURNAL_KEY]: JSON.stringify(tests(200, 2)), [LANG_KEY]: 'uk' }, s = store({ ...mine }), r = receive(readPacket(pack(old)), s);
  ok([STORAGE_KEY, COMPARE_KEY, LANG_KEY].every((k) => s.data[k] === mine[k]) && r.stove === 'kept' && r.compare === 'kept', 'Перенесення: своя піч, порівняння й мова на новій адресі лишаються');
  ok(parseLinkValue(r.link).patch?.dimensions.widthCm === 64, 'Перенесення: піч зі старої адреси тоді дає посилання');
  ok(parseJournal(s.data[JOURNAL_KEY]).map((e) => e.ts).join() === '100,101,102,200,201', 'Перенесення: записи журналу додаються до наявних за часом');
}
{
  const s = store({ [JOURNAL_KEY]: JSON.stringify(tests(500, JOURNAL_MAX - 2)) }), packet = readPacket(pack({ [JOURNAL_KEY]: JSON.stringify(tests(100, 5)) })), r = receive(packet, s), ts = parseJournal(s.data[JOURNAL_KEY]).map((e) => e.ts);
  ok(ts.length === JOURNAL_MAX && ts[0] === 103 && ts[1] === 104 && ts.at(-1) === 500 + JOURNAL_MAX - 3 && r.added === 2 && r.left === 3 && report(r, packet).some((x) => x.includes('найстаріших записів: 3')), 'Перенесення: повний журнал своїх не губить і каже, скільки не вмістилося');
  const full = store({ [JOURNAL_KEY]: JSON.stringify(tests(500, JOURNAL_MAX)) }), was = full.data[JOURNAL_KEY]; receive(packet, full);
  ok(full.data[JOURNAL_KEY] === was, 'Перенесення: зовсім повний журнал не змінюється');
}
{
  const legacy = store(); receive(readPacket(pack({ woodstove1ConfigV2: stove(61) })), legacy);
  ok(loadStoredConfig(legacy).config.dimensions.widthCm === 61, 'Перенесення: піч під найстарішим ключем теж відкривається');
  const bad = ['', '#', '#1.', '#1.%%%', '#s=1~0046', pack('null'), pack('[]'), pack('{"a":'), pack({ [STORAGE_KEY]: 5 }), pack({ [STORAGE_KEY]: '{}' }), pack({ [LANG_KEY]: 'en' }), pack({ [JOURNAL_KEY]: '[1,{"ts":"x"}]' }), pack('{"__proto__":{"x":"1"}}'), `#1.${'a'.repeat(2_000_001)}`];
  ok(bad.every((x) => readPacket(x) === null), 'Перенесення: зіпсоване, чуже й завелике посилання нічого не дає');
  const s = store(); receive(readPacket(pack({ ...old, [LANG_KEY]: '<b>', foreign: 'x', [COMPARE_KEY]: 'x' })), s);
  ok(Object.keys(s.data).sort().join() === [STORAGE_KEY, JOURNAL_KEY].sort().join(), 'Перенесення: записуються лише відомі й справні записи');
}
