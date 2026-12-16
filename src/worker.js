// fb-url-converter Worker.
//   /                -> the converter page (public/index.html, served as a static asset)
//   /convert?url=…   -> JSON API: converts a Facebook link to its legacy numeric form
// Conversion logic lives in convert.js. Only facebook.com pages (and Jina Reader as a
// fallback) are ever fetched, so this can't be used as an open proxy.

import { convert, ConvertError } from './convert.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
};
const CACHE_SECONDS = 86400;
const CACHE_VERSION = 'v4';

const json = (body, status, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', ...extra },
});

async function handleConvert(req, ctx) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'GET') return json({ ok: false, error: 'Use GET /convert?url=…' }, 405);

  const input = new URL(req.url).searchParams.get('url') || '';
  if (!input) return json({ ok: false, error: 'Missing ?url= parameter.' }, 400);

  // Successful results are cached for a day, keyed on the exact input.
  // Bump CACHE_VERSION whenever the output format changes, so old answers aren't served.
  const cache = caches.default;
  const key = new Request(`https://cache.fb-url-converter/${CACHE_VERSION}/convert?url=` + encodeURIComponent(input.trim()));
  const hit = await cache.match(key);
  if (hit) return hit;

  try {
    const { url, how } = await convert(input);
    const res = json({ ok: true, input, url, how }, 200, { 'Cache-Control': `public, max-age=${CACHE_SECONDS}` });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    const status = e instanceof ConvertError ? e.status : 500;
    return json({ ok: false, input, error: e.message || 'Conversion failed.' }, status);
  }
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (pathname === '/convert' || pathname === '/convert/') return handleConvert(req, ctx);
    return new Response('not found', { status: 404 });
  },
};
