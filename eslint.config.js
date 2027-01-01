// ESLint flat config: ловить undefined-ідентифікатори (той клас багів, що
// приховав 3D-піч: renderPhiGauge викликав невизначений clamp()).
// no-undef = error, тож `npm run lint` падає до пушу.
const BROWSER_GLOBALS = {
  window: 'readonly', document: 'readonly', location: 'readonly', navigator: 'readonly',
  history: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly', screen: 'readonly',
  console: 'readonly', open: 'readonly', self: 'readonly', globalThis: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly',
  innerWidth: 'readonly', innerHeight: 'readonly', devicePixelRatio: 'readonly',
  addEventListener: 'readonly', removeEventListener: 'readonly', getComputedStyle: 'readonly',
  matchMedia: 'readonly', alert: 'readonly', prompt: 'readonly', confirm: 'readonly', fetch: 'readonly',
  URL: 'readonly', URLSearchParams: 'readonly', Blob: 'readonly', FileReader: 'readonly',
  TextEncoder: 'readonly', TextDecoder: 'readonly', btoa: 'readonly', atob: 'readonly',
  structuredClone: 'readonly', Image: 'readonly', XMLHttpRequest: 'readonly', crypto: 'readonly',
  performance: 'readonly', ResizeObserver: 'readonly', MutationObserver: 'readonly',
  CustomEvent: 'readonly', Event: 'readonly', HTMLElement: 'readonly', Element: 'readonly',
  Node: 'readonly', FormData: 'readonly',
};
const NODE_GLOBALS = { console: 'readonly', process: 'readonly', URL: 'readonly', Blob: 'readonly' };
// Перевірка в браузері (tests/smoke.*.mjs): частина її коду виконується на сторінці.
const PAGE_GLOBALS = Object.fromEntries(['WebSocket', 'DataTransfer', 'File', 'KeyboardEvent', 'PointerEvent', 'NodeFilter', 'HTMLCanvasElement', 'HTMLAnchorElement'].map((name) => [name, 'readonly']));

export default [
  { ignores: ['node_modules/**', '**/*.min.js'] },
  {
    files: ['js/**/*.js', 'move/*.js', 'pages/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: BROWSER_GLOBALS },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true }],
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-redeclare': 'error',
      'no-const-assign': 'error',
      'no-self-assign': 'error',
      'no-unreachable': 'error',
      // change((cfg) => cfg.x = 1) повернув би 1 замість печі (js/ui/state.js): потрібні дужки { }.
      'no-return-assign': 'error',
    },
  },
  {
    files: ['tests/**/*.{js,mjs}', '*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...BROWSER_GLOBALS, ...NODE_GLOBALS, ...PAGE_GLOBALS } },
    rules: { 'no-undef': 'error', 'no-unused-vars': ['warn', { args: 'none' }] },
  },
];
