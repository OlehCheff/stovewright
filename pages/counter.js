// Лічильник відвідувачів (GoatCounter, статистика власника): відкриття сторінок і завантаження DXF. Назовні йде лише те, що названо у «Ваших
// даних» (disclaimer/): сторінка з мовою, звідки прийшли, ширина екрана; браузер і країну сервіс бачить із самого запиту. Піч (усе після # в
// адресі), журнал і решту адреси не надсилаємо. Готового скрипта сервісу немає навмисно: тут видно все, що йде назовні, а параметри запиту
// сталі (goatcounter.com/help/pixel). Із застосунком цей файл не зв'язаний: заблокують його чи не буде мережі - решта сайту працює далі.
{
  // Копію сайту на іншій адресі (удома, у перевірці) і браузер, яким керує програма, не рахуємо.
  const send = (data) => {
    if (location.hostname === 'stovewright.com' && !navigator.webdriver) navigator.sendBeacon?.(`https://stovewright.goatcounter.com/count?${new URLSearchParams(data)}`);
  };
  const countPage = () => send({
    p: location.pathname + (document.documentElement.lang === 'en' ? '?lang=en' : ''), t: document.title, s: screen.width,
    r: document.referrer.startsWith(location.origin) ? '' : document.referrer, // перехід усередині сайту - не «звідки прийшли»
  });
  // load: мову й назву вже поставлено. Вкладку, що відкрилася у фоні, рахуємо, коли на неї подивляться.
  addEventListener('load', () => { if (document.visibilityState === 'visible') countPage(); else document.addEventListener('visibilitychange', countPage, { once: true }); });
  // ns: рахувати кожне завантаження, а не одне на людину.
  document.getElementById('exportDxf')?.addEventListener('click', () => send({ p: 'dxf', t: 'Завантаження DXF', e: true, ns: true }));
}
