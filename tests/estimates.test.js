// Числа моделі (js/estimates.js): кожне підписане, у формулах чисел немає, а що з них виходить, закріплює одна таблиця.
// Лише цей файл: node tests/estimates.test.js (друкує кожну перевірку). Усі разом: npm test.
import * as NUMBERS from '../js/estimates.js';
import { PhysicsModel } from '../js/physics-model.js';
import { CONFIG_ENUMS, MODEL_PRESETS, OPERATION_MODES } from '../js/config.js';
import { JS_FILES, clone, ok, readApp, uiCell } from './helper.mjs';

const { AIR, BED, FLUE, LOSS, MODE, MODEL_VERSION, ROOM_NEED, WOOD } = NUMBERS;

// ---- 1. Таблиця: єдине місце в тестах, де закріплено, що рахує модель. Решта тестів перевіряє напрям, порядок і правила ----
// Це бачить людина після «Застосувати» на трубі 5 м. Числа змінилися навмисно:
//   1) підняти MODEL_VERSION у js/estimates.js - калібрування, зроблене на старих числах, вимкнеться саме;
//   2) вставити сюди таблицю, яку надрукував збій;
//   3) виправити числа, які після цього назвуть інші тести: підписи моделей (nominalKw) і таблицю температур у REPORT §10.
const TABLE = `
модель 8                                    кВт     ККД %       год   тяга Па  вихід °C         λ
ws1 start-up                                  2      67.3       0.9      16.2       239      3.11
ws1 low                                    0.79      77.6       5.7       8.7        73      1.96
ws1 medium                                 1.24        77       3.6      12.1       124      2.15
ws1 high                                    1.8      70.9       2.3      16.1       225      2.77
ws1 overnight                              0.29      63.4      13.5       6.1        44      1.63
ws2 start-up                               2.69      67.1       0.9      16.7       255      3.11
ws2 low                                    1.07      77.9       5.7       9.2        82      1.96
ws2 medium                                 1.67      76.9       3.6      12.6       137      2.16
ws2 high                                   2.41      70.7       2.3      16.5       242      2.77
ws2 overnight                              0.42      63.7      12.5       6.6        49      1.63
ws3 start-up                               3.61        67       0.9      16.9       274      3.11
ws3 low                                    1.44      78.2       5.7       9.7        93      1.97
ws3 medium                                 2.24      76.6       3.6        13       153      2.16
ws3 high                                   3.24      70.5       2.3      16.9       263      2.77
ws3 overnight                              0.62      64.1      11.7       7.1        57      1.63
ws4 start-up                               4.92        67       0.9      17.4       286      3.11
ws4 low                                    1.97      78.5       5.7      10.1       101      1.97
ws4 medium                                 3.04      76.5       3.6      13.5       163      2.16
ws4 high                                    4.4      70.3       2.3      17.4       276      2.77
ws4 overnight                               0.9      64.5        11       7.5        63      1.64
ws5 start-up                               6.58        67       0.9      17.7       299      3.11
ws5 low                                    2.65        79       5.7      10.5       110      1.98
ws5 medium                                 4.05      76.2       3.6      13.9       175      2.17
ws5 high                                   5.86        70       2.3      17.7       291      2.77
ws5 overnight                              1.25      64.9      10.6       7.9        69      1.64
ws6 start-up                               8.95      66.9       0.9      18.2       310      3.11
ws6 low                                    3.61      78.9       5.7      10.9       117      1.98
ws6 medium                                  5.5        76       3.6      14.3       184      2.18
ws6 high                                   7.95      69.7       2.3      18.2       302      2.78
ws6 overnight                              1.72      65.3      10.6       8.3        75      1.65
ws7 start-up                              12.19      66.9       0.9      18.7       318      3.12
ws7 low                                    4.91      78.9       5.7      11.4       123      1.99
ws7 medium                                 7.48      75.8       3.6      14.9       192      2.19
ws7 high                                   10.8      69.5       2.3      18.7       311      2.79
ws7 overnight                              2.36      65.7      10.6       8.8        80      1.66
ws8 start-up                              16.29      66.8       0.9      19.1       327      3.13
ws8 low                                    6.57      78.8       5.7      11.8       130         2
ws8 medium                                 9.97      75.5       3.6      15.3       201      2.21
ws8 high                                  14.38      69.2       2.3      19.1       322       2.8
ws8 overnight                              3.17      66.1      10.6       9.2        86      1.67
ws9 start-up                              22.19      66.7       0.9      19.5       337      3.14
ws9 low                                    8.94      78.6       5.7      12.2       137      2.02
ws9 medium                                13.57      75.3       3.6      15.7       211      2.23
ws9 high                                  19.58      69.1       2.3      19.6       333      2.82
ws9 overnight                              4.35      66.4      10.6       9.6        93      1.68
ws10 start-up                             29.92      66.7       0.9      19.5       352      3.15
ws10 low                                  12.03      78.4       5.7      12.5       149      2.03
ws10 medium                               18.25      75.1       3.6      15.9       225      2.25
ws10 high                                 26.39        69       2.3      19.6       350      2.83
ws10 overnight                              5.9      66.9      10.6        10       104      1.69
ws3p start-up                              5.19      65.3       0.9      17.2       297      3.06
ws3p low                                   2.03      74.8       5.7      10.2       109      1.99
ws3p medium                                3.11      72.2       3.6      13.5       174      2.19
ws3p high                                  4.57      67.5       2.3      17.2       290      2.79
ws3p overnight                             0.94      61.2      10.8       7.6        69      1.65
ws6 medium, труба 9 м                       5.5        76       3.6      22.7       122      2.18
ws6 medium, верхній вихід у стіну           5.5        76       3.6       9.8       135      2.18
ws6 medium, задній у стіну, 2 вигини        5.5        76       3.6       9.9       152      2.18
ws6 medium, сосна 30 %                     5.39      74.5       2.4      14.4       185      2.18
ws6 medium, каталізатор і третинне         5.68      78.4       3.6      14.4       185       2.2
ws6 medium, дверцята без скла              4.26      71.5       4.4      14.4       188      2.89
ws6 medium, усе повітря закрито            0.56      72.9      33.9       8.8        52       1.4
ws1 overnight, сирі дрова 35 %             0.19      41.3       9.7       6.2        44      1.63
`;
// Чого не видно на готових печах: ті самі ws6 у medium і ws1 на ніч, але зі змінами.
const SPECIAL = {
  'ws6 medium, труба 9 м': (c) => { c.chimney.totalHeightM = 9; },
  'ws6 medium, верхній вихід у стіну': (c) => { c.chimney.route = 'wall'; },
  'ws6 medium, задній у стіну, 2 вигини': (c) => Object.assign(c.chimney, { outlet: 'rear', route: 'wall', bends: 2 }),
  'ws6 medium, сосна 30 %': (c) => Object.assign(c.testBurn, { woodSpecies: 'pine', woodMoisturePct: 30 }),
  'ws6 medium, каталізатор і третинне': (c) => { c.combustion.catalyst.enabled = true; c.combustion.tertiary.enabled = true; },
  'ws6 medium, дверцята без скла': (c) => { c.door.glass = false; },
  'ws6 medium, усе повітря закрито': (c) => { c.primaryAir.openPct = 0; c.operation.secondaryAirPct = 0; c.airWash.intakePct = 0; },
  'ws1 overnight, сирі дрова 35 %': (c) => { c.testBurn.woodMoisturePct = 35; },
};
{
  const COLS = { 'кВт': 'heatOutputKw', 'ККД %': 'efficiencyPct', 'год': 'burnTimeHours', 'тяга Па': 'draftPa', 'вихід °C': 'exitFlueTempC', 'λ': 'lambda' };
  const line = (label, cells) => (label.padEnd(37) + cells.map((v) => String(v).padStart(10)).join('')).trimEnd();
  const row = (label, { metrics }) => line(label, Object.values(COLS).map((key) => metrics[key]));
  const now = [
    line(`модель ${MODEL_VERSION}`, Object.keys(COLS)),
    ...Object.keys(MODEL_PRESETS).flatMap((name) => OPERATION_MODES.map((mode) => row(`${name} ${mode}`, uiCell(name, mode).e))),
    ...Object.entries(SPECIAL).map(([label, change]) => { const c = clone(uiCell(...label.split(',')[0].split(' ')).cfg); change(c); return row(label, PhysicsModel.evaluate(c)); }),
  ];
  const old = TABLE.trim().split('\n'), changed = now.slice(1).filter((l) => !old.includes(l)), sameVersion = old[0] === now[0];
  ok(changed.length === 0 || !sameVersion, 'числа моделі змінилися, тож і MODEL_VERSION має бути новий', JSON.stringify(changed.slice(0, 3)));
  ok(now.join('\n') === old.join('\n'), `таблиця - з нинішньої моделі (версія ${MODEL_VERSION}, ${now.length - 1} рядків)`, JSON.stringify({ changed: changed.length, sameVersion }));
  if (now.join('\n') !== old.join('\n')) console.error(`Нова таблиця для tests/estimates.test.js:\n${now.join('\n')}\n(кінець таблиці)`);
}

// ---- 2. Числа живуть лише в estimates.js ----
{
  const model = readApp('js/physics-model.js'), start = model.indexOf('// ---- Розрахунок.');
  // Без коментарів, рядків, слів у шаблонах і кількості знаків у round(…, 2) лишаються самі формули. Дозволено: 0, 1, 2 (умови, половина,
  // квадрат), одиниці виміру (мм, см, м, см², відсотки, секунди в годині, градуси) і допуск порівняння.
  const formulas = model.slice(start)
    .replace(/\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g, (t) => (t[0] === '`' ? [...t.matchAll(/\$\{([^{}]*)\}/g)].map((m) => m[1]).join(';') : ' '))
    .replace(/\bround\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*), \d\)/g, 'round($1)');
  const ALLOWED = new Set(['0', '1', '2', '10', '100', '10000', '3600', '180', '1e-9']);
  const bare = [...formulas.matchAll(/(?<![\w.])\d[\d.]*(?:e-?\d+)?/g)].filter((m) => !ALLOWED.has(m[0])).map((m) => formulas.slice(Math.max(0, m.index - 30), m.index + 12).trim());
  ok(start > 0 && formulas.length > 5000 && bare.length === 0, 'physics-model.js: у розрахунку немає жодного числа, лише імена з estimates.js і thresholds.js', JSON.stringify(bare.slice(0, 5)));

  const lines = readApp('js/estimates.js').split('\n').map((text, i) => ({ at: i + 1, code: text.split('//')[0], note: text.split('//').slice(1).join('//') }));
  const numbers = lines.filter(({ code }) => /(?<![\w.])\d/.test(code) && !code.includes('MODEL_VERSION'));
  const unsigned = numbers.filter(({ note }) => !/\S; (довідник|оцінка|підгонка|умовність|рішення|запобіжник|вимір \d{4}-\d\d-\d\d)/.test(note));
  ok(numbers.length > 150 && unsigned.length === 0, 'estimates.js: кожне число має підпис - що воно таке й звідки взялося', JSON.stringify({ numbers: numbers.length, unsigned: unsigned.map((l) => l.at) }));

  const others = JS_FILES.filter((f) => f !== 'js/estimates.js').map(readApp).join('\n');
  const idle = Object.entries(NUMBERS).flatMap(([name, group]) => (typeof group === 'object' && group !== MODE ? Object.keys(group).map((key) => `${name}.${key}`) : [name])).filter((name) => !others.includes(name));
  ok(idle.length === 0, 'estimates.js: немає числа, яким ніхто не користується', JSON.stringify(idle));
  const same = (group, list) => JSON.stringify(Object.keys(group).sort()) === JSON.stringify([...list].sort());
  ok(same(MODE, OPERATION_MODES) && [WOOD.kwhKg, WOOD.loadKgL].every((g) => same(g, CONFIG_ENUMS['testBurn.woodSpecies'])) && same(ROOM_NEED, CONFIG_ENUMS['room.purpose'])
    && same(FLUE.turns, CONFIG_ENUMS['chimney.route']) && Object.values(FLUE.turns).every((t) => same(t, CONFIG_ENUMS['chimney.outlet'])), 'числа є для кожного режиму, породи дров, приміщення й виходу труби, і зайвих немає');
}

// ---- 3. Підігнані числа тримаються одне одного: змінилося одне - підігнати й решту ----
{
  const crossed = Object.entries(NUMBERS).flatMap(([name, group]) => (typeof group !== 'object' ? [] : Object.keys(group).filter((k) => /min/i.test(k)).map((k) => [k, k.replace('min', 'max').replace('Min', 'Max')])
    .filter(([lo, hi]) => hi in group && !(group[lo] < group[hi])).map(([lo]) => `${name}.${lo}`)));
  ok(crossed.length === 0, 'кожна нижня межа менша за свою верхню', JSON.stringify(crossed));
  ok(Math.abs(BED.primary + BED.wash + BED.leak - 1) < 1e-9, 'повітря ложа: ваги дають разом 1, тобто все відкрито = 1', JSON.stringify(BED));
  const { cfg, e: { metrics: m } } = uiCell('ws6', 'medium');
  ok(cfg.chimney.diameterCm === FLUE.refDiaCm && Math.abs(m.flueGasKgS / FLUE.refGasKgS - 1) < 0.02 && Math.abs(m.flueCoolingPerM / FLUE.coolPerM - 1) < 0.01,
    'еталон охолодження труби - справді WS-6 у medium (ні: підігнати FLUE.refGasKgS, FLUE.refDiaCm)', JSON.stringify({ d: cfg.chimney.diameterCm, gas: m.flueGasKgS, k: m.flueCoolingPerM }));
  ok(Math.abs(m.lambda / LOSS.lambdaRef - 1) < 0.03, 'поправка втрат на надлишок повітря дорівнює 1 саме у WS-6 medium (ні: підігнати LOSS.lambdaRef)', JSON.stringify({ lambda: m.lambda, ref: LOSS.lambdaRef }));
  ok(AIR.lambdaMin < AIR.lambda0 && AIR.lambda0 + AIR.lambdaPerMix / AIR.openRef < AIR.lambdaMax, 'межі λ не обрізають ні закритих, ні відкритих навстіж заслінок', JSON.stringify(AIR));
}

// ---- 4. Дрова: числа моделі проти довідників (REPORT §22). Виміряли свої - виправити тут межі разом із числами ----
{
  const heat = (species, water) => WOOD.kwhKg[species] * (1 - water * WOOD.kwhLossPerPct), off = (a, b) => Math.abs(a / b - 1);
  // Нижня теплота, кВт·год/кг, за вмістом води у % усієї маси. Баварський лісовий інститут: листяні й хвойні. VTT (Фінляндія): 20 % води.
  const HARD = { 0: 5, 15: 4.15, 20: 3.86, 30: 3.3 }, SOFT = { 0: 5.2, 15: 4.32, 20: 4.02, 30: 3.44 };
  const LWF = { birch: HARD, oak: HARD, alder: HARD, pine: SOFT, spruce: SOFT }, VTT = { birch: 4.15, pine: 4.15, spruce: 4.1, alder: 4.05 };
  const kg = Object.entries(LWF).flatMap(([sp, book]) => [...Object.entries(book).map(([water, v]) => [sp, +water, v]), ...(sp in VTT ? [[sp, 20, VTT[sp]]] : [])]);
  const wrongKg = kg.filter(([sp, water, v]) => off(heat(sp, water), v) > 0.05).map(([sp, water, v]) => `${sp} ${water} %: ${heat(sp, water).toFixed(2)} проти ${v}`);
  ok(kg.length === 24 && wrongKg.length === 0, 'теплота кожної породи за 0-30 % води - у межах 5 % від двох довідників', JSON.stringify(wrongKg));
  // Тепло складеного кубометра проти берези: VTT і австрійська спілка біомаси. Стільки ж має влазити в ту саму топку.
  const perM3 = [{ birch: 1700, pine: 1360, spruce: 1320, alder: 1230 }, { birch: 1938, oak: 2060, pine: 1665, spruce: 1344 }];
  const inBox = (sp) => WOOD.loadKgL[sp] * heat(sp, 20) / (WOOD.loadKgL.birch * heat('birch', 20));
  const wrongM3 = perM3.flatMap((book) => Object.keys(book).filter((sp) => off(inBox(sp), book[sp] / book.birch) > 0.12).map((sp) => `${sp}: ${inBox(sp).toFixed(2)} проти ${(book[sp] / book.birch).toFixed(2)}`));
  ok(wrongM3.length === 0, 'скільки тепла влазить у топку проти берези - як у довідниках (до 12 %)', JSON.stringify(wrongM3));
  const hours = Object.fromEntries(Object.keys(LWF).map((sp) => { const c = clone(uiCell('ws6', 'medium').cfg); c.testBurn.woodSpecies = sp; return [sp, PhysicsModel.evaluate(c).metrics.burnTimeHours]; }));
  ok(hours.oak >= hours.birch && hours.birch > hours.pine && hours.pine > hours.spruce && hours.pine > hours.alder, 'повна топка дуба горить не менше за березу, а сосна, ялина й вільха - менше', JSON.stringify(hours));
}
