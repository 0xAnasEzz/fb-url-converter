<p align="center">
  <img src="assets/banner.svg" alt="fb-url-converter banner" width="100%">
</p>

<h1 align="center">fb-url-converter</h1>

<p align="center">
  <strong>Turn modern Facebook links into their legacy, numeric form</strong>
  <br>
  <a href="https://fb-url-converter.anasd.workers.dev"><img src="https://img.shields.io/badge/Live-Cloudflare%20Workers-F38020.svg?logo=cloudflare&logoColor=white" alt="Live on Cloudflare Workers"></a>
  <a href="https://github.com/0xAnasEzz/fb-url-converter/actions/workflows/test-and-release.yml"><img src="https://github.com/0xAnasEzz/fb-url-converter/actions/workflows/test-and-release.yml/badge.svg?branch=master" alt="Tests"></a>
  <a href="public/index.html"><img src="https://img.shields.io/badge/Stack-Plain%20HTML%20%2B%20JS-E34F26.svg?logo=html5&logoColor=white" alt="Plain HTML + JS"></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Android%20%7C%20any%20browser-blue.svg" alt="Platform"></a>
</p>

<br>

<img src="assets/logo.svg" align="right" width="135" alt="fb-url-converter logo">

**`fb-url-converter`** is a single, dependency-free web page that converts Facebook post, share, reel and video links into the classic numeric URL, for example:

```
https://www.facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal
                                  ↓
https://facebook.com/facebook/posts/1754840243354655
```

It automates the manual trick of opening a post through Facebook's embed page (`plugins/post.php?href=…`) and reading the numeric ID from it.

<br clear="right"/>

---

## Table of Contents

- [Try It](#try-it)
- [Supported Links](#supported-links)
- [How It Works](#how-it-works)
- [API](#api)
- [Requirements](#requirements)
- [Usage](#usage)
- [Project Layout](#project-layout)
- [Deploying](#deploying)
- [Limitations](#limitations)

---

## Try It

**👉 [fb-url-converter.anasd.workers.dev](https://fb-url-converter.anasd.workers.dev)**

On Android, open it in Chrome and choose **⋮ → Add to Home screen** for an app-like shortcut.

## Supported Links

| Input | Example | Output |
|---|---|---|
| `pfbid` post | `/facebook/posts/pfbid02EhBtw…` | `/facebook/posts/1754840243354655` |
| Share link | `/share/<code>/` | `/facebook/posts/<id>` |
| Video share link | `/share/v/<code>/` | `/reel/<id>` for reels, otherwise `/<owner>/videos/<id>` |
| Reel | `/reel/1031381833361986` | `/reel/1031381833361986` (kept as a reel, converted on your device) |
| `story.php` / `permalink.php` | `/story.php?story_fbid=1754840243354655&id=20531316728` | `/20531316728/posts/1754840243354655` |
| Already numeric | `/facebook/posts/1754840243354655`, `/facebook/videos/…/1031381833361986` | Normalized, converted on your device |

Converted links always use `facebook.com` (no `www.`) and keep only the query parameters that identify the content (`v` for `/watch`, `fbid` for `photo.php`); tracking parameters such as `__cft__`, `mibextid` or `rdid` are dropped.

`m.`, `mbasic.`, `web.` and `fb.watch` links are accepted too. Switch to **Several links** to convert many in one go (one per line).

## How It Works

1. **Already numeric?** The page rewrites the link in your browser; no network request is made.
2. **Anything else** goes to the site's API, `GET /convert?url=…`, on the same Cloudflare Worker that serves the page ([`src/convert.js`](src/convert.js)):
   - **Share links:** the Worker follows Facebook's redirect itself (or reads the share page) to find the real post or video, then converts that.
   - **`pfbid` posts:** it reads Facebook's post embed (`plugins/post.php`) and picks out the numeric post link.
   - **Reels** stay `/reel/<id>`; a share link that leads to a reel gives the reel link.
   - **Videos:** it reads Facebook's video embed (`plugins/video.php`) to find the owner page.

The Worker fetches Facebook directly first and falls back to [Jina Reader](https://jina.ai/reader/) (`r.jina.ai`). Only the short answer (about 100 bytes) comes back to your browser, and successful results are cached for a day.

## API

```
GET https://fb-url-converter.anasd.workers.dev/convert?url=<facebook link>
```

```json
{ "ok": true, "input": "…/facebook/posts/pfbid02EhBtw…", "url": "https://facebook.com/facebook/posts/1754840243354655", "how": "Resolved via Facebook embed (direct)." }
```

On failure: `{ "ok": false, "input": "…", "error": "…" }` with status 400 (not a Facebook link), 422 (nothing found) or 502 (Facebook and Jina both failed). CORS is open, so any page or script can call it.

## Requirements

- Any modern browser (Chrome, Edge, Firefox, Safari; desktop or mobile).
- An internet connection for links that aren't already numeric.
- The post must be **public**.

## Usage

1. Open the page.
2. Tap **Paste**, or paste a link into the box: it converts straight away (or press **Convert**). The app's share text is fine too; the link is picked out of it.
3. Tap **Share** to send the clean link to another app, or **Copy** to copy it. (Where the browser has no share menu, **Copy** is the main button.)
4. For several links, switch to **Several links**, paste them one per line and press **Convert** (or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>); **Share all** and **Copy all** take every converted link.

A lookup usually takes a few seconds. If one fails, the result card shows **Open on Facebook**: open the post, copy the link from its date, and paste that back in.

**Deep link:** `https://fb-url-converter.anasd.workers.dev/?url=<facebook link>` opens the page and converts the link straight away.

## Project Layout

The whole site, frontend and backend, is one Cloudflare Worker deployed from this repo:

```
public/index.html        # the converter page, served as a static asset at /
public/convert-core.js   # conversion rules shared by the page and the Worker (no network)
src/worker.js            # the Worker entry point: routes /convert, caches results
src/convert.js           # the Worker's lookups: share redirects, embed parsing
wrangler.jsonc           # Worker name (fb-url-converter), assets folder, compatibility date
assets/                  # README artwork only (not deployed)
```

The Worker only ever fetches facebook.com pages (and Jina Reader as a fallback), so it can't be abused as an open proxy.

## Deploying

Pushing to `master` runs every test on GitHub Actions ([`.github/workflows/test-and-release.yml`](.github/workflows/test-and-release.yml)). When they all pass, the workflow moves the `live` branch to that commit, and Cloudflare Workers Builds deploys `live`. A commit with a failing test never goes live: the site stays on the last commit that passed.

- **What's live:** the `live` branch on GitHub, and the Worker's **Deployments** tab on Cloudflare.
- **Deploy again:** run the workflow from the **Actions** tab (**Run workflow** on `master`).
- **Roll back:** move `live` to an older commit, with `git push --force origin <commit>:live`. The next push to `master` that passes the tests moves it forward again.

To set it up from scratch:

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) (the free plan is enough).
2. Go to **Workers & Pages** → **Create** → **Import a repository** (on older dashboards: **Create** → **Workers** tab → **Connect to Git**).
3. Authorize the **Cloudflare Workers and Pages** GitHub app for this repository only, then select it.
4. Configure the build:

   | Setting | Value |
   |---|---|
   | Project / Worker name | `fb-url-converter` (must match `name` in `wrangler.jsonc`) |
   | Production branch | `live` (the workflow creates it on its first release) |
   | Root directory / Path | *(leave empty: the repo root)* |
   | Build command | *(leave empty)* |
   | Deploy command | `npx wrangler deploy` |

5. Click **Save and Deploy**. The first build takes about a minute. Leave **Preview builds** off: they would build every push to `master` too.
6. Open `https://fb-url-converter.<subdomain>.workers.dev` for the page, and check the API: `…/convert?url=https://example.com` should answer `{"ok":false,…,"error":"Not a facebook.com URL."}`.
   A brand-new `workers.dev` subdomain can reject HTTPS (`SSL_ERROR_NO_CYPHER_OVERLAP`) for a few minutes until its certificate is issued.

Build logs are under the Worker's **Deployments** tab; live request logs under **Observability**.

**From your computer instead:** with Node.js installed, run `npx wrangler login`, then `npx wrangler deploy` in the repo root. This skips the tests.

**Local development:** with Node.js installed, run `npm install` once, then:

- `npm test` runs every test, offline (Facebook, Jina and `/convert` are faked):
  - `test/convert-core.test.js`: the shared rules for links that need no lookup;
  - `test/convert.test.js`: the Worker's lookups (share-link redirects and pages, embeds, Jina fallback, videos, errors);
  - `test/worker.test.js`: the API (routes, CORS, status codes, the one-day cache);
  - `test/page.test.js`: every feature of the page, driven in headless Microsoft Edge through `playwright-core` (no browser download; needs Edge installed, or set `BROWSER_CHANNEL=chrome` to use Chrome).
- `npm run test:fast` skips the browser tests (under a second).
- `npm run dev` serves the page and `/convert` together at `http://127.0.0.1:8787`, the same way Cloudflare runs them. The page there uses the local Worker. Lookups still go to Facebook for real.

**Running your own copy:** after deploying, change `API` near the top of the script in `public/index.html` to your Worker's `/convert` address.

**Without Cloudflare:** the `public/` folder (`index.html` and `convert-core.js`) works on any static host; it then calls this site's `/convert`. It doesn't work opened straight from disk, because browsers don't load JavaScript modules from `file://` pages.

## Limitations

- Private posts, closed-group posts and posts Facebook won't embed cannot be resolved.
- The `pfbid` value can't be decoded offline, so the server is always needed for it.
- **Privacy:** links that need a lookup are sent to the site's Worker, which may pass them on to Jina Reader as a fallback. Results are cached by Cloudflare for a day.
- Results depend on Facebook's markup; if it changes, extraction may need updating.
