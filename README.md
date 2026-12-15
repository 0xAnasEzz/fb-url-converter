<p align="center">
  <img src="assets/banner.svg" alt="fb-url-converter banner" width="100%">
</p>

<h1 align="center">fb-url-converter</h1>

<p align="center">
  <strong>Turn modern Facebook links into their legacy, numeric form</strong>
  <br>
  <a href="https://0xanasezz.github.io/fb-url-converter/"><img src="https://img.shields.io/badge/Live-GitHub%20Pages-1877F2.svg?logo=github&logoColor=white" alt="Live on GitHub Pages"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Stack-Single%20HTML%20file-E34F26.svg?logo=html5&logoColor=white" alt="Single HTML file"></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Android%20%7C%20any%20browser-blue.svg" alt="Platform"></a>
</p>

<br>

<img src="assets/logo.svg" align="right" width="135" alt="fb-url-converter logo">

**`fb-url-converter`** is a single, dependency-free web page that converts Facebook post, share, reel and video links into the classic numeric URL, for example:

```
https://www.facebook.com/facebook/posts/pfbid02EhBtwRbnV8SCUJgt6paqKDVMwYEVHUfLwM8LLkv5Bd5SdiiukHj5SiTnASNYeUwal
                                  ↓
https://www.facebook.com/facebook/posts/1754840243354655
```

It automates the manual trick of opening a post through Facebook's embed page (`plugins/post.php?href=…`) and reading the numeric ID from it.

<br clear="right"/>

---

## Table of Contents

- [Try It](#try-it)
- [Supported Links](#supported-links)
- [How It Works](#how-it-works)
- [Requirements](#requirements)
- [Usage](#usage)
- [Using Your Own Relay](#using-your-own-relay)
- [Limitations](#limitations)
- [Self-Hosting](#self-hosting)

---

## Try It

**👉 [0xanasezz.github.io/fb-url-converter](https://0xanasezz.github.io/fb-url-converter/)**

On Android, open it in Chrome and choose **⋮ → Add to Home screen** for an app-like shortcut.

## Supported Links

| Input | Example | Output |
|---|---|---|
| `pfbid` post | `/facebook/posts/pfbid02EhBtw…` | `/facebook/posts/1754840243354655` |
| Share link | `/share/<code>/` | `/facebook/posts/<id>` |
| Video share link | `/share/v/<code>/` | `/facebook/videos/<id>` |
| Reel | `/reel/1031381833361986` | `/facebook/videos/1031381833361986` when the owner is found, otherwise `/watch/?v=1031381833361986` |
| `story.php` / `permalink.php` | `/story.php?story_fbid=1754840243354655&id=20531316728` | `/20531316728/posts/1754840243354655` |
| Already numeric | `/facebook/posts/1754840243354655`, `/facebook/videos/…/1031381833361986` | Normalized, converted on your device |

`m.`, `mbasic.`, `web.` and `fb.watch` links are accepted too. Paste several links (one per line) to convert them in one go.

## How It Works

1. **Already numeric?** The page rewrites the link on your device; no network request is made.
2. **Share link?** It loads the share URL and reads where it points (canonical URL, `og:url`, or the login redirect target), then converts that.
3. **`pfbid` post or reel?** It loads Facebook's embed page (`plugins/post.php` or `plugins/video.php`) and extracts the numeric post or video link from it.

Browsers block a page from reading facebook.com directly (CORS), so steps 2 and 3 go through a relay. By default that is this project's own Cloudflare Worker, `fb-relay.anasd.workers.dev`, built from [`relay/`](relay/). If it fails, the page falls back to [Jina Reader](https://jina.ai/reader/) (`r.jina.ai`), which renders the page and allows cross-origin requests, and then a few other public relays.

## Requirements

- Any modern browser (Chrome, Edge, Firefox, Safari; desktop or mobile).
- An internet connection for links that aren't already numeric.
- The post must be **public**.

## Usage

1. Open the page.
2. Paste one or more links into the box (or tap **Paste**).
3. Press **Convert** (or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>).
4. Tap **Copy** next to each result.

A lookup can take 10–20 seconds. If one fails, the result card shows **Open on Facebook**: open the post, copy the link from its date, and paste that back in.

**Deep link:** `https://0xanasezz.github.io/fb-url-converter/?url=<facebook link>` opens the page and converts the link straight away.

## Using Your Own Relay

The page already uses `fb-relay.anasd.workers.dev` by default. To run your own copy instead (for example in a fork), deploy the relay: a tiny Cloudflare Worker that lives in [`relay/`](relay/) and only forwards Facebook `plugins/` pages, so it can't be abused as an open proxy. Once its URL is saved under **Settings** in the page, it is tried before the default relay. The setting is stored in your browser.

```
relay/
├── src/index.js      # the Worker
└── wrangler.jsonc    # Worker name (fb-relay), entry point, compatibility date
```

### Deploy with automatic updates (Cloudflare Workers Builds)

Cloudflare builds and deploys the Worker from this repo on every push to `master`.

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) (the free plan is enough).
2. Go to **Workers & Pages** → **Create** → **Import a repository** (on older dashboards: **Create** → **Workers** tab → **Connect to Git**).
   - Already created `fb-relay` by hand? Open it instead and use **Settings** → **Build** → **Connect**.
3. Authorize the **Cloudflare Workers and Pages** GitHub app for this repository only, then select it.
4. Configure the build:

   | Setting | Value |
   |---|---|
   | Project / Worker name | `fb-relay` (must match `name` in `wrangler.jsonc`; the import form suggests the repo name, so change it) |
   | Production branch | `master` |
   | Root directory / Path | `relay` |
   | Build command | *(leave empty)* |
   | Deploy command | `npx wrangler deploy` |
   | Build watch paths (optional) | include `relay/*`, so page-only changes don't redeploy the relay |

5. Click **Save and Deploy**. The first build takes about a minute; later pushes that touch `relay/` deploy automatically.
6. Copy the Worker URL (e.g. `https://fb-relay.<subdomain>.workers.dev`) and check it: `…/?url=https://example.com` should answer **forbidden**.
   A brand-new `workers.dev` subdomain can reject HTTPS (`SSL_ERROR_NO_CYPHER_OVERLAP`) for a few minutes until its certificate is issued.
7. In the converter, open **Settings**, paste the URL and press **Save**.

Build logs are under the Worker's **Deployments** tab; live request logs under **Observability**.

### Deploy from your computer instead

With Node.js installed: `cd relay`, then `npx wrangler login` and `npx wrangler deploy`.

## Limitations

- Private posts, closed-group posts and posts Facebook won't embed cannot be resolved.
- The `pfbid` value can't be decoded offline, so a relay is always needed for it.
- **Privacy:** links that need a lookup are sent to the relay (`fb-relay` by default, Jina Reader as a fallback, or your own Worker).
- Results depend on Facebook's markup; if it changes, extraction may need updating.

## Self-Hosting

Everything lives in a single file, [`index.html`](index.html). Host it on any static server, or open it directly from disk.
