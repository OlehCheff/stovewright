// Специфікація матеріалів: що купувати й чим варити. Чиста функція від BOM, без DOM; показують її панель, CSV і креслення.
// Марки сталі, дроту й електродів подано для України, Європи й США поруч: який ринок у користувача, застосунок не знає.
// Витрата присадки - ОЦІНКА: переріз шва з плану швів, густина 7,85 г/см³, запас 20 %, вихід металу 93 % (дріт) і 60 % (електроди).
const FILLER = { density: 7.85, allowance: 1.2, wire: 0.93, rod: 0.6, gapMm: 2 };
// Найближчий ходовий лист у США; товщини, якої тут немає, не вигадуємо.
const US_SHEET = { 1.5: '16 ga', 2: '14 ga', 3: '11 ga', 4: '8 ga', 5: '3/16"', 6: '1/4"', 8: '5/16"' };

const upTo = (v, step) => Math.ceil(v / step - 1e-9) * step;

// Маса наплавленого металу, кг. a - товщина кутового шва (переріз a²), s - стик листа завтовшки s (V 60° або без скосу).
export function weldMetalKg(weldPlan) {
  const area = (r) => (r.a ? r.a * r.a : r.s * FILLER.gapMm + (r.type === 'butt-V' ? r.s * r.s * Math.tan(Math.PI / 6) : 0));
  return weldPlan.rows.reduce((sum, r) => sum + (area(r) * r.lengthCm) / 100, 0) * FILLER.density / 1000 * FILLER.allowance;
}

// Рядки [{ key, name, text }] мовою lang. bom - результат buildBOM тією самою мовою.
export function buildSpec(bom, lang = 'uk') {
  const en = lang === 'en', t = (uk, e) => (en ? e : uk);
  const num = (v, d = 1) => { const s = String(+v.toFixed(d)); return en ? s : s.replace('.', ','); };
  const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${t('і', 'and')} ${a[a.length - 1]}`);
  const { parts, weldPlan } = bom, find = (re) => parts.find((p) => re.test(p.name));
  const sheets = [...new Set(parts.filter((p) => p.cutFromSheet).map((p) => p.tMm))].sort((a, b) => a - b);
  const us = sheets.filter((v) => US_SHEET[v]).map((v) => `${num(v)} ${t('мм', 'mm')} = ${US_SHEET[v]}`).join(', ');
  const noUs = sheets.filter((v) => !US_SHEET[v]).map((v) => num(v));
  const kg = weldMetalKg(weldPlan), wire = upTo(kg / FILLER.wire, 0.5), rod = upTo(kg / FILLER.rod, 0.5);
  const ssM = weldPlan.rows.reduce((s, r) => s + r.stainlessCm, 0) / 100;
  const glass = find(/^Скло дверцят|^Door glass$/), rope = find(/ущільнювальний шнур|rope/i);
  const brick = find(/^Шамот — дно|^Firebrick — floor/), insulation = find(/^Ізоляція — дно|^Insulation — floor/);
  const lightBrick = parts.find((p) => /легка цегла|light brick/.test(p.mat)), rows = [];
  const add = (key, name, text) => rows.push({ key, name, text });

  add('sheet', t('Лист', 'Sheet'), t(
    `звичайна сталь ${list(sheets.map((v) => num(v)))} мм. Україна: Ст3пс або Ст3сп; Європа: S235JR; США: A36 від 3/16", тонше A1011. Найближче у США: ${us}${noUs.length ? `; для ${list(noUs)} мм ходового листа там немає: взяти сусідню товщину й перерахувати деталі` : ''}`,
    `mild steel ${list(sheets.map((v) => num(v)))} mm. Ukraine: St3ps or St3sp; Europe: S235JR; USA: A36 from 3/16", A1011 below. Nearest in the USA: ${us}${noUs.length ? `; no common sheet there for ${list(noUs)} mm: take the next thickness and recalculate the parts` : ''}`));
  add('tube', t('Профільні труби', 'Square and rectangular tubes'), t(
    'звичайна сталь. Україна: ДСТУ 8940; Європа: S235JRH (EN 10219); США: ASTM A500 Gr. B, там розміри в дюймах, тож сусідні деталі треба перерахувати',
    'mild steel. Ukraine: DSTU 8940; Europe: S235JRH (EN 10219); USA: ASTM A500 Gr. B, sold in inch sizes, so the mating parts must be recalculated'));
  add('stainless', t('Нержавійка', 'Stainless steel'), t(
    'для деталей із позначкою «нерж.». Україна: 08Х18Н10 або AISI 304; Європа: 1.4301; США: 304',
    'for parts marked "stainless". Ukraine: 08Kh18N10 or AISI 304; Europe: 1.4301; USA: 304'));
  add('wire', t('Дріт для напівавтомата', 'MIG/MAG wire'), t(
    `0,8 мм, близько ${num(wire)} кг на ${num(weldPlan.totalM)} м швів. Україна: Св-08Г2С; Європа: G3Si1; США: ER70S-6. Газ: аргон із 15-25 % CO2 або чистий CO2`,
    `0.8 mm, about ${num(wire)} kg for ${num(weldPlan.totalM)} m of weld. Ukraine: Sv-08G2S; Europe: G3Si1; USA: ER70S-6. Gas: argon with 15-25 % CO2 or pure CO2`));
  add('rod', t('Або електроди', 'Or stick electrodes'), t(
    `близько ${num(rod)} кг. Україна: АНО-21 або МР-3; Європа: E 38 0 R; США: E6013. Діаметр 2,5 мм для листа 3 мм і прихваток, 3 мм для товщого`,
    `about ${num(rod)} kg. Ukraine: ANO-21 or MR-3; Europe: E 38 0 R; USA: E6013. 2.5 mm (3/32") for 3 mm sheet and tacks, 3 mm (1/8") for thicker`));
  if (ssM > 0) add('stainlessWeld', t('Шви на нержавійці', 'Welds on stainless steel'), t(
    `${num(ssM)} м, інша присадка: дріт 309L (Європа: 23 12 L; США: ER309L) або електроди ОЗЛ-6 (США: E309L)`,
    `${num(ssM)} m, another filler: 309L wire (Europe: 23 12 L; USA: ER309L) or OZL-6 electrodes (USA: E309L)`));
  const bent = Boolean(find(/притиски скла \(гнут|glass clips \(bent/)); // дверцята з труби: ніжка притиску зігнута під товщину скла
  if (glass) add('glass', t('Скло', 'Glass'), t(
    `прозора склокераміка для камінів ${num(glass.tMm)} мм, ${Math.round(glass.wCm * 10)}×${Math.round(glass.hCm * 10)} мм; гартоване скло не годиться. У США частіше 1/8" (3 мм) або 3/16" (5 мм): тоді ${bent ? 'зігнути ніжку притисків під нього: товщина скла + 3 мм' : 'змінити шайби під притисками'}`,
    `clear fireplace glass-ceramic ${num(glass.tMm)} mm, ${Math.round(glass.wCm * 10)}x${Math.round(glass.hCm * 10)} mm; tempered glass is not suitable. In the USA 1/8" (3 mm) or 3/16" (5 mm) is more common: ${bent ? 'then bend the leg of the clips to match, glass thickness + 3 mm' : 'change the washers under the clips to match'}`));
  if (rope) add('rope', t('Шнур дверцят', 'Door rope'), t(
    `скловолоконний для печей, Ø${num(rope.hCm * 10)} мм, ${num(upTo(rope.wCm / 100 * 1.05, 0.1))} м, до 550 °C; клей для пічного шнура від 800 °C`,
    `glass-fibre stove rope, D${num(rope.hCm * 10)} mm (3/8"), ${num(upTo(rope.wCm / 100 * 1.05, 0.1))} m, up to 550 °C; stove rope adhesive rated from 800 °C`));
  if (brick) add('brick', t('Шамот', 'Firebrick'), t(
    `у розрахунку ${num(brick.tMm)} мм. Україна: шамотні плити 400×200×30; Європа: плити 250×124×30; США: 9×4 1/2×1 1/4" (32 мм). Цегла ША-5 (230×114×65) і ША-8 (250×124×65) — лише якщо в повзунку 6,5 см. Товщина в повзунку має бути не менша за куплену`,
    `${num(brick.tMm)} mm in the calculation. Ukraine: 400x200x30 fireclay slabs; Europe: 250x124x30 slabs; USA: 9x4 1/2x1 1/4" (32 mm). ShA-5 (230x114x65) and ShA-8 (250x124x65) bricks only if the slider is at 6.5 cm. The slider value must not be less than the thickness you buy`));
  if (lightBrick) add('lightBrick', t('Легка цегла на бафль', 'Light brick on the baffle'), t(
    `мулітова, клас 23 (1260 °C), 230×114×64 мм (США: 9×4 1/2×2 1/2"); розпиляти на товщину ${num(lightBrick.tMm)} мм`,
    `mullite, class 23 (1260 °C / 2300 °F), 230x114x64 mm (USA: 9x4 1/2x2 1/2"); saw to a thickness of ${num(lightBrick.tMm)} mm`));
  if (insulation) add('insulation', t('Ізоляція', 'Insulation'), t(
    `вермикулітова плита ${num(insulation.tMm)} мм, від 1000 °C; ходові товщини 25 і 30 мм`,
    `vermiculite board ${num(insulation.tMm)} mm, rated from 1000 °C; common thicknesses are 25 and 30 mm`));
  add('bolts', t('Гвинти й гайки', 'Screws and nuts'), t(
    'нержавійка A2 (США: 304), різьбу змастити нікелевою або графітовою пастою. Оцинковані лише там, де піч холодна. Шпильки, які приварюють, — зі звичайної сталі без цинку',
    'stainless A2 (USA: 304), nickel or graphite paste on the thread. Zinc-plated only where the stove stays cold. Studs that get welded: ordinary uncoated steel'));
  return rows;
}
