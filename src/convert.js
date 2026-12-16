// Facebook link → legacy numeric link. Runs inside the Worker (see worker.js).
//
// Resolution order for links that don't already carry a numeric ID:
//   share links  → follow Facebook's redirect directly, or read the share page, then convert the target
//   pfbid posts  → read Facebook's post embed (plugins/post.php) and pick out the numeric post link
//   reels → kept as /reel/<id>
//   videos → read Facebook's video embed (plugins/video.php) to find the owner page
// Every Facebook page is fetched directly first, then through Jina Reader as a fallback.

const FB = 'https://www.facebook.com'; // for fetching Facebook pages
const TIMEOUT_MS = 15000;
const MAX_HOPS = 3;

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};
const EMBED_HEADERS = { ...BROWSER_HEADERS, 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site' };
// Opening a link in a new tab. Share links only answer with their redirect to requests like this.
const NAV_HEADERS = {
  ...BROWSER_HEADERS,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Sec-CH-UA': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  'Sec-CH-UA-Mobile': '?0',
  'Sec-CH-UA-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

export class ConvertError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}

// Converted links use facebook.com (no www.) and keep only the query parameters that
// identify the content; anything else (tracking such as __cft__, mibextid, rdid…) is dropped.
const OUT = 'https://facebook.com';
const KEEP_PARAMS = {
  '/watch': ['v'], '/watch/': ['v'],
  '/photo.php': ['fbid'],
  '/story.php': ['story_fbid', 'id'], '/permalink.php': ['story_fbid', 'id'],
};
export function tidyUrl(s) {
  const u = new URL(s);
  u.protocol = 'https:';
  u.hostname = 'facebook.com';
  u.hash = '';
  const keep = KEEP_PARAMS[u.pathname] || [];
  for (const k of [...u.searchParams.keys()]) if (!keep.includes(k)) u.searchParams.delete(k);
  return u.href;
}

const isNum = s => /^\d{5,}$/.test(s || '');
const postUrl = (page, id) => `${OUT}/${page}/posts/${id}`;
const videoUrl = (owner, id) => owner ? `${OUT}/${owner}/videos/${id}` : `${OUT}/watch/?v=${id}`;
const embedPost = href => `${FB}/plugins/post.php?href=${encodeURIComponent(href)}&show_text=true&width=500`;
const embedVideo = href => `${FB}/plugins/video.php?href=${encodeURIComponent(href)}&show_text=true&width=500`;

// Normalize user input into a facebook.com / fb.watch URL, or null.
export function parseFb(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!/(^|\.)facebook\.com$|(^|\.)fb\.com$|^fb\.watch$/i.test(u.hostname)) return null;
  u.protocol = 'https:';
  u.hostname = u.hostname.replace(/^(m|mbasic|web|touch|business)\./i, 'www.');
  return u;
}

// What kind of link this is and which IDs it already carries.
export function classify(u) {
  const parts = u.pathname.split('/').filter(Boolean);
  const q = k => u.searchParams.get(k);
  const p0 = (parts[0] || '').toLowerCase();
  if (/^fb\.watch$/i.test(u.hostname)) return { kind: 'share', video: true };
  if (p0 === 'share') return { kind: 'share', video: /^(v|r)$/i.test(parts[1] || '') };
  if (p0 === 'reel' || p0 === 'reels') return { kind: 'video', id: parts[1], reel: true };
  if (p0 === 'watch' && q('v')) return { kind: 'video', id: q('v') };
  const vi = parts.indexOf('videos');
  if (vi >= 0) {
    const id = parts.slice(vi + 1).reverse().find(s => isNum(s) || /^pfbid/i.test(s)) || q('v');
    const owner = vi > 0 ? parts.slice(0, vi).join('/') : null;
    return { kind: 'video', id, owner };
  }
  if (/^(story|permalink)\.php$/i.test(p0)) return { kind: 'post', page: q('id'), id: q('story_fbid') };
  const pi = parts.findIndex(s => s === 'posts' || s === 'permalink');
  if (pi > 0) {
    // /<page>/posts/<id> or, in Facebook's canonical form, /<page>/posts/<title-slug>/<id>
    const rest = parts.slice(pi + 1);
    const id = rest.find(s => isNum(s) || /^pfbid/i.test(s)) || rest[0];
    return { kind: 'post', page: parts.slice(0, pi).join('/'), id };
  }
  if (/^photo(\.php)?$/i.test(p0) && isNum(q('fbid'))) return { kind: 'photo', id: q('fbid') };
  return { kind: 'unknown' };
}

// Links that need no network request.
export function convertLocally(u) {
  const c = classify(u);
  if (c.kind === 'post' && isNum(c.id) && c.page) return postUrl(c.page, c.id);
  if (c.kind === 'photo') return `${OUT}/photo.php?fbid=${c.id}`;
  if (c.kind === 'video' && c.reel && isNum(c.id)) return `${OUT}/reel/${c.id}`; // reels stay reels
  if (c.kind === 'video' && isNum(c.id) && c.owner) return videoUrl(c.owner, c.id);
  return null;
}

// Unescape the ways Facebook hides URLs inside HTML / JSON.
const clean = html => html
  .replace(/\\\//g, '/')
  .replace(/&amp;/g, '&')
  .replace(/\\u0025/g, '%').replace(/\\u0026/g, '&').replace(/\\u003C/gi, '<').replace(/\\u003E/gi, '>').replace(/\\u003D/gi, '=');

function extractPost(html, page) {
  const t = clean(html);
  let m;
  const links = [...t.matchAll(/facebook\.com\/((?:groups\/)?[A-Za-z0-9.\-_]+)\/(?:posts|permalink)\/(\d{6,})/g)]
    .filter(x => !/^(plugins|share|login)$/i.test(x[1]));
  if (links.length) {
    const pick = (page && links.find(x => x[1].toLowerCase() === page.toLowerCase())) || links[0];
    return postUrl(pick[1], pick[2]);
  }
  if ((m = t.match(/story_fbid=(\d{6,})[^"'\s<]*?[&?]id=(\d+)/))) return postUrl(page || m[2], m[1]);
  if ((m = t.match(/[?&]id=(\d+)[^"'\s<]*?story_fbid=(\d{6,})/))) return postUrl(page || m[1], m[2]);
  if (!page) return null;
  if ((m = t.match(/story_fbid=(\d{6,})/))) return postUrl(page, m[1]);
  if ((m = t.match(/"post_id"\s*:\s*"\d+_(\d{6,})"/))) return postUrl(page, m[1]);
  if ((m = t.match(/"(?:top_level_post_id|post_id|story_fbid)"\s*:\s*"?(\d{6,})/))) return postUrl(page, m[1]);
  return null;
}

function extractVideo(html, id) {
  const t = clean(html);
  const links = [...t.matchAll(/facebook\.com\/([A-Za-z0-9.\-_]+)\/videos\/(?:[^\/"'\s<>?)]+\/)?(\d{6,})/g)]
    .filter(x => !/^(watch|plugins|share|reel)$/i.test(x[1]));
  const pick = (isNum(id) && links.find(x => x[2] === id)) || (!isNum(id) && links[0]);
  if (pick) return videoUrl(pick[1], pick[2]);
  if (isNum(id)) return null;
  const m = t.match(/(?:watch\/?\?v=|\/reel\/|"video_id"\s*:\s*"?)(\d{6,})/);
  return m ? videoUrl(null, m[1]) : null;
}

// A URL we can keep converting: not a share link, not a login wall, not unknown.
function usableTarget(raw, from) {
  let u = parseFb(raw);
  if (!u) return null;
  if (/\/login/.test(u.pathname)) {
    const next = u.searchParams.get('next');
    u = next ? parseFb(next) : null;
    if (!u) return null;
  }
  if (from && u.href === from) return null;
  const k = classify(u).kind;
  return k === 'share' || k === 'unknown' ? null : u;
}

// From a share page's HTML, find the post / video it points to.
function findTarget(html, shareHref) {
  const t = clean(html);
  const cands = [];
  for (const re of [
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)/i,
    /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical/i,
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:url/i,
    /^URL Source:\s*(\S+)/m,
  ]) { const m = t.match(re); if (m) cands.push(m[1]); }
  for (const m of t.matchAll(/[?&]next=([^&"'\s<>)\]]+)/g)) { try { cands.push(decodeURIComponent(m[1])); } catch {} }
  for (const m of t.matchAll(/https:\/\/(?:www|m|web)\.facebook\.com\/[^"'\s<>)\]]*(?:\/posts\/|\/videos\/|\/reel\/|permalink\.php|story\.php|\/watch\/?\?v=|photo\.php)[^"'\s<>)\]]*/g)) cands.push(m[0]);
  for (const c of cands) { const u = usableTarget(c, shareHref); if (u) return u; }
  return null;
}

async function getText(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}

// Fetch a Facebook page directly, then via Jina Reader, until accept(html) returns something.
async function viaSources(url, accept, headers = EMBED_HEADERS) {
  const sources = [
    ['direct', () => getText(url, headers)],
    ['Jina', () => getText('https://r.jina.ai/' + url, { 'X-Return-Format': 'html' })],
  ];
  const errors = [];
  for (const [name, load] of sources) {
    try {
      const found = accept(await load());
      if (found) return { found, via: name };
      errors.push(`${name}: nothing found`);
    } catch (e) {
      errors.push(`${name}: ${e.name === 'TimeoutError' ? 'timed out' : e.message}`);
    }
  }
  throw new ConvertError(errors.join('; '), 502);
}

// Follow a share link's HTTP redirects ourselves (browsers can't see them).
async function followRedirects(u) {
  let cur = u.href;
  for (let i = 0; i < 5; i++) {
    const r = await fetch(cur, { headers: NAV_HEADERS, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) {
      const next = new URL(loc, cur).href;
      const target = usableTarget(next, u.href);
      if (target) return target;
      cur = next;
      continue;
    }
    if (r.ok) return findTarget(await r.text(), u.href);
    throw new Error('HTTP ' + r.status);
  }
  return null;
}

// Convert a Facebook URL. Returns { url, how } with a tidy url; throws ConvertError.
export async function convert(raw) {
  const r = await resolve(raw);
  return { url: tidyUrl(r.url), how: r.how };
}

async function resolve(raw, hops = 0) {
  const u = typeof raw === 'string' ? parseFb(raw) : raw;
  if (!u) throw new ConvertError('Not a facebook.com URL.', 400);

  const local = convertLocally(u);
  if (local) return { url: local, how: 'Already numeric.' };

  const c = classify(u);

  if (c.kind === 'video') {
    try {
      const { found, via } = await viaSources(embedVideo(u.href), h => extractVideo(h, c.id));
      return { url: found, how: `Owner found via Facebook video embed (${via}).` };
    } catch {}
    // The reel / video page's own canonical link is /<owner>/videos/<title-slug>/<id>/.
    try {
      const { found, via } = await viaSources(u.href, h => {
        const t = findTarget(h, null);
        const v = t && classify(t);
        return v && v.kind === 'video' && v.id === c.id && v.owner ? videoUrl(v.owner, v.id) : null;
      }, NAV_HEADERS);
      return { url: found, how: `Owner found via the video page (${via}).` };
    } catch (e) {
      if (isNum(c.id)) return { url: videoUrl(null, c.id), how: 'Video ID is numeric; owner page not found, so this is the watch link.' };
      throw e;
    }
  }

  if (c.kind === 'share') {
    if (hops >= MAX_HOPS) throw new ConvertError('Too many redirects.');
    let target = null;
    const tried = [];
    try { target = await followRedirects(u); if (!target) tried.push('redirect: nothing found'); }
    catch (e) { tried.push(`redirect: ${e.name === 'TimeoutError' ? 'timed out' : e.message}`); }
    if (!target) {
      try { target = (await viaSources(u.href, h => findTarget(h, u.href), NAV_HEADERS)).found; }
      catch (e) { tried.push(e.message); }
    }
    if (target) {
      const r = await resolve(target, hops + 1);
      return { url: r.url, how: `Share link → ${tidyUrl(target.href)} → ${r.how}` };
    }
    try {
      const { found, via } = c.video
        ? await viaSources(embedVideo(u.href), h => extractVideo(h, null))
        : await viaSources(embedPost(u.href), h => extractPost(h, null));
      return { url: found, how: `Resolved via Facebook embed (${via}).` };
    } catch (e) {
      throw new ConvertError(`Share link: ${[...tried, 'embed: ' + e.message].join('; ')}`, 502);
    }
  }

  // pfbid posts (posts/pfbid…, story.php?story_fbid=pfbid…) and anything else
  const { found, via } = await viaSources(embedPost(u.href), h => extractPost(h, c.page));
  return { url: found, how: `Resolved via Facebook embed (${via}).` };
}
