// Offline conversion rules (public/convert-core.js), shared by the page and the Worker.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFb, classify, convertLocally, tidyUrl } from '../public/convert-core.js';

// The page and the Worker both do this for links that need no lookup.
const local = raw => { const u = parseFb(raw); const out = u && convertLocally(u); return out && tidyUrl(out); };

test('accepts Facebook hosts, with or without a scheme', () => {
  for (const s of [
    'https://www.facebook.com/facebook', 'facebook.com/facebook', 'http://m.facebook.com/facebook',
    'mbasic.facebook.com/x', 'web.facebook.com/x', 'fb.watch/abc', 'https://fb.com/x',
  ]) assert.ok(parseFb(s), s);
});

test('rejects anything else', () => {
  for (const s of ['', '   ', 'https://example.com', 'notfacebook.com/x', 'facebook.com.evil.com/x', 'not a url'])
    assert.equal(parseFb(s), null, s);
});

test('normalizes mobile hosts and the scheme', () => {
  assert.equal(parseFb('http://m.facebook.com/x').href, 'https://www.facebook.com/x');
});

test('classifies each link type', () => {
  const kind = s => classify(parseFb(s));
  assert.deepEqual(kind('https://www.facebook.com/share/1DLbmY8NpP/'), { kind: 'share', video: false });
  assert.deepEqual(kind('https://www.facebook.com/share/v/1HHvZX5tCo/'), { kind: 'share', video: true });
  assert.deepEqual(kind('https://www.facebook.com/share/r/abc/'), { kind: 'share', video: true });
  assert.deepEqual(kind('https://fb.watch/abc/'), { kind: 'share', video: true });
  assert.equal(kind('https://www.facebook.com/reel/1031381833361986').reel, true);
  assert.equal(kind('https://www.facebook.com/facebook/posts/pfbid02EhBtw').id, 'pfbid02EhBtw');
  assert.equal(kind('https://www.facebook.com/groups/123/').kind, 'unknown');
});

test('converts already-numeric links without a lookup', () => {
  const cases = [
    ['https://www.facebook.com/facebook/posts/1754840243354655', 'https://facebook.com/facebook/posts/1754840243354655'],
    ['https://www.facebook.com/story.php?story_fbid=1754840243354655&id=20531316728', 'https://facebook.com/20531316728/posts/1754840243354655'],
    ['https://www.facebook.com/permalink.php?story_fbid=1754840243354655&id=20531316728', 'https://facebook.com/20531316728/posts/1754840243354655'],
    ['https://m.facebook.com/reel/1031381833361986/?mibextid=wwXIfr', 'https://facebook.com/reel/1031381833361986'],
    ['https://www.facebook.com/reels/1031381833361986/', 'https://facebook.com/reel/1031381833361986'],
    ['https://www.facebook.com/facebook/videos/1031381833361986/', 'https://facebook.com/facebook/videos/1031381833361986'],
    ['https://www.facebook.com/facebook/videos/some-title/1031381833361986/', 'https://facebook.com/facebook/videos/1031381833361986'],
    ['https://www.facebook.com/photo.php?fbid=123456789&set=a.1', 'https://facebook.com/photo.php?fbid=123456789'],
    // Facebook's canonical form puts a title slug before the ID.
    ['https://www.facebook.com/100007290517541/posts/some-title/4555094198076886/', 'https://facebook.com/100007290517541/posts/4555094198076886'],
  ];
  for (const [input, want] of cases) assert.equal(local(input), want, input);
});

test('leaves links that need a lookup to the Worker', () => {
  for (const s of [
    'https://www.facebook.com/share/1DLbmY8NpP/',
    'https://www.facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal',
    'https://www.facebook.com/watch/?v=1031381833361986', // owner page unknown
    'https://www.facebook.com/groups/123/',
  ]) assert.equal(local(s), null, s);
});

test('tidyUrl drops www., fragments and tracking, keeping identifying parameters', () => {
  assert.equal(tidyUrl('https://www.facebook.com/facebook/posts/1?__cft__[0]=x&__tn__=y#z'), 'https://facebook.com/facebook/posts/1');
  assert.equal(tidyUrl('http://www.facebook.com/watch/?v=123&ref=x'), 'https://facebook.com/watch/?v=123');
  assert.equal(tidyUrl('https://www.facebook.com/photo.php?fbid=123&set=a.1'), 'https://facebook.com/photo.php?fbid=123');
  assert.equal(tidyUrl('https://www.facebook.com/story.php?story_fbid=1&id=2&rdid=x'), 'https://facebook.com/story.php?story_fbid=1&id=2');
});
