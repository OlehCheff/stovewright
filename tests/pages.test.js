// Сторінки beginners/, claude/ і disclaimer/: слова затвердив власник, обидві мови мають ту саму будову, назви - ті самі, що в застосунку.
// Лише цей файл: node tests/pages.test.js (друкує кожну перевірку). Усі разом: npm test. Вигляд і вибір мови перевіряє браузер.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { ok, readApp, PAGE_FILES } from './helper.mjs';
import { LANG_KEY, SAFETY_TXT, STR } from '../js/i18n.js';

const LABELS = ['pageBeginners', 'pageStory', 'pageDisclaimer'], LANGS = ['uk', 'en'];
// Текст без розмітки, як його бачить людина.
const plain = (html) => html.replace(/<\/?[ab]\b[^>]*>/g, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const pages = PAGE_FILES.map((file, i) => {
  const html = readApp(file), part = Object.fromEntries(LANGS.map((l) => [l, html.match(new RegExp(`<article lang="${l}">([\\s\\S]*?)</article>`))[1]]));
  return { file, html, part, label: LABELS[i], text: { uk: plain(part.uk), en: plain(part.en) } };
});

// Відбитки текстів, які власник затвердив 2027-01-01. Не збігається - текст змінено: спершу покажи новий власникові, після «так» онови відбиток.
const APPROVED = { pageBeginners: ['6f40d828fa9c', 'f7e57f7ac551'], pageStory: ['5b59de262dfb', '285172dd4163'], pageDisclaimer: ['2df878fb1877', 'f9e67a38b79c'] };
const print = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const wrong = pages.flatMap((p) => LANGS.filter((l, i) => print(p.text[l]) !== APPROVED[p.label][i]).map((l) => `${p.file} ${l}: ${print(p.text[l])}`));
ok(wrong.length === 0, 'Сторінки: тексти дослівно такі, як затвердив власник', wrong.join('; '));

// Мова: лише своя, і в обох однакова будова.
const tags = (html) => html.match(/<\/?\w+/g).join(''), known = new Set('Stovewright stovewright com Claude Perplexity ChatGPT Codex Anthropic Telegram YouTube GitHub jsDelivr SVG DXF FFP IP D'.split(' '));
ok(pages.every((p) => tags(p.part.uk) === tags(p.part.en)), 'Сторінки: українська й англійська мають ті самі абзаци, кроки й посилання');
const foreign = pages.flatMap((p) => [...(p.text.uk.match(/[A-Za-z]+/g) || []).filter((w) => !known.has(w)), ...(p.text.en.match(/[А-Яа-яІіЇїЄєҐґʼ]+/g) || []), ...(p.text.uk.match(/\S*[ыэъё]\S*/gi) || [])]);
ok(foreign.length === 0, 'Сторінки: без слів іншої мови', foreign.join());

// Заголовок, назва вкладки й обидва рядки посилань (унизу панелі та внизу кожної сторінки) - ті самі слова.
const row = (l) => LABELS.map((key) => STR[l][key]).join(' · ');
ok(pages.every((p) => LANGS.every((l) => p.part[l].startsWith(`\n<h1>${STR[l][p.label]}</h1>`) && plain(p.html.match(new RegExp(`<nav lang="${l}">([\\s\\S]*?)</nav>`))[1]) === row(l)) && p.html.includes(`<title>${STR.uk[p.label]} · Stovewright</title>`)), 'Сторінки: заголовок і посилання звуться однаково всюди');
ok([...readApp('index.html').match(/<nav class="pages">.*<\/nav>/)[0].matchAll(/href="\.\/([^"]+)" data-i18n="(\w+)"/g)].map((m) => `${m[1]}index.html ${m[2]}`).join() === pages.map((p) => `${p.file} ${p.label}`).join(), 'Сторінки: посилання внизу панелі ведуть на них');
// Опис для пошуку й месенджерів - речення з самої сторінки.
ok(pages.every((p) => p.text.uk.includes(p.html.match(/<meta name="description" content="([^"]+)">/)[1])), 'Сторінки: опис узято з тексту сторінки');
// Те, що сторінки радять відкрити в застосунку, зветься там саме так.
const quoted = { uk: (s) => `«${s}»`, en: (s) => `"${s}"` }, missing = LANGS.flatMap((l) => ['secValidation', 'bomSpec', 'exportDrawing', 'exportDxf'].map((key) => quoted[l](STR[l][key].replace(' ⤓', ''))).filter((name) => !pages[0].text[l].includes(name)));
ok(missing.length === 0, '«Новачкам»: назви кнопок і розділів ті самі, що на панелі', missing.join());
// Перша піч пройде випробування - зміниться SAFETY_TXT.untested, а з ним і ці речення.
ok(LANGS.every((l) => [pages[0], pages[2]].every((p) => p.text[l].includes(SAFETY_TXT[l].untested))), 'Сторінки кажуть про випробування в металі те саме, що панель, друк і креслення');

// Посилання: свої ведуть на наявні файли, чужі - лише канали й код. Нічого стороннього сторінки не вантажать.
const links = pages.flatMap((p) => [...p.html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => ({ page: p, to: m[1] }))), outside = links.filter((x) => /^\w+:|^\/\//.test(x.to));
const dead = links.filter((x) => !outside.includes(x) && !x.to.startsWith('#')).filter(({ page, to }) => { const path = new URL(to, `file:///${page.file}`).pathname.slice(1); return !existsSync(new URL(`../${/(^|\/)$/.test(path) ? `${path}index.html` : path}`, import.meta.url)); }).map((x) => `${x.page.file}: ${x.to}`);
ok(links.length > 30 && dead.length === 0, 'Сторінки: посилання на свої файли справні', dead.join());
ok([...new Set(outside.map((x) => x.to))].sort().join() === 'https://github.com/OlehCheff/stovewright,https://t.me/stovewright,https://www.youtube.com/@Stovewright' && pages.every((p) => !/<(?:script|link|img|iframe)[^>]*"(?:https?:)?\/\//.test(p.html)), 'Сторінки: назовні ведуть лише Telegram, YouTube і GitHub');
// «Ваші дані» названо повністю: застосунок бере стороннє лише з jsDelivr. З'явиться ще хтось (лічильник) - спершу допиши туди; абзац про лічильник власник уже затвердив.
const hosts = [...new Set([...readApp('index.html').matchAll(/"https?:\/\/([^/"]+)/g)].map((m) => m[1]))].join();
ok(hosts === 'cdn.jsdelivr.net' && LANGS.every((l) => /jsDelivr/.test(pages[2].text[l]) && !/cookie/.test(pages[2].text[l])), '«Ваші дані» називають усіх, звідки застосунок щось бере', hosts);
// Мова: той самий запис у браузері, що в застосунку.
ok(readApp('pages/page.js').includes(`LANG_KEY = '${LANG_KEY}'`) && pages.every((p) => /<head>[\s\S]*<script src="\.\.\/pages\/page\.js"><\/script>[\s\S]*<\/head>/.test(p.html)), 'Сторінки беруть мову, вибрану в застосунку');
