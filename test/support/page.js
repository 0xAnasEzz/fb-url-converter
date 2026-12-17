// Drives the real page (public/) in headless Microsoft Edge through playwright-core,
// which uses the installed browser and downloads none. /convert is faked per test, and
// every other request to the outside world is blocked.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const PUBLIC = fileURLToPath(new URL('../../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

// Serves public/ the way the Worker's static assets do ("/" is index.html).
export function serve(port = 0) {
  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
    try {
      const body = await readFile(PUBLIC + path.slice(1));
      res.writeHead(200, { 'Content-Type': TYPES[path.slice(path.lastIndexOf('.'))] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) }));
  });
}

// BROWSER_CHANNEL picks another installed browser, such as chrome.
export const launch = () => chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Fake /convert answers.
export const ok = (url, how = 'Resolved via Facebook embed (direct).') => ({ body: { ok: true, url, how } });
export const fail = (error, status = 502) => ({ status, body: { ok: false, error } });

/**
 * Opens the page in a fresh browser profile.
 *   api(input)   → { status?, body, delay? } or 'abort' (network failure); default: a 502
 *   share        → 'ok' | 'slow' (menu stays open 400 ms) | 'abort' (user cancels) | 'busy' (an earlier
 *                  share is still open) | 'fail' (refused) | false (browser has no share menu)
 * Returns { page, calls } where calls lists the links sent to /convert, and fails the test
 * if the page logs a script error.
 */
export async function open(t, browser, base, { path = '/', api = () => fail('unexpected lookup'), share = false, colorScheme = 'light', viewport, storage } = {}) {
  const context = await browser.newContext({ colorScheme, viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  t.after(() => context.close());

  await context.addInitScript(([mode, storage]) => {
    if (storage) for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    window.__shared = [];
    if (!mode) { delete Navigator.prototype.share; return; }
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: async data => {
        window.__shareCalls = (window.__shareCalls || 0) + 1;
        if (mode === 'abort') throw new DOMException('Share canceled', 'AbortError');
        if (mode === 'fail') throw new DOMException('Not allowed', 'NotAllowedError');
        if (mode === 'busy') throw new DOMException('An earlier share has not yet completed.', 'InvalidStateError');
        if (mode === 'slow') await new Promise(r => setTimeout(r, 400)); // the menu stays open a while
        window.__shared.push(data);
      },
    });
  }, [share, storage]);

  const calls = [];
  let inFlight = 0;
  calls.maxInFlight = 0;
  await context.route(url => !/^https?:\/\/127\.0\.0\.1[:/]/.test(url.href), route => route.abort()); // nothing leaves the machine
  await context.route(url => url.pathname === '/convert' && url.searchParams.has('url'), async route => {
    const req = new URL(route.request().url());
    calls.push(req.searchParams.get('url'));
    calls.origins = [...(calls.origins || []), req.origin];
    calls.maxInFlight = Math.max(calls.maxInFlight, ++inFlight);
    try {
      const r = await api(req.searchParams.get('url'));
      if (r.delay) await sleep(r.delay);
      if (r === 'abort') return await route.abort();
      await route.fulfill({ status: r.status ?? 200, contentType: 'application/json', body: JSON.stringify(r.body) });
    } catch { /* the page went away mid-request */ } finally { inFlight--; }
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  t.after(() => { if (errors.length) throw new Error('Page errors: ' + errors.join(' | ')); });

  await page.goto(base + path);
  return { page, context, calls };
}

// Small readers for assertions.
export const text = (page, sel) => page.locator(sel).first().textContent().then(s => s.trim());
export const texts = (page, sel) => page.locator(sel).allTextContents().then(a => a.map(s => s.trim()));
export const attr = (page, sel, name) => page.locator(sel).first().getAttribute(name);
// Windows hands clipboard text back with \r\n line endings.
export const clipboard = page => page.evaluate(() => navigator.clipboard.readText()).then(s => s.replace(/\r\n/g, '\n'));
export const setClipboard = (page, s) => page.evaluate(s => navigator.clipboard.writeText(s), s);
