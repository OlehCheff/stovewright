// Інструкція з безпеки: затверджений текст дослівно, де він з'являється, і жодних назв норм.
// Лише цей файл: node tests/safety.test.js (друкує кожну перевірку). Усі разом: npm test.
import { ok, clone, uiCell, readApp, JS_FILES, PAGE_FILES, UI } from './helper.mjs';
import { PhysicsModel } from '../js/physics-model.js';
import { STORAGE_KEY, MODEL_PRESETS, defaultConfig, normalizeConfig, applyModelPreset, encodeConfig, applyModePreset } from '../js/config.js';
import { designInternals } from '../js/autodesign.js';
import { buildBOM, bomToCsv, buildDrawingSVG } from '../js/bom.js';
import { bootState } from '../js/persist.js';
import { STR, PROD_TXT, TB_TXT, WARN_TXT, WARN_ARG, VALIDATION_TXT, OUTLET_TXT } from '../js/i18n.js';
import * as TH from '../js/thresholds.js';

// Фаза 3, кластер N «без назв норм». Рішення власника: у застосунку й документації лише загальне
// «чинні пожежні та будівельні норми», а 40 см патрубка (CONNECTOR_MAX_CM) - практична рекомендація
// (довга горизонталь гірше тягне й збирає сажу), а не вимога норми.
{
  const { TOUR } = await import('../js/i18n.js');

  // (1) Назви конкретних нормативних документів безпеки монтажу. Скануємо js/ (і js/ui/), css/, index.html, сторінки з текстами,
  // README.md, REPORT.md, AGENTS.md (нові модулі js/ підхоплюються самі, список файлів не веде ніхто).
  // docs/ НЕ скануємо навмисно: ROADMAP.md, qa-report-* і archive/ - історичні записи аудиту (ROADMAP.md
  // дослівно цитує тодішню знахідку з цими назвами), їх не переписують. tests/ теж поза сканом: тут сам
  // шаблон мусить містити ці назви. Виробничі посилання шару G (ISO 2768, ISO 13920, ISO 2553, EN 1993-1-2)
  // шаблон не зачіпає.
  const NORM_NAMES = /СНиП|СНіП|SNiP|NFPA|ДБН|DBN/i;
  const scanned = [...JS_FILES, 'css/styles.css', 'index.html', ...PAGE_FILES, 'README.md', 'REPORT.md', 'AGENTS.md'];
  const normHits = [];
  for (const f of scanned) readApp(f).split('\n').forEach((line, i) => { if (!/sha384-/.test(line) && NORM_NAMES.test(line)) normHits.push(`${f}:${i + 1}`); });
  ok(scanned.length > 20 && normHits.length === 0, 'немає назв конкретних нормативних документів монтажу (js, css, index.html, сторінки з текстами, README, REPORT, AGENTS; docs/ історичні - поза сканом)', JSON.stringify(normHits));
  ok(['СНиП 41-01-2003', 'снип', 'ДБН В.2.5-67', 'NFPA 211', 'nfpa', 'SNiP 2.04', 'DBN'].every((s) => NORM_NAMES.test(s)) && !NORM_NAMES.test('ISO 2768-mK, ISO 13920-BF, EN 1993-1-2, чинні пожежні та будівельні норми'),
    'шаблон назв норм ловить назви (будь-який регістр) і не чіпає ISO/EN шару G та загальне «чинні норми»');

  // (2) Слова «норма/норму» щодо патрубка (коментарі, документи, тексти). Загальне посилання на «чинні
  // (місцеві, національні, відповідні; пожежні та будівельні) норми» дозволене - його вилучаємо перед
  // перевіркою. \b з кирилицею не працює, тому форми слова явні: «нормалізація/нормальний» не збігаються.
  const NORM_WORD = '(?<![\\p{L}])норм(?:а|у|и|і|ою|ами|ам)?(?![\\p{L}])';
  const GENERIC_CODES = /(?:чинн|місцев|національн|відповідн)\p{L}*\s+(?:пожежн\p{L}*\s+та\s+будівельн\p{L}*\s+)?норм\p{L}*/giu;
  const CONNECTOR_NORM = new RegExp(`${NORM_WORD}[^.\\n]{0,40}патруб|патруб[^.\\n]{0,40}${NORM_WORD}`, 'iu');
  const connectorNormClaim = (s) => CONNECTOR_NORM.test(s.replace(GENERIC_CODES, ''));
  ok(['// Норму патрубка (~0.4 м) перевіряє PhysicsModel', '// Норма патрубка печі ~0.4 м; довша горизонталь', 'CONNECTOR_LONG (патрубок > 40 см — норма печі за', 'Патрубок 50 см перевищує норму ~40 см для печі.'].every(connectorNormClaim)
    && !['Відступи до горючого — за чинними пожежними та будівельними нормами. Патрубок', 'за чинними нормами; патрубок', 'патрубок: відступи за місцевими нормами', 'нормалізований конфіг, патрубок'].some(connectorNormClaim),
    'детектор «норма патрубка»: ловить старі формулювання, не чіпає «чинні/місцеві норми» і «нормалізація»');
  const claimHits = [];
  for (const f of scanned) readApp(f).split('\n').forEach((line, i) => { if (connectorNormClaim(line)) claimHits.push(`${f}:${i + 1}`); });
  ok(claimHits.length === 0, 'жодного «норма/норму» щодо патрубка в js, index.html, README, REPORT, AGENTS', JSON.stringify(claimHits));

  // (3) Жоден UI-текст (усі словники uk/en, тур теж) не називає поріг патрубка нормою, вимогою чи
  // стандартом. Перевіряємо тексти CONNECTOR_LONG і будь-який текст, де згадано число порогу з одиницею
  // (40 см / 40 cm - беремо з CONNECTOR_MAX_CM). Функції-тексти викликаємо з числом і з «усе-число» об'єктом.
  const argObj = new Proxy({}, { get: () => 123457 });
  const render = (fn) => { for (const a of [123457, argObj]) { try { return String(fn(a)); } catch { /* пробуємо інший аргумент */ } } return ''; };
  const allTexts = [];
  const collect = (path, v) => {
    if (typeof v === 'string') allTexts.push([path, v]);
    else if (typeof v === 'function') allTexts.push([path, render(v)]);
    else if (Array.isArray(v)) v.forEach((x, i) => collect(`${path}[${i}]`, x));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) collect(`${path}.${k}`, x);
  };
  for (const [n, d] of [['STR', STR], ['PROD_TXT', PROD_TXT], ['TB_TXT', TB_TXT], ['WARN_TXT', WARN_TXT], ['VALIDATION_TXT', VALIDATION_TXT], ['OUTLET_TXT', OUTLET_TXT], ['TOUR', TOUR]]) collect(n, d);
  const ABOUT_THRESHOLD = new RegExp(`(?<![\\d.,])${TH.CONNECTOR_MAX_CM} ?(?:см|cm)`, 'i');
  const NORMISH = /норм|norm|standard|стандарт|вимог|requirement|regulation|limit/i;
  const aboutConnector = allTexts.filter(([p, s]) => /\.CONNECTOR_LONG$/.test(p) || ABOUT_THRESHOLD.test(s));
  const normClaims = aboutConnector.filter(([, s]) => NORMISH.test(s.replace(GENERIC_CODES, ''))).map(([p]) => p);
  ok(allTexts.length > 300 && aboutConnector.length >= 4 && normClaims.length === 0, `жоден UI-текст не називає поріг патрубка (${TH.CONNECTOR_MAX_CM} см) нормою, вимогою чи стандартом (текстів: ${allTexts.length}, про патрубок: ${aboutConnector.length})`, JSON.stringify(normClaims));

  // (4) CONNECTOR_LONG: одне формулювання в моделі, WARN_TXT і VALIDATION_TXT (мертвий, але обов'язковий
  // запис); число береться з константи, довжина - з метрики; про відступи лише загальне «чинні норми».
  const lc = designInternals(normalizeConfig(clone(defaultConfig)));
  lc.chimney.outlet = 'rear'; lc.chimney.connectorLengthCm = 150;
  const lcEval = PhysicsModel.evaluate(lc);
  const lcWarn = lcEval.warnings.find((w) => w.code === 'CONNECTOR_LONG');
  const cm = lcEval.metrics.connectorCm;
  const T = { phys: lcWarn ? lcWarn.message : '', warnUk: WARN_TXT.uk.CONNECTOR_LONG(cm), warnEn: WARN_TXT.en.CONNECTOR_LONG(cm), valUk: VALIDATION_TXT.uk.CONNECTOR_LONG({ length: cm }), valEn: VALIDATION_TXT.en.CONNECTOR_LONG({ length: cm }) };
  ok(Boolean(lcWarn) && cm === 150, 'CONNECTOR_LONG емітується для заднього виходу 150 см, метрика connectorCm = 150', String(cm));
  ok(T.phys === T.warnUk && T.valUk === T.warnUk && T.valEn === T.warnEn, 'CONNECTOR_LONG: повідомлення моделі = WARN_TXT.uk = VALIDATION_TXT.uk, а en-тексти збігаються (без дрейфу копій)', JSON.stringify(T));
  ok(Object.values(T).every((s) => s.includes(`~${TH.CONNECTOR_MAX_CM} `) && s.includes(String(cm))), 'CONNECTOR_LONG: поріг ~40 береться з CONNECTOR_MAX_CM, довжина патрубка - з метрики');
  ok(/практичн\p{L}* рекомендац/iu.test(T.warnUk) && /practical recommendation/i.test(T.warnEn) && !/[А-Яа-яІіЇїЄєҐґ]/.test(T.warnEn + T.valEn), 'CONNECTOR_LONG: «практична рекомендація» в uk і en, en без кирилиці');
  ok(/відступи до горючого — за чинними пожежними та будівельними нормами/i.test(T.warnUk) && /clearances to combustibles — follow the current fire and building codes/i.test(T.warnEn), 'CONNECTOR_LONG: про відступи до горючого лише загальне «чинні пожежні та будівельні норми»');

  // (5) Документи: опис CONNECTOR_LONG у REPORT і правило в AGENTS.
  const reportSrc = readApp('REPORT.md');
  const ri = reportSrc.indexOf('`CONNECTOR_LONG` (');
  ok(ri > 0 && /практичну рекомендацію/.test(reportSrc.slice(ri, ri + 500)) && !/норма печі/.test(reportSrc), 'REPORT: CONNECTOR_LONG описано як практичну рекомендацію, а не норму');
  ok(/не посилатися на назви конкретних нормативних документів безпеки монтажу/i.test(readApp('AGENTS.md')), 'AGENTS.md: загальне правило «без назв конкретних нормативних документів»');

  // (6) WET_WOOD (рішення власника 2026-12-01): вплив вологості на креозот у модель не додаємо - T виходу газів із нею не
  // падає, тож креозотне попередження від вологи не сильнішає. Попередження про вологі дрова прямо каже, що модель не переносить
  // вологість на ризик креозоту. Одне формулювання в моделі й WARN_TXT.uk, uk і en, без цифр і назв норм.
  const wetCfg = (pct) => { const c = designInternals(normalizeConfig(clone(defaultConfig))); c.testBurn.woodMoisturePct = pct; return c; };
  const hasWet = (pct) => PhysicsModel.evaluate(wetCfg(pct)).warnings.some((w) => w.code === 'WET_WOOD');
  const wetEval = PhysicsModel.evaluate(wetCfg(30));
  const wetWarn = wetEval.warnings.find((w) => w.code === 'WET_WOOD');
  // Поріг закріплено з обох боків: на 22 % ще немає, на 23 % уже є (від цього числа залежать вікна без пояснення в REPORT §10).
  ok(Boolean(wetWarn) && [8, 15, 22].every((p) => !hasWet(p)) && [23, 30, 35].every((p) => hasWet(p)), 'WET_WOOD: поріг рівно «понад 22 %» (8, 15 і 22 % - ні; 23, 30 і 35 % - так)');
  const wetUk = WARN_TXT.uk.WET_WOOD(wetEval.metrics[WARN_ARG.WET_WOOD]), wetEn = WARN_TXT.en.WET_WOOD(wetEval.metrics[WARN_ARG.WET_WOOD]);
  ok(Boolean(wetWarn) && wetWarn.message === wetUk, 'WET_WOOD: повідомлення моделі = WARN_TXT.uk (без дрейфу копій)', JSON.stringify([wetWarn && wetWarn.message, wetUk]));
  ok(/ККД\. Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають\.$/.test(wetUk) && /efficiency\. The model does not factor moisture into creosote risk: in reality, wet wood produces more creosote\.$/.test(wetEn) && !/[А-Яа-яІіЇїЄєҐґ]/.test(wetEn), 'WET_WOOD (uk, en): друге речення «модель не переносить вологість на ризик креозоту; у реальності вологі дрова креозоту додають»; en без кирилиці');
  ok(wetUk.includes('Вологість 30% знижує температуру допалювання та ККД') && wetEn.includes('Moisture 30% lowers afterburn temperature and efficiency') && !/норм|NFPA|СНиП|ДБН/i.test(wetUk), 'WET_WOOD: перше речення (вплив на ККД і T допалювання) і число вологості на місці, без назв норм');
  // Межі чесності (REPORT §10): T виходу від вологості майже не міняється, тож креозотне попередження слабшає хіба там, де газ стоїть
  // на самій межі порогу (10 моделей × 5 режимів). Це артефакт моделі. Які це клітинки й від якої вологості, каже модель, а абзац
  // REPORT §10 звіряється з нею: зсунеться - тест нагадає.
  {
    const rankC = { none: 0, warn: 1, danger: 2 };
    const levelC = (e) => { const w = e.warnings.find((x) => x.code === 'CREOSOTE_RISK'); return w ? w.level : 'none'; };
    const evalAt = (base, pct) => { const c = clone(base); c.testBurn.woodMoisturePct = pct; return PhysicsModel.evaluate(c); };
    // Перший відсоток вологості (9...35), при якому креозотне попередження печі base слабше, ніж при 8 % (null - ніколи).
    const firstWeakerOf = (base) => {
      const l8 = rankC[levelC(evalAt(base, 8))];
      for (let pct = 9; pct <= 35; pct++) if (rankC[levelC(evalAt(base, pct))] < l8) return pct;
      return null;
    };
    const weaker = [], warmer = [];
    for (const n of Object.keys(MODEL_PRESETS)) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
      const base = uiCell(n, m).cfg; // піч, яку бачить користувач після «Застосувати» (кеш клітинок із блоків вище)
      const dry = evalAt(base, 8), wet = evalAt(base, 35);
      warmer.push(wet.metrics.exitFlueTempC - dry.metrics.exitFlueTempC);
      if (rankC[levelC(wet)] < rankC[levelC(dry)]) weaker.push(`${n}/${m}`);
    }
    ok(Math.max(...warmer) <= 4, 'сирі дрова не гріють трубу в розрахунку: за 35 % води газ на виході щонайбільше на 4 °C гарячіший, ніж за 8 %', JSON.stringify([Math.min(...warmer), Math.max(...warmer)]));
    ok(weaker.length <= 2, 'креозотне попередження при 35 % вологості слабше, ніж при 8 %, щонайбільше у двох клітинках із 50 (газ на самій межі порогу)', JSON.stringify(weaker.sort()));
    const fw = Object.fromEntries(weaker.map((cell) => [cell, firstWeakerOf(uiCell(...cell.split('/')).cfg)]));
    // Ці числа - для печі, спроєктованої при вологості за замовчуванням. Перевіряємо, що вологість на момент проєктування їх не зсуває.
    const moved = [];
    for (const [n, m] of weaker.map((cell) => cell.split('/'))) {
      const seen = [];
      for (let pct = 8; pct <= 35; pct++) {
        const c0 = normalizeConfig(clone(defaultConfig)); c0.testBurn.woodMoisturePct = pct;
        seen.push(firstWeakerOf(designInternals(applyModePreset(applyModelPreset(c0, n), m))));
      }
      if (seen.some((pct) => pct !== fw[`${n}/${m}`])) moved.push(`${n}/${m}: ${[...new Set(seen)]}`);
    }
    ok(moved.length === 0, 'REPORT §10: при якій вологості (8-35 %) піч не проєктуй, попередження слабшає від тієї самої', JSON.stringify({ fw, moved }));
    // Сам абзац REPORT §10 цитує ці числа: звіряємо його з моделлю (перенесення рядків не заважає). 23 % - перший відсоток,
    // при якому є WET_WOOD (поріг закріплено вище: 22 % - ні, 23 % - так).
    const rep = readApp('REPORT.md').replace(/\s+/g, ' ');
    const since = weaker.map((cell) => `у ${cell} від ${fw[cell]} %`).join(', '), exitAt = (pct) => evalAt(uiCell('ws6', 'medium').cfg, pct).metrics.exitFlueTempC;
    ok(rep.includes(`креозотне попередження слабшає ${since}, а \`WET_WOOD\` з'являється від 23 %`) && rep.includes(`НЕ падає (${exitAt(8)} → ${exitAt(35)} °C)`)
      && rep.includes('при проєктуванні в діапазоні 8–35 % вони ті самі'),
    'REPORT §10: числа вікон вологості (від якої слабшає, де починається WET_WOOD, без зсуву при іншій вологості проєктування) збігаються з моделлю', JSON.stringify(fw));
    // Решта чисел абзацу: кількість клітинок із ослабленим креозотом, поріг «понад N %» і вологість проєктування за замовчуванням
    // беруться з моделі, а не пишуться вдруге (зсув порога чи типового значення застарить REPORT мовчки). Поріг працює й для дробової вологості.
    const wetFrom = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].find((p) => hasWet(p));
    ok(wetFrom === 23 && hasWet(22.5) && !hasWet(22) && rep.includes(`попередження \`WET_WOOD\` (вологість понад ${wetFrom - 1} %)`) && rep.includes(`а \`WET_WOOD\` з'являється від ${wetFrom} %`), 'REPORT §10: поріг WET_WOOD («понад 22 %») збігається з моделлю, у тому числі для дробової вологості (22,5 %)');
    ok(rep.includes(`в ${weaker.length} з 50 клітинок серії (${[...weaker].sort().join(', ')})`) && rep.includes(`при вологості за замовчуванням (${defaultConfig.testBurn.woodMoisturePct} %)`), 'REPORT §10: скільки й яких клітинок серії це стосується і вологість за замовчуванням збігаються з моделлю', `${weaker.length}/${defaultConfig.testBurn.woodMoisturePct}`);
  }
}

// Фаза 3, кластер S «Загальна інструкція з безпеки». Єдине джерело тексту: SAFETY_TXT у js/i18n.js, а js/safety.js
// лише віддає його (структура, простий текст, безпечний HTML) для екрана, друку, SVG, DXF і повідомлення про чуже
// посилання. Еталон APPROVED_UK нижче - ЗАТВЕРДЖЕНИЙ ВЛАСНИКОМ український текст: він навмисно лежить у тесті окремою
// копією, щоб будь-яка правка тексту без рішення власника валила тест. Годинника в перевірках немає.
{
  const { SAFETY_TXT, SAFETY_DXF_NOTE, SAFETY_DXF_UNTESTED } = await import('../js/i18n.js');
  const SF = await import('../js/safety.js');
  const { esc, isSafeHtml } = await import('../js/html.js');
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;

  const APPROVED_UK = {
    heading: `Загальна інструкція з безпеки`,
    shortLine: `Розрахунок — спрощена модель з оціночними константами: це не проєкт, не експертиза і не сертифікація. Реальні значення відрізняються (вологість дров, тяга, погода, якість виготовлення). Перед будівництвом і монтажем прочитайте «Загальну інструкцію з безпеки».`,
    // Додано 2027-01-01 за рішенням власника: рядок під коротким, поки жодна піч не випробувана.
    untested: `У металі ще не перевірено жодної печі з цього сайту.`,
    sharedExtra: `Це конфігурація з чужого посилання, вона не перевірена. Перевірте всі розміри й параметри самі.`,
    // Додано 2026-12-01 за рішенням власника (застереження після імпорту файлу JSON; те саме, що для чужого посилання).
    importedExtra: `Це конфігурація з імпортованого файлу, вона не перевірена. Перевірте всі розміри й параметри самі.`,
    statusTitle: `Статус розрахунку`,
    status: `Це спрощена модель з оціночними константами, а не проєкт, експертиза чи сертифікація. Відповідальність за конструкцію, монтаж і експлуатацію лежить на тому, хто будує й користується піччю.`,
    sections: [
      { title: `Місце`, body: `З'ясуйте, чи дозволено тверде паливо у вашій будівлі й приміщенні (багатоквартирний, дерев'яний чи каркасний дім, гараж, майстерня) і чи потрібні узгодження. Піч має бути доступна для огляду й чищення.` },
      { title: `Відступи до горючого`, body: `Універсальної цифри немає: вона залежить від температури печі й труби, екранів, повітряних зазорів і матеріалу стіни. У міжнародній практиці її добирають так, щоб сусідня горюча поверхня не нагрівалась вище приблизно 85 °C (при 20 °C у кімнаті). Заводським приладам це підтверджує випробування виробника, а саморобна піч його не має. Тому беріть запас, ставте негорючі екрани з повітряним зазором і міряйте нагрів під час пробних розпалів. Вимоги — за чинними в Україні пожежними та будівельними нормами.` },
      { title: `Підлога`, body: `Негорюча основа під піччю та перед топковими дверцятами, яка ловить жар. Врахуйте масу печі й футеровки та несучу здатність перекриття.` },
      { title: `Димохід`, body: `Окремий для кожної печі; не вентиляційний канал і не спільний із газовим приладом. Короткий горизонтальний патрубок, мінімум колін, герметичні з'єднання, доступ для чищення, оголовок від опадів. Крізь стелю, стіни й дах — лише через ізольовану проходку з негорючим заповненням; гарячу одностінну трубу не ховати в конструкціях.` },
      { title: `Повітря і CO`, body: `Піч спалює повітря приміщення, тож потрібен приплив свіжого. Не вмикайте потужну витяжку, поки горить піч: вона може вивернути тягу й вигнати дим і CO в кімнату. Поставте сигналізатори CO і диму (у приміщенні з піччю та в спальнях) і перевіряйте їх. Не перекривайте тягу, поки в топці є жар.` },
      { title: `Перші розпали`, body: `Починайте з малих закладок, збільшуйте поступово: сохне футеровка, проявляються дефекти. Не лишайте піч без нагляду, шукайте дим на швах, міряйте температуру стін, підлоги й екранів поруч. Нагрівся горючий матеріал чи дим у кімнаті — гасіть і шукайте причину.` },
      { title: `Паливо`, body: `Добре просушені дрова: вологі дають сажу, креозот і менше тепла. Не спалюйте сміття, пластик, фарбовану чи оброблену деревину; не розпалюйте горючими рідинами.` },
      { title: `Щоденне користування`, body: `Горюче (одяг, меблі, дрова) тримайте подалі. Корпус і скло дуже гарячі: огороджуйте від дітей і тварин. Золу — у металеву ємність із кришкою, подалі від горючого: жар у ній тримається довго.` },
      { title: `Обслуговування`, body: `Регулярно чистьте димохід і піч, частіше на вологому паливі й тліючих режимах (там більше креозоту). Падіння тяги чи дим при відкритті дверцят — привід зупинитися. Тримайте поруч вогнегасник.` },
      { title: `Пожежа в димоході (гул, іскри з труби)`, body: `Перекрийте повітря в топку, не заливайте водою, виведіть людей, телефонуйте 101 або 112. Перед повторним використанням — перевірка фахівцем.` },
      { title: `Фахівець`, body: `Залучайте його до проєкту, відповідальних зварних вузлів, монтажу димоходу й приймання, особливо в дерев'яному будинку чи при проходці через дах.` },
    ],
  };
  // Редакцію «NOT A DESIGN, EXPERT REVIEW OR CERTIFICATION» затверджено власником 2026-12-01 (було «NOT A CERTIFIED DESIGN»):
  // вона дзеркалить український короткий рядок «не проєкт, не експертиза і не сертифікація».
  const APPROVED_DXF_NOTE = 'ESTIMATE ONLY - NOT A DESIGN, EXPERT REVIEW OR CERTIFICATION. READ THE GENERAL SAFETY INSTRUCTION BEFORE BUILDING.';
  const APPROVED_DXF_UNTESTED = 'NO STOVE FROM THIS SITE HAS BEEN TESTED IN METAL YET.'; // 2027-01-01
  const NUMBERS_ALLOWED = ['101', '112', '20', '85'];

  // Усі рядки тексту мовою (заголовок, статус, назви й тіла розділів) - для перевірок чисел, назв норм тощо.
  const textsOf = (d) => [d.heading, d.shortLine, d.untested, d.sharedExtra, d.importedExtra, d.statusTitle, d.status, ...d.sections.flatMap((s) => [s.title, s.body])];
  const numbersOf = (strs) => strs.flatMap((s) => s.match(/\d+/g) || []).sort();

  // (1) Український текст у коді дослівно дорівнює затвердженому: структура, 11 розділів, заголовки й тіла.
  {
    const uk = SAFETY_TXT.uk;
    const diff = [];
    for (const k of ['heading', 'shortLine', 'untested', 'sharedExtra', 'importedExtra', 'statusTitle', 'status']) if (uk[k] !== APPROVED_UK[k]) diff.push(k);
    if (uk.sections.length !== 11) diff.push(`sections.length=${uk.sections.length}`);
    APPROVED_UK.sections.forEach((s, i) => { for (const k of ['title', 'body']) if (!uk.sections[i] || uk.sections[i][k] !== s[k]) diff.push(`sections[${i}].${k}`); });
    ok(diff.length === 0, 'SAFETY_TXT.uk дослівно дорівнює тексту, затвердженому власником (heading, shortLine, untested, sharedExtra, importedExtra, statusTitle, status, 11 розділів)', JSON.stringify(diff));
    ok(JSON.stringify(Object.keys(uk).sort()) === JSON.stringify(Object.keys(APPROVED_UK).sort()) && uk.sections.every((s) => JSON.stringify(Object.keys(s).sort()) === '["body","title"]'), 'SAFETY_TXT.uk: структура без зайвих полів (лише heading, shortLine, untested, sharedExtra, importedExtra, statusTitle, status, sections[{title, body}])');
    ok(SAFETY_DXF_NOTE === APPROVED_DXF_NOTE && SAFETY_DXF_UNTESTED === APPROVED_DXF_UNTESTED && SF.safetyDxfNotes().join('|') === `${APPROVED_DXF_NOTE}|${APPROVED_DXF_UNTESTED}`, 'нотатка DXF дослівно дорівнює двом затвердженим рядкам');
    ok(STR.uk.secSafety === 'Монтаж і безпека' && STR.en.secSafety === 'Installation and safety', 'назва блоку «Монтаж і безпека» є в обох словниках');
  }

  // (2) Паритет uk/en і сутність англійського тексту: ті самі ключі, 11 непорожніх розділів, без кирилиці.
  {
    const { uk, en } = SAFETY_TXT;
    ok(JSON.stringify(Object.keys(uk).sort()) === JSON.stringify(Object.keys(en).sort()) && en.sections.length === uk.sections.length && en.sections.length === 11
      && en.sections.every((s) => JSON.stringify(Object.keys(s).sort()) === '["body","title"]'), 'SAFETY_TXT: паритет ключів uk/en, по 11 розділів із title і body');
    ok(textsOf(uk).every((s) => typeof s === 'string' && s.trim().length > 3) && textsOf(en).every((s) => typeof s === 'string' && s.trim().length > 3), 'SAFETY_TXT: жодного порожнього рядка в uk і en');
    ok(!textsOf(en).some((s) => cyr.test(s)) && !cyr.test(SAFETY_DXF_NOTE) && textsOf(uk).every((s, i) => s !== textsOf(en)[i]), 'англійський текст безпеки без кирилиці й справді перекладений');
    // Вірність англійського тексту: ключові твердження й числа на своїх місцях (а не просто «якийсь текст»).
    ok(/not a design/i.test(en.shortLine) && /not a certification/i.test(en.shortLine) && /General safety instruction/.test(en.shortLine) && /^No stove .*tested in metal yet\.$/.test(en.untested) && /certification/i.test(en.status) && /someone else's link/.test(en.sharedExtra) && /imported file/.test(en.importedExtra) && /not been verified/.test(en.importedExtra) && /Check all dimensions/.test(en.importedExtra), 'EN: короткий рядок, статус і додатки (чуже посилання, імпортований файл) передають зміст (не проєкт, не експертиза, не сертифікація; не перевірено)');
    ok(/85 °C/.test(en.sections[1].body) && /20 °C/.test(en.sections[1].body) && /101/.test(en.sections[9].body) && /112/.test(en.sections[9].body) && /85 °C/.test(uk.sections[1].body) && /20 °C/.test(uk.sections[1].body) && /101/.test(uk.sections[9].body) && /112/.test(uk.sections[9].body), 'числа 85 °C, 20 °C (відступи) і 101, 112 (пожежа в димоході) є в обох мовах на своїх місцях');
    ok(/\bCO\b/.test(en.sections[4].title) && /\bCO\b/.test(uk.sections[4].title) && /fire and building codes/.test(en.sections[1].body) && /пожежними та будівельними нормами/.test(uk.sections[1].body), 'EN/UK: розділ «Повітря і CO» і загальне «чинні пожежні та будівельні норми» у відступах');
  }

  // (3) Числа: у всіх текстах (uk і en) лише 85, 20, 101, 112; нумерація 1..11 з'являється тільки при показі.
  {
    for (const lang of ['uk', 'en']) {
      ok(JSON.stringify(numbersOf(textsOf(SAFETY_TXT[lang]))) === JSON.stringify(NUMBERS_ALLOWED), `SAFETY_TXT.${lang}: єдині числа в тексті - 85, 20, 101, 112 (жодних доданих чи змінених)`, JSON.stringify(numbersOf(textsOf(SAFETY_TXT[lang]))));
      // Простий текст із нумерацією: після зняття «N. » перед назвою розділу лишаються лише дозволені числа.
      const plain = SF.safetyPlainText(lang);
      const lines = plain.split('\n');
      const numbered = lines.map((l) => l.match(/^(\d+)\. /)).filter(Boolean).map((m) => +m[1]);
      ok(JSON.stringify(numbered) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), `${lang}: простий текст нумерує розділи 1..11 по порядку`, JSON.stringify(numbered));
      const stripped = lines.map((l) => l.replace(/^\d+\. /, ''));
      ok(JSON.stringify(numbersOf(stripped)) === JSON.stringify(NUMBERS_ALLOWED), `${lang}: у простому тексті, крім нумерації, лише 85, 20, 101, 112`);
    }
  }

  // (4) Назв нормативних документів немає в тексті безпеки (суворіше за глобальний скан: ще й стандарти ISO/EN, ДСТУ, ГОСТ).
  {
    // \b з кирилицею не працює (напр. «ДСТУ» зловило б «Відступи»), тож кириличні назви обкладено lookaround-ами.
    const NORM_NAMES_S = /(?<![\p{L}])(?:СНиП|СНіП|ДБН|ДСТУ|ГОСТ)(?![\p{L}])|\b(?:SNiP|NFPA|DBN)\b|\bISO\b|\bEN\s?\d/iu;
    const all = ['uk', 'en'].flatMap((l) => textsOf(SAFETY_TXT[l])).concat([SAFETY_DXF_NOTE, SAFETY_DXF_UNTESTED, ...['uk', 'en'].map((l) => String(SF.safetyHtml(l))), ...['uk', 'en'].map((l) => SF.safetyPlainText(l))]);
    const named = all.filter((s) => NORM_NAMES_S.test(s));
    ok(named.length === 0 && ['NFPA 211', 'ДБН В.2.5-67', 'снип 41-01', 'ДСТУ 4000', 'ГОСТ 1', 'EN 13240', 'ISO 2768'].every((s) => NORM_NAMES_S.test(s)) && !NORM_NAMES_S.test('Відступи до горючого: чинними в Україні пожежними та будівельними нормами'), 'у тексті безпеки (uk, en, HTML, простий текст, DXF) немає назв нормативних документів, лише загальне «чинні пожежні та будівельні норми»', JSON.stringify(named.map((s) => s.slice(0, 60))));
  }

  // (5) Структура і простий текст з js/safety.js.
  {
    const d = SF.safetyData('uk');
    ok(d.heading === APPROVED_UK.heading && d.shortLine === APPROVED_UK.shortLine && d.untested === APPROVED_UK.untested && d.sharedExtra === APPROVED_UK.sharedExtra && d.importedExtra === APPROVED_UK.importedExtra && d.statusTitle === APPROVED_UK.statusTitle && d.status === APPROVED_UK.status
      && d.sections.length === 11 && d.sections.every((s, i) => s.n === i + 1 && s.title === APPROVED_UK.sections[i].title && s.body === APPROVED_UK.sections[i].body), 'safetyData(uk): структура з нумерацією 1..11 і затвердженим текстом');
    ok(SF.safetyData('xx').shortLine === APPROVED_UK.shortLine && SF.safetyData().heading === APPROVED_UK.heading && SF.safetyShortLine('en') === SAFETY_TXT.en.shortLine && SF.safetyUntested('xx') === APPROVED_UK.untested && SF.safetyUntested('en') === SAFETY_TXT.en.untested, 'safetyData/safetyShortLine/safetyUntested: невідома мова -> українська, en віддає англійський текст');
    const plain = SF.safetyPlainText('uk');
    ok(plain.startsWith(`${APPROVED_UK.heading}\n\n${APPROVED_UK.statusTitle}\n${APPROVED_UK.status}\n\n1. ${APPROVED_UK.sections[0].title}\n${APPROVED_UK.sections[0].body}`) && plain.includes(`11. ${APPROVED_UK.sections[10].title}\n${APPROVED_UK.sections[10].body}`) && !/<|&[a-z#]/.test(plain), 'safetyPlainText: заголовок, статус, розділи «N. Назва» з тілами дослівно, без розмітки');
  }

  // (6) Безпечний HTML: екранування, повна інструкція на екрані й у друку, XSS.
  {
    for (const lang of ['uk', 'en']) {
      const d = SAFETY_TXT[lang];
      const ui = SF.safetyHtml(lang), pr = SF.safetyPrintHtml(lang);
      const uiS = String(ui), prS = String(pr);
      const hasAll = (s) => textsOf(d).filter((x) => ![d.shortLine, d.untested, d.sharedExtra, d.importedExtra].includes(x)).every((x) => s.includes(esc(x)));
      ok(isSafeHtml(ui) && isSafeHtml(pr) && hasAll(uiS) && hasAll(prS), `${lang}: безпечний HTML екрана й друку містить заголовок, статус і всі 11 розділів (екрановані)`);
      ok((uiS.match(/<li>/g) || []).length === 11 && (prS.match(/<li>/g) || []).length === 11 && /<ol class="safety-list">/.test(uiS) && uiS.startsWith('<h2 class="safety-h">') && prS.includes('<h2 class="safety-h">'), `${lang}: 11 пунктів нумерованого списку; заголовок h2 (над ним лише h1) і на екрані, і у звіті`);
      ok(prS.startsWith('<section class="safety-print" style="page-break-before:always;break-before:page">') && prS.endsWith('</section>') && !uiS.includes('page-break'), `${lang}: друк - окрема сторінка (розрив сторінки в самому елементі), екранний блок без розриву`);
      ok(!/[<>]/.test(uiS.replace(/<\/?(h[23]|p|b|br|ol|li|section)\b[^>]*>/g, '')) && !/[<>]/.test(prS.replace(/<\/?(h[23]|p|b|br|ol|li|section)\b[^>]*>/g, '')), `${lang}: у HTML лише дозволені теги, дані без сирих < >`);
      ok(String(SF.safetyShortPrintHtml(lang)).endsWith(`>${esc(d.shortLine)}<br><b>${esc(d.untested)}</b></p>`) && /^<p class="safety-short" style="[^"<>]*">/.test(String(SF.safetyShortPrintHtml(lang))), `${lang}: короткий рядок і «ще не перевірено» для друку - один абзац зі стилями й екранованим текстом`);
    }
    ok(String(SF.safetyHtml('uk')).includes('З&#39;ясуйте') && !String(SF.safetyHtml('uk')).includes("З'ясуйте"), 'апостроф у тексті екранується (&#39;), а не лишається сирим');
    // XSS: ворожі дані в будь-якому полі структури не стають розміткою.
    const evil = `"><img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'\`&`;
    const hostile = { heading: evil, statusTitle: evil, status: evil, sections: [{ n: 1, title: evil, body: evil }, { n: 2, title: '</li></ol><b>', body: `<a href="javascript:1">` }] };
    const hs = String(SF.renderSafetyHtml(hostile)) + String(SF.renderSafetyHtml(hostile, { print: true }));
    ok(!/<(?:img|script|a)\b/i.test(hs) && !/\bonerror\s*=\s*"/.test(hs) && !/javascript:1"/.test(hs) && hs.includes('&lt;img') && hs.includes('&lt;script') && hs.includes('&quot;&gt;') && (hs.match(/<li>/g) || []).length === 4, 'XSS: ворожі heading/статус/назви/тіла розділів екрануються у всіх полях (екран і друк), зайвих тегів і атрибутів немає');
    ok(String(SF.renderSafetyHtml({ heading: 'h', statusTitle: 's', status: 't' })).includes('<ol class="safety-list"></ol>'), 'renderSafetyHtml без розділів не падає');
  }

  // (7) Перенесення рядків для SVG.
  {
    ok(JSON.stringify(SF.wrapText('aa bb cc dd', 5)) === '["aa bb","cc dd"]' && JSON.stringify(SF.wrapText('x'.repeat(30) + ' ab', 10)) === JSON.stringify(['x'.repeat(30), 'ab']) && SF.wrapText('', 20).length === 0 && SF.wrapText(undefined, 20).length === 0 && JSON.stringify(SF.wrapText('  a   b  ', 20)) === '["a b"]', 'wrapText: за словами, довге слово лишається цілим, порожній вхід -> без рядків, зайві пробіли стискаються');
    for (const lang of ['uk', 'en']) {
      const short = SAFETY_TXT[lang].shortLine;
      for (const w of [40, 60, 90, 120, 140, 200]) {
        const lines = SF.wrapText(short, w);
        ok(lines.every((l) => l.length > 0 && l.length <= w) && lines.join(' ') === short, `wrapText(${lang}, ${w}): кожен рядок ≤ ${w}, склеєні рядки дорівнюють тексту без втрат`, JSON.stringify(lines.map((l) => l.length)));
      }
      const lines = SF.safetyShortLines(lang);
      ok(SF.SAFETY_SVG_MAX_CHARS === 140 && lines.length === 3 && lines[2] === SAFETY_TXT[lang].untested && lines.every((l) => l.includes(' ') && l.length <= SF.SAFETY_SVG_MAX_CHARS), `safetyShortLines(${lang}): 2 вирівняні рядки без «сироти» з одного слова і під ними «ще не перевірено»`, JSON.stringify(lines.map((l) => l.length)));
    }
  }

  // (8) SVG-креслення: футер із коротким рядком і «ще не перевірено» мовою lang під штампом, viewBox розширено, без накладання.
  {
    const mk = (f) => { const c = normalizeConfig(clone(defaultConfig)); f(c); return designInternals(c); };
    const cases = {
      default: mk(() => {}),
      tiny: mk((c) => { Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; }),
      rear150: mk((c) => { c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 150; }),
      big: mk((c) => { Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 40 }); }),
      ...Object.fromEntries(Object.keys(MODEL_PRESETS).map((n) => [n, designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), n))])),
    };
    const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const lineCounts = { uk: new Set(), en: new Set() };
    const bad = [];
    for (const [name, cfg] of Object.entries(cases)) for (const lang of ['uk', 'en']) {
      const svg = buildDrawingSVG(cfg, lang);
      const foot = svg.match(/<g id="safety-footer">([\s\S]*?)<\/g>/);
      if (!foot) { bad.push(`${name}/${lang}:no-footer`); continue; }
      const texts = [...foot[1].matchAll(/<text x="(\d+)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
      const joined = texts.map((m) => unesc(m[3])).join(' ');
      if (joined !== `${SAFETY_TXT[lang].shortLine} ${SAFETY_TXT[lang].untested}`) bad.push(`${name}/${lang}:text`);
      if (/&(?!amp;|lt;|gt;)|[<>]/.test(texts.map((m) => m[3]).join(''))) bad.push(`${name}/${lang}:xml`);
      lineCounts[lang].add(texts.length);
      const [vw, vh] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
      const sepY = +foot[1].match(/<line [^>]*y1="([\d.]+)"/)[1];
      const lastY = Math.max(...texts.map((m) => +m[2]));
      if (!(lastY + 4 < vh && vh - lastY < 30)) bad.push(`${name}/${lang}:viewBox(${vh} vs ${lastY})`);
      // Усе поза футером - вище за його роздільник: лише тексти, лінії й прямокутники з явним y (фон без y не рахується).
      const outside = svg.replace(/<g id="safety-footer">[\s\S]*?<\/g>/, '').replace(/<defs>[\s\S]*?<\/defs>/, '');
      const ys = [...outside.matchAll(/<text [^>]*\by="(-?[\d.]+)"/g)].map((m) => +m[1])
        .concat([...outside.matchAll(/<line [^>]*\by1="(-?[\d.]+)"[^>]*\by2="(-?[\d.]+)"/g)].flatMap((m) => [+m[1], +m[2]]))
        .concat([...outside.matchAll(/<rect [^>]*\by="(-?[\d.]+)"[^>]*\bheight="([\d.]+)"/g)].map((m) => +m[1] + +m[2]));
      if (!(ys.length > 50 && Math.max(...ys) + 5 <= sepY && sepY < Math.min(...texts.map((m) => +m[2])))) bad.push(`${name}/${lang}:overlap(${Math.max(...ys)} vs ${sepY})`);
      // Ширина: запас навіть у широкому запасному шрифті (≈0.65 em на символ жирним 9.5 px) відносно найвужчого полотна.
      if (!texts.every((m) => unesc(m[3]).length * 9.5 * 0.65 <= vw - 140)) bad.push(`${name}/${lang}:width`);
      if (lang === 'en' && cyr.test(foot[1])) bad.push(`${name}/${lang}:cyrillic`);
      if (!svg.startsWith('<svg') || !svg.trim().endsWith('</svg>') || (svg.match(/<g/g) || []).length !== (svg.match(/<\/g>/g) || []).length) bad.push(`${name}/${lang}:xml-balance`);
    }
    ok(bad.length === 0, `SVG: футер із коротким рядком безпеки (uk/en, дослівно після склеювання рядків), вміщується, під штампом, viewBox розширено - ${Object.keys(cases).length} конфігів x 2 мови`, JSON.stringify(bad.slice(0, 5)));
    ok(lineCounts.uk.size === 1 && lineCounts.en.size === 1, 'SVG: число рядків футера не залежить від конфігу (полотно росте лише від самого креслення)', JSON.stringify([...lineCounts.uk, ...lineCounts.en]));
    ok(buildDrawingSVG(cases.default).includes('<g id="safety-footer">') && String(buildDrawingSVG(cases.default)).includes('Розрахунок — спрощена модель'), 'SVG: мова за замовчуванням - українська');
    // Футер: короткий рядок із нормальним екрануванням, навіть якщо в тексті з'явиться & або <: перевірка на заміненому тексті.
    ok(/safetyShortLines\(lang\)/.test(readApp('js/bom.js')) && /\$\{esc\(ln\)\}/.test(readApp('js/bom.js')), 'bom.js: рядки футера SVG беруться з safetyShortLines(lang) і екрануються esc()');
  }

  // (10) Чуже посилання: повідомлення лише при УСПІШНО відкритому конфігу з посилання; чиста логіка без DOM.
  {
    class MemStorage {
      constructor(init = {}) { this.m = new Map(Object.entries(init)); }
      getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
      setItem(k, v) { this.m.set(k, String(v)); }
      removeItem(k) { this.m.delete(k); }
    }
    const author = normalizeConfig(clone(defaultConfig)); author.dimensions.widthCm = 64;
    const link = '#config=' + encodeConfig(author);
    const saved = new MemStorage({ [STORAGE_KEY]: JSON.stringify(normalizeConfig(clone(defaultConfig))) });
    const starts = {
      normal: bootState({ hash: '', storage: new MemStorage() }),
      normalSaved: bootState({ hash: '', storage: saved }),
      noStorage: bootState({ hash: '', storage: null }),
      unrelatedHash: bootState({ hash: '#section-2', storage: new MemStorage() }),
      brokenLink: bootState({ hash: '#config=!!!not-base64!!!', storage: new MemStorage() }),
      notStove: bootState({ hash: '#config=' + btoa('{"a":1}'), storage: new MemStorage() }),
      hugeLink: bootState({ hash: '#config=' + 'A'.repeat(300000), storage: new MemStorage() }),
    };
    ok(Object.entries(starts).every(([, b]) => SF.sharedNotice(b, 'uk') === null && SF.sharedNotice(b, 'en') === null), 'звичайний старт, старт без сховища і зіпсоване/чуже-не-піч посилання НЕ дають повідомлення про чуже посилання', JSON.stringify(Object.keys(starts)));
    const opened = bootState({ hash: link, storage: new MemStorage() });
    const openedSaved = bootState({ hash: link, storage: new MemStorage({ [STORAGE_KEY]: JSON.stringify(normalizeConfig(clone(defaultConfig))) }) });
    ok(opened.previous !== null && opened.config.dimensions.widthCm === 64, 'передумова: посилання відкрило піч (previous задано)');
    for (const lang of ['uk', 'en']) for (const b of [opened, openedSaved]) {
      const n = SF.sharedNotice(b, lang);
      const d = SAFETY_TXT[lang];
      ok(n && n.key === SF.SAFETY_SHARED_NOTICE_KEY && n.kind === 'warn' && n.text === `${d.shortLine} ${d.sharedExtra}` && n.text === SF.sharedNoticeText(lang) && n.text.includes(d.sharedExtra), `відкрите посилання (${lang}): повідомлення = короткий рядок + додаток чужого посилання`);
    }
    ok(SF.sharedNotice(null) === null && SF.sharedNotice(undefined) === null && SF.sharedNotice({}) === null && SF.sharedNotice({ previous: null }) === null, 'sharedNotice: без boot / без previous -> null');
    ok(SF.sharedNotice(opened).text === SF.sharedNoticeText('uk') && SF.sharedNotice(opened, 'xx').text === SF.sharedNoticeText('uk'), 'sharedNotice: мова за замовчуванням і невідома -> українська');
    ok(!opened.notices.includes(SF.SAFETY_SHARED_NOTICE_KEY) && opened.notices.length === 0, 'повідомлення про чуже посилання НЕ додається в bootState().notices (валідне посилання лишається без шуму)');
    ok(SF.safetyNoticeText(SF.SAFETY_SHARED_NOTICE_KEY, 'en') === SF.sharedNoticeText('en') && SF.safetyNoticeText(SF.SAFETY_SHARED_NOTICE_KEY, 'uk') !== SF.safetyNoticeText(SF.SAFETY_SHARED_NOTICE_KEY, 'en') && SF.safetyNoticeText('bootCorrupt', 'uk') === null && SF.safetyNoticeText('shareOpened', 'en') === null, 'safetyNoticeText: текст за ключем безпеки (мовою отримувача), для решти ключів null (їх перекладає STR)');
    ok(!Object.hasOwn(STR.uk, SF.SAFETY_SHARED_NOTICE_KEY) && !Object.hasOwn(STR.en, SF.SAFETY_SHARED_NOTICE_KEY), 'складений текст не дублюється в STR: ключа safetyShared у словниках немає');
    // Конфіг із файлу JSON: те саме застереження (короткий рядок + додаток про імпортований файл), окремий ключ.
    ok(SF.SAFETY_IMPORT_NOTICE_KEY === 'safetyImported' && SF.SAFETY_IMPORT_NOTICE_KEY !== SF.SAFETY_SHARED_NOTICE_KEY, 'ключ повідомлення про імпортований файл: safetyImported (окремий від чужого посилання)');
    for (const lang of ['uk', 'en']) {
      const d = SAFETY_TXT[lang];
      ok(SF.importedNoticeText(lang) === `${d.shortLine} ${d.importedExtra}` && SF.safetyNoticeText(SF.SAFETY_IMPORT_NOTICE_KEY, lang) === SF.importedNoticeText(lang) && SF.importedNoticeText(lang) !== SF.sharedNoticeText(lang), `імпорт файлу (${lang}): повідомлення = короткий рядок + додаток про імпортований файл, не збігається з текстом чужого посилання`);
    }
    ok(SF.importedNoticeText('xx') === SF.importedNoticeText('uk') && SF.importedNoticeText() === SF.importedNoticeText('uk') && SF.importedNoticeText('uk').startsWith(SAFETY_TXT.uk.shortLine) && /імпортованого файлу/.test(SF.importedNoticeText('uk')) && !/посиланн/.test(SAFETY_TXT.uk.importedExtra), 'повідомлення про імпорт: невідома мова -> українська; текст без слова «посилання» (це не лінк)');
    ok(!Object.hasOwn(STR.uk, SF.SAFETY_IMPORT_NOTICE_KEY) && !Object.hasOwn(STR.en, SF.SAFETY_IMPORT_NOTICE_KEY), 'складений текст не дублюється в STR: ключа safetyImported у словниках немає');
  }

  // (11) Проводка: index.html, bom.js, CSS - без жодного дубля тексту безпеки. Застереження на екрані, у повідомленнях і на друку (що, де, коли
  // з'являється, знімається й перекладається) перевіряє браузер: кроки «посилання», «файл проєкту», «файли й друк», «збій однієї частини».
  {
    const htmlSrc = readApp('index.html').replace(/\r\n/g, '\n'), bomSrc = readApp('js/bom.js'), cssSrc = readApp('css/styles.css');
    // index.html: рядок завжди видимий (за рішенням власника 2026-12-01: ПОЗА згортуваним «Розрахунком», одразу під ним і над
    // блоком «Монтаж і безпека»; не ховається, коли розділ згорнуто), без вшитого тексту; блок - згорнутий за замовчуванням.
    const iPhys = htmlSrc.indexOf('id="physics"'), iKpi = htmlSrc.indexOf('<div class="kpi">');
    const iShort = htmlSrc.indexOf('id="safetyShort"'), iBlock = htmlSrc.indexOf('id="safetyBlock"');
    const before = htmlSrc.slice(0, iShort);
    ok(iPhys > 0 && iKpi > iPhys && iShort > iKpi && iShort < iBlock && /<ul id="warnings"><\/ul>\n  <\/div><\/details>\n\n  <div class="safety-short" role="note"><p id="safetyShort"><\/p><p id="safetyUntested"><\/p><\/div>\n\n  <details id="safetyBlock">/.test(htmlSrc)
      && (before.match(/<details\b/g) || []).length === (before.match(/<\/details>/g) || []).length, 'index.html: короткий рядок і «ще не перевірено» стоять одразу під розділом «Розрахунок», поза будь-яким згортуваним елементом (видно й при згорнутому розділі), перед блоком «Монтаж і безпека», без вшитого тексту');
    ok(htmlSrc.indexOf('id="safetyShort"') === htmlSrc.lastIndexOf('id="safetyShort"') && iShort > htmlSrc.indexOf('id="warnings"') && htmlSrc.indexOf('data-i18n="calcNote"') < htmlSrc.indexOf('id="warnings"'), 'index.html: короткий рядок один, після списку попереджень розділу; calcNote лишається поруч із KPI всередині розділу');
    ok(/<details id="safetyBlock"><summary data-i18n="secSafety">Монтаж і безпека<\/summary><div class="body" id="safetyFull"><\/div><\/details>/.test(htmlSrc) && !/<details id="safetyBlock"[^>]*\bopen\b/.test(htmlSrc) && htmlSrc.indexOf('id="safetyBlock"') > htmlSrc.indexOf('data-i18n="secPhys"') && htmlSrc.indexOf('id="safetyBlock"') < htmlSrc.indexOf('data-i18n="secValidation"'), 'index.html: блок «Монтаж і безпека» - details/summary, за замовчуванням згорнутий, одразу після блоку фізики');
    ok(/\.safety-print li\{[^}]*break-inside:avoid/.test(UI), 'друк: пункт інструкції не розривається між сторінками');
    ok(/safetyShortLines\(lang\)/.test(bomSrc) && /safetyDxfNotes\(\)/.test(bomSrc) && /'8', layer/.test(bomSrc) && /notes\.flatMap\(\(s\) => \['999', s\]\), \.\.\.head/.test(bomSrc), 'bom.js: SVG бере короткий рядок, DXF - нотатку з js/safety.js (999-коментар і шар NOTE)');
    ok(/\.safety-short\{/.test(cssSrc) && /#safetyFull\{[^}]*overflow-wrap:anywhere/.test(cssSrc) && /#notices \.notice\.warn\{/.test(cssSrc) && /#notices \.notice\{max-height:40vh;overflow-y:auto\}/.test(cssSrc), 'CSS: стилі короткого рядка, блоку, попереджувального повідомлення й обмеження висоти (телефон)');
    // Єдине джерело: жоден фрагмент тексту безпеки (≥ 40 символів) не повторений поза i18n.js - у js, HTML, CSS і документах.
    const scanned = [...JS_FILES.filter((f) => f !== 'js/i18n.js'), 'index.html', 'css/styles.css', 'README.md', 'REPORT.md', 'AGENTS.md'];
    const frags = ['uk', 'en'].flatMap((l) => textsOf(SAFETY_TXT[l]).filter((s) => s.length >= 40).map((s) => s.slice(0, 40))).concat([APPROVED_DXF_NOTE.slice(0, 30), APPROVED_DXF_UNTESTED.slice(0, 30)]);
    const dup = [];
    for (const f of scanned) { const src = readApp(f); for (const fr of frags) if (src.includes(fr)) dup.push(`${f}: ${fr}`); }
    // Сторінки з текстами беруть інструкцію з js/safety.js; «ще не перевірено» в їхніх реченнях звіряє pages.test.js.
    const own = ['uk', 'en'].map((l) => SAFETY_TXT[l].untested.slice(0, 40));
    for (const f of PAGE_FILES) { const src = readApp(f); for (const fr of frags) if (src.includes(fr) && !own.includes(fr)) dup.push(`${f}: ${fr}`); }
    ok(frags.length >= 20 && dup.length === 0, 'текст безпеки (uk, en, нотатка DXF) живе лише в js/i18n.js: ні в інших js, ні в index.html, CSS, сторінках, README, REPORT, AGENTS немає його копій', JSON.stringify(dup.slice(0, 3)));
    const safetySrc = readApp('js/safety.js');
    ok(!/\b(document|window|localStorage|navigator)\b/.test(safetySrc.replace(/\/\/.*$/gm, '')) && !/\braw\(/.test(safetySrc.replace(/\/\/.*$/gm, '')), 'js/safety.js: без DOM і без raw() (імпортується в node, розмітка лише через html``)');
    // Рішення власника: CSV (BOM і журнал Test Burn) та JSON-експорт НЕ чіпати (ризик для Excel та імпорту). Фіксуємо це:
    // у них немає тексту безпеки (сам файл JSON і CSV журналу перевіряє браузер).
    const cfgS = designInternals(normalizeConfig(clone(defaultConfig)));
    const csvs = ['uk', 'en'].map((l) => bomToCsv(buildBOM(cfgS, null, l), l));
    ok(csvs.every((c, i) => !c.includes(SAFETY_TXT[['uk', 'en'][i]].shortLine.slice(0, 40)) && !c.includes(SAFETY_TXT[['uk', 'en'][i]].untested.slice(0, 30)) && !c.includes(SAFETY_TXT[['uk', 'en'][i]].sharedExtra.slice(0, 30)) && !c.includes(SAFETY_TXT[['uk', 'en'][i]].importedExtra.slice(0, 30))), 'CSV деталей без тексту безпеки (рішення власника: не чіпати)');
  }

  // (12) Документи.
  {
    const readme = readApp('README.md'), agents = readApp('AGENTS.md'), report = readApp('REPORT.md'), roadmap = readApp('docs/ROADMAP.md');
    ok(/safety\.js/.test(readme) && /safety\.js/.test(report) && !/застосунком поки НЕ охоплені/.test(readme) && /Загальн\p{L}* інструкці\p{L}* з безпеки/u.test(readme), 'README: дерево файлів із safety.js; застаріле «монтаж поки НЕ охоплено» замінено згадкою про інструкцію з безпеки');
    ok(/нотатк\p{L}*[^\n]{0,80}безпеки[^\n]{0,120}js\/safety\.js/iu.test(agents) && /не дублю\p{L}*/iu.test(agents), 'AGENTS.md: правило «нові експорти документів містять нотатку безпеки з js/safety.js, текст не дублювати»');
    const r10 = report.indexOf('## 10. ');
    ok(r10 > 0 && /Фаза 3/.test(report.slice(r10, r10 + 120)) && /Монтаж і безпека/.test(report.slice(r10)) && /DXF/.test(report.slice(r10)) && /CSV/.test(report.slice(r10)), 'REPORT: розділ «Фаза 3» описує блок безпеки й де він показується (з тим, що не зроблено)');
    ok(/\|\s*3\. Безпека монтажу й чесність моделі \(\*\*виконано[^)]*\)/.test(roadmap) && /Правдивість UI \(\*\*виконано/.test(roadmap), 'ROADMAP: статус фази 3 позначено за зразком фази 2 (рядки історичні, змінено лише позначку)');
    // Правки фази 3б (2026-12-01): документи називають те саме, що код і розмітка (звіряємо лише те, що можна перевірити).
    const flat = (s) => s.replace(/\s+/g, ' ');
    const readmeF = flat(readme), reportF = flat(report), indexHtml = readApp('index.html');
    ok(/в повідомленні при відкритті чужого посилання чи завантаженні файлу JSON/.test(readmeF) && /лише при вологості понад 22 %/.test(readmeF), 'README: короткий рядок названо й у повідомленні про завантажений файл JSON; попередження про вологі дрова - лише при вологості понад 22 % (поріг закріплено тестом WET_WOOD)');
    ok(/id="loadJson"[^>]*>JSON ⤒</.test(indexHtml) && reportF.includes('кнопка «JSON ⤒»') && !/кнопка «Завантажити»/.test(reportF + readmeF), 'REPORT називає кнопку імпорту так, як вона підписана в index.html («JSON ⤒»), а не вигаданим підписом');
    ok(!/короткий рядок[^.|]{0,100}під KPI/.test(reportF) && /\| Екран, під розділом «Розрахунок» \| короткий рядок/.test(reportF), 'REPORT: короткий рядок безпеки стоїть під розділом «Розрахунок», а не «під KPI» (рядок #safetyShort лежить поза його <details>)');
  }
}
