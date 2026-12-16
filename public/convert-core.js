// Conversion rules shared by the page (public/index.html) and the Worker (src/convert.js).
// Everything here works without a network request. The page loads this file as
// /convert-core.js; the Worker bundles it at build time.

export const FB = 'https://www.facebook.com'; // for fetching Facebook pages and "Open on Facebook" links
export const OUT = 'https://facebook.com';    // converted links use facebook.com, without www.

// Converted links keep only the query parameters that identify the content; anything
// else (tracking such as __cft__, mibextid, rdid…) is dropped.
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

export const isNum = s => /^\d{5,}$/.test(s || '');
export const postUrl = (page, id) => `${OUT}/${page}/posts/${id}`;
export const videoUrl = (owner, id) => owner ? `${OUT}/${owner}/videos/${id}` : `${OUT}/watch/?v=${id}`;
export const embedPost = href => `${FB}/plugins/post.php?href=${encodeURIComponent(href)}&show_text=true&width=500`;
export const embedVideo = href => `${FB}/plugins/video.php?href=${encodeURIComponent(href)}&show_text=true&width=500`;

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
