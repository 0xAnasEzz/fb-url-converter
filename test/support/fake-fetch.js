// A stand-in for fetch(), so the Worker's lookups can be tested without Facebook or Jina.
// Each route is [match, reply]: match is a URL string, a RegExp, or (url, init) => boolean;
// reply is a Response, an HTML string, an Error to throw, or (url, init) => one of those.
// Anything unmatched answers 404, as a missing page would.

export const html = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html' } });
export const redirect = (location, status = 302) => new Response(null, { status, headers: { Location: location } });
export const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

export function fakeFetch(routes = []) {
  const calls = [];
  async function fetch(input, init = {}) {
    const url = String(input);
    calls.push({ url, init, headers: new Headers(init.headers) });
    for (const [match, reply] of routes) {
      const hit = typeof match === 'string' ? url === match : match instanceof RegExp ? match.test(url) : match(url, init);
      if (!hit) continue;
      const r = typeof reply === 'function' ? await reply(url, init) : reply;
      if (r instanceof Error) throw r;
      return r instanceof Response ? r : html(r);
    }
    return html('not found', 404);
  }
  fetch.calls = calls;
  return fetch;
}

// Installs a fake fetch for one test and puts the real one back afterwards.
export function useFetch(t, routes) {
  const real = globalThis.fetch;
  const fake = fakeFetch(routes);
  globalThis.fetch = fake;
  t.after(() => { globalThis.fetch = real; });
  return fake;
}

// Facebook's embed and Jina addresses, as the Worker builds them.
export const embedPost = href => `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(href)}&show_text=true&width=500`;
export const embedVideo = href => `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(href)}&show_text=true&width=500`;
export const jina = url => 'https://r.jina.ai/' + url;
