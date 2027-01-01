// Takes the landing page's pictures from the demo. Building the site runs it.
// With --readme, which pnpm run screenshots adds, it also puts two of them together for the README.
// That picture is in Git, because GitHub shows it, so building the site leaves it alone.
// It serves dist-demo itself, and drives an installed Chrome with a new profile. Set CHROME to use another one.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const demo = fileURLToPath(new URL('../dist-demo', import.meta.url));
const output = fileURLToPath(new URL('./images', import.meta.url));
const readmeOutput = fileURLToPath(new URL('../docs/images', import.meta.url));
const forReadme = process.argv.includes('--readme');
const chrome =
  process.env.CHROME ??
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : '/usr/bin/google-chrome');

/** Fixed, so the pictures only change when the dashboard does. Late in a month there is more to show. */
const now = Date.parse('2026-10-28T09:00:00Z');

const phone = { width: 390, height: 780 };
/** Narrow enough for a panel's text to stay readable when the picture is shown on a phone. */
const panel = { width: 520, height: 1400 };

/** Each shows the window, the panel with a heading, or the page from its title until a panel ends. */
const pictures: {
  name: string;
  path: string;
  size: { width: number; height: number };
  heading?: string;
  until?: string;
}[] = [
  { name: 'overview', path: '/', size: { width: 1280, height: 800 } },
  { name: 'phone', path: '/month', size: phone },
  { name: 'spending', path: '/', size: panel, heading: 'spending so far' },
  { name: 'due', path: '/', size: panel, heading: 'Due in the next' },
  { name: 'categories', path: '/month', size: panel, heading: 'Spending by category' },
  { name: 'year', path: '/trends', size: panel, heading: 'Spending' },
  { name: 'page', path: '/page?id=food', size: panel, until: 'Cooking or eating out?' },
  { name: 'widget', path: '/page?id=food', size: panel, heading: 'Where it goes' },
];

/** The README's picture: the phone in front of the wide screen, as on the landing page. */
const hero = { width: 1280, height: 800 };
const heroPage = (overview: string, phone: string, scheme: string) => `<style>
  body { margin: 0; }
  img { position: absolute; box-sizing: border-box; border: 1px solid ${scheme === 'dark' ? '#3d444d' : '#d1d9e0'}; }
  .wide { top: 8px; right: 8px; width: 1140px; border-radius: 12px; }
  .phone { bottom: 8px; left: 8px; width: 270px; border-radius: 24px; box-shadow: 0 8px 28px rgb(0 0 0 / 28%); }
</style>
<img class="wide" src="data:image/webp;base64,${overview}"><img class="phone" src="data:image/webp;base64,${phone}">`;

const types: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url!, 'http://localhost');
  const name = extname(pathname) ? pathname : '/index.html';
  try {
    const body = await readFile(join(demo, name));
    response.setHeader('Content-Type', types[extname(name)] ?? 'application/octet-stream');
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const profile = await mkdtemp(join(tmpdir(), 'atoll-chrome-'));
const browser = spawn(
  chrome,
  ['--headless=new', '--remote-debugging-port=0', '--no-first-run', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);

const debuggerPort = await new Promise<string>((resolve, reject) => {
  let log = '';
  browser.on('error', reject);
  browser.on('exit', () => reject(new Error(`Chrome closed early. ${log}`)));
  browser.stderr.on('data', chunk => {
    log += chunk;
    const port = /ws:\/\/[^:]+:(\d+)\//.exec(log)?.[1];
    if (port) resolve(port);
  });
});

/** Opens a tab and returns a function that sends it DevTools commands. */
async function openTab() {
  const tab = await fetch(`http://127.0.0.1:${debuggerPort}/json/new?about:blank`, { method: 'PUT' });
  const { webSocketDebuggerUrl } = (await tab.json()) as { webSocketDebuggerUrl: string };
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  const waiting = new Map<number, { resolve: (result: never) => void; reject: (error: Error) => void }>();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error } = JSON.parse(String(data));
    if (error) waiting.get(id)?.reject(new Error(error.message));
    else waiting.get(id)?.resolve(result as never);
    waiting.delete(id);
  });
  let lastId = 0;
  return <Result = unknown>(method: string, params = {}) =>
    new Promise<Result>((resolve, reject) => {
      waiting.set(++lastId, { resolve, reject });
      socket.send(JSON.stringify({ id: lastId, method, params }));
    });
}

const startScript = `{
  const RealDate = Date;
  const offset = ${now} - RealDate.now();
  globalThis.Date = class extends RealDate {
    constructor(...parts) { super(...(parts.length ? parts : [RealDate.now() + offset])); }
    static now() { return RealDate.now() + offset; }
  };
  // Formatting without a date uses the browser's own clock.
  const { get } = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format');
  Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
    get() { const format = get.call(this); return date => format(date ?? new Date()); },
  });
}`;

type Box = { x: number; y: number; width: number; height: number };

try {
  await mkdir(output, { recursive: true });
  const send = await openTab();
  const evaluate = async <Value>(expression: string) => {
    const { result } = await send<{ result: { value: Value } }>('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return result.value;
  };
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: startScript });

  const sizes: Record<string, { width: number; height: number }> = {};
  for (const { name, path, size, heading: title, until } of pictures) {
    const heading = title ?? until;
    for (const scheme of ['light', 'dark']) {
      await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: false });
      await send('Emulation.setEmulatedMedia', {
        features: [
          { name: 'prefers-color-scheme', value: scheme },
          { name: 'prefers-reduced-motion', value: 'reduce' },
        ],
      });
      await send('Page.navigate', { url: origin + path });
      // Resolves once the page and its font are ready, with the panel to picture.
      const box = await evaluate<Box | null>(`(async () => {
        const find = () => ${
          heading
            ? `[...document.querySelectorAll('h2')].find(h => h.textContent.includes(${JSON.stringify(heading)}))?.closest('[data-slot=card]')`
            : `document.querySelector('main h2')`
        };
        for (let tries = 0; tries < 100 && !find(); tries++) await new Promise(done => setTimeout(done, 50));
        // The pictures show the dashboard as people have it, without the demo's bar.
        document.getElementById('demo-bar')?.remove();
        // Widgets made from SQL wait for DuckDB.
        for (let tries = 0; tries < 400 && document.querySelector('main [data-slot=skeleton]'); tries++) {
          await new Promise(done => setTimeout(done, 50));
        }
        await document.fonts.ready;
        await new Promise(done => setTimeout(done, 400));
        // The tab bar stays at the bottom of the window, so it can cover a panel.
        if (${heading !== undefined}) for (const nav of document.querySelectorAll('nav')) {
          if (getComputedStyle(nav).position === 'fixed') nav.style.display = 'none';
        }
        const { x, y, width, height } = find().getBoundingClientRect();
        if (!${until !== undefined}) return { x: x + scrollX, y: y + scrollY, width, height };
        const top = document.querySelector('[data-slot=page-title]').parentElement.getBoundingClientRect().y;
        const margin = 16;
        return {
          x: x + scrollX - margin,
          y: top + scrollY - margin,
          width: width + 2 * margin,
          height: y + height - top + 2 * margin,
        };
      })()`);
      if (!box) throw new Error(`Nothing to picture for ${name}. The dashboard's headings may have changed.`);
      const clip = heading ? box : { x: 0, y: 0, ...size };
      const { data } = await send<{ data: string }>('Page.captureScreenshot', {
        format: 'webp',
        quality: 82,
        captureBeyondViewport: heading !== undefined,
        clip: { ...clip, scale: 1 },
      });
      await writeFile(join(output, `${name}-${scheme}.webp`), Buffer.from(data, 'base64'));
      sizes[name] = { width: Math.round(clip.width), height: Math.round(clip.height) };
      console.log(`${name}-${scheme}.webp`);
    }
  }

  if (forReadme) {
    await mkdir(readmeOutput, { recursive: true });
    await send('Emulation.setDeviceMetricsOverride', { ...hero, deviceScaleFactor: 2, mobile: false });
    // Transparent, so the picture sits on whatever background GitHub uses.
    await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await send('Page.navigate', { url: 'about:blank' });
    for (const scheme of ['light', 'dark']) {
      const [overview, phone] = await Promise.all(
        ['overview', 'phone'].map(name => readFile(join(output, `${name}-${scheme}.webp`), 'base64')),
      );
      await evaluate(`(async () => {
      document.body.innerHTML = ${JSON.stringify(heroPage(overview!, phone!, scheme))};
      await Promise.all([...document.images].map(image => image.decode()));
    })()`);
      const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 82 });
      await writeFile(join(readmeOutput, `hero-${scheme}.webp`), Buffer.from(data, 'base64'));
      console.log(`hero-${scheme}.webp`);
    }
  }
  await writeFile(join(output, 'sizes.json'), `${JSON.stringify(sizes, null, 2)}\n`);
} finally {
  const closed = new Promise(resolve => browser.once('close', resolve));
  browser.kill();
  await closed;
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit();
