// The Worker's HTTP API (src/worker.js): routes, CORS, errors and the one-day cache.
// Cloudflare's cache is replaced by an in-memory one, and Facebook by a fake fetch.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { useFetch, html, embedPost } from './support/fake-fetch.js';

const BASE = 'https://fb-url-converter.example.workers.dev';
const PFBID = 'https://www.facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal';
const POST_OUT = 'https://facebook.com/facebook/posts/1754840243354655';

// caches.default, as the Workers runtime provides it.
let store;
beforeEach(() => {
  store = new Map();
  globalThis.caches = {
    default: {
      async match(req) { const r = store.get(req.url); return r && r.clone(); },
      async put(req, res) { store.set(req.url, res.clone()); },
    },
  };
});

// Calls the Worker like the runtime would, and waits for its background work (cache writes).
async function call(path, init) {
  const pending = [];
  const res = await worker.fetch(new Request(BASE + path, init), {}, { waitUntil: p => pending.push(p) });
  await Promise.all(pending);
  const text = await res.text();
  let body = text;
  try { body = JSON.parse(text); } catch {}
  return { res, body };
}
const convertPath = url => '/convert?url=' + encodeURIComponent(url);

function assertApiHeaders(res) {
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
}

test('GET /convert answers with the converted link', async t => {
  useFetch(t);
  const input = 'https://www.facebook.com/story.php?story_fbid=1754840243354655&id=20531316728';
  const { res, body } = await call(convertPath(input));
  assert.equal(res.status, 200);
  assertApiHeaders(res);
  assert.equal(res.headers.get('Cache-Control'), 'no-store'); // browsers must not keep answers
  assert.deepEqual(body, { ok: true, input, url: 'https://facebook.com/20531316728/posts/1754840243354655', how: 'Already numeric.' });
});

test('/convert/ with a trailing slash works too', async t => {
  useFetch(t);
  const { res } = await call('/convert/?url=' + encodeURIComponent('facebook.com/facebook/posts/1754840243354655'));
  assert.equal(res.status, 200);
});

test('a missing ?url= is a 400', async () => {
  for (const path of ['/convert', '/convert?url=']) {
    const { res, body } = await call(path);
    assert.equal(res.status, 400);
    assertApiHeaders(res);
    assert.deepEqual(body, { ok: false, error: 'Missing ?url= parameter.' });
  }
});

test('a link that is not Facebook is a 400', async t => {
  useFetch(t);
  const { res, body } = await call(convertPath('https://example.com'));
  assert.equal(res.status, 400);
  assert.deepEqual(body, { ok: false, input: 'https://example.com', error: 'Not a facebook.com URL.' });
});

test('a failed lookup is a 502 with the reasons', async t => {
  useFetch(t);
  const { res, body } = await call(convertPath(PFBID));
  assert.equal(res.status, 502);
  assertApiHeaders(res);
  assert.deepEqual(body, { ok: false, input: PFBID, error: 'direct: HTTP 404; Jina: HTTP 404' });
});

test('other methods are refused with 405', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const { res, body } = await call(convertPath(PFBID), { method });
    assert.equal(res.status, 405);
    assert.deepEqual(body, { ok: false, error: 'Use GET /convert?url=…' });
  }
});

test('CORS preflight (OPTIONS) is answered, so any page can call the API', async () => {
  const { res, body } = await call(convertPath(PFBID), { method: 'OPTIONS' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(res.headers.get('Access-Control-Allow-Headers'), '*');
  assert.equal(body, '');
});

test('any other path is a 404 (the page itself is served as a static asset, before the Worker)', async () => {
  for (const path of ['/', '/api', '/convertx']) {
    const { res, body } = await call(path);
    assert.equal(res.status, 404);
    assert.equal(body, 'not found');
  }
});

test('successful lookups are cached for a day and served from the cache', async t => {
  const f = useFetch(t, [[embedPost(PFBID), html(`<a href="${POST_OUT}">`)]]);
  const first = await call(convertPath(PFBID));
  assert.equal(first.body.url, POST_OUT);
  assert.equal(f.calls.length, 1);

  // One entry, kept for a day, keyed on a versioned cache address.
  assert.equal(store.size, 1);
  const [[key, cached]] = store;
  assert.match(key, /^https:\/\/cache\.fb-url-converter\/v\d+\/convert\?url=/);
  assert.equal(cached.headers.get('Cache-Control'), 'public, max-age=86400');

  // The same link again (even with spaces around it) comes from the cache, without a lookup.
  const second = await call('/convert?url=' + encodeURIComponent(`  ${PFBID}  `));
  assert.equal(f.calls.length, 1);
  assert.equal(second.res.status, 200);
  assert.equal(second.res.headers.get('Cache-Control'), 'no-store');
  assert.equal(second.body.url, POST_OUT);
});

test('failures are not cached, so a retry looks the link up again', async t => {
  const f = useFetch(t);
  await call(convertPath(PFBID));
  await call(convertPath(PFBID));
  assert.equal(store.size, 0);
  assert.equal(f.calls.length, 4); // direct + Jina, twice
});

test('a failing cache write does not hold up or spoil the answer', async t => {
  useFetch(t);
  globalThis.caches.default.put = async () => { throw new Error('cache down'); };
  const pending = [];
  const res = await worker.fetch(new Request(BASE + convertPath('facebook.com/facebook/posts/1754840243354655')), {},
    { waitUntil: p => pending.push(p.catch(() => 'failed')) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).url, POST_OUT);
  assert.deepEqual(await Promise.all(pending), ['failed']); // the write ran in the background
});
