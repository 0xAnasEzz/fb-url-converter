// The Worker's conversion (src/convert.js), against a fake Facebook: no network is used.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { convert, ConvertError } from '../src/convert.js';
import { useFetch, html, redirect, timeout, embedPost, embedVideo, jina } from './support/fake-fetch.js';

const SHARE = 'https://www.facebook.com/share/p/1AbCdEfGhJ/';
const SHARE_V = 'https://www.facebook.com/share/v/1KlMnOpQrS/';
const POST = 'https://www.facebook.com/facebook/posts/1754840243354655';
const POST_OUT = 'https://facebook.com/facebook/posts/1754840243354655';
const PFBID = 'https://www.facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal';
const REEL_OUT = 'https://facebook.com/reel/1031381833361986';
const WATCH = 'https://www.facebook.com/watch/?v=1031381833361986';
const VIDEO_OUT = 'https://facebook.com/facebook/videos/1031381833361986';

// Requests the Worker sends with redirect: 'manual' (following a share link itself).
const manual = url => (u, init) => u === url && init.redirect === 'manual';
const notManual = url => (u, init) => u === url && init.redirect !== 'manual';

const rejects = (p, status, message) => assert.rejects(p, e => {
  assert.ok(e instanceof ConvertError, 'a ConvertError');
  assert.equal(e.status, status);
  if (message instanceof RegExp) assert.match(e.message, message); else assert.equal(e.message, message);
  return true;
});

describe('input', () => {
  test('rejects links that are not Facebook (400), without fetching', async t => {
    const f = useFetch(t);
    for (const s of ['https://example.com/x', '', '   ', 'not a url'])
      await rejects(convert(s), 400, 'Not a facebook.com URL.');
    assert.equal(f.calls.length, 0);
  });

  test('converts already-numeric links without fetching', async t => {
    const f = useFetch(t);
    assert.deepEqual(await convert('m.facebook.com/facebook/posts/1754840243354655?__cft__[0]=x'), { url: POST_OUT, how: 'Already numeric.' });
    assert.deepEqual(await convert('https://www.facebook.com/reel/1031381833361986/?mibextid=x'), { url: REEL_OUT, how: 'Already numeric.' });
    assert.equal(f.calls.length, 0);
  });
});

describe('share links', () => {
  test('follow the redirect, as a browser opening the link would', async t => {
    const f = useFetch(t, [[manual(SHARE), redirect(POST + '/?rdid=abc&share_url=x')]]);
    assert.deepEqual(await convert(SHARE), {
      url: POST_OUT,
      how: `Share link → ${POST_OUT}/ → Already numeric.`,
    });
    // Facebook only answers share links with their redirect to browser-like navigation requests.
    const h = f.calls[0].headers;
    assert.equal(h.get('Sec-Fetch-Mode'), 'navigate');
    assert.equal(h.get('Sec-Fetch-Dest'), 'document');
    assert.match(h.get('User-Agent'), /Chrome/);
    assert.equal(f.calls.length, 1);
  });

  test('resolve a relative redirect against the share link', async t => {
    useFetch(t, [[manual(SHARE), redirect('/facebook/posts/1754840243354655/')]]);
    assert.equal((await convert(SHARE)).url, POST_OUT);
  });

  test('follow a chain of redirects through other share links', async t => {
    const mid = 'https://m.facebook.com/share/p/1AbCdEfGhJ/';
    useFetch(t, [
      [manual(SHARE), redirect(mid, 301)],
      [manual(mid), redirect(POST, 302)],
    ]);
    assert.equal((await convert(SHARE)).url, POST_OUT);
  });

  test('read the target from a login redirect\'s next= parameter', async t => {
    useFetch(t, [[manual(SHARE), redirect('https://www.facebook.com/login/?next=' + encodeURIComponent(POST))]]);
    assert.equal((await convert(SHARE)).url, POST_OUT);
  });

  test('read the target from the share page itself when it does not redirect', async t => {
    const pages = {
      'canonical link': `<link rel="canonical" href="${POST}/">`,
      'canonical, attributes swapped': `<link href="${POST}/" rel="canonical">`,
      'og:url': `<meta property="og:url" content="${POST}">`,
      'og:url, attributes swapped': `<meta content="${POST}" property="og:url">`,
      'a login link with next=': `<a href="/login/?next=${encodeURIComponent(POST)}">Log in</a>`,
      'a plain link in the page': `<a href="https://m.facebook.com/facebook/posts/1754840243354655">post</a>`,
      'escaped JSON': `{"url":"https:\\/\\/www.facebook.com\\/facebook\\/posts\\/1754840243354655"}`,
    };
    for (const [name, page] of Object.entries(pages)) {
      await t.test(name, async t => {
        useFetch(t, [[manual(SHARE), html(page)]]);
        assert.equal((await convert(SHARE)).url, POST_OUT);
      });
    }
  });

  test('skip candidates that are share links, unknown pages or the link itself', async t => {
    useFetch(t, [[manual(SHARE), html(
      `<link rel="canonical" href="${SHARE}">` +
      `<meta property="og:url" content="https://www.facebook.com/facebook">` +
      `<a href="${POST}">post</a>`,
    )]]);
    assert.equal((await convert(SHARE)).url, POST_OUT);
  });

  test('a video share link leads to a reel, which stays a reel', async t => {
    useFetch(t, [[manual(SHARE_V), redirect('https://www.facebook.com/reel/1031381833361986/?s=x')]]);
    assert.deepEqual(await convert(SHARE_V), {
      url: REEL_OUT,
      how: `Share link → ${REEL_OUT}/ → Already numeric.`,
    });
  });

  test('a target that still needs a lookup is converted in turn', async t => {
    useFetch(t, [
      [manual(SHARE), redirect(PFBID)],
      [embedPost(PFBID), html('<a href="https:\\/\\/www.facebook.com\\/facebook\\/posts\\/1754840243354655">')],
    ]);
    assert.deepEqual(await convert(SHARE), {
      url: POST_OUT,
      how: `Share link → https://facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal → Resolved via Facebook embed (direct).`,
    });
  });

  test('fb.watch links are share links too', async t => {
    const FBW = 'https://fb.watch/aBcDeF/';
    useFetch(t, [
      [manual(FBW), redirect(WATCH)],
      [embedVideo(WATCH), html('<a href="https://www.facebook.com/facebook/videos/1031381833361986/">')],
    ]);
    assert.equal((await convert(FBW)).url, VIDEO_OUT);
  });

  test('when the redirect fails, read the share page directly, then through Jina', async t => {
    const f = useFetch(t, [
      [manual(SHARE), html('', 400)],
      [notManual(SHARE), html('', 400)],
      [jina(SHARE), html(`Title: Facebook\nURL Source: ${POST}\n`)],
    ]);
    assert.equal((await convert(SHARE)).url, POST_OUT);
    assert.deepEqual(f.calls.map(c => c.url), [SHARE, SHARE, jina(SHARE)]);
    assert.equal(f.calls[2].headers.get('X-Return-Format'), 'html');
  });

  test('when nothing points anywhere, fall back to the post embed', async t => {
    useFetch(t, [
      [SHARE, html('<html>nothing here</html>')],
      [embedPost(SHARE), html(`<a href="${POST}">`)],
    ]);
    assert.deepEqual(await convert(SHARE), { url: POST_OUT, how: 'Resolved via Facebook embed (direct).' });
  });

  test('…or the video embed, for video share links', async t => {
    useFetch(t, [
      [SHARE_V, html('<html>nothing here</html>')],
      [embedVideo(SHARE_V), html('<a href="https://www.facebook.com/facebook/videos/1031381833361986">')],
    ]);
    assert.deepEqual(await convert(SHARE_V), { url: VIDEO_OUT, how: 'Resolved via Facebook embed (direct).' });
  });

  test('stop following redirects after 5 hops', async t => {
    let n = 0;
    const f = useFetch(t, [[(u, init) => init.redirect === 'manual', () => redirect(`https://www.facebook.com/share/p/loop${++n}/`)]]);
    await rejects(convert(SHARE), 502, /^Share link: redirect: nothing found; /);
    assert.equal(f.calls.filter(c => c.init.redirect === 'manual').length, 5);
  });

  test('report every attempt when all of them fail (502)', async t => {
    useFetch(t);
    await rejects(convert(SHARE), 502,
      'Share link: redirect: HTTP 404; direct: HTTP 404; Jina: HTTP 404; embed: direct: HTTP 404; Jina: HTTP 404');
  });

  test('report timeouts as such', async t => {
    useFetch(t, [[() => true, timeout()]]);
    await rejects(convert(SHARE), 502,
      'Share link: redirect: timed out; direct: timed out; Jina: timed out; embed: direct: timed out; Jina: timed out');
  });
});

describe('pfbid posts and other links', () => {
  test('read the numeric ID from the post embed, sent as an embedded frame', async t => {
    const f = useFetch(t, [[embedPost(PFBID), html(`<a href="${POST}">`)]]);
    assert.deepEqual(await convert(PFBID), { url: POST_OUT, how: 'Resolved via Facebook embed (direct).' });
    assert.equal(f.calls[0].headers.get('Sec-Fetch-Dest'), 'iframe');
  });

  test('fall back to Jina when the direct embed has nothing', async t => {
    useFetch(t, [
      [embedPost(PFBID), html('<html></html>')],
      [jina(embedPost(PFBID)), html(`<a href="${POST}">`)],
    ]);
    assert.deepEqual(await convert(PFBID), { url: POST_OUT, how: 'Resolved via Facebook embed (Jina).' });
  });

  test('say what each source answered when both fail (502)', async t => {
    useFetch(t, [
      [embedPost(PFBID), html('<html></html>')],
      [jina(embedPost(PFBID)), html('', 429)],
    ]);
    await rejects(convert(PFBID), 502, 'direct: nothing found; Jina: HTTP 429');
  });

  test('find the ID in each form the embed may carry it', async t => {
    const forms = {
      'the post\'s own link, preferred over other pages': [`<a href="https://www.facebook.com/other/posts/111111111">` + `<a href="https://www.facebook.com/Facebook/posts/1754840243354655">`, 'https://facebook.com/Facebook/posts/1754840243354655'],
      'a permalink link': [`<a href="https://www.facebook.com/facebook/permalink/1754840243354655/">`, POST_OUT],
      'a group post link': [`<a href="https://www.facebook.com/groups/fbgroup/posts/1754840243354655">`, 'https://facebook.com/groups/fbgroup/posts/1754840243354655'],
      'story_fbid then id (HTML-escaped)': [`story.php?story_fbid=1754840243354655&amp;id=20531316728`, POST_OUT],
      'id then story_fbid': [`permalink.php?id=20531316728&story_fbid=1754840243354655`, POST_OUT],
      'story_fbid alone': [`"story_fbid=1754840243354655"`, POST_OUT],
      'a post_id in JSON': [`{"post_id":"20531316728_1754840243354655"}`, POST_OUT],
      'a top_level_post_id in JSON': [`{"top_level_post_id":"1754840243354655"}`, POST_OUT],
    };
    for (const [name, [page, want]] of Object.entries(forms)) {
      await t.test(name, async t => {
        useFetch(t, [[embedPost(PFBID), html(page)]]);
        assert.equal((await convert(PFBID)).url, want);
      });
    }
  });

  test('ignore links to plugins, share and login pages', async t => {
    useFetch(t, [[embedPost(PFBID), html(
      '<a href="https://www.facebook.com/plugins/posts/222222222">' +
      '<a href="https://www.facebook.com/share/posts/333333333">' +
      `<a href="${POST}">`,
    )]]);
    assert.equal((await convert(PFBID)).url, POST_OUT);
  });

  test('unescape \\u0025-style escapes, and use the id= page when the link has none', async t => {
    useFetch(t, [
      [manual(SHARE), html('<html></html>')],
      [embedPost(SHARE), html('story.php?story_fbid=1754840243354655\\u0026id=20531316728')],
    ]);
    assert.equal((await convert(SHARE)).url, 'https://facebook.com/20531316728/posts/1754840243354655');
  });

  test('other unknown links go through the post embed too', async t => {
    const GROUP = 'https://www.facebook.com/groups/fbgroup/';
    useFetch(t, [[embedPost(GROUP), html('<a href="https://www.facebook.com/groups/fbgroup/posts/1754840243354655">')]]);
    assert.equal((await convert(GROUP)).url, 'https://facebook.com/groups/fbgroup/posts/1754840243354655');
  });
});

describe('videos', () => {
  test('find the owner page in the video embed', async t => {
    useFetch(t, [[embedVideo(WATCH), html(
      '<a href="https://www.facebook.com/watch/videos/1031381833361986">' +     // not an owner
      '<a href="https://www.facebook.com/other/videos/999999999">' +           // another video
      '<a href="https://www.facebook.com/facebook/videos/1031381833361986/">',
    )]]);
    assert.deepEqual(await convert(WATCH), { url: VIDEO_OUT, how: 'Owner found via Facebook video embed (direct).' });
  });

  test('else read the owner from the video page\'s canonical link', async t => {
    const f = useFetch(t, [
      [WATCH, html('<link rel="canonical" href="https://www.facebook.com/facebook/videos/some-title/1031381833361986/">')],
    ]);
    assert.deepEqual(await convert(WATCH), { url: VIDEO_OUT, how: 'Owner found via the video page (direct).' });
    assert.equal(f.calls.find(c => c.url === WATCH).headers.get('Sec-Fetch-Mode'), 'navigate');
  });

  test('ignore a canonical link to a different video', async t => {
    useFetch(t, [[WATCH, html('<link rel="canonical" href="https://www.facebook.com/facebook/videos/1111111111/">')]]);
    assert.equal((await convert(WATCH)).url, 'https://facebook.com/watch/?v=1031381833361986');
  });

  test('fall back to the watch link when no owner is found', async t => {
    useFetch(t);
    assert.deepEqual(await convert(WATCH), {
      url: 'https://facebook.com/watch/?v=1031381833361986',
      how: 'Video ID is numeric; owner page not found, so this is the watch link.',
    });
  });

  test('a pfbid video ID takes the first owner link in the embed', async t => {
    const V = 'https://www.facebook.com/facebook/videos/pfbid0AbCdEf/';
    useFetch(t, [[embedVideo(V), html('<a href="https://www.facebook.com/facebook/videos/1031381833361986">')]]);
    assert.equal((await convert(V)).url, VIDEO_OUT);
  });

  test('a pfbid video with no owner found fails (502)', async t => {
    useFetch(t);
    await rejects(convert('https://www.facebook.com/facebook/videos/pfbid0AbCdEf/'), 502, 'direct: HTTP 404; Jina: HTTP 404');
  });
});
