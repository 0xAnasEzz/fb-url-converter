// fb-url-converter Worker.
//   /             -> the converter page (public/index.html, served as a static asset)
//   /relay?url=…  -> a minimal CORS relay for Facebook embed pages
// The relay only forwards www.facebook.com/plugins/*, so it can't be used as an open proxy.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
};

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'iframe',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'cross-site',
};

const reply = (body, status) => new Response(body, { status, headers: CORS });

async function relay(req) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

  let target;
  try { target = new URL(new URL(req.url).searchParams.get('url')); }
  catch { return reply('bad url', 400); }

  if (target.hostname !== 'www.facebook.com' || !target.pathname.startsWith('/plugins/'))
    return reply('forbidden', 403);

  const r = await fetch(target, { headers: BROWSER_HEADERS });
  return new Response(await r.text(), {
    status: r.status,
    headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export default {
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === '/relay' || pathname === '/relay/') return relay(req);
    return new Response('not found', { status: 404 });
  },
};
