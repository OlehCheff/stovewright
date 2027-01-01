// Справжній браузер для перевірки сайту, без додаткових пакетів: Chrome або Edge, який уже є на комп'ютері (на сервері
// GitHub Chrome теж є). Керуємо ним через його ж протокол налагодження (CDP) і WebSocket, вбудований у Node 22.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSERS = [process.env.BROWSER_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

// Роздає сайт із теки root на випадковому порту цього комп'ютера: перевіряємо саме ці файли, а не опублікований сайт.
export async function serve(root) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname, file = join(root, path.endsWith('/') ? `${path}index.html` : path), type = TYPES[extname(file)];
    if (!type || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(readFileSync(file));
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

// Відкриває браузер без вікна з чистим профілем. Немає браузера або старий Node -> null і причина в консолі.
// before - функція, що виконується на кожній сторінці ДО коду сайту.
export async function openBrowser({ before = null } = {}) {
  const exe = BROWSERS.find((p) => p && existsSync(p));
  if (!exe || typeof WebSocket === 'undefined') { console.log(exe ? 'Потрібен Node 22 або новіший (вбудований WebSocket).' : 'Не знайдено Chrome чи Edge; шлях можна дати в BROWSER_PATH.'); return null; }
  const profile = mkdtempSync(join(tmpdir(), 'stovewright-'));
  const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1280,820'];
  // На сервері GitHub відеокарти немає: 3D малює процесор (SwiftShader), у десятки разів повільніше. SMOKE_SOFT=1 повторює це вдома.
  if (process.platform === 'linux' || process.env.SMOKE_SOFT) flags.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  if (process.platform === 'linux') flags.push('--no-sandbox'); // відкриваємо лише власну сторінку
  const proc = spawn(exe, [...flags, 'about:blank'], { stdio: 'ignore' }), portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const [port, path] = readFileSync(portFile, 'utf8').split('\n'), ws = new WebSocket(`ws://127.0.0.1:${port}${path}`), waiting = new Map(), errors = [];
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });

  let last = 0, swap = null;
  // Браузер може й сам закритися (збій, брак пам'яті): тоді кожна команда одразу дає помилку, а не чекає вічно.
  const closed = () => new Error('браузер закрився');
  const call = (method, params = {}, sessionId) => new Promise((yes, no) => { if (ws.readyState !== WebSocket.OPEN) { no(closed()); return; } const id = ++last; waiting.set(id, [yes, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  ws.onclose = () => { for (const [, no] of waiting.values()) no(closed()); };
  ws.onmessage = ({ data }) => {
    const { id, error, result, method, params: p } = JSON.parse(data);
    if (id) { const [yes, no] = waiting.get(id); waiting.delete(id); if (error) no(new Error(error.message)); else yes(result); return; }
    if (method === 'Fetch.requestPaused') fromHere(p).catch(() => {}); // сторінку могли вже закрити
    if (method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description).join(' '));
    if (method === 'Log.entryAdded' && p.entry.level === 'error' && !/favicon/.test(p.entry.url)) errors.push(`${p.entry.text} ${p.entry.url || ''}`);
  };
  const { targetInfos } = await call('Target.getTargets');
  const { sessionId } = await call('Target.attachToTarget', { targetId: targetInfos.find((x) => x.type === 'page').targetId, flatten: true });
  const send = (method, params) => call(method, params, sessionId);
  const fromHere = async ({ requestId, request }) => {
    const file = await fetch(request.url.replace(...swap)), body = globalThis.Buffer.from(await file.arrayBuffer()).toString('base64');
    await send('Fetch.fulfillRequest', { requestId, responseCode: file.status, responseHeaders: [{ name: 'content-type', value: file.headers.get('content-type') ?? 'text/plain' }], body });
  };
  await call('Browser.setDownloadBehavior', { behavior: 'deny' }); // на диск нічого не зберігаємо
  for (const domain of ['Page', 'Runtime', 'Log']) await send(`${domain}.enable`);
  if (before) await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${before})()` });

  // Виконує функцію на сторінці й повертає її результат (функція не бачить змінних файла, лише свої аргументи).
  const run = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (what, fn, ...args) => {
    for (let i = 0; i < 200; i++) { try { if (await run(fn, ...args)) return; } catch { /* сторінка саме перезавантажується */ } await sleep(100); }
    throw new Error(`не дочекалися: ${what}`);
  };
  return {
    errors, run, until, send, sleep,
    // Відтепер усе з адреси from браузер бере з to, а сторінка бачить from: для того, що працює лише на справжній адресі сайту.
    pretend: (from, to) => { swap = [from, to]; return send('Fetch.enable', { patterns: [{ urlPattern: `${from}*` }] }); },
    size: (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }),
    // Через порожню сторінку: інакше адреса, що відрізняється лише частиною після #, сторінку не перезавантажує.
    goto: async (url) => { await send('Page.navigate', { url: 'about:blank' }); await send('Page.navigate', { url }); await until('сайт завантажився', () => document.readyState === 'complete' && !/^—?$/.test(document.getElementById('m-kw')?.textContent ?? '')); },
    close: async () => {
      const gone = new Promise((r) => { proc.once('exit', r); });
      await Promise.race([call('Browser.close').catch(() => {}), sleep(2000)]); await Promise.race([gone, sleep(4000)]); proc.kill();
      for (let i = 0; i < 40; i++) { try { rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); } } // Windows відпускає файли профілю не одразу
    },
  };
}
