// Мова сторінок beginners/, claude/ і disclaimer/. Обидві вже стоять у розмітці, тут лише вибір, яку показати (page.css).
// Правило те саме, що в getLang() (js/i18n.js): мова з адреси, далі збережена, далі українська. Без імпорту, бо скрипт стоїть у <head>
// і встигає до першого малювання: чужа мова не блимає.
const LANG_KEY = 'woodstove2Lang', root = document.documentElement;
root.lang = (() => {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked === 'en' || asked === 'uk') return asked;
  try { return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'uk'; } catch { return 'uk'; }
})();

// Англійська йде разом з адресою: скопійоване посилання і застосунок відкриються нею ж.
function show() {
  const query = root.lang === 'en' ? '?lang=en' : '';
  history.replaceState(null, '', location.pathname + query + location.hash);
  document.title = `${document.querySelector(`article[lang="${root.lang}"] h1`).textContent} · Stovewright`;
  document.getElementById('langToggle').textContent = query ? 'UA' : 'EN';
  for (const a of document.links) if (a.host === location.host) a.search = query;
}
addEventListener('DOMContentLoaded', () => {
  for (const a of document.querySelectorAll('nav a')) if (a.pathname === location.pathname) a.ariaCurrent = 'page';
  show();
  document.getElementById('langToggle').addEventListener('click', () => {
    root.lang = root.lang === 'en' ? 'uk' : 'en';
    try { localStorage.setItem(LANG_KEY, root.lang); } catch { /* без сховища вибір діє лише тут */ }
    show();
  });
});
