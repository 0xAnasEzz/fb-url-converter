// The page (public/index.html) in a real browser: every feature, with /convert faked.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, open, ok, fail, sleep, text, texts, attr, clipboard, setClipboard } from './support/page.js';

const POST_OUT = 'https://facebook.com/facebook/posts/1754840243354655';
const PFBID = 'https://www.facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal';
const SHARE = 'https://www.facebook.com/share/p/1AbCdEfGhJ/';
const REEL = 'https://m.facebook.com/reel/1031381833361986/?mibextid=wwXIfr';
const STORY = 'https://www.facebook.com/story.php?story_fbid=1754840243354655&id=20531316728';
const enc = encodeURIComponent;

let browser, server;
before(async () => { [browser, server] = await Promise.all([launch(), serve()]); });
after(async () => { await browser?.close(); await server?.close(); });
const go = (t, opts) => open(t, browser, server.url, opts);

// Type a link into the one-link box and press Enter.
async function enter(page, s) { await page.fill('#url', s); await page.press('#url', 'Enter'); }
const result = page => page.locator('#out1 .card').waitFor();

describe('theme', () => {
  test('starts on the system\'s theme', async t => {
    for (const scheme of ['light', 'dark']) {
      const { page } = await go(t, { colorScheme: scheme });
      assert.equal(await attr(page, 'html', 'data-theme'), scheme);
      assert.equal(await attr(page, `#theme [data-theme="${scheme}"]`, 'aria-pressed'), 'true');
      assert.equal(await attr(page, 'meta[name="theme-color"]', 'content'), scheme === 'dark' ? '#1C1C1D' : '#F2F4F7');
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), scheme === 'dark' ? 'rgb(28, 28, 29)' : 'rgb(242, 244, 247)');
    }
  });

  test('a choice is applied, animated, and kept after a reload', async t => {
    const { page } = await go(t, { colorScheme: 'dark' });
    await page.click('#theme [data-theme="light"]');
    assert.equal(await attr(page, 'html', 'data-theme'), 'light');
    assert.equal(await attr(page, '#theme [data-theme="light"]', 'aria-pressed'), 'true');
    assert.equal(await attr(page, '#theme [data-theme="dark"]', 'aria-pressed'), 'false');
    assert.equal(await attr(page, 'meta[name="theme-color"]', 'content'), '#F2F4F7');
    assert.match(await attr(page, '.knob', 'class'), /\bbump\b/);
    await page.reload();
    assert.equal(await attr(page, 'html', 'data-theme'), 'light');
  });

  test('follows the system when it switches, until a choice is made', async t => {
    const { page } = await go(t, { colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.click('#theme [data-theme="light"]');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await sleep(100);
    assert.equal(await attr(page, 'html', 'data-theme'), 'light');
  });

  test('an old "System" setting is treated as no choice', async t => {
    const { page } = await go(t, { colorScheme: 'dark', storage: { theme: '' } });
    assert.equal(await attr(page, 'html', 'data-theme'), 'dark');
  });
});

describe('one link', () => {
  test('shows example links until there is a result', async t => {
    const { page } = await go(t);
    assert.deepEqual(await texts(page, '#out1 .examples button'), ['pfbid post', 'Reel', 'story.php']);
  });

  test('a link with a numeric ID converts on the device, with no lookup', async t => {
    const { page, calls } = await go(t);
    await page.click('[data-example*="story.php"]');
    await result(page);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/20531316728/posts/1754840243354655');
    assert.equal(await text(page, '#out1 .url mark'), '1754840243354655');            // the ID is highlighted
    assert.match(await page.innerHTML('#out1 .url'), /facebook\.com\/<wbr>/);          // wraps after slashes
    assert.equal(await text(page, '#out1 .status span'), 'Converted on your device');
    assert.deepEqual(await texts(page, '#out1 .chip'), ['story.php → /posts/', 'Plain facebook.com']);
    assert.equal(await text(page, '#out1 dd.raw span'), STORY);
    assert.equal(await text(page, '#out1 dd:not(.raw)'), 'Already numeric, so it was rewritten on your device.');
    assert.equal(await attr(page, '#out1 a.a3', 'href'), 'https://facebook.com/20531316728/posts/1754840243354655');
    assert.equal(await attr(page, '#out1 a.a3', 'target'), '_blank');
    assert.equal(await page.inputValue('#url'), STORY);
    assert.equal(calls.length, 0);
  });

  test('other links are looked up, with a progress card meanwhile', async t => {
    const { page, calls } = await go(t, {
      api: () => ({ ...ok('https://www.facebook.com/facebook/posts/1754840243354655?__cft__=x'), delay: 600 }),
    });
    await page.click('[data-example*="pfbid"]');
    await page.locator('#out1 .bar').waitFor();
    assert.equal(await text(page, '#out1 .card b'), 'Looking it up on Facebook…');
    assert.equal(await text(page, '#go'), 'Converting…');
    assert.equal(await attr(page, '#go', 'aria-busy'), 'true');
    assert.equal(await page.isDisabled('#go'), false); // a new link can still be sent

    await page.locator('#out1 .url').waitFor();
    assert.deepEqual([...calls], [PFBID]);
    assert.equal(await text(page, '#out1 .url'), POST_OUT);                            // tidied by the page too
    assert.equal(await text(page, '#out1 .status span'), 'Looked up on Facebook');
    assert.equal(await text(page, '#out1 dd:not(.raw)'), 'Resolved via Facebook embed (direct).');
    assert.deepEqual(await texts(page, '#out1 .chip'), ['pfbid → numeric ID', 'Plain facebook.com']);
    assert.equal(await text(page, '#go'), 'Convert');
    assert.equal(await attr(page, '#go', 'aria-busy'), 'false');
  });

  test('the Convert button and the Enter key both convert', async t => {
    const { page } = await go(t);
    await page.fill('#url', REEL);
    await page.click('#go');
    await result(page);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/reel/1031381833361986');
    await enter(page, STORY);
    await page.waitForFunction(() => document.querySelector('#out1 .url')?.textContent.includes('/posts/'));
  });

  test('links without a scheme or from m./web./mbasic. are accepted', async t => {
    const { page } = await go(t);
    for (const s of ['facebook.com/facebook/posts/1754840243354655', 'web.facebook.com/facebook/posts/1754840243354655', 'mbasic.facebook.com/facebook/posts/1754840243354655']) {
      await enter(page, s);
      await page.waitForFunction(s => document.querySelector('#out1 dd.raw span')?.textContent === s, s);
      assert.equal(await text(page, '#out1 .url'), POST_OUT);
    }
  });

  test('tags say what changed', async t => {
    const cases = [
      ['facebook.com/facebook/posts/1754840243354655', null, ['Already clean']],
      [REEL, null, ['Plain facebook.com', 'Tracking removed']],
      [SHARE + '?mibextid=x', ok(POST_OUT), ['Share link followed', 'Tracking removed']],
      ['https://www.facebook.com/watch/?v=1031381833361986', ok('https://facebook.com/facebook/videos/1031381833361986'), ['Owner page added', 'Plain facebook.com']],
      ['https://www.facebook.com/permalink.php?story_fbid=1754840243354655&id=20531316728', null, ['permalink.php → /posts/', 'Plain facebook.com']],
    ];
    for (const [input, answer, want] of cases) {
      const { page } = await go(t, { api: () => answer });
      await enter(page, input);
      await result(page);
      assert.deepEqual(await texts(page, '#out1 .chip'), want, input);
    }
  });

  test('a link that is not Facebook gets an error, with no lookup', async t => {
    const { page, calls } = await go(t);
    await enter(page, 'https://example.com/post/1');
    await page.locator('#out1 .card.err').waitFor();
    assert.equal(await text(page, '#out1 .err-title'), 'Couldn’t convert this link');
    assert.match(await text(page, '#out1 .card.err'), /This isn’t a facebook\.com link\./);
    assert.equal(await page.locator('#out1 .card.err a').count(), 0);
    assert.equal(calls.length, 0);
  });

  test('a failed lookup shows the reason and an Open on Facebook link that suits the link', async t => {
    const cases = [
      [SHARE, SHARE],
      [PFBID, `https://www.facebook.com/plugins/post.php?href=${enc(PFBID)}&show_text=true&width=500`],
      ['https://www.facebook.com/facebook/videos/pfbid0AbC/', `https://www.facebook.com/plugins/video.php?href=${enc('https://www.facebook.com/facebook/videos/pfbid0AbC/')}&show_text=true&width=500`],
    ];
    for (const [input, open] of cases) {
      const { page } = await go(t, { api: () => fail('direct: nothing found; Jina: HTTP 429') });
      await enter(page, input);
      await page.locator('#out1 .card.err').waitFor();
      assert.match(await text(page, '#out1 .card.err'), /direct: nothing found; Jina: HTTP 429/);
      assert.equal(await attr(page, '#out1 .card.err a', 'href'), open, input);
      assert.equal(await page.isDisabled('#go'), false);
    }
  });

  test('a server that can\'t be reached is reported plainly', async t => {
    const { page } = await go(t, { api: () => 'abort' });
    await enter(page, PFBID);
    await page.locator('#out1 .card.err').waitFor();
    assert.match(await text(page, '#out1 .card.err'), /Could not reach the server\./);
  });

  test('an empty box does nothing but focus the box', async t => {
    const { page } = await go(t);
    await page.click('#go');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'url');
    assert.equal(await page.locator('#out1 .examples').count(), 1);
  });

  test('the link is picked out of surrounding text (the apps\' share text)', async t => {
    const { page } = await go(t);
    await enter(page, `Look at this! ${REEL}, it's great`);
    await result(page);
    assert.equal(await page.inputValue('#url'), REEL);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/reel/1031381833361986');
  });

  test('several links in the one-link box switch to Several links', async t => {
    const { page } = await go(t);
    await enter(page, `${REEL} ${STORY}`);
    await page.locator('#outB .slot.ok').nth(1).waitFor();
    assert.equal(await page.isVisible('#batch'), true);
    assert.equal(await page.isVisible('#one'), false);
    assert.equal(await page.inputValue('#list'), `${REEL}\n${STORY}`);
  });

  test('the clear button empties the box, brings back the examples and drops a pending lookup', async t => {
    const { page } = await go(t, { api: () => ({ ...ok(POST_OUT), delay: 400 }) });
    assert.equal(await page.isVisible('#clear'), false);
    await page.fill('#url', PFBID);
    assert.equal(await page.isVisible('#clear'), true);
    await page.press('#url', 'Enter');
    await page.locator('#out1 .bar').waitFor();
    await page.click('#clear');
    assert.equal(await page.inputValue('#url'), '');
    assert.equal(await page.isVisible('#clear'), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'url');
    assert.equal(await page.locator('#out1 .examples').count(), 1);
    assert.equal(await text(page, '#go'), 'Convert');
    await sleep(700); // the lookup answers after being dropped
    assert.equal(await page.locator('#out1 .card').count(), 0);
  });

  test('a newer link wins over a slower earlier lookup', async t => {
    const { page } = await go(t, { api: () => ({ ...ok('https://facebook.com/facebook/posts/9999999999'), delay: 500 }) });
    await enter(page, PFBID);
    await page.locator('#out1 .bar').waitFor();
    await enter(page, REEL);
    await sleep(800);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/reel/1031381833361986');
  });

  test('the Paste button pastes the clipboard and converts it', async t => {
    const { page } = await go(t);
    await setClipboard(page, `  Check this ${REEL}  `);
    await page.click('#paste');
    await result(page);
    assert.equal(await page.inputValue('#url'), REEL);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/reel/1031381833361986');
  });

  test('the Paste button with an empty clipboard just focuses the box', async t => {
    const { page } = await go(t);
    await setClipboard(page, '');
    await page.click('#paste');
    await page.waitForFunction(() => document.activeElement.id === 'url');
    assert.equal(await page.locator('#out1 .card').count(), 0);
  });

  test('pasting into the box converts straight away; typing does not', async t => {
    const { page } = await go(t);
    await page.type('#url', 'facebook.com/facebook/posts/1754840243354655');
    await sleep(150);
    assert.equal(await page.locator('#out1 .card').count(), 0);
    await page.fill('#url', '');
    await setClipboard(page, REEL);
    await page.focus('#url');
    await page.keyboard.press('Control+V');
    await result(page);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/reel/1031381833361986');
  });

  test('?url= converts straight away, in One link mode', async t => {
    const { page } = await go(t, { path: '/?url=' + enc(STORY), storage: { mode: 'batch' } });
    await result(page);
    assert.equal(await page.isVisible('#one'), true);
    assert.equal(await page.inputValue('#url'), STORY);
    assert.equal(await text(page, '#out1 .url'), 'https://facebook.com/20531316728/posts/1754840243354655');
  });

  test('a result below the fold is scrolled into view', async t => {
    const { page } = await go(t, { viewport: { width: 375, height: 420 } });
    await enter(page, STORY);
    await result(page);
    await page.waitForFunction(() => document.querySelector('#out1 .card').getBoundingClientRect().bottom <= innerHeight + 1);
  });
});

describe('share, copy and open', () => {
  test('where the browser has a share menu, Share is the main button and shares the link', async t => {
    const { page } = await go(t, { share: 'ok' });
    await enter(page, STORY);
    await result(page);
    assert.deepEqual(await texts(page, '#out1 .acts > *'), ['Share', 'Copy', 'Open']);
    assert.match(await attr(page, '#out1 [data-share]', 'class'), /\bprimary\b/);
    assert.doesNotMatch(await attr(page, '#out1 [data-copy]', 'class'), /\bprimary\b/);
    await page.click('#out1 [data-share]');
    assert.deepEqual(await page.evaluate(() => window.__shared), [{ url: 'https://facebook.com/20531316728/posts/1754840243354655' }]);
  });

  test('without a share menu, Copy is the main button', async t => {
    const { page } = await go(t, { share: false });
    await enter(page, STORY);
    await result(page);
    assert.deepEqual(await texts(page, '#out1 .acts > *'), ['Copy', 'Open']);
    assert.match(await attr(page, '#out1 [data-copy]', 'class'), /\bprimary\b/);
  });

  test('Copy copies the clean link, says Copied, then goes back', async t => {
    const { page } = await go(t);
    await enter(page, STORY);
    await result(page);
    await page.click('#out1 .acts [data-copy]');
    assert.equal(await clipboard(page), 'https://facebook.com/20531316728/posts/1754840243354655');
    assert.equal(await text(page, '#out1 .acts [data-copy]'), 'Copied');
    await page.waitForFunction(() => document.getElementById('sr').textContent === 'Copied'); // for screen readers
    await sleep(1700);
    assert.equal(await text(page, '#out1 .acts [data-copy]'), 'Copy');
  });

  test('Share keeps sharing on every click, never copying in its place', async t => {
    const { page } = await go(t, { share: 'ok' });
    await enter(page, STORY);
    await result(page);
    await setClipboard(page, 'before');
    for (let i = 0; i < 3; i++) { await page.click('#out1 [data-share]'); await sleep(50); }
    assert.equal(await page.evaluate(() => window.__shared.length), 3);
    assert.equal(await text(page, '#out1 [data-share]'), 'Share');
    assert.equal(await clipboard(page), 'before');
  });

  test('clicks while the share menu is open are ignored', async t => {
    const { page } = await go(t, { share: 'slow' });
    await enter(page, STORY);
    await result(page);
    await setClipboard(page, 'before');
    await page.click('#out1 [data-share]');
    await page.click('#out1 [data-share]');
    await sleep(500);
    assert.equal(await page.evaluate(() => window.__shareCalls), 1);
    await page.click('#out1 [data-share]'); // once it closed, Share works again
    await sleep(500);
    assert.equal(await page.evaluate(() => window.__shared.length), 2);
    assert.equal(await text(page, '#out1 [data-share]'), 'Share');
    assert.equal(await clipboard(page), 'before');
  });

  test('cancelling, or a share still open elsewhere, changes nothing; a refused share says so', async t => {
    for (const [mode, label] of [['abort', 'Share'], ['busy', 'Share'], ['fail', 'Couldn’t share']]) {
      const { page } = await go(t, { share: mode });
      await enter(page, STORY);
      await result(page);
      await setClipboard(page, 'before');
      await page.click('#out1 [data-share]');
      await sleep(100);
      assert.equal(await text(page, '#out1 [data-share]'), label, mode);
      assert.equal(await clipboard(page), 'before', mode); // nothing copied in its place
      if (mode === 'fail') {
        assert.match(await attr(page, '#out1 [data-share]', 'title'), /Couldn’t share: Not allowed/);
        await sleep(1600);
        assert.equal(await text(page, '#out1 [data-share]'), 'Share');
      }
    }
  });

  test('Details has the original link with its own copy button', async t => {
    const { page } = await go(t);
    await enter(page, STORY);
    await result(page);
    assert.equal(await page.isVisible('#out1 dd.raw'), false);
    await page.click('#out1 summary');
    await page.click('#out1 dd.raw .mini');
    assert.equal(await clipboard(page), STORY);
  });

  test('on a phone, Open shrinks to an icon', async t => {
    const { page } = await go(t, { share: 'ok', viewport: { width: 375, height: 812 } });
    await enter(page, STORY);
    await result(page);
    assert.equal(await page.isVisible('#out1 a.a3 span'), false);
    assert.equal(await attr(page, '#out1 a.a3', 'aria-label'), 'Open on Facebook');
  });
});

describe('several links', () => {
  const pickMode = page => page.click('[data-mode="batch"]');

  test('switching modes shows the right box and is remembered', async t => {
    const { page } = await go(t);
    await pickMode(page);
    assert.equal(await page.isVisible('#batch'), true);
    assert.equal(await page.isVisible('#one'), false);
    assert.equal(await attr(page, '[data-mode="batch"]', 'aria-pressed'), 'true');
    await page.reload();
    assert.equal(await page.isVisible('#batch'), true);
    await page.click('[data-mode="one"]');
    assert.equal(await page.isVisible('#one'), true);
  });

  test('the Convert button counts the links', async t => {
    const { page } = await go(t);
    await pickMode(page);
    await page.fill('#list', REEL);
    assert.equal(await text(page, '#goB'), 'Convert');
    await page.fill('#list', `${REEL}\n${STORY}\nsee ${PFBID}`);
    assert.equal(await text(page, '#goB'), 'Convert 3 links');
  });

  test('converts every link, a few lookups at a time, and lists the results', async t => {
    const answers = { [PFBID]: ok(POST_OUT), [SHARE]: fail('Share link: redirect: HTTP 400') };
    const { page, calls } = await go(t, { api: input => ({ ...(answers[input] || ok('https://facebook.com/x/posts/123456789')), delay: 300 }) });
    await pickMode(page);
    const more = ['https://www.facebook.com/facebook/posts/pfbid0a', 'https://www.facebook.com/facebook/posts/pfbid0b', 'https://www.facebook.com/facebook/posts/pfbid0c'];
    await page.fill('#list', [REEL, PFBID, `share: ${SHARE}`, ...more, REEL].join('\n'));
    await page.click('#goB');

    // While running: pending rows and a disabled button; the textarea now holds just the links.
    assert.equal(await page.isDisabled('#goB'), true);
    assert.equal(await page.inputValue('#list'), [REEL, PFBID, SHARE, ...more].join('\n')); // duplicates dropped
    await page.waitForFunction(() => !document.getElementById('goB').disabled);

    assert.deepEqual(await page.locator('#outB .slot').evaluateAll(els => els.map(el => el.className)), ['slot ok', 'slot ok', 'slot bad', 'slot ok', 'slot ok', 'slot ok']);
    assert.deepEqual((await texts(page, '#outB .slot.ok .url')).slice(0, 2), ['https://facebook.com/reel/1031381833361986', POST_OUT]);
    assert.equal(await text(page, '#bhead'), '5 of 6 converted · 1 failed');
    // A failed card says which link it is about, why it failed, and offers Open on Facebook.
    assert.equal(await text(page, '#outB .slot.bad .raw-line'), SHARE);
    assert.match(await text(page, '#outB .slot.bad .card.err'), /Share link: redirect: HTTP 400/);
    assert.equal(await attr(page, '#outB .slot.bad .card.err a', 'href'), SHARE);
    assert.equal(await page.locator('#outB [role=alert]').count(), 0); // one live region, not an alert per card
    // The tip shows once, above the cards, rather than in each failed card.
    assert.equal(await page.isVisible('#btip'), true);
    assert.match(await text(page, '#btip'), /tap its date/);
    assert.equal(await page.locator('#outB .card .note').count(), 0);
    assert.ok(calls.maxInFlight <= 3, `at most 3 lookups at once (saw ${calls.maxInFlight})`);
    assert.equal(calls.length, 5); // the reel needed none
  });

  test('a card that is still looking up says which link it is', async t => {
    const { page } = await go(t, { api: () => ({ ...ok(POST_OUT), delay: 500 }) });
    await pickMode(page);
    await page.fill('#list', PFBID);
    await page.click('#goB');
    await page.locator('#outB .slot.pending .bar').waitFor();
    assert.equal(await page.isVisible('#btip'), false); // no failures, no tip
    assert.equal(await text(page, '#outB .slot.pending .card b'), 'Looking it up on Facebook…');
    assert.equal(await text(page, '#outB .slot.pending .raw-line'), PFBID);
    assert.equal(await text(page, '#bhead'), '0 of 1 converted');
    await page.locator('#outB .slot.ok').waitFor();
  });

  test('text with no Facebook link lists each word as not a Facebook link', async t => {
    const { page, calls } = await go(t);
    await pickMode(page);
    await page.fill('#list', 'example.com/a example.com/b');
    await page.click('#goB');
    await page.locator('#outB .slot.bad').nth(1).waitFor();
    assert.deepEqual(await texts(page, '#outB .raw-line'), ['example.com/a', 'example.com/b']);
    for (const t of await texts(page, '#outB .card.err')) assert.match(t, /This isn’t a facebook\.com link\./);
    assert.equal(await page.locator('#outB .card.err a').count(), 0);
    assert.equal(await page.isVisible('#btip'), false); // the tip is no help for links that aren't Facebook's
    assert.equal(calls.length, 0);
  });

  test('Copy all, Share all, and each card\'s Share and Copy', async t => {
    const { page } = await go(t, { share: 'ok', api: () => fail('nope') });
    await pickMode(page);
    await page.fill('#list', `${REEL}\n${STORY}\n${PFBID}`);
    await page.click('#goB');
    await page.waitForFunction(() => !document.getElementById('goB').disabled);
    const want = 'https://facebook.com/reel/1031381833361986\nhttps://facebook.com/20531316728/posts/1754840243354655';
    await page.click('[data-copyall]');
    assert.equal(await clipboard(page), want);                 // only the converted ones
    assert.equal(await text(page, '[data-copyall]'), 'Copied');
    await page.click('[data-shareall]');
    assert.deepEqual(await page.evaluate(() => window.__shared), [{ text: want }]);
    await page.click('#outB .slot.ok >> nth=1 >> .acts [data-copy]');
    assert.equal(await clipboard(page), 'https://facebook.com/20531316728/posts/1754840243354655');
    assert.equal(await text(page, '#outB .slot.ok >> nth=1 >> .acts [data-copy]'), 'Copied');
    await page.click('#outB .slot.ok >> nth=0 >> [data-share]');
    assert.deepEqual(await page.evaluate(() => window.__shared.at(-1)), { url: 'https://facebook.com/reel/1031381833361986' });
  });

  test('without a share menu there is no Share all', async t => {
    const { page } = await go(t);
    await pickMode(page);
    await page.fill('#list', REEL);
    await page.click('#goB');
    await page.locator('#outB .slot.ok').waitFor();
    assert.equal(await page.locator('[data-shareall]').count(), 0);
    assert.equal(await page.locator('#outB [data-share]').count(), 0);
  });

  test('Ctrl+Enter converts', async t => {
    const { page } = await go(t);
    await pickMode(page);
    await page.fill('#list', REEL);
    await page.press('#list', 'Control+Enter');
    await page.locator('#outB .slot.ok').waitFor();
  });

  test('Paste adds the clipboard\'s links to the list without converting', async t => {
    const { page } = await go(t);
    await pickMode(page);
    await page.fill('#list', STORY);
    await setClipboard(page, `two links: ${REEL} and ${PFBID}.`);
    await page.click('#pasteB');
    await page.waitForFunction(() => document.getElementById('list').value.split('\n').length === 3);
    assert.equal(await page.inputValue('#list'), `${STORY}\n${REEL}\n${PFBID}`);
    assert.equal(await text(page, '#goB'), 'Convert 3 links');
    assert.equal(await page.locator('#outB .slot').count(), 0);
  });

  test('each result is the same card as in One link', async t => {
    const { page } = await go(t, { share: 'ok' });
    await enter(page, STORY);
    await result(page);
    const one = await page.locator('#out1 .card').evaluate(el => el.outerHTML);
    await pickMode(page);
    await page.fill('#list', `${STORY}\n${REEL}`);
    await page.click('#goB');
    await page.locator('#outB .slot.ok').nth(1).waitFor();
    assert.equal(await page.locator('#outB .slot >> nth=0 >> .card').evaluate(el => el.outerHTML), one);
  });

  test('the X clears the box and the results', async t => {
    const { page } = await go(t);
    await pickMode(page);
    assert.equal(await page.isVisible('#clearB'), false);
    await page.fill('#list', `${REEL}\n${STORY}`);
    assert.equal(await page.isVisible('#clearB'), true);
    await page.click('#goB');
    await page.locator('#outB .slot.ok').nth(1).waitFor();
    await page.click('#clearB');
    assert.equal(await page.inputValue('#list'), '');
    assert.equal(await page.isVisible('#clearB'), false);
    assert.equal(await text(page, '#goB'), 'Convert');
    assert.equal(await page.locator('#outB > *').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'list');
  });

  test('the X drops lookups still running', async t => {
    const { page } = await go(t, { api: () => ({ ...ok(POST_OUT), delay: 400 }) });
    await pickMode(page);
    await page.fill('#list', PFBID);
    await page.click('#goB');
    await page.locator('#outB .slot.pending').waitFor();
    await page.click('#clearB');
    assert.equal(await page.isDisabled('#goB'), false);
    await sleep(700); // the lookup answers after being dropped
    assert.equal(await page.locator('#outB > *').count(), 0);
  });

  test('Paste shows the X', async t => {
    const { page } = await go(t);
    await pickMode(page);
    await setClipboard(page, REEL);
    await page.click('#pasteB');
    await page.waitForFunction(() => !document.getElementById('clearB').hidden);
  });

  test('an empty list does nothing but focus it', async t => {
    const { page } = await go(t);
    await pickMode(page);
    await page.click('#goB');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'list');
  });
});

describe('API address', () => {
  test('the page calls the live API, except under wrangler dev (port 8787) where it calls its own', async t => {
    const live = await go(t, { api: () => ok(POST_OUT) });
    await enter(live.page, PFBID);
    await result(live.page);
    assert.deepEqual(live.calls.origins, ['https://fb-url-converter.anasd.workers.dev']);

    let dev;
    try { dev = await (await import('./support/page.js')).serve(8787); }
    catch { t.skip('port 8787 is busy (is `npm run dev` running?)'); return; }
    t.after(() => dev.close());
    const local = await open(t, browser, dev.url, { api: () => ok(POST_OUT) });
    await enter(local.page, PFBID);
    await result(local.page);
    assert.deepEqual(local.calls.origins, ['http://127.0.0.1:8787']);
  });
});
