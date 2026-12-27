# Deadbuff

Dotabuff-style stats site for **Deadlock**: hero win rates and tier list, community builds ranked by real
match win rate, every ability explained (cooldowns, T1/T2/T3 upgrades), popular skill orders, item stats,
matchups, match details with an item-timing analysis, player lookup, a draft helper, accounts (Steam or
username) with favourites, a personal dashboard and player comparison.

Live at **https://deadbuff.net** · all game data comes from the public [Deadlock API](https://deadlock-api.com)
through our own edge-cached proxy; a small backend (Cloudflare Pages Functions + D1) handles accounts and favourites.
UI languages: English (`/…`), Ukrainian (`/uk/…`), German (`/de/…`), Spanish (`/es/…`), Russian (`/ru/…`);
hero, ability and item texts use the game's own translation.

> **This single file is the whole documentation of the project.**
> **Part I** (English) is the handbook: architecture, API reference, design system, conventions — read it
> before changing anything. **Частина II** (українською) is the project memory: current state, hosting and
> domain setup, the owner's decisions and rules, open questions and the roadmap.
>
> **Для AI-агента:** прочитай цей файл повністю, потім `git log --oneline -15`, щоб побачити, що змінилось.
> **Відповідай власнику українською.** Код, коміти і цей файл — англійською, крім Частини II.
> **Після кожної сесії онови розділи 2, 9 і 13 Частини II.**

---

## Contents

**Part 0 — Quick start**
- [Running it](#running-it) · [Deploy on Cloudflare Pages](#deploy-on-cloudflare-pages)

**[Part I — Handbook for AI agents](#part1)** (English)
1. [What this is](#1-what-this-is) · 2. [Stack](#2-stack) · 3. [Running it](#3-running-it) ·
4. [File map](#4-file-map) · 5. [Data flow](#5-data-flow) · 6. [Deadlock API reference](#6-deadlock-api-reference-what-we-use) ·
7. [Derived metrics](#7-derived-metrics-keep-consistent-everywhere) · 8. [Design system](#8-design-system--occult-noir--art-deco-ledger) ·
9. [How to…](#9-how-to) · 10. [Known limitations](#10-known-limitations--ideas-for-next-steps) ·
11. [Before you finish a change](#11-before-you-finish-a-change)

**[Частина II — Проєкт українською](#part2)**
1. [Що це за проєкт](#1-що-це-за-проєкт) · 2. [Поточний стан](#2-поточний-стан) · 3. [Інфраструктура і акаунти](#3-інфраструктура-і-акаунти) ·
4. [Деплой і роутинг](#4-деплой-і-роутинг--коротко) · 5. [SEO і просування](#5-seo-і-просування) · 6. [Історія і рішення власника](#6-історія-проєкту-і-рішення-власника) ·
7. [Правила роботи з власником](#7-правила-роботи-з-власником) · 8. [Позиції героїв](#8-позиції-героїв--оцінки-власника) ·
9. [Відкриті питання](#9-відкриті-питання-до-власника) · 10. [Етап 2: вхід через Steam](#10-етап-2-вхід-через-steam--план-реалізації) ·
11. [Ідеї і план розвитку](#11-ідеї-і-план-розвитку) · 12. [Відомі нюанси](#12-відомі-нюанси) · 13. [Журнал оновлень](#13-журнал-оновлень-цього-файлу)

---

# Part 0 — Quick start

## Running it

```bash
npm install
npm run dev          # http://localhost:5173 (API called directly; /api/* proxied to :8788)
npm run dev:api      # backend: Pages Functions + local D1 on :8788 (accounts, favourites, API proxy)
npm run build        # dist/ — typecheck (app + functions), vite build, SEO prerender (~2160 pages, sitemap, robots)
npm run preview      # serves dist/ like Cloudflare Pages → http://localhost:4173 (static only)
npm run preview:full # dist/ + functions + D1 exactly like Pages → http://localhost:8788
npm run typecheck
```

**On the owner's Windows machine** Node is installed through fnm and is not on PATH in non-interactive
shells — use `%APPDATA%\fnm\node-versions\<version>\installation\node.exe` or prepend that folder to PATH.
`.claude/launch.json` (git-ignored) holds the `deadbuff-dev` and `deadbuff-preview` run configs.

## Deploy on Cloudflare Pages

1. Push this repo to GitHub (private is fine).
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → pick the repo.
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable `SITE_URL` = `https://your-domain` (no trailing slash) — used for canonical
     links, hreflang and `sitemap.xml`. Node version comes from `.node-version`.
3. **Custom domains** → add the domain.
4. Refresh of the prerendered numbers and API snapshots every 6 hours: Pages → Settings → Builds → **Deploy hooks** → create one,
   then store its URL as the GitHub Actions secret `CF_PAGES_DEPLOY_HOOK` (`.github/workflows/daily-rebuild.yml`).
5. Google: [Search Console](https://search.google.com/search-console) → add the domain → submit
   `https://your-domain/sitemap.xml`.
6. **Backend** (accounts + favourites; the API proxy works without it):
   - Workers & Pages → **D1 SQL Database → Create** (any name, e.g. `deadbuff`). No schema to run — tables
     are created on first use (`server/db.ts`).
   - Pages project → Settings → **Bindings → Add → D1 database**: variable name **`DB`** → that database
     (Production and Preview).
   - Settings → **Variables and Secrets → Add**: **`SESSION_SECRET`**, type *Secret*, a long random string
     (≥ 16 chars, e.g. `openssl rand -base64 32`). Changing it logs everybody out.
   - Optional: `PBKDF2_ITERATIONS` (default 60000 — fits the Free plan CPU limit; set 100000 on Workers Paid),
     `DEADLOCK_API_KEY` (sent as `X-API-KEY` by the proxy).
   - Redeploy (bindings apply to new deployments).

Routing: `/heroes/haze` is served from `heroes/haze.html` (prerendered); player, match, `/me`, `/login`,
`/account` and `/compare` pages are rewritten to the SPA shell (`/app`) by the generated `_redirects`;
`_routes.json` sends only `/api/*` to the Functions; anything else falls back to `index.html`.
`vercel.json` mirrors the static part for Vercel (no Functions there — the SPA then calls the API directly).

Not affiliated with Valve. Deadlock and its art are © Valve Corporation.

---

<a id="part1"></a>

# Part I — Handbook for AI agents

> Read this part before changing anything. It explains what the project is, how data flows, which API
> endpoints are used (and their quirks), the design system, and the conventions every change must follow.
> Keep it up to date when you change architecture, routes or data.

## 1. What this is

**Deadbuff** is a Dotabuff-style stats site for Valve's game **Deadlock**.

Main goals (in priority order):

1. **Hero builds** — community builds ranked by real match win rate / usage.
2. **Hero win-rate statistics** — sortable meta table + tier list, filterable by rank bracket and time window.
3. **Hero pages** — what every ability does (description, cooldowns, T1/T2/T3 upgrades), popular skill order, core items, matchups, base stats, lore.
4. Item stats (shop view + table + a page per item), a global build browser, match pages, patch impact
   and the ranked leaderboard; a **pro tracker** (`/pros`: the newest games of the top 60 of every region's
   leaderboard with hero, K/D/A and final build, private-lobby games = tournaments / scrims, who is playing now, the
   pro meta; on every hero page the pros' games on that hero, who of them plays it and what they build).
5. Player tools: **draft helper** (you + the enemies → what to build against them, against whom and why — from their
   kits and the items their players usually buy, checked against match data; teammates who cover you; a Lane mode
   with your two lane opponents; plus the best pick for your slot), **counter pages** per hero (`/counters/:slug`),
   **accounts** (Steam OpenID or username + e-mail + password, no e-mail confirmation) with **favourite
   heroes and builds**, a **personal dashboard** (your WR per hero vs the average at your rank), **compare with
   a friend** and **match analysis** (your item timings vs top players on the same hero).

The site is a static SPA (+ SEO prerender) on Cloudflare Pages with a **small backend in Pages Functions**
(`functions/`, shared code in `server/`):
- `/api/dl/*` — caching proxy for the public [Deadlock API](https://api.deadlock-api.com/docs) (edge cache,
  stale-while-revalidate) → repeat queries answer in ~10 ms instead of 1–5 s. The SPA falls back to calling the
  API directly (CORS `*`) whenever the proxy isn't there (dev, Vercel, Function quota exceeded).
- **API snapshots** (`dist/data/`, written by the prerender): every query a first visit makes with the default
  filters (assets in all languages, hero / item / counter stats, top builds, their authors) is saved as a static
  file and the SPA reads it from there — **0 Function calls** for a default-filter page view (a hero page used to
  make 17). Only other filters, players, matches and the leaderboard go through the proxy. See §3 → Backend.
- `/api/auth/*`, `/api/me`, `/api/favorites` — accounts and favourites in **Cloudflare D1** (SQLite).

All hero/item art comes from `assets-bucket.deadlock-api.com`.

UI languages: **English, Ukrainian, German, Spanish, Russian** (EN / UA / DE / ES / RU), picked from the globe
menu in the header, see §8. The owner communicates in Ukrainian — answer them in Ukrainian.

**Copy rule (owner's request): no full stop at the end of any UI text** — headings, subtitles, blurbs,
buttons, errors, and also API descriptions (stripped automatically, see §8). Write one sentence per string
and join clauses with "—" or "·" instead of ".".

---

## 2. Stack

| Concern | Choice |
|---|---|
| Build | Vite 5 + TypeScript 5 (strict) |
| UI | React 18 |
| Routing | react-router-dom 6 (`BrowserRouter`, v7 future flags on) |
| Data fetching / cache | @tanstack/react-query 5 |
| Animation | framer-motion 11 |
| Tooltips | @floating-ui/react |
| Backend | Cloudflare Pages Functions (TypeScript, Web APIs only — no Node deps), D1 (SQLite), Cache API. `wrangler` + `@cloudflare/workers-types` are dev-only |
| Styling | Plain CSS with design tokens (no Tailwind, no CSS-in-JS) |
| i18n | Own tiny layer in `src/i18n` (typed dictionaries, `Intl.PluralRules`, no library) |
| Fonts | Google Fonts. EN / DE / ES: Big Shoulders Display (display) + Barlow (body). UA / RU: Oswald + Fira Sans (Big Shoulders/Barlow have no Cyrillic), size-matched with `font-size-adjust` (§8). Cormorant Garamond (serif/lore) for all |

Versions are **pinned exactly** in `package.json`. Don't bump majors casually.

---

## 3. Running it

```bash
npm install
npm run dev          # http://localhost:5173 — Vite; proxies /api/* to :8788
npm run dev:api      # wrangler pages dev public :8788 — Functions + local D1 (.wrangler/, git-ignored)
npm run build        # tsc -b && tsc -p functions && vite build && tsx scripts/prerender.ts  -> dist/
npm run prerender    # re-run only the SEO prerender on an existing dist/ (idempotent)
npm run preview      # tsx scripts/preview.ts — serves dist/ like Cloudflare Pages on :4173 (no Functions)
npm run preview:full # wrangler pages dev dist :8788 — the whole production build incl. Functions
npm run typecheck    # app + functions
```

- In `npm run dev` the SPA calls the Deadlock API **directly**; set `VITE_API_PROXY=1` to go through the
  local proxy instead (needs `npm run dev:api`). Production builds read the API snapshots in `dist/data/` first, then
  the proxy, then the API directly. `npm run preview:full` (or the `deadbuff-full` launch config) shows exactly that.
- Accounts work in dev only while `npm run dev:api` runs (Vite forwards `/api` to it, keeping the Host header so
  cookies and the Steam `return_to` stay on `localhost:5173`). The local secret is in the npm script — never reuse it.
- Steam accepts `http://localhost:5173` as OpenID realm, so "Sign in with Steam" works locally too.

**Local machine note (Windows):** on the owner's machine Node is installed through **fnm** and is not on PATH
in non-interactive shells — use the fnm install path (`%APPDATA%\fnm\node-versions\<version>\installation\node.exe`)
or prepend that folder to PATH. `.claude/launch.json` (git-ignored, machine-specific) has `deadbuff-dev` (Vite),
`deadbuff-api` (wrangler, Functions + D1 on :8788) and `deadbuff-preview` (production preview) configs.

### Deploy — Cloudflare Pages (chosen host)
Why Cloudflare: free static hosting + registrar at cost + room for a backend later in the same project
(Pages Functions in `/functions`, D1 database, KV cache, cron) on the same domain → same-origin cookies, no CORS.
- Build command `npm run build`, output `dist`, env `SITE_URL=https://<domain>` (no trailing slash). Node from `.node-version`.
- Without `SITE_URL` the build still works but skips canonical/hreflang/sitemap (warning in the log).
- `.github/workflows/daily-rebuild.yml` pings a Pages deploy hook every 6 hours (secret `CF_PAGES_DEPLOY_HOOK`) so
  prerendered numbers and API snapshots stay fresh (≈120 of the Free plan's 500 builds a month). GitHub pauses
  scheduled workflows after 60 days without repo activity — the SPA then ignores snapshots older than 2 days and
  goes back to the proxy.
- Routing: `/x/y` → `x/y.html` (Pages pretty URLs); `_redirects` (generated) rewrites `/players/*`, `/matches/*`,
  `/me`, `/login`, `/account`, `/compare`, `/heroes/:slug/counters`, `/heroes/:slug/matches`
  (+ the same under every language prefix `/uk`, `/de`, `/es`, `/ru`) to the SPA shell `app.html` — the rule target must be **`/app`, not `/app.html`** (Pages 308-redirects
  `*.html` to the extensionless URL, which turned the rewrite into a redirect and lost the player URL). Unknown
  paths → `index.html` (Pages SPA mode — keep NO top-level `404.html`, it would disable that). `vercel.json`
  mirrors this for Vercel (`cleanUrls` + rewrites).
- `_routes.json` (generated) = `{"include": ["/api/*"]}`: **only `/api/*` invokes a Function** (counted against the
  Free plan's 100k requests/day); pages, JS, CSS and images stay free static files.
- Live: https://deadbuff.pages.dev (Pages project `deadbuff`, production branch `main`), domain `deadbuff.net`
  (registered at Namecheap, DNS on Cloudflare).

### Backend (Pages Functions + D1)
```
functions/                       file-based routes (each file = an endpoint)
  tsconfig.json                  workers types; `tsc -p functions` runs in npm run build
  api/dl/[[path]].ts             GET  /api/dl/<api path>  — Deadlock API caching proxy
  api/auth/register.ts           POST { username, email, password }      → { user } + session
  api/auth/login.ts              POST { login: username|e-mail, password } → { user } + session
  api/auth/logout.ts             POST                                     → clears the cookies
  api/auth/steam/login.ts        GET  ?mode=login|link&next=/uk/me        → 302 Steam OpenID
  api/auth/steam/callback.ts     GET  (from Steam) → verify → sign in / sign up / link → 302 next
  api/me/index.ts                GET  → { user | null } · DELETE → delete account + favourites
  api/me/steam.ts                DELETE → unlink Steam (only when the user has a password)
  api/favorites.ts               GET list · POST {kind,id} | {items:[…]} · DELETE {kind,id} → { items }
  api/nav.ts                     POST {v:[{p: path, r?: referrer, q?: landing ?query, a?: seconds ago}, …]} → 204 — the page views of
                                 one visit (SPA beacon, production only, ≤ 20 per request; a lone {p:…} from an older cached script
                                 still works; bots / other origins / odd paths / /admin / ADMIN_USERS accounts dropped; sets no cookie)
  api/admin/stats.ts             GET ?days=7|30|90|0 → AdminStats, only for ADMIN_USERS (401 guest, 403 others);
                                 account rows carry `accountId`, the page shows Steam nickname + avatar + profile link
  api/[[rest]].ts                any other /api/* → JSON 404
server/                          shared code (outside functions/ so it doesn't become routes)
  env.ts        Env bindings (DB, SESSION_SECRET, PBKDF2_ITERATIONS, DEADLOCK_API_KEY), accountEnv()
  http.ts       json()/fail(), readJson(), sameOrigin() (CSRF), cookies, safeNext(), base64url
  session.ts    signed cookie db_session=<userId>.<expires>.<HMAC-SHA256> (HttpOnly, 30 days) + hint cookie db_auth=1
  password.ts   PBKDF2-SHA256 "pbkdf2_sha256$<rounds>$<salt>$<hash>", constant-time verify, rehash on login when rounds grow
  db.ts         SCHEMA (created on first "no such table"), COLUMNS (ALTER TABLE … ADD COLUMN for shipped tables,
                run on the first "no such column", "duplicate column" = already there), users / favorites / auth_throttle queries
  steam-openid.ts  redirect URL + check_authentication verification
  auth.ts       currentUser(), isAdmin() (ADMIN_USERS: usernames and/or Steam ids), adminUserIds(), userPayload()
                (public user + `admin: true`), validation rules, username from a Steam persona name
  stats.ts      owner stats: logEvent() (auth_events), markActive() (user_days), recordViews() (page_views +
                day_visitors + visits / visit_pages), normalizePath(), visitSource(), visitGeo(), parseUa(), visitorId() (daily salted
                hash), adminStats() (the /admin report, owner's own rows left out)
```
- **Proxy** (`/api/dl`): GET only, sections `assets|analytics|builds|players|matches|leaderboard|patches`. Cache key =
  path + sorted query in `caches.default`. Per-section policy (`policy()`): fresh time (assets 6 h, analytics/patches
  1 h, builds/leaderboard 15 min, steam profiles 1 h, player data 2 min, parsed match metadata 30 days, the bulk
  `matches/metadata` pro feed 5 min (+1 h stale), live `matches/active` 1 min (+5 min stale)) and a
  stale window during which the old copy is served instantly while a background refresh runs (player data and
  matches: none). Upstream 404 is cached 1 min; on upstream 5xx the stale copy wins. Every answer that came from
  the API carries `x-proxy-upstream: 1` (+ `x-cache: hit|stale|miss`); `lib/api.ts` treats a response WITHOUT
  that header (quota page, HTML fallback, network error) as "proxy unavailable" and switches to the direct API
  for the rest of the session. Cache API works on the custom domain (not on `*.pages.dev`).
  **A cache hit is still a Function invocation** (the Function runs before any CDN cache, `cf-cache-status: DYNAMIC`)
  — hence the snapshots below.
  **Own pages only** (02.12): a browser sends `sec-fetch-site: same-origin` for a `fetch()` from our pages
  (Googlebot's renderer too), scrapers that find the open endpoint send nothing — and every such call would spend
  an invocation of the daily quota and our API key. Anything else gets a bare `403` without `x-proxy-upstream`, so
  a browser too old for the header (Safari < 16.4) falls back to the direct API, like when the quota is used up.
  Checking it by hand needs the header: `curl -H 'sec-fetch-site: same-origin' https://deadbuff.net/api/dl/patches -i`.
  A future server-side client of our own (a Discord bot, §11) would need a key instead, not this header.
- **API snapshots** (`src/lib/snapshot.ts`, written by `scripts/prerender.ts`, read by `lib/api.ts`). On 23.11 the
  account hit 90% of the Free plan's 100k Function calls a day: a hero page made 17 proxy calls + 1 `/api/nav`, and
  crawlers rendering ~2190 pages with JS add up fast. Now the prerender calls the API through the SPA's own fetchers
  (`api.setTransport()`), with `DEFAULT_FILTERS` (all ranks, 7 days), and saves each answer as
  `dist/data/<hash>.json`; the SPA's `get()` computes the same hash for the same query and reads the static file
  (free, unlimited, also works when the Function quota is used up). Details:
  - key = path + sorted non-empty params, an open window `min_unix_timestamp = dayStart(N)` written as `days=N`
    (`snapshotKey()`), so a snapshot from this morning still answers "last 7 days" after midnight UTC; file name =
    53-bit hash of the key (`snapshotHash()`); `dist/data/index.json` lists the hashes in this build + its time
    (preloaded by every page). Hashes that clash are left out. An index older than 2 days is ignored.
  - saved: assets (heroes, items, ranks, generic-data, build-tags, npc-units in 5 languages; map, English upgrades,
    patches), default-filter stats (hero, counter, synergy, lane, item stats overall / by hero / by minute / per hero /
    vs each enemy, ability orders, build stats, badge distribution, the newest patch's before / after windows), the
    first `/builds` page per hero (weekly favourites, 50), home's 6 trending builds and each hero's 10 most played
    builds by id (taken from the lists when possible). ~705 files, ~77 MB (items ≈ 6.5 MB per language).
  - **Steam profiles** of every author shown (`account_ids` lists change as builds load, so not one file per query):
    `data/steam-0…7.json` (by `account_id % 8`, only `account_id / personaname / avatar / avatarmedium`); the index
    lists the account ids, and `fetchSteamProfiles()` uses the shards only when every requested id is there.
  - pro tracker: `data/pros.json` (the pro list, ~20 KB — built from the 5 leaderboards + rank lookups, which are NOT
    saved as snapshots) and each hero's pro games (`fetchProMatches` with the hero, 14 days, 40 games; "no games" is
    saved as `[]`) — so the hero page's pro block costs no request. The /pros feed and live matches are not saved
    (always through the proxy, fresh).
  - not saved: other rank / period filters, players, matches, leaderboard (hourly), build searches and tags.
  - `_headers` (generated): `/data/*` → `Cache-Control: public, max-age=300` + `X-Robots-Tag: noindex`.
  - Numbers with the default filters are therefore up to ~6 h old (rebuild every 6 h), like the prerendered pages.
- **Owner stats** (`server/stats.ts`, `/admin`): sign-up method comes from `users` itself (Steam sign-ups never get a
  password → `pass_hash IS NULL`), so it covers every account; sign-ins / sign-ups / Steam links are logged in
  `auth_events` from 17.11.2026; `/api/me` marks the user active for the day (`user_days`); the SPA collects a view
  per route change and sends them in ONE `POST /api/nav` per visit (production builds) → `page_views` (day × path, player / match ids folded to
  `:id`) + `day_visitors` (SHA-256 of day + IP + UA + SESSION_SECRET, truncated — no cookie, unlinkable across
  days). **Visits** (`visits` + `visit_pages`, from 18.11): the same daily hash with < 30 min between pages = one
  visit; a visit keeps device / browser / OS (rough UA parse, "Steam" = the in-game overlay), the rough place from
  Cloudflare's IP geolocation (`visitGeo()`: `request.cf` country, `city`, `region`, `isp` = `asOrganization`; free on
  every plan; city is often the provider's hub and a VPN shows the VPN — coordinates / postal codes are not kept, the IP
  itself is never stored), where it came from (the SPA sends `document.referrer` and the landing `?query` with the first view of a page load;
  `visitSource()`): `ref` = referrer host (an app id for Android app referrers), `ref_path` = the referrer's page path
  when that site sends it (most send only the domain; referrer query strings are dropped — they can hold tokens),
  `term` = search words when a search engine passes them (Google never does) or `utm_term`, `tag` = landing-link
  tags `ref / utm_source / utm_medium / utm_campaign / utm_content / src / source / from` + `via=<platform>` for ad
  click ids (fbclid, gclid…; the token itself is not kept). A visit without a source takes the first one a later
  page load brings (direct, then a new tab from Google), a known one is never overwritten. The account when logged
  in, and its pages in order (bare path + time). The report reads them for "Visits in detail": per-page
  views / visitors / visits / "max by one visitor" (inflation check), top visitors (6-char label of the hash,
  username if logged in), "Where they come from" (source key = referrer host, else `#<tags>`, else direct; the
  SPA's `lib/sources.ts` names them and groups them into search / AI assistants / social & streams / partners /
  other sites / tagged links / direct, each source with its top landing pages; plus top link tags, referrer pages
  and search words), "Who visits" (countries, cities, providers, devices, browsers, systems), latest 60 visits (each
  with city / provider, the site language and its source chips). **The owner is never
  counted**: `/api/nav` reads the session cookie and drops ADMIN_USERS accounts, `/admin` itself is never recorded,
  and a browser where an admin was logged in sets `localStorage deadbuff.nostats=1` (Layout → `skipThisBrowser()`)
  and stops sending beacons; `adminStats()` also filters admin user ids out of `user_days`, `auth_events` and
  `visits` (retroactive). **Batched** (02.12, `lib/admin.ts` → `recordViews()`): views wait in memory and go out in
  one beacon when the tab is hidden or closed (`visibilitychange` → hidden + `pagehide`; iOS fires only the latter),
  when 10 have piled up, or 4 minutes after the first at the latest — each with `a` = seconds ago, so the stored
  times are the real ones. A page opened in a background tab is sent at once (it never goes "hidden"); a single
  `{"p":…}` is still accepted, because browsers keep the old script in cache for a while. The server caps a request
  at 20 views, groups the counters per path, touches the visit once and keeps at most 60 pages per visit. Cost: one
  beacon per spell of attention (every alt-tab flushes), so 1 Function call, 1 D1 read and ~3 + one row per view
  for a handful of pages at once — before it was one call and
  ~4–6 rows for every single page (Free: 100k calls and 100k rows written per day, and ~100k calls a day is exactly
  what blew the quota on 01.12, see Частина II §6 п. 40). `/api/` stays disallowed in robots.txt, so Googlebot renders are not counted.
  **Crawlers send no beacon** (20.12, `lib/bots.ts`): AI crawlers that render pages with JS ignore robots.txt for the
  page's own requests and sent ~100k beacons a day (Частина II §6 п. 41); the SPA now skips the beacon for bot user
  agents and for `navigator.webdriver` browsers, so no Function call is spent — the server's `isBot()` uses the same list.
  **Crawlers get snapshots only** (21.12, `isCrawlerWithoutLiveData()` → `api.ts` `snapshotsOnly`): the quota went
  again the next day in under 3 hours — rendering a player or match page makes 2–6 proxy calls and those pages
  link to each other without end. Automated browsers that are not search engines (`SEARCH_UA`: Googlebot, Bingbot,
  Applebot, DuckDuckBot, Yandex keep live data) now get the static snapshots and an `ApiError(503)` for anything
  else — no proxy call, no direct call to the partner's API. robots.txt also closes `/players/` and `/matches/`
  in every language (Частина II §6 п. 42).
  Deleting an account removes its `user_days` and clears `user_id` in `auth_events`. Endpoint name is `/api/nav` on purpose: "hit"/"track"/"collect"
  paths are on ad-block lists.
- **Sessions** are stateless (no sessions table). Logout clears cookies; to log everyone out rotate `SESSION_SECRET`.
  `db_auth=1` (readable by JS, no secret) lets the SPA skip `/api/me` for guests.
- **Security**: every POST/DELETE checks the `Origin` header (+ SameSite=Lax cookie); the user id comes only
  from the session; login is throttled (15 attempts / 15 min / IP), sign-up 6 / hour / IP (`auth_throttle`);
  unknown logins still spend a full PBKDF2 round (no timing leak); usernames are unique case-insensitively in any
  script (`username_key` = lower-cased — SQLite NOCASE only folds ASCII). Steam login: nonce in an HttpOnly cookie
  scoped to `/api/auth/steam` must equal the `n` inside the Steam-signed `return_to`; `check_authentication` must
  answer `is_valid:true`; `claimed_id` must be `https://steamcommunity.com/openid/id/<17 digits>`.
- **PBKDF2 rounds**: 60 000 by default because the Free plan allows ~10 ms CPU per request (100 000 rounds ≈ 13 ms).
  The count lives in each hash: raise `PBKDF2_ITERATIONS` (max 100 000) on Workers Paid and hashes upgrade on next login.
- SteamID64 → `account_id` = `steam64 − 76561197960265728` (`src/lib/steam.ts`, shared with the server).
- Frontend: `lib/auth.ts` (`useAuth`, `useAuthActions`, `steamUrl`), `lib/favorites.ts` (`useFavorites`,
  `<FavoritesSync/>` merges guest favourites into the account after login), `lib/me.ts` (`useMe()` = linked
  Steam account, else the local "It's me").

---

## 4. File map

```
index.html                 fonts, preconnects, favicons, default meta (the prerender rewrites title/meta per page)
public/
  favicon.svg              source of the mark; favicon.ico + favicon-48/96/192.png + apple-touch-icon.png are
                           generated from it — Google only shows a site icon it can fetch as a raster file, and
                           /favicon.ico must exist or the SPA fallback answers it with HTML
vite.config.ts             single "vendor" chunk for node_modules
scripts/
  prerender.ts             SEO: static HTML per route × language, sitemap.xml (index) + sitemap-*.xml, robots.txt, app.html, _redirects,
                           _headers; API snapshots in data/ (+ data/index.json, data/steam-N.json)
  preview.ts               local server for dist/ that mimics Cloudflare Pages routing
.github/workflows/
  daily-rebuild.yml        Cloudflare Pages deploy-hook ping every 6 hours (fresh prerendered numbers and API snapshots)
src/
  data/
    roles.ts               HERO_ROLES: Dota-style position ratings 0–10 per hero (edit numbers here)
  main.tsx                 I18nProvider > QueryClient > FilterProvider > Routed (BrowserRouter, basename = "" | "/uk" | "/de" | "/es" | "/ru",
                           keyed by language), imports CSS in order
  App.tsx                  routes + AnimatePresence page transitions (keyed by first 2 path segments); no scroll
                           reset on mount so a language switch keeps the scroll position
  i18n/
    index.tsx              I18nProvider + useT(): { t, rich, ago, lang, meta, setLang }; persists language,
                           sets <html lang> and the number/date locale synchronously
    context.ts             the React context, kept in its own module so dictionary edits hot-reload cleanly
    types.ts               Msg type, LANGS (id, menu code + native name, Intl locale, og:locale, API `language`,
                           URL prefix), langFromPath(), pathForLang(), langFromBrowser()
                           langFromPath(), pathForLang()
    en.ts                  English strings — defines the key set (MsgKey)
    uk.ts / de.ts / es.ts / ru.ts   translations — Record<MsgKey, Msg>, TypeScript fails if a key is missing
    wiki/en.ts … ru.ts     texts of the wiki articles (souls, shop, combat, ranks, glossary), spread into the main
                           dictionaries (`...wikiEn`) — the map article's keys stay in the main files
  lib/
    api.ts                 ALL Deadlock API calls live here (fetch wrapper: static snapshot → proxy /api/dl → direct
                           fallback, endpoints, StatFilters -> params, DEFAULT_FILTERS, dayStart(), setTransport() for
                           the prerender)
    snapshot.ts            API snapshots in dist/data/: snapshotKey(), snapshotHash(), index / Steam shard file names —
                           shared by the SPA (lookup) and the prerender (writing)
    auth.ts                own backend: useAuth() (only with the db_auth hint cookie), useAuthActions()
                           (login/register/logout/unlinkSteam/deleteAccount), steamUrl(), own() fetch helper
    favorites.ts           useFavorites() (server when logged in, localStorage for guests), <FavoritesSync/>
    draft.ts               draft maths: pairIndex(), scoreHero()/rankPicks() (counter + synergy effects beyond the
                           heroes' own strength), answersTo() (best answers to one enemy), countersOf() (counter page:
                           counters + victims of one hero, MIN_PAIR_GAMES = 300), teamRoles() (missing position),
                           itemsVsLineup()
    threats.ts             draft items (24.11): heroKit()/abilityTags() (stun/root/silence/sleep/lift/heal/channel
                           ult from ability properties; ally barrier/heal and airborne from class-name lists),
                           buildPlan() (threats → answer items → ranked plan + team notes), itemRates() (item-stats
                           bucket=hero → share of a hero's games with an item), topSources()
    types.ts               API response types (only fields we use) + client fields Hero.slug / Hero.name_en
    filters.tsx            FilterProvider/useFilters: rank bracket + period, persisted in localStorage
    heroes.ts              slug, role keys, hero colours/images, abilities lookup, buildHeroRows(), assignTiers()
    roles.ts               positions: heroRoleScores(), heroPositions() (roles ≥ 7 + top role), playsPosition()
    lanes.ts               lane list from lane_info + bestLane() — only for the header chip "Best lane: …"
    items.ts               slots, property formatting, ability key stats + upgrade text, item tooltip data
    format.ts              locale-aware number/percent/time formatting (setFormatLocale), wrTone() colour scale
    builds.ts              BUILD_STEP (10 revealed per "Show more"), BUILD_PAGE (50 per API page), uniqueBuilds(), buildCategoryName() (game tokens like "#Citadel_HeroBuilds_EarlyGame" → "Early game", also in the prerender)
    html.ts                sanitizeHtml() for API description fragments (strips scripts/on* handlers) + trimDot(),
                           loreParagraphs() (lore is split by "
" OR "<br><br>" depending on the hero)
    seo.ts                 useDocumentMeta(title, description) — runtime twin of the prerendered tags
    season.ts              newYear(): the year to greet from 20 December to 10 January, else null
    steam.ts               SteamID64 ⇄ account_id, parseAccountInput() (links, SteamID3, ids) — also used by server/
    admin.ts               AdminStats / VisitStats types (copy of server/stats.ts), useAdminStats(), sendPageView() →
                           queues the view, flushViews() sends the queue to /api/nav in one beacon per visit (tab hidden /
                           closed, 10 views, or 4 min; + referrer and landing ?query once per page load),
                           skipThisBrowser() (owner's browser), dayRange(); no beacon at all for bot user agents
                           or `navigator.webdriver` (automation)
    bots.ts                BOT_UA / isBotUa(): crawler, link-preview and script user agents — shared by the beacon
                           (lib/admin.ts) and server/stats.ts isBot(); isAutomatedBrowser() (+ navigator.webdriver),
                           SEARCH_UA, isCrawlerWithoutLiveData() → api.ts serves such tabs snapshots only
    pros.ts                pro tracker: computePros() (top PROS_PER_REGION of each region's leaderboard → accounts,
                           same-name entries resolved to the best-ranked account), PROS_FILE (dist/data/pros.json),
                           feed windows (hero page 14 d / 40 games, /pros 3 d — lobbies 14 d — / 100), proGames()
                           (rows: pro × match, final build = shop items kept), heroTally / proTally / itemTally,
                           REGION_TAG
    sources.ts             /admin visit sources: sourceInfo(key) → kind (search / ai / social / partner / site / tag /
                           direct) + brand name (Google, Google app, ChatGPT, Twitch…), tagName(), readablePath()
    me.ts                  useMe() = linked Steam account of the logged-in user, else "It's me" (localStorage,
                           setMe()/useLocalMe())
    match.ts               match page maths: purchases(), teamTotals(), laneResults() (who won each lane on souls at 10:00),
                           soulLead(), objectiveEvents(), killMatrix() (who killed whom, from death_details),
                           statAt()/finalStat() over the stat snapshots
    wiki.ts                wiki articles declared once (ARTICLES: map, souls, shop, combat, ranks, glossary → sections →
                           blocks of dictionary keys / functions of WikiCtx), LEVEL_SOULS, RESPAWN — rendered by React
                           (pages/wiki/Article.tsx) AND by scripts/prerender.ts, so the static text matches the page
    map.ts                 wiki data: MAP_LAYERS, CAMP_KINDS / OBJECTIVES / LANES / DISTRICTS / TIMELINE (hand-written
                           spawn times etc.), ziplines(), mapMarkers(), districtSpots(), wikiNumbers() — pure, also prerender
    patches.ts             mergeSteamNews() (the API's changelog + Steam's patch notes → one list, build time only),
                           patchTimeline() (updates ≤ 2 days apart = one entry: a patch with its hotfixes; Street Brawl
                           hotfixes left out), patchWindows() (7 days before vs 7 days after, cut at neighbouring
                           patches), patchImpact() — pure, also used by prerender
  hooks/
    useAssets.ts           useHeroes / useItems / useRanks / usePatches (static data, cached forever,
                           fetched in the UI language; heroes merge English slugs with localised text)
    usePros.ts             usePros() (static pros.json, else computePros()), useProMatches(query), useActiveMatches()
    useStats.ts            analytics hooks (hero stats, item stats, counters, synergy, ability orders,
                           build stats, builds, steam profiles). All keyed by the global filters. Plus
                           useHeroStatsAtRank() (dashboard / analysis), useTopItemStats() (Ascendant+ item timings),
                           useItemStatsVsEnemies() (draft), useItemStatsVsEnemy() (counter page, all heroes)
    useHeroData.ts         derived data: useHeroMatchups(), useHeroItemRows(), useLaneAgg() (lanes + aggregates, header chip only)
    useMediaQuery.ts       useMediaQuery('(max-width: 720px)') + HIGH_PRIORITY ({ fetchpriority: 'high' } for the LCP image)
    usePlayer.ts           player queries: steam search, match history, per-hero stats (one or several accounts,
                           optional period), rank, teammates
  components/
    Layout.tsx             sticky header (scroll-tinted): NAV (6 main tabs) + MoreMenu ("three lines" button with the
                           MORE sections; inline in the mobile burger), AccountMenu ("Log in" button, or the avatar
                           with Dashboard / My profile / Compare / Account / Log out), LangSwitch (globe button →
                           dropdown of native language names), footer, Logo; mounts <FavoritesSync/>
    NewYear.tsx            seasonal decor: Garland (under the header), Snow + NewYearGreeting (home banner)
    FavButton.tsx          star toggle for a favourite hero (with label, hero header) or build (icon, build card)
    SiteSearch.tsx         header/home search ("/" hotkey, arrows + Enter): heroes (+ a tab word, "haze build" →
                           /heroes/haze/builds), sections (PAGES: "tier list", "my stats", "matches"…, matched on the
                           translated name AND English keywords), shop items (loaded only once the search is used),
                           a pasted number → match / player id. "deadlock" is stripped from the query
    FilterBar.tsx          rank dropdown (with rank badge images) + period segmented control
    UI.tsx                 SectionTitle, Panel, TierBadge, Skeleton(Rows), ErrorState, Empty,
                           CountUp, Segmented (animated pill), Page (route transition wrapper), Diamond
    WinRate.tsx            WinRate (coloured %), Delta, WinRateBar (centred on 50%), MeterBar
    Tooltip.tsx            floating-ui tooltip in a portal (variant "label" | "card")
    ItemIcon.tsx           item square w/ slot colour + tier pips + rich ItemCard tooltip; `annotation` →
                           small "!" badge with the note as a native title tooltip (owner wants it kept simple)
    Position.tsx           PositionChip(s), PositionFilter (All / Carry / Playmaker / Pick / Support), RoleBars (0–10);
                           monochrome by default, `colored` only on the hero profile
    Ability.tsx            AbilityGlyph, AbilityIcon (with tooltip), AbilityCard (collapsed to icon + name +
                           one-line preview; click the head to reveal description, stats and T1–T3)
    AbilityOrderGrid.tsx   Dotabuff-style skill order grid (◆ unlock, I/II/III upgrades)
    BuildCard.tsx          collapsible build: pinned tag icons, preview items -> categories, skill order, copy build ID
    BuildTagFilter.tsx     build-tag chips (shared by the hero Builds tab and the build browser)
    HeroCard.tsx           portrait card (forwardRef, layout="position"), cursor light, "gloat" art on hover
    HeroChip.tsx           HeroAvatar + HeroChip (avatar + name link); HeroTabLinks ("Builds · Items" links to the hero's
                           two tabs) + HeroTabsChip (chip with those links: item pages, the grid under /builds; counter rows)
    ProGames.tsx           ProGameList (pro feed rows: result, hero, pro, K/D/A, souls, final build, time, match id →
                           /matches/:id; "lobby" chip) + ProName (→ /players/:id, region tag + leaderboard place)
    ItemTable.tsx          sortable/filterable item stats table (hero page + items page)
    Html.tsx               renders sanitized API HTML
  pages/
    Home.tsx               banner + rotating hero Showcase (swipe on phones), numbers strip, meta snapshot (a
                           swipeable row on phones), DraftPromo (most picked heroes as an enemy lineup → /draft),
                           hero grid, trending builds, patch list
    Heroes.tsx             meta table (sortable, position + class filters, Position column).
                           Exports ROLE_FILTERS, useRoleOptions(), heroMatches()
    TierList.tsx           S/A/B/C/D rows of HeroCards, position filter
    Items.tsx              shop view (slot tabs × tier columns; items without stats are hidden) / table view
    Builds.tsx             global build browser: hero picker (no "All" — defaults to the first hero in the list,
                           owner's request), sort, name search, build-tag filter, "Show more"
                           (same server-side tag/pagination logic as the hero Builds tab)
    Players.tsx            player search (+ RankEmblem), "My profile" card
    Matches.tsx            /matches: open a match by ID + "My recent matches" of the profile marked "It's me"
    Item.tsx               item page: header stats, who buys it (bucket=hero), buy-minute chart (bucket=game_time_min),
                           shop card, built from / upgrades into
    Match.tsx              match page, four tabs: Scoreboard (team tables), Stats (team comparison bars,
                           per-player rankings, kill matrix), Lanes (lane winners), Timeline (soul lead, objectives,
                           item timings). Rows of the profile marked "It’s me" get `.is-me` everywhere
    Patches.tsx            patch impact: patch picker (?patch=YYYY-MM-DD), winners / losers, full before/after table
    Leaderboard.tsx        Valve ranked leaderboard: region switch (?region=), hero dropdown (?hero=slug); exports HeroSelect
    Pros.tsx               /pros pro tracker: region (All / EU / NA / SA / ASIA / OCE), mode (all / ranked / lobby),
                           hero filter (URL params); LiveGames (Watch-tab matches with pros, soul lead, spectators),
                           the feed (ProGameList), aside "Pro meta" (heroes in the feed, click = filter) + the pro list
    Player.tsx             player profile (normal-mode matches only), "It's me" (hidden when Steam is linked),
                           "Compare with me". Exports MatchList (every row links to /matches/:id, or its
                           Analysis tab with `analysis`) and normalMatches()
    MatchAnalysis.tsx      Match → Analysis tab: pick a player, purchases with their minute vs the Ascendant+
                           average buy minute on that hero (last 30 days), summary, core items skipped
    Login.tsx              /login: Sign in with Steam + log in / sign up form (?mode=register, ?next=/path).
                           Exports SteamButton, SteamGlyph
    Account.tsx            /account: details, Steam link/unlink, log out, delete account
    Admin.tsx              /admin (owner only): accounts by sign-up method, active users, sign-ins by kind, sign-ups
                           and views by day (CSS bar charts), top pages, languages, newest accounts; VisitsDetail with
                           Whence (sources grouped, landing pages, tags) and VisitSource chips per visit
    Dashboard.tsx          /me: your WR per hero vs the average at your rank, strongest / weakest heroes, tiles,
                           favourites, recent matches. Exports PeriodSwitch (30 d / 90 d / all), heroVsRank(),
                           totals(), useRankName()
    Compare.tsx            /compare?a=&b=: two players side by side (CompareRow bars), games together,
                           heroes both play; friend picker = Steam search + the people you play with
    Draft.tsx              /draft: Match / Lane + "My team" switches, board ("You" first, teammates when on · vs · enemy 6
                           or lane 2) + hero pool (target switch, search + Enter), YourPick + DraftPlan + CoreItems,
                           Picks (top-3 Podium + list, sort win chance / counter effect, position filter), side panels
                           TeamNeeds / Answers / Avoid / HowItWorks; state in the URL (?me=&e=&a=&m=line&l=), old
                           ?mode= links still open
    draft/Plan.tsx         DraftPlan: items against the lineup with reasons (PlanCard), threat cards, teammates
                           (TeamNotes), lane matchup (LaneSummary) + usual start (LaneStart)
    About.tsx              /about: who makes the site (owner = Deadlock streamer BethakZS → TWITCH_URL), live numbers,
                           three feature cards, data / Deadlock API partner card, ingest tool link
    Counters.tsx           /counters (CountersIndexPage) and /counters/:slug (CountersPage): best counters, heroes it
                           beats, items against it; exports CounterGuideGrid (also on /draft)
    wiki/
      index.tsx            WikiPage shell for /wiki and /wiki/:slug: title + lead, article tabs, sticky SectionBar (chips of
                           the current article's sections, the one being read lights up — owner's request)
      MapArticle.tsx       the map article (/wiki): interactive minimap (layers, "seen from" Hidden King / Archmother,
                           nearest-marker tooltip), lanes + districts, objectives, neutral camp table, events, timeline, moving
      Article.tsx          renders a declarative article from lib/wiki.ts (p / cards / table / terms / link blocks) + the
                           custom blocks Levels (0–35), Tiers (shop prices + items per slot) and Ranks (badge distribution)
    NotFound.tsx
    ServerDown.tsx         /api/* while the Functions are down: "Sign-in is temporarily unavailable" + Retry / home
    hero/
      HeroPage.tsx         header (bg art, portrait, SVG name, stats) + sticky tabs; sets --hero colour on <html>
      HeroOverview.tsx     abilities, skill order, most played builds, pro players (HeroPros) | positions (role bars), core items, matchups, base stats
      HeroPros.tsx         the pros' games on the hero (14 days, build snapshot), "Who of the pros plays it", "What the pros build"
      HeroBuilds.tsx       Most played / Highest win rate / Trending + build-tag filter + "Show more" pagination
      HeroItems.tsx        ItemTable for this hero
      HeroMatchups.tsx     counters (vs) / synergies (with)
      HeroCounters.tsx     "Counters" tab: one line on what to do, items against the hero, who beats it, what its kit brings
      HeroMatches.tsx      "My matches" tab: my own games on this hero (lib/me.ts), ten per page, newest first
      HeroLore.tsx         lore with drop cap + playstyle (paragraphs via loreParagraphs(), rendered as sanitized HTML)
  styles/
    tokens.css             design tokens (colours, fonts, radii, easing) — single source of truth
    base.css               reset, film-grain + glow atmosphere, typography helpers, .container/.page
    components.css         component styles (BEM-ish: .block__elem, .is-state, .block--variant)
    pages.css              page layouts + responsive rules
    features.css           accounts, favourites, dashboard, compare, match analysis
    draft.css              draft helper + counter pages
    wiki.css               wiki (map, markers .mk--{layer}, lanes, objectives, camp table, timeline)
    season.css             New Year garland, snow and greeting
```

### Routes

| Path | Page |
|---|---|
| `/` | Home |
| `/heroes` | Hero win-rate table |
| `/tier-list` | Tier list |
| `/heroes/:slug` | Hero overview (`slug` = `hero.slug` = `heroSlug(englishName)`, e.g. `lady-geist`, `mo-and-krill`, `the-doorman`). Always English, so links don't change with the UI language |
| `/heroes/:slug/:tab` | `builds` · `items` · `matchups` · `counters` · `matches` · `lore` (unknown tab → redirect to overview). `counters` and `matches` (`HERO_SPA_TABS`) are SPA-only: never prerendered, rewritten to `/app`, `noindex` — the counter guide stays indexed once at `/counters/:slug`, and "my matches" is personal |
| `/items` | Item stats |
| `/items/:slug` | Item page. `slug` = `itemSlug(englishName)` (`mystic-burst`) in every language — `useShopItemSlugs()` loads the English upgrade names outside EN. Unknown slug → `/items` |
| `/matches` | Match lookup by ID + my recent matches |
| `/matches/:matchId` | Match page (SPA only, not prerendered — rewritten to `/app` like players). `?tab=stats|lanes|timeline|analysis` opens a tab |
| `/draft` | Draft helper. `me=` your hero, `e=` enemy slugs (≤6), `a=` teammate slugs (≤5, used only while the "My team" switch is on; it turns on by itself when the link has teammates, switching it off keeps them, and "Copy link" with it off drops `a=`), `m=line` Lane mode with `l=` the two lane opponents. Old `?mode=team|build` links still parse (build without `me` = first ally) and are rewritten on the first edit. Prerendered (how it works + every hero's best counters as text). Main tab in the header since 24.11 |
| `/counters` | Counter guides index (every hero → its counter page). Prerendered |
| `/about` | About the site and the owner (streamer BethakZS, Twitch link), data source / partner. Linked from the footer ("Browse" column) and the site search ("about", "twitch", "bethakzs"). Prerendered with an `AboutPage` JSON-LD (author = BethakZS, `sameAs` Twitch) |
| `/wiki` | Wiki: the map — interactive minimap with layers, lanes and districts, objectives, neutral camps, events, match timings, getting around. In the "three lines" menu (after Draft helper) and the site search ("wiki", "map", "urn", "midboss"…). Prerendered (all sections as text) |
| `/wiki/:slug` | Wiki articles: `souls` (souls, sharing, orbs, unsecured souls, comeback, levels 0–35, respawn), `shop` (tiers & prices, slots, where to buy, selling, investment bonus), `combat` (damage & resists, headshots, melee & parry, stamina & movement, crowd control, healing), `ranks` (badge distribution, last 30 days), `glossary`. Unknown slug → `/wiki`. Each is prerendered and in the site search |
| `/counters/:slug` | Who counters a hero: best counters (draft maths), heroes it beats, items against it, link into `/draft?e=slug`. Prerendered. Unknown slug → `/counters` |
| `/compare` | Compare two players: `?a=` (default: me) `&b=` (SPA only) |
| `/login` | Sign in with Steam / log in / sign up (`?mode=register`, `?next=/path`, `?steam=error`) (SPA only) |
| `/account` | Account details, Steam link (`?steam=linked|taken|error` after the round trip), log out, delete (SPA only) |
| `/patches` | Patch impact; `?patch=YYYY-MM-DD` picks an older patch |
| `/leaderboard` | Ranked leaderboard; `?region=NAmerica` / `?hero=haze` |
| `/pros` | Pro tracker; `?region=Europe` / `?mode=ranked|lobby` / `?hero=haze`. Main tab in the header since 25.11. Prerendered (newest pro games of the build + the pro list per region) |
| `/builds` | Build browser |
| `/players` | Player search (Steam name, profile link, SteamID64, SteamID3 or account id) |
| `/players/:accountId` | Player profile: rank, recent form, match history, heroes, teammates; "It's me" button |
| `/me` | Personal dashboard of "me" (linked Steam account, else "It's me"); guests get a sign-in prompt (SPA only) |
| `/admin` | Site stats for the owner (users in the `ADMIN_USERS` variable): sign-ups Steam vs password, sign-ins, active users, page views, then "Visits in detail" (visits, who opened which pages, top visitors, where they come from — source groups with landing pages, link tags, referrer pages, search words — countries, cities, providers, devices, latest visits with city / provider and source chips). The owner's own activity is not counted. Shown in the account menu only to admins. SPA only (rewritten to `/app`) |
| `/api/*` | "Sign-in is temporarily unavailable" (`ServerDown.tsx`). The SPA only renders here when the Pages Functions didn't run (daily quota used up → Pages serves `index.html` for `/api/*`) — in practice "Sign in with Steam" and the way back from Steam, which used to end on the 404. "Retry" goes to the router path WITHOUT the language prefix the SPA may add (`/uk/api/…` is a page, only `/api/…` reaches a Function); after the Steam callback it goes to `/login`. `noindex`. The password form says the same: `own()` turns any non-JSON answer into `AuthFailure('unavailable')` |
| `*` | 404 |

**Every route also exists under `/uk`, `/de`, `/es`, `/ru`** (`/uk/heroes/haze/builds`). The language prefix is the React Router
`basename` (`main.tsx` → `Routed`), so in-app links are always written WITHOUT the prefix (`to="/heroes/haze"`).
Switching language rewrites the URL (`pathForLang`) and remounts the router. On a first visit whose browser
language (top choice) is one we support — or with a saved choice — an English URL is moved to that language's
prefix; crawlers (UA with bot / crawl / spider / headless, checked in `detect()`) always get the URL they requested, in that URL's language, whatever their storage says.

### SEO prerender (`scripts/prerender.ts`, runs in `npm run build`)
Writes a static HTML file for every public route × language (≈432 routes × 5 ≈ 2160 pages: the old 226 + a page per shop item that has stats in the last 7 days (~156) +
/patches + /leaderboard + /matches + /draft + /counters + a counter page per hero (~44) + /about + /wiki + 5 wiki articles): own `<title>` /
description (same `meta.*` dictionary keys as the runtime `useDocumentMeta()`), canonical + hreflang
(en, uk, de, es, ru, x-default), Open Graph / Twitter tags (hero card art as image), JSON-LD on the home page (an `@graph`
of WebSite — `alternateName`, `url` always the domain root, as Google's site-name rules want — and Organization with
logo, `sameAs` and founder: these are the brand signals for the bare query "deadbuff"; the home h1 also starts with an
`.sr-only` "Deadbuff — " before the eyebrow) (and any
page with `jsonLd` in its `PageDef` — /about; every wiki page: Article + BreadcrumbList, the glossary also a DefinedTermSet), and a
static text version of the page inside `#root` (`.seo-static`: hero role, stats, abilities with T1–T3,
top builds with every item by category, the hero's items with pick / win rate / buy minute, win rate against every
enemy, counters, lore, hero links) that React replaces on mount. Every static page carries the site nav (`navBlock()`)
and a footer (`footBlock()`: wiki articles, counter guides, about); every hero tab also links its counter guide and the
other heroes of its class; every item page its shop column (same slot and tier). `/builds`, item pages (who buys it)
and counter pages (best counters + the hero itself) link each hero's Builds and Items tabs — `heroTabLinks()` here,
`HeroTabLinks` in the app; keep both, Google indexes the rendered page (26.12: 4 → ~52 pages link to each of these tabs). **Every page needs its own title AND
description** — the hero tabs use `meta.hero.<tab>` + `meta.desc.hero` (overview) / `meta.desc.hero.<tab>`, in
both the prerender and `HeroPage` (19.11: one shared description made Google treat 1100 hero pages as duplicates).
Data is fetched from the
API at build time through the SPA's own fetchers with `DEFAULT_FILTERS`, so every answer is also saved as an API
snapshot (§3 → Backend) (hero-stats over 7 days, counters, top 5 builds per hero, item-stats overall + by hero + of every
hero against each enemy (`enemy_hero_ids`, one call per hero, for the counter pages),
latest patch impact, Europe leaderboard). Player and match pages are not
prerendered. When adding a page or a hero tab: add its `meta.*` keys (title and description, unique per page and
language), call `useDocumentMeta()` in the page AND add it to `pages()` in the prerender script. Check with a build:
no two pages may share a `<title>` or description, and a static page should not be a few words with only tab links.

`sitemap.xml` is a **sitemap index** pointing at one file per page kind (`SITEMAP_GROUPS`): `sitemap-pages.xml` (home,
lists, draft, about… — 60), `sitemap-heroes.xml` (hero pages with their tabs — 1100), `sitemap-counters.xml` (220),
`sitemap-items.xml` (780), `sitemap-wiki.xml` (30). Search Console reports indexing per file (Sitemaps → a file →
"See page indexing"), which shows which kind of page Google leaves out. The submitted URL stays `/sitemap.xml`.

**robots.txt must keep `Allow: /api/dl/`.** Googlebot renders pages with JS and obeys robots.txt for every
request the page makes; React replaces the static text on mount, so with the data calls blocked Google indexes
a skeleton / error state ("Crawled – currently not indexed"). The direct fallback `api.deadlock-api.com`
disallows all bots in its own robots.txt, so our proxy is the only way Google gets the data. Proxy answers carry
`X-Robots-Tag: noindex` (used for rendering, never listed). `/api/auth`, `/api/me`, `/api/favorites` stay disallowed.
Player and match pages (`/players/`, `/matches/` under every language prefix) are disallowed too (21.12): personal,
never in the sitemap, an endless graph of links that AI crawlers rendered by the hundred thousand.

---

## 5. Data flow

```
FilterProvider (rank, days)  ──►  StatFilters { minBadge?, days }
                                        │
hooks/useStats.ts  ── queryKey includes filters ──►  lib/api.ts  ──►  /data/<hash>.json (build-time snapshot, default filters)
        │                                                   ├── else /api/dl (edge cache)  ──►  api.deadlock-api.com
        │                                                   └── fallback: api.deadlock-api.com directly
        │
lib/auth.ts · lib/favorites.ts  ──►  /api/auth/*, /api/me, /api/favorites  ──►  D1
        ▼
derived helpers (lib/heroes.ts buildHeroRows, hooks/useHeroData.ts)  ──►  pages/components
```

* **Static data** (`/assets/heroes`, `/assets/items`, `/assets/ranks`) is cached with `staleTime: Infinity`,
  keyed by language (`['items', 'ukrainian']`) with `keepPreviousData`, so switching language keeps the old
  texts on screen until the new ones arrive. Heroes are always also fetched in English (slugs, search).
* **Analytics** use `staleTime: 10 min` + `placeholderData: keepPreviousData` so changing filters
  keeps old numbers on screen while the new ones load (the FilterBar shows an "updating" spinner).
* `filterParams()` rounds `min_unix_timestamp` **down to the UTC day** (`dayStart()`) — a query stays identical for
  a whole day, so our proxy's edge cache (and the API's CDN) keep hitting; "7 days" = 7–8 days of matches. Don't use
  `Date.now()` directly in query params. The prerender uses the same fetchers (`DEFAULT_FILTERS`), so its queries are
  the app's queries and double as API snapshots.
* Never call `fetch` from components. Add an endpoint to `lib/api.ts`, a hook to `hooks/`, then use it.

---

## 6. Deadlock API reference (what we use)

Base: `https://api.deadlock-api.com/v1` · OpenAPI: `https://api.deadlock-api.com/openapi.json`
⚠️ The old host `assets.deadlock-api.com` **no longer resolves** — assets are now under `/v1/assets/*`.

### Common analytics params
`min_unix_timestamp` (default: 30 days ago), `max_unix_timestamp`, `min_average_badge` / `max_average_badge`
(badge = `tier*10 + subtier`, e.g. Ascendant 1 = `101`, Eternus = `111..116`), `game_mode` (default `normal`),
`min_matches` (filters out tiny samples, also shrinks payloads — always pass it).

### Assets
All `/assets/*` endpoints accept `language=english|ukrainian|…` — names, descriptions, lore, tags,
property labels/postfixes and rank names come back translated (official game localisation).
Exception: `images.name_image` (hero logotype SVG) spells the English name, so it is shown only when the
localised name equals the English one (always in EN, mostly in DE/ES); otherwise the name is typeset.
`description.lore` separates paragraphs with "
" for some heroes and "<br><br>" for others (34 of 44), and
may contain `<span class="italics">` / `<i>` (also in `playstyle`) → always go through `loreParagraphs()` +
`sanitizeHtml()` / `stripHtml()`, never print it as plain text.

| Endpoint | Notes |
|---|---|
| `GET /assets/heroes?only_active=true` | 44 heroes. Use `player_selectable && !disabled`. `images.*_webp` preferred. `images.name_image` = white SVG logotype of the name. `colors.ui` = `[r,g,b]` hero accent. `items.signature1..4` = ability **class_names** (4 = ultimate), `items.weapon_primary` = gun. `hero_type` is empty for Dynamo, Kelvin, Ivy, Paige, Rem and Nurse Harrow → shown as class "Flex" / "Універсал" (fallback in `roleOf()`; the owner may assign real classes later). |
| `GET /assets/items` | ~780 entries: `type` = `ability` \| `weapon` \| `upgrade`. Shop items = `type==='upgrade' && shopable && !disabled`, with `item_slot_type` (weapon/vitality/spirit), `item_tier` 1–4(5), `cost`, `shop_image_webp`. Abilities have `image_webp` (white glyph on transparent), `description.desc/quip/t1_desc/t2_desc/t3_desc` (HTML!), `properties` (label/value/postfix/prefix/icon), `upgrades[i].property_upgrades`, `tooltip_details` (**JSON string** — parse it). |
| `GET /assets/ranks` | tier 0–11 with `name` (localised) and `images.small_webp`. Tiers: 0 Obscurus, 1 Initiate, 2 Seeker, 3 Acolyte, 4 Sentinel, 5 Mystic, 6 Ritualist, 7 Emissary, 8 Oracle, 9 Phantom, 10 Ascendant, 11 Eternus. The rank filter shows `name + "+"` from this endpoint — never hard-code rank names. |
| `GET /patches` | RSS-like list of the FORUM changelog (`title`, `pub_date`, `link`). ⚠ Valve stopped posting there after 09-29-2026 — the list (and `/patches/big-days`) misses everything newer. The site's own `/patches` is the snapshot merged with Steam by the prerender (next row); the raw API answer is only the fallback (dev server, snapshots older than 2 days) |
| `GET https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1422450&feeds=steam_community_announcements&count=60&maxlength=0` | Valve's announcements with their full text — where patch notes are published now. Public, no key, **no CORS** → read only by `scripts/prerender.ts` (`patchList()`). Patch notes are tagged `patchnotes`; "… + Gameplay Update" posts often aren't; hero releases, events and ranked seasons are skipped. ≥ 15 000 characters of notes = "big patch". `url` redirects to the post on steamcommunity.com. If Steam is down the build goes on with a warning |
| `GET /assets/build-tags` | 14 tags `{id, label, icon(svg)}` — "Weapon", "Spirit", "Melee", "For New Players"… (localised). |
| `GET /assets/generic-data` | Only `lane_info` is used: array indexed by `assigned_lane`. Real lanes: **1 York** (yellow), **4 Broadway** (blue), **6 Greenwich** (green); other slots are "Unused" / "Enemy" and are filtered out by `lanesFromInfo()`. |
| `GET /assets/map` | Wiki map, not localised (~110 KB): `images.minimap` (1024² PNG, streets opaque, buildings transparent — used as a CSS **mask**, CORS `*`), `radius` (world x/y run −radius…+radius; `left = (x+R)/2R`, `top = (R−y)/2R`), `zipline_paths[]` (`origin` + `P0_points` offsets, one per lane, sorted by mean x → York, Broadway, Greenwich), `neutral_camps[]` (`kind` weak/medium/strong/vault, `name` prefix = district: `chinatown_`, `slums_` = Haunted Lot, `theater_`, `plaza_`), `entities.{shops (team, kind lane/base/secret), soul_urn_pads, unstable_rifts, bridge_buffs, teleporters/bounce_pads (target), healing_snacks, golden_statues, climb_ropes, steam_vents, cosmic_veils (juke rooms), crates, tough_crates, base_sentries}` — all with `left_relative`/`top_relative` (Hidden King base at the bottom). ⚠ `objective_positions` is stale (old 4-lane map, ~0.06 off the ziplines) — not used |
| `GET /assets/ranks` (wiki) | Same endpoint as the rank filter; the ranks article uses `name`, `color` (bar colour) and `images.small_webp` |
| `GET /analytics/badge-distribution?min_unix_timestamp=` | Wiki ranks: `unique_players` = players by the rank of their LATEST ranked match in the range (`total_matches` counts matches by average badge — not used). Clamped to the first ranked season |
| `GET /assets/generic-data` (wiki parts) | `map_districts` (localised district / building names: "Фондова біржа", "Примарний пустир"…), `item_price_per_tier` [0, 800, 1600, 3200, 6400], `trooper_kill_gold_share_frac` (souls each hero gets, by heroes nearby), `hero_kill_gold_share_frac` (× n = total %), `objective_params` (Guardian 1375, Walker 3675, Base Guardian 1000, Shrine 2000, 40% to heroes nearby since 29.11.2026), `rejuv_params` (buff 180 s, trooper health ×1.7/2/2.3, respawn ×0.5/0.4/0.3 for the 1st/2nd/3rd Mid-Boss) |
| `GET /assets/npc-units` | Localised `name` (Guardian, Walker, Base Guardian, neutrals), `max_health`, `gold_reward` (+ `gold_reward_bonus_percent_per_minute`), Walker `stomp_damage` / `stomp_damage_max_health_percent` / `stun_duration`, Patron (`npc_boss_tier3`) `phase2_health`, `objective_regen`, `objective_health_growth_phase1`. Midboss health and Shrine health are not there |

Description HTML contains `<span class="highlight">`, inline `<svg width="128">` icons and
`<img class="inline-attribute">`. Always render via `<Html>` (sanitizes + strips svg width/height).
`properties[k].prefix` may be `"{s:sign}"` → show a `+` for positive values; some values already carry units (`"20m"`). Use `formatPropValue()`.

### Analytics
| Endpoint | Shape → how we use it |
|---|---|
| `GET /analytics/hero-stats` | `[{hero_id, wins, losses, matches, total_kills, total_deaths, total_assists, total_net_worth, total_player_damage, total_shots_hit/missed, …}]` → `buildHeroRows()` |
| `GET /analytics/item-stats?hero_id=&min_matches=50` | `[{item_id, wins, matches, players, avg_buy_time_s, …}]`. Without `hero_id` = all heroes. |
| `GET /analytics/item-stats?bucket=hero` / `bucket=game_time_min` | Same rows + `bucket` = hero id / buy minute, for EVERY item in one call (~1.7 / 2.4 MB raw, ~0.5 MB gzipped; `include_item_ids` filters matches, not rows). Cached once per filter set and shared by all item pages |
| `GET /analytics/hero-counter-stats?min_matches=100` | all pairs `{hero_id, enemy_hero_id, wins, matches_played, …}` (one call, cached, filtered client-side) |
| `GET /analytics/hero-synergy-stats?min_matches=100` | pairs `{hero_id1, hero_id2, wins, matches_played}` (unordered pair: check both ids) |
| `GET /analytics/ability-order-stats?hero_id=&min_matches=200` | `[{abilities: number[15-16], wins, matches}]`; first occurrence of an id = unlock. **Without `min_matches` it's ~2 MB** — keep the param. |
| `GET /analytics/hero-build-stats/{hero_id}?min_matches=30` | `[{hero_build_id, wins, matches, players}]` — **real win rate per build**. Min timestamp March 1 2026. |
| `GET /analytics/hero-stats?min_average_badge=81&max_average_badge=86` | Hero stats of matches at one rank tier (dashboard "average at your rank"; analysis uses `min_average_badge=101` = Ascendant+ for the hero's game count) |
| `GET /analytics/item-stats?hero_id=&min_average_badge=101&min_matches=20` | Item stats of one hero in top matches — `avg_buy_time_s` = "when top players buy it" (match analysis) |
| `GET /analytics/item-stats?hero_id=&enemy_hero_ids=E&min_matches=30` | Item stats of one hero in matches where E was an enemy ("what beats E"). Several ids = ANY of them (useless for a lineup), so the draft calls it once per enemy. Without `hero_id` = every hero's items vs E (~40 KB, 5–7 s cold) — the counter pages. ⚠ `bucket=enemy_hero` would do it in one call but is ~1.7 MB / 4.5 s — don't |

### Builds & players
| Endpoint | Notes |
|---|---|
| `GET /builds?hero_id=&sort_by=weekly_favorites&only_latest=true&limit=&start=` | `sort_by`: `weekly_favorites` \| `favorites` \| `updated_at`; `start`/`limit` paginate; `search_name` text search; **`tag=<id>` filters server-side** by a pinned icon (build-tag id, or item/ability id), so a tag filter is correct across all pages. Pages can overlap on ties → dedupe by `hero_build_id`. |
| `GET /builds?build_id=X&only_latest=true` | single build (used for ids coming from hero-build-stats). One request per build, cached per id. |
| `GET /players/steam?account_ids=1,2,3` | persona names + avatars for build authors. |
| `GET /players/hero-stats?account_ids=a,b&min_unix_timestamp=` | Per-hero career stats of several accounts in one call (rows carry `account_id`): matches_played, wins, K/D/A, `networth_per_min`, `damage_per_min`, `last_hits_per_min`, `accuracy`, `time_played`… (dashboard, compare) |
| `GET /matches/{id}/metadata` | ~1 MB JSON, immutable → cached for the session. `assigned_lane` (1/4/6) gives lane duos; `objectives[]` = `{team (the OWNER of the structure), team_objective_id (0 = Patron), destroyed_time_s (0 = still standing)}`; `mid_boss[]` = Rejuvenator. `match_info.players[]`: team 0/1 (0 = Hidden King, 1 = Archmother), K/D/A, `net_worth`, `items[]` (`game_time_s`, `item_id`, `sold_time_s`) — ability unlocks/upgrades are in the same list, keep only `isShopItem`; `stats[]` snapshots (~every 3–5 min, last = end) with `player_damage`, `player_healing`, `net_worth`. 404 = not parsed yet |
| `GET /matches/metadata` (bulk) | The pro feed: `account_ids` (≤ ~300 ids fit the URL; the proxy allows 4000 chars of query), `only_filtered_players=true`, `include_info=true`, `extra_player_columns=hero_id,team,kills,deaths,assists,net_worth,items.item_id,items.sold_time_s` (→ `items_item_id[]` / `items_sold_time_s[]`, abilities included — keep shop items not sold), `min_unix_timestamp`, `order_by=match_id&order_direction=desc`, `limit`; `hero_ids` keeps matches where ANYONE played the hero (filter rows by `hero_id`), `match_mode=private_lobby` = tournaments / scrims (full 6v6 lobbies of top players, 25–45 min). Rows: `start_time` "YYYY-MM-DD hh:mm:ss" UTC, `winning_team` / `team` "Team0"/"Team1", `match_mode` "Ranked" / "PrivateLobby". 404 = no matches. ~35 KB for 30 matches; rate limit is ClickHouse MB read ×5 |
| `GET /matches/active` | Watch tab, top 200 live matches (~250 KB): `players[]` (`account_id`, `hero_id`, team 0/1), `start_time`, `net_worth_team_0/1`, `spectators`, `match_mode_parsed`, `region_mode_parsed`; `duration_s` is null → elapsed = now − start_time. The match page works only once the match ends and is parsed |
| `GET /leaderboard/{region}[/{hero_id}]` | Regions `Europe | NAmerica | SAmerica | Asia | Oceania`. Entries: `rank`, `account_name`, `possible_account_ids` (Valve publishes only the NAME — a common one matches hundreds of accounts), `top_hero_ids` (empty on hero boards). Short right after a ranked season starts |
| `GET /players/rank?account_ids=` | Rank of up to 1000 accounts in one call (`badge`, `last_match.start_time`; `badge: 0` = unranked). The leaderboard uses it to resolve a shared name to the highest-ranked account — only for entries with ≤ 32 candidates and ≤ 400 ids per board, chunked 200 per request (URL length); busier names stay unlinked |
| `GET /patches/big-days` | ISO timestamps of big patch days, newest first. `/patches` titles carry the real patch date ("09-29-2026 Update") — the post's `pub_date` can be weeks later |

Build shape: `hero_build.details.mod_categories[] = {name, description, mods:[{ability_id, annotation}]}`
(`ability_id` is an **item id**). Skill order: `details.ability_order.currency_changes` — keep entries with
`currency_type === 1 && delta < 0` in order (unlock costs 1, T1 = 1, T2 = 2, T3 = 5 ability points).
`currency_type === 2` is the unlock token, ignore it. See `buildAbilityOrder()`.

`mods[].annotation` = the author's note on an item (shown in-game as a "!" on the icon) → small "!" badge whose
native `title` shows the note. A styled note block was tried and the owner asked to remove it — keep it simple.

`hero_build.tags` = up to **3 icons the author pins to the build** in-game (`0` = empty). Each id is either a
build tag (`/assets/build-tags`), an item id or an ability id — resolve in that order (`BuildTagIcons` in `BuildCard.tsx`).

**Hero → Builds tab data flow** (`HeroBuilds.tsx`), 10 builds revealed per "Show more":
- no tag + Most played / Highest win rate → build ids ranked from `hero-build-stats` (matches, or WR above a
  sample floor), details fetched per id for the revealed slice only
- tag selected, or Trending → `useBuildPages()` (infinite query, 50 per API page, `tag` passed to the API).
  For Most played / Highest win rate the loaded tagged builds are re-ranked by their match stats; builds
  without stats follow in API order. "Show more" fetches the next API page when the revealed ones run out.

### Lanes (secondary — header chip only)
`GET /analytics/lane-matchup-stats?group_by=assigned_lane,hero_ids&min_matches=30` (+ the usual time/badge
filters) → one row per (lane, duo): `{assigned_lane, hero_ids:[a,b], wins, matches_played, net_worth_diff, sample_matches}`.
`wins` count the whole match; `net_worth_diff` = the duo's soul lead over the enemy duo at 15:00.
~2.8k rows / ~50 KB. ⚠ The API marks this endpoint "subject to change"; if it fails the chip simply isn't shown.

**Owner's decision:** lane info is not important. It is shown **only** as the last chip in the hero header
("Best lane: Greenwich", after the hero's own tags). A lane filter, laning column, lane panel and lane-partner
tab were built and then removed on request — don't bring them back unless asked.

---

## 7. Derived metrics (keep consistent everywhere)

* **Win rate** = `wins / matches`.
* **Pick rate (hero)** = `hero.matches / totalMatches`, where `totalMatches = Σ hero.matches / 12` (6v6 → 12 heroes per match). Average hero ≈ 27%.
* **Pick rate (item on hero page)** = `item.matches / hero.matches` (same filters). On the items page the denominator is all player-matches.
* **KDA** = `(kills + assists) / deaths` (per-match averages).
* **Tier** (`buildHeroRows`): `score = (WR − 0.5)·100 + 0.6·log2(max(PR, 0.005) / 0.167)`; heroes sorted by score; percentiles → S top 10%, A next 20%, B next 35%, C next 23%, D rest.
* **Matchup delta** = matchup WR − hero's overall WR (so it's relative, not raw 50%).
* **Best lane** (`lib/lanes.ts`): every duo row is credited to both heroes; best lane = highest lane win rate
  among lanes with ≥ 15% of the hero's games (lanes are assigned by matchmaking, so shares are ≈ ⅓ each).
* **Positions** (`data/roles.ts` → `lib/roles.ts`) — Dota-style roles, the way the owner wants "positions":
  - four ratings 0–10 per hero: **carry** (≈ pos 1, late-game damage), **playmaker** (starts/swings fights),
    **pick** (catches lone targets), **support** (≈ pos 5, heals/shields/buffs)
  - sources (per entry): `b(…)` = 1:1 from a community "Deadlock Role Board" screenshot the owner supplied;
    `a(…)` = heroes missing from it, rated by us from kit + match stats (reasons in comments);
    **`o(…)` = corrected by the owner by hand — these always win, never "fix" them back**
  - a hero's **positions** = every role rated ≥ 7, plus its top-rated role(s) so everyone has at least one.
    Chips show the first two
  - **no "flex/universal" position**: a hero rated equally in all four (`isUndecided()`) gets no position at all —
    report such heroes to the owner and ask for numbers instead of inventing a label (there are none right now)
  - the position filter (heroes table, home grid, tier list) keeps heroes whose positions include the role
  - ratings are opinions, not match data — when a patch changes a hero, edit `data/roles.ts`
* **Win-rate colours** (`wrTone`): ≥53% great, ≥51% good, 49–51% even, >47% bad, else awful.
* **Draft** (`lib/draft.ts`): expected WR of candidate H = WR(H) + Σ counter effects vs each enemy + Σ synergy
  effects with each ally, clamped to 30–70%. Effect = what the PAIR does beyond both heroes' own strength:
  vs enemy E, `WR(H vs E) − (WR(H) − (WR(E) − 50%))`; with ally A, `WR(H with A) − (WR(H) + (WR(A) − 50%))`
  (without this a strong enemy makes every candidate look "countered"). Each effect × n/(n+200). "Team roles" =
  the best rating any ally has per position; the weakest one below 7 is "missing" and the pick list starts filtered
  to it. **Items vs a lineup**: per enemy, (item WR vs E − item WR overall) minus the match-weighted average of that
  shift over all items (the hero's own matchup), × n/(n+150), averaged over the enemies; items bought in < 3% of the
  hero's games are ignored. Same normalisation in the prerendered "counters" list on `/draft`.
  **Draft page rules:** picks rank candidates for YOUR slot (enemies + teammates on the board, your own hero stays a
  candidate so its rank shows: "#11 of 37"). The list jumps to the missing role only once ≥ 3 teammates are known.
  "Avoid" = advantage < −0.4% AND expected < 50% (a strong hero with one bad matchup is not "avoid"). "Answers" =
  top 3 candidates by effect vs each enemy (pairs with ≥ 300 games).
* **Draft items (`lib/threats.ts`, 24.11):** threats per enemy — kit (ability properties: `StunDuration`,
  `ImmobilizeDuration`, `SilenceDuration`, `SleepDuration`, `LiftDuration` ≥ 1 → "cc", weight 0.5 / ult 0.8; heal
  properties → "heal"; ultimate with `AbilityChannelTime` 1.5–60 s → "channel") + items its players buy in ≥ 12% of
  games (Knockdown, Silence Wave, Cursed Relic… → cc; lifesteal / heal items → heal; weight = that share, Knockdown ×2.5
  when your hero is airborne — it stuns airborne targets longer) + damage profile (share of spirit vs weapon items in
  its builds ≥ 55% → spirit / bullet). Strength = Σ weights, ≤ 1.5 per enemy. Answers are class-name lists per threat
  (heal answers must still have `HealAmpReceivePenaltyPercent` < 0, spirit `TechResist`, bullet `BulletResist` or
  `FireRateSlow`). Plan score = √strength × build fit (weapon answer × 0.4 + your weapon share, spirit likewise) ×
  1 / 0.4 / 0.2 for a threat's 1st / 2nd / 3rd answer (one threat can't fill the list) + match data (`itemsVsLineup`
  × 40, clamped −0.6…+0.9). Lane mode: kit threats only, items of tiers 1–2, data from items bought ≤ 12 min.
  Teammates: kit ability on the ALLY_BARRIER / ALLY_HEAL lists → "keep close against <enemy ultimates>"; save items
  (Divine Barrier, Rescue Beam…) ≥ 20%; an ally buying a heal / channel answer ≥ 30% → that threat × 0.6 and "no need to
  double it". **"For allies" and "airborne" are class-name lists** (descriptions come in the page's language) — a new
  hero with a shield / heal for allies or flight goes into `ALLY_BARRIER` / `ALLY_HEAL` / `AIRBORNE`.
* **Counter page** (`countersOf()`): every hero's effect vs this one enemy (same formula, ≥ 300 games); counters =
  effect > 0 best first, victims = effect < 0. Rows show the raw pair WR, the **expected** WR (hero's WR − (enemy WR −
  50%)) and the effect, so "43% vs Haze is still a counter" reads right. Items against a hero = `itemsVsLineup()`
  with every hero's overall item stats as the base and `item-stats?enemy_hero_ids=E` as the one "enemy".
* **Dashboard**: your WR per hero (selected period, `players/hero-stats`) minus the WR of everyone on that hero in
  matches of your rank tier (badge tier ×10 + 1…6, last 30 days). Strong / weak = top / bottom 3 by that difference
  among heroes with ≥ 5 games. Career numbers sum the per-hero rows; per-minute stats are weighted by time played.
* **Match analysis**: diff = your buy second − Ascendant+ average buy second (`avg_buy_time_s`, last 30 days) for the
  same item on the same hero; within ±60 s = on time, > 3 min late = very late. "Core items skipped" = bought by
  ≥ 35% of top players on that hero (share of the hero's Ascendant+ games) on average before this match ended.

---

## 8. Design system — "occult noir / art-deco ledger"

Deadlock is 1920s occult New York; the UI mirrors that: warm near-black paper, cream ink, brass
accents, deco ornaments, condensed display type. **It must not look like a generic AI dashboard.**

Rules:

1. **Only use tokens** from `styles/tokens.css` (`--bg`, `--panel`, `--text`, `--brass`, `--weapon`, `--vitality`, `--spirit`, `--wr-*`, `--tier-*` …). No new hex values in components.
2. **Hero colour**: every hero-scoped element reads `--hero` (an `r g b` triple, use as `rgb(var(--hero) / .4)`). Set it inline with `heroRgb(hero)`. `HeroPage` also sets it on `<html>` so the page glow tints.
3. **Item slot colours** are fixed: weapon orange, vitality green, spirit purple (in-game colours). Use the `slot-weapon|vitality|spirit` classes.
4. **Typography**: headings/labels/numbers-as-display → `.display` / `--font-display` uppercase; body → `--font-body`; lore & quips → `.serif` (Cormorant italic). Numbers in tables → `.num` (tabular). Display headings get air from tokens `--display-tracking` / `--display-word` / `--display-leading` (the owner asked for slightly looser headings — don't tighten them back). The font stacks switch per language in `tokens.css` via `:root:is([lang='uk'], [lang='ru'])`; the "Deadbuff" wordmark always stays in Big Shoulders.
   **Size matching:** Oswald is ~22% wider than Big Shoulders at the same cap height and Fira's x-height is taller than
   Barlow's, so switching EN → UA used to look "zoomed in". Tokens `--display-adjust` (`cap-height 0.73`) and
   `--body-adjust` (`ex-height 0.51`) are `none` for Latin languages; **every `font-family: var(--font-display)` is
   followed by `font-size-adjust: var(--display-adjust)`, every body-font declaration (incl. the `font` shorthand,
   which resets it) by `var(--body-adjust)`, and the serif / wordmark by `none`** — keep that pairing when adding CSS.
   Sofia Sans (Extra) Condensed matched better on paper but renders Bulgarian letterforms for Ukrainian — don't use it. Banner lines are `white-space: nowrap` — keep each `home.title*` string short.
5. **Surfaces**: `.panel` (gradient + brass top hairline), `border-radius: var(--radius-lg)` for cards, chamfered `clip-path` for primary buttons (`.btn--brass`) and tier badges.
6. **Atmosphere**: `body::before` film grain and `body::after` radial glow are global — don't add more full-screen effects.
   **New Year decor** (20 December – 10 January by the visitor's date, every year, `lib/season.ts`) keeps to that: a thin
   garland under the header that scrolls away with the page, and snow only inside the home banner, behind its text. Both are
   masked layers animated by opacity / transform only, in token colours; with reduced motion they stand still.
7. Images: always prefer `*_webp`; use `loading="lazy"` except above-the-fold hero art.
8. Responsive breakpoints used: 1100px (sidebars collapse), 1080px (header nav → burger menu since 25.11: 6 main
   tabs + search + account + language need ~1045px; the header search box shrinks first above it), 860px (hero header stacks, tabs bar un-sticks), 720/640px (tables hide `.hide-sm`, grids shrink). `.hide-md` hides < 1000px. Verify 375px width has **no horizontal scroll**.

### Motion conventions
* Easing: `[0.22, 1, 0.36, 1]` (ease-out-quint) for almost everything; springs (`stiffness ~400-500, damping ~36-40`) for pills/underlines using `layoutId`.
* Route transitions: `<Page>` wrapper (fade + 14px rise). Hero tabs animate inside `HeroPage` (keyed by tab).
* Lists: stagger `delay = min(i * 0.02, 0.4)` so long lists don't take forever.
* Sorting tables: `motion.tr layout="position"`.
* Filtered grids (home hero grid): **never put `layout` on the grid container** — framer-motion animates the
  container's size with a scale transform and the cards inside get stretched. Instead wrap the cards in
  `<AnimatePresence mode="popLayout">` and give each card `layout="position"` + `forwardRef` (see `HeroCard`);
  the grid is `position: relative` so leaving cards stay inside it.
* Hero cards must all be the same height: the art box (`aspect-ratio`) alone sizes the card and the caption
  (`.hero-card__foot`) is absolutely positioned over its bottom — a two-line name ("Щурячий Король",
  "Медсестра Герроу") rises upward instead of making the card taller. Don't put the caption back in normal flow.
* **Position colours only on the hero profile.** Everywhere else positions are monochrome (owner: "too many
  colours"): filters, table, cards. On the profile (header chips + the "Positions" panel, which is the FIRST block
  of the sidebar) they are coloured via the `colored` prop → `.pos--{role}` with `--pos-{role}-rgb` tokens
  (carry yellow, playmaker red, pick blue, support green). Layout: in toolbars the class filter (Marksman,
  Mystic…) comes first and the position filter sits on the right (`.toolbar__end`); in the heroes table the
  Position column comes right after Tier.
* Home showcase: the portrait (`.showcase__art`, z-index 1) sits flush against the left edge (`left: 0`) and slides under the text
  column; the text (`.showcase__info`, z-index 2 + its own radial shade) is always on top of the art, never the
  other way round. Hero backgrounds are black on their left ~40%, so the card is narrow (`max-width: 500px`,
  anchored right) with `object-position: 100%` — don't widen it back into an empty black strip.
* Skill-order grid (`.skill-grid`) has `overflow-x: auto`, which clips anything drawn outside its box — keep its
  small inner padding so the ability icon rings on the left aren't cut off.
* Hero → Builds tab has no explanatory blurb under the title (removed on request) — just the mode switch and tag chips.
* Header nav (owner's request): main tabs **Tier list, Heroes, Builds, Items, Draft, Pros** (Draft since 24.11, short
  label `nav.draftShort`; Pros since 25.11 — "a tab if it fits": it fits from 1081px, below that the burger); then a
  "three lines" button that opens
  Wiki, Patches, Players, Matches, Leaderboard (`NAV` / `MORE` in `Layout.tsx`; the button gets the nav underline when one
  of them is open). In the mobile burger all of them are listed. Mirrored in the prerender `navBlock()`.
* Items without stats for the current filters are not shown in the shop (owner: no "no data" cells), and the prerender
  only writes item pages for items with stats.
* **Item tier 5 does not exist in the game** — the asset dump lists 17 such items, all priced 9999. `isShopItem()`
  (`lib/items.ts`, `MAX_TIER`) drops them, so they never reach the shop, the search, an item page or the prerender.
* **Event items are not shop items** — `isShopItem()` also drops upgrades without a name (name = class name) or with art
  from `images/items/seasonal/`: The Broker's 67 Christmas gifts (22–25.12.2026) are in the asset dump as ordinary shop
  items named `upgrade_snow_boots`.
* The hero page's ability cards are collapsed by default and open on click — the owner wants a preview first, with a
  chevron showing that there is more. A missing in-game quip falls back to the first sentence of the description.
  Every collapsed card is exactly the same height: the name is one line (ellipsis) and the preview is always rendered
  and clamped to two lines. An open card closes from a click anywhere inside it (unless text is selected).
* A small back arrow hangs under the logo (`.back-btn`), shown only when `history.state.idx > 0` and not on the home page.
* Match team colours: `--team0-rgb` (Hidden King, amber) / `--team1-rgb` (Archmother, sapphire); a lane card tints
  itself with the lane colour from `/assets/generic-data`. A lane card puts the lane name and the soul gap in the
  middle and the verdict (won / lost / even) above each duo, so it reads without comparing numbers.
  Both duos keep their souls next to that middle column (the right side is `row-reverse`, full width).
  The middle column has ONE fixed width (150px) in every card and the souls diamond always faces the middle
  (`.lane-card__souls`, mirrored on the left), so the souls of all lanes line up in two straight columns (owner's request).
  The Scoreboard tab opens with a compact `LaneStrip` of the same results, which switches to the Lanes tab on click.
* Four abilities (Graves’ Borrowed Decree, Mina’s Rake, Silver’s Boot Kick, Solomon’s Develop Queen) have no
  `description.desc`: `abilityDescription()` falls back to `tooltip_details.info_sections` (Valve’s own localised
  text). With several sections the first is the hero’s innate, so the one-line preview uses `abilityOwnText()`,
  which takes the last one. Never write ability text by hand.
* Scoreboard rows are grouped by lane (owner’s request): one `<tbody class="lane-group">` per lane, bracketed in the
  lane colour with the lane name and won / lost / even above it.
* The scoreboard table is `table-layout: fixed` with per-column widths (`.c-player`, `.c-lvl`, …) so the item icons
  wrap onto a second line instead of scrolling the table sideways. Below 720px it stops being a table: every row
  becomes a card and each `<td>` prints its own header from `data-label` (so a cell that already uses `::before`,
  like `.souls`, must put that span inside the cell).
* Match page team colours are tokens `--team0-rgb` (Hidden King, amber) / `--team1-rgb` (Archmother, sapphire).
* Section explanations go in a muted `.section-sub` paragraph under `SectionTitle`, not in its `eyebrow` (long
  uppercase eyebrows are hard to read).
* Header account corner: guests see a small "Log in" pill (icon only < 640px); with an account or an "It's me"
  profile it becomes the round avatar (`.me-link`) that opens `.account-menu__list`. "Draft" is the fifth main tab
  since 24.11 (owner: "put the draft helper up in the panel").
* Favourites: `FavButton` — labelled pill first in the hero header tags row, icon-only before the chevron of a build card.
* "Sign in with Steam" is a plain `<a>` (full navigation to Steam), styled `.steam-btn` (cool steel, not brass —
  it's Steam's button, not ours).
* Draft (rebuilt 16.11): board on the left (enemy row, "vs", your row whose first slot is **You** in brass), hero pool
  on the right with a "Add to: Enemies / You / Teammates" switch; a full side hands the next click to the next one
  (enemy → you → teammates). Search + Enter adds the first match. Pool heroes already on the board keep a dot in
  their side's colour. Results: YourPick (portrait), top-3 podium cards with portrait art, then rows; side panels.
  On phones: slots shrink to avatars (no names), the pool can be collapsed, the podium stacks.
  **Draft URL updates read `window.location.search`, not the render's `params`** — the router commits location in a
  transition (`v7_startTransition`), so fast clicks / typing would otherwise build on a stale URL and drop a hero.
  Enemy team tinted with `--blood`, your team with the Archmother sapphire; the active box (where a click in the
  hero pool goes) glows. Pick list cards have no exit
  animation on purpose (filter switches must be instant). Match analysis: you = cream dot, top players = brass
  hollow diamond, the gap between them coloured by the timing tone.
* Hero header: the card portrait has its own painted backdrop, so `.hero-head__portrait img` feathers all four edges
  (two intersected mask gradients) to melt into the background art. The name reveal animates `clip-path` with
  **negative insets** (`inset(-50% … -10%)`, same units at both ends) so the logotype's drop-shadow glow isn't clipped
  into a hard-edged box.
* Build cards: `.build-card__inner` uses `grid-template-columns: minmax(0, 1fr)` so the wide skill-order grid scrolls
  inside itself on phones instead of widening the card.
* Home showcase: swipe left / right on phones (`onPanEnd`, `touch-action: pan-y` keeps vertical scrolling); any
  manual change restarts the 6 s auto-advance; the dots are 34×24 tap targets with a 4px bar inside.
  **Speed (17.11):** hero background art is 0.8–1.7 MB per hero — a phone on the home page used to download ~4 MB in
  the first seconds and the home page had the only "Poor" LCP in Web Analytics. Now **below 720px no background art
  is loaded** (`.showcase--compact`: gradient in the hero colour + deco sunburst, the card art's right edge feathered);
  on desktop the first background paints without the fade (`AnimatePresence initial={false}`) and carries
  `fetchpriority="high"` (also the hero page header background). Don't bring the background back on phones.
* Home meta snapshot: three panels in a row on desktop; **below 720px a horizontal scroll-snap row** (86% wide
  cards, peek of the next) instead of a ~1000px column (owner: "the top-5 cards don't swipe on mobile").
* Home "Draft helper" teaser (`.draft-promo`) sits between the meta snapshot and the hero grid; the banner chips have
  a "Draft helper" chip second.
* **Wiki (/wiki, 17.11):** the minimap is the game PNG used as a mask over warm panel gradients (+ brass drop-shadow on a
  wrapper — a filter on the masked element itself would be masked away). Everything on it is SVG in a 0–1000 viewBox over
  a square canvas; "seen from Archmother" flips coordinates (1−x, 1−y) and rotates only the ground image. The tooltip
  picks the **nearest visible marker** within 14 px (mouse) / 26 px (touch) — hit-testing the tiny shapes was too fiddly;
  dense layers (crates, statues, vents…) lose ties. Layer toggles are a list in the side column (sticky on desktop) and
  wrap as chips on phones. Health / souls / counts come from the API; spawn and respawn times, the timeline and all
  mechanics text are hand-written in `lib/map.ts` + dictionaries — update them when a patch changes the map. Objective
  names in the dictionaries copy the game's own localisation (Вартовий, Крокер, Вартовий штабу, Покровитель…);
  district and lane-location names stay English (proper names). The canvas is capped at the screen height.
* **Wiki SEO (17.11):** the h1 is "Deadlock Wiki — <article>" (the brass eyebrow sits inside the h1, the dash is `.sr-only`),
  static h2s carry the section ids (Google "jump to" links), the footer has a "Wiki" column linking all six articles (internal
  links from every page), and /items and /leaderboard link to the shop and ranks articles (`.page-head__wiki`).
* **Wiki articles (17.11, second part):** tabs under the title (`.tabs` look, brass underline), then a full-width sticky
  `.wiki-bar` under the site header with the sections of the current article as chips; the chip of the section being read
  is filled brass and scrolled into view inside the strip (owner: "when I scroll down, keep these on top"). Sections use
  `scroll-margin-top` = header + bar. Article tables become cards below 640px (numbers side by side, text cells on their
  own line). Rank bars use the rank's own colour from the API (game data, like hero colours). New text-only facts are in
  `lib/wiki.ts` with the date they were checked — update them with patches.
* Footer: "Official partner of Deadlock API" brass plaque (`.partner-badge`) under the blurb, links to deadlock-api.com.
  The "Browse" column ends with "About".
* /about: banner-style two-line title (`about.title1/2`, same `.banner__line` reveal as home), the home `.numbers` strip,
  three feature cards (brass 01–03), the stream card in **Twitch purple** (tokens `--twitch-rgb` / `--twitch-hi-rgb` —
  Twitch's colour, used only there, like the Steam button's steel) and the data card with the partner plaque.
* Numbers: `<CountUp>`; bars: animate `width` from 0. **Crawlers (UA with bot / crawl / spider / headless / lighthouse)
  and reduced-motion users get the final number from the first render** (`STILL_NUMBERS` in `UI.tsx`): Google's renderer
  snapshots before the count ends, and indexed "Win rate 0.00% · Matches 0" on item pages and "7.81%" instead of 49% on
  hero pages. Never show a key number only through an animation that starts at 0.
* `prefers-reduced-motion` is respected globally in `base.css`.
* Note: when the preview browser pane is hidden, rAF is throttled and animations freeze mid-way (half-transparent text, partial count-ups). That's an artefact of the tool, not a bug.
  To see what Googlebot renders, use headless Chrome with its user agent and virtual time:
  `chrome --headless=new --user-agent="…Googlebot/2.1…" --virtual-time-budget=20000 --dump-dom <url>`.

### Internationalisation (EN / UA / DE / ES / RU)
* **Every UI string goes through `useT()`** — never put text straight into JSX. Add the key to `i18n/en.ts`
  first, then to `uk.ts`, `de.ts`, `es.ts`, `ru.ts` (the build fails if a dictionary is missing a key).
* `t('key', { name })` → string; `rich('key', { n: <b>…</b> })` → React nodes for placeholders that need markup;
  plural keys are objects `{ one, few, many, other }` picked by `Intl.PluralRules` from `vars.n`; `ago(unix)` → "5h ago" / "5 год тому".
* Enumerations are stored as **keys** and translated at render time: roles (`roleOf()` → `t('role.' + key)`),
  slots (`t('slot.' + slot)`), tiers (`t('item.tier', { roman })`), hero tabs (`t('hero.tab.' + id)`).
* Game content (hero/ability/item names, descriptions, lore, rank names) is **not** in the dictionaries —
  it comes translated from the API (`meta.api` → `language` param). Community build names/descriptions
  are user-written and stay as authored.
* Numbers/dates follow the locale through `lib/format.ts` (`57.0%` vs `57,0%`, `1.3M` vs `1,3 млн`) —
  use its helpers instead of `toFixed()` / `toLocaleString()` in components.
* **No trailing full stops**: dictionary strings never end with "."; `<Html>` and `trimDot()` strip the final
  "." from API descriptions, quips, role lines, playstyle and the last lore paragraph. `fmtCompact` drops the
  abbreviation dot of locales like "тис.".
* Adding a language: add it to `LANGS` in `i18n/types.ts` (with the API `language` value), create its dictionary
  (and import it in `scripts/prerender.ts` + `vercel.json` rewrites),
  register it in `DICTS` (`i18n/index.tsx`), and add a font override in `tokens.css` if the Latin fonts lack its script.

---

## 9. How to…

**Add a new stat column to the heroes table** → compute it in `buildHeroRows()` (`lib/heroes.ts`, extend `HeroRow`), add a `COLS` entry + `<td>` in `pages/Heroes.tsx`, add a `sortValue` case if it isn't a numeric `HeroRow` field.

**Add an endpoint** → type in `lib/types.ts`, fetcher in `lib/api.ts` (spread `filterParams(f)` if it's analytics, always pass `min_matches`), hook in `hooks/useStats.ts` with `queryKey: ['name', filters, ...ids]`.

**Add a page** → `src/pages/X.tsx` wrapped in `<Page>`, route in `App.tsx`, nav entry in `Layout.tsx` `NAV`, styles in `pages.css`.

**Add a hero tab** → add to `HERO_TABS` in `HeroPage.tsx`, render it in the tab switch, create `pages/hero/HeroX.tsx`.

**Add a new global filter** (e.g. game mode) → extend `StatFilters` + `filterParams()` in `api.ts`, state in `filters.tsx` (persisted), UI in `FilterBar.tsx`. Query keys already include the whole `filters` object.

---

## 10. Known limitations / ideas for next steps

* **Bundle size:** all five dictionaries are in the main chunk, and the wiki texts made it grow from ~145 to ~180 KB gzip
  (Vite warns about > 500 KB raw). Lazy-loading the wiki dictionaries per language (or the whole `pages/wiki` folder) would
  win most of it back.
* Item win rates are biased toward late-game items (longer games). Shown as a note under item tables; a "win rate by buy time" view (`item-stats?bucket=game_time_min`) would fix it.
* Builds page has no win rates for builds outside a selected hero (hero-build-stats is per hero).
* Match pages show what the metadata has; damage/healing come from the last stat snapshot. Ideas: objectives timeline,
  death map (`death_details`), per-player soul graph.
* EN / UA / DE / ES / RU. The API supports more game languages (French, Polish, Chinese, Japanese…) — adding one is a dictionary + `LANGS` entry (+ fonts for non-Latin scripts).
* Player data completeness depends on the Deadlock API: a match shows up only once someone sent it (match id + salt).
  Their **ingest tool** (deadlock-api.com/ingest-cache) sends every match a player plays — the note on the player
  page links there (the old "add the bot on Steam" advice is gone).
* "It's me" (localStorage) still works for guests; a linked Steam account overrides it.
* Accounts have no password reset (no e-mail sending yet — owner's choice: no confirmation). A user who forgets the
  password can still sign in with Steam if it is linked. Cloudflare Email Routing / a mail API would be needed for resets.
* The proxy's Cache API is per data centre and doesn't work on `*.pages.dev` — only on `deadbuff.net`.
* Hero background images are big (0.8–1.7 MB webp, no smaller size in the API). The home showcase skips them on
  phones; the hero page header still loads one (with `fetchpriority="high"`) — a smaller crop would need our own
  image hosting / resizing (Cloudflare Images is paid).
* Possible features: hero win rate trend (`hero-stats?bucket=start_time_day`), item purchase timing chart,
  patch-diff view, password reset, "log out everywhere" (needs a sessions table or a per-user session version).
* Position ratings are hand-maintained (see §7) — the API has no role data. They need a review after big hero reworks.

---

## 11. Before you finish a change

1. `npm run build` passes (it runs `tsc -b` and `tsc -p functions` first — strict mode, no unused vars).
   Backend changes: try them with `npm run dev:api` (or `npm run preview:full`) — curl the endpoints, log in in the browser.
2. Open the affected pages in the dev server at desktop width **and** 375px; no horizontal scroll, no console errors.
3. Loading (skeletons), error (`ErrorState`) and empty (`Empty`) states still render.
4. Check the change in **every language** (globe menu in the header; at least EN, UA and DE — German words are the longest): no untranslated text, no trailing full stops, nothing overflowing.
5. Update this file if you changed routes, data flow, endpoints or design rules.

---

<a id="part2"></a>

# Частина II — Проєкт українською

> Тут те, чого не видно з коду: стан, інфраструктура, історія рішень власника, правила роботи з ним,
> відкриті питання і план розвитку. Технічні деталі — у [Частині I](#part1), їх тут не дублюємо.
> **Після кожної сесії онови розділи 2, 9 і 13.**

## 1. Що це за проєкт

**Deadbuff** (https://deadbuff.net) — сайт статистики для гри **Deadlock** (Valve) у стилі Dotabuff.
Власник — україномовний, GitHub `Bethakzs`, репозиторій https://github.com/Bethakzs/deadbuff.

Головні цілі (від власника, у порядку важливості):
1. **Білди на героїв** — збірки спільноти, відсортовані за реальним вінрейтом у матчах
2. **Статистика вінрейту героїв** — таблиця мети + тір-лист
3. **Сторінки героїв** — що роблять скіли (опис, КД, апгрейди T1/T2/T3), порядок прокачки, предмети, матчапи, лор
4. Гарний «людський» UI в одній темі (не як згенерований нейронкою дашборд), справжні арти героїв, анімації

Що вже є на сайті:
- Головна: банер з ротацією героїв (showcase), цифри, мета-зріз, сітка героїв, трендові білди, патчі
- `/heroes` — таблиця героїв (тір, позиція, WR, пікрейт, KDA…), фільтри за класом і позицією
- `/tier-list` — тір-лист S/A/B/C/D
- `/heroes/:slug` — профіль героя з вкладками: огляд, білди, предмети, матчапи, як контрити, мої матчі, лор
- `/items` — магазин предметів + таблиця статистики; `/items/:slug` — сторінка предмета (хто купує, на якій хвилині,
  з яким вінрейтом, з чого збирається / у що покращується)
- `/matches` — пошук матчу за ID + «Мої останні матчі» (для профілю з позначкою «Це я»)
- `/matches/:id` — сторінка матчу з 4 вкладками: Таблиця (склади, KDA, душі, добивання, шкода, лікування, предмети),
  Статистика (порівняння команд, рейтинг гравців за шкодою / лікуванням / отриманою шкодою / душами,
  матриця «хто кого вбивав»),
  Лінії (хто виграв лінію за душами на 10-й хвилині, або нічия), Хронологія (перевага в душах, втрачені споруди,
  таймінги покупок). Кожен рядок історії матчів у профілі гравця веде сюди
- Пошук у шапці знаходить героїв, предмети, а за вставленим числом — матч (або профіль гравця з таким ID)
- Меню: Тір-ліст, Герої, Білди, Предмети + кнопка «три риски» (Патчі, Гравці, Матчі, Лідери). Під логотипом —
  маленька стрілка «назад»
- У профілі героя картки здібностей згорнуті: видно іконку, назву й короткий опис, решта розкривається кліком
- `/patches` — вплив патчу: вінрейт/пікрейт героїв за тиждень до і після кожного оновлення, хто виграв / програв
- `/leaderboard` — рейтингова таблиця Valve по регіонах, загальна або по герою
- `/pros` — **про-трекер**: останні ігри топ-60 рейтингу кожного регіону (герой, K/D/A, фінальна збірка, номер матчу
  → сторінка матчу), фільтри регіон / рейтингові / лобі (турніри й скріми) / герой, «Зараз грають», мета серед про;
  на сторінці кожного героя внизу — ігри про на ньому, хто з про грає і що збирають
- `/builds` — браузер білдів (герой, сортування, пошук, фільтр за тегами, пагінація)
- `/players`, `/players/:id` — пошук гравця і профіль (ранг, форма, матчі, герої, тімейти), кнопка «Це я»,
  «Порівняти зі мною»
- `/draft` — **драфт-помічник** (вкладка «Драфт» у шапці; від 24.11 спершу предмети): «Ти» + 6 ворогів → «Що збирати
  проти них» — предмети з причинами (здібності ворогів і що зазвичай купують гравці на них, напр. «Струс · 35%» у Пейдж;
  для героїв у повітрі — окреме попередження про Струс) і перевіркою за матчами; «Чого чекати від ворогів» — картки
  загроз (стани, лікування, урон духом / зброєю, ульти, які можна перебити) з відповідями; перемикач «Своя команда» — хто дає
  тобі бар'єр / лікування проти ворожих ульт, хто вже бере відповідь («не треба дублювати»). Режим «Лінія»: ти + 2
  суперники → легка / рівна / важка лінія, ранні предмети (тір 1–2), звичний старт. Нижче, як і раніше: твій матчап,
  основні предмети, інші піки (топ-3 «подіум»), «відповідь на кожного ворога», «краще не брати». Посилання з драфтом
  можна скопіювати
- `/counters`, `/counters/:slug` — **сторінки контрпіків** для кожного героя («Хто контрить Haze»): найкращі контрпіки
  (вінрейт проти, очікуваний, ефект), кого обігрує герой, предмети проти нього, кнопка «додати решту ворожої команди»
- **Акаунти**: `/login` — вхід через Steam або логін/e-mail + пароль, реєстрація без підтвердження пошти;
  `/account` — підключити / відключити Steam, вийти, видалити акаунт. В шапці — кнопка «Увійти» або аватар з меню
- `/admin` — **статистика сайту для власника** (лише для логінів зі змінної `ADMIN_USERS`): скільки користувачів,
  скільки зареєструвались через Steam і скільки з паролем, входи (Steam / пароль), активні, реєстрації й перегляди
  по днях, топ сторінок, мови, нові акаунти; нижче — **«Візити детально»**: сесії, хто які сторінки відкривав (і чи
  не одна людина накручує), найактивніші відвідувачі, **«Звідки приходять»** (пошук / ШІ-асистенти / соцмережі й
  стріми / партнери / інші сайти / посилання з міткою / прямий захід, у кожного джерела — на які сторінки заходять;
  мітки посилань `?ref=…`, сторінки, з яких перейшли, пошукові слова), «Хто заходить» (країни, міста, провайдери,
  пристрої, браузери, системи), останні візити з містом, провайдером, мовою сайту, ланцюжком сторінок і плашками джерела.
  Власні перегляди власника не рахуються. У меню акаунта з'являється пункт «Статистика сайту»
- **Обране**: зірочка на сторінці героя і на кожному білді; у гостя зберігається в браузері, після входу
  переноситься в акаунт
- `/me` — **особистий дашборд**: вінрейт на кожному герої проти середнього на твоєму ранзі, найсильніші й
  найслабші герої, обране, останні матчі (відкриваються на вкладці «Розбір»)
- `/compare` — **порівняння з другом**: усі показники поруч, спільні матчі, герої, на яких грають обидва
- `/matches/:id` → вкладка **«Розбір»**: таймінги твоїх предметів проти середнього часу покупки в гравців
  Ascendant+ на тому ж герої, і ключові предмети, які ти пропустив
- Глобальні фільтри: ранг і період. П'ять мов: EN (`/…`), UA (`/uk/…`), DE (`/de/…`), ES (`/es/…`), RU (`/ru/…`) —
  перемикач-глобус у шапці
- Футер: «Офіційний партнер Deadlock API» (Deadbuff є серед сайтів-трекерів на deadlock-api.com), посилання «Про сайт»
- `/wiki` — **вікі: карта** (меню «три риски», після драфту): інтерактивна мінікарта з шарами (кемпи, Пожертви грішника,
  магазини, урна, розлом, бафи на мостах, телепорти, хілки, статуї, джамп-пади, мотузки, вентиляції, кімнати для джуку,
  ящики), перемикач «вигляд за Таємного Короля / Архімати», лінії й райони, об'єкти зі здоров'ям, таблиця кемпів
  нейтралів, мідбос / урна / розлом, таймінги матчу 0:00–35:00, як пересуватись картою. Під заголовком — вкладки статей,
  а вгорі при прокрутці закріплена смуга з розділами статті (підсвічує той, що зараз читаєш)
- Статті вікі: `/wiki/souls` (душі, як діляться, сфери, незабезпечені душі, камбек, рівні 0–35, респавн), `/wiki/shop`
  (рівні й ціни предметів, слоти, де купувати, продаж, бонус за вкладення), `/wiki/combat` (шкода й опори, хедшоти,
  рукопашка й парирування, стаміна і рух, контроль, лікування), `/wiki/ranks` (розподіл гравців за рангами за 30 днів),
  `/wiki/glossary` (словник термінів)
- `/about` — **про сайт**: «Від гравця — для гравців», живі цифри, що є на сайті, блок власника — **стрімер BethakZS** з
  кнопкою Twitch (twitch.tv/bethakzs), звідки дані й партнерство з Deadlock API
- SEO: ~2190 статичних сторінок (~438 маршрутів × 5 мов: + сторінки предметів зі статистикою, патчі, лідерборд, матчі, контрпіки,
  драфт), sitemap, canonical/hreflang, OG

**Бекенд** — Cloudflare Pages Functions у тому ж репо (папки `functions/` і `server/`), база — Cloudflare D1:
- `/api/dl/*` — кешувальний проксі до [Deadlock API](https://api.deadlock-api.com/docs): відповіді лежать у кеші
  Cloudflare і віддаються за ~10 мс замість 1–5 с, оновлюються у фоні. Якщо проксі недоступний — сайт сам іде в API напряму
- акаунти, вхід через Steam, обране — у D1

---

## 2. Поточний стан

> Оновлено 27.12.2026 (патчі за жовтень – грудень: список тепер береться і зі Steam, вікі й магазин оновлено; розділ 6,
> п. 45 — запушено 27.12 у `main`; новорічний декор — п. 46, запушено 27.12).

| Що | Стан |
|---|---|
| Сайт | ✅ Працює: https://deadbuff.net (також https://deadbuff.pages.dev) |
| Репозиторій | `main`: `e253350` (перший запуск), `09f8bef` (5 мов, предмети/матчі/патчі/лідерборд, пошук, фавікон), `806f231` (документація в одному README), `c7fab11` (третя сесія: бекенд, акаунти, обране, дашборд, порівняння, розбір матчу, драфт, фікс ліній) |
| Деплой третьої сесії | ✅ Запушено 13.11.2026, живий сайт оновився за ~1 хв. Перевірено: `/draft` і sitemap (1930 сторінок), проксі (контрпіки 4,9 с без кешу → 0,17 с з кешу), `/api/me`, вхід відповідає `bad_credentials` (тобто D1 і `SESSION_SECRET` підключені) |
| Бекенд у Cloudflare | ✅ D1 (`DB`) і `SESSION_SECRET` налаштовані. ⏳ Вхід через Steam на живому сайті має перевірити власник своїм акаунтом |
| Google Search Console | ✅ Domain property `deadbuff.net` підтверджено (TXT у DNS). Sitemap: «Успішно», знайдено 452 сторінки |
| Bing Webmaster Tools | ⏳ Власник робив імпорт з GSC; sitemap підтягнувся як 0 → треба вручну додати `https://deadbuff.net/sitemap.xml` |
| Щоденне оновлення | ✅ GitHub Action `Daily rebuild` перевірено ручним запуском — успішно |
| Індексація в Google | ⏳ 16.11: «Проскановано – наразі не проіндексовано» 47 → фікс robots.txt (розділ 6, п. 22). 19.11: «Проскановано – не проіндексовано» 192 (перевірка — «Помилка»), «Виявлено – не проіндексовано» 957, «Переспрямування» 3, «Альтернативна з canonical» 1. Знайдено: Googlebot бачив на сторінках предметів «вінрейт 0.00% · матчі 0», на героях — проміжні цифри анімації. Виправлено + sitemap розбито на 5 файлів за типами сторінок (розділ 6, п. 30), запушено 19.11 (`2f223fb`), на живому сайті рендер як Googlebot показує справжні цифри. **Власнику:** перевідправити `sitemap.xml` у GSC і попросити індексацію (п. 30). 21.11: знайдено, що 1100 сторінок героїв (5 вкладок × 5 мов) мали один description на героя, а статичний HTML вкладок — 44–103 слова і 5 посилань. Виправлено: свій description на кожну вкладку, повний вміст вкладок у статиці, меню й футер на всіх сторінках (розділ 6, п. 31). Перевірено локально (збірка 2190 сторінок: 0 однакових title / description; рендер як Googlebot). Запушено 21.11 (`f0dbdc8`). **Власнику:** кроки в розділі 5 «Що робити далі» (п. 31) |
| Партнерство | ✅ Deadbuff — офіційний партнер Deadlock API (іконка серед трекерів на deadlock-api.com, поки без посилання) |
| Швидкість головної | ✅ 17.11: на телефонах вітрина без важкого фону (−4 МБ), запушено (розділ 6, п. 25) |
| Статистика сайту `/admin` | ✅ Запушено 17.11 (перевірено локально з wrangler + D1). **Власнику:** `ADMIN_USERS` = свій SteamID64 у Cloudflare (розділ 3 → «Бекенд», крок 6), увійти через Steam. 18.11: власні перегляди, входи й «активність» власника не рахуються; новий блок «Візити детально» (сесії, хто що відкривав, джерела, країни, пристрої) — розділ 6, п. 29. Перевірено локально (wrangler + D1, 375px), запушено 18.11 (`541ec54`) |
| Аналітика | Cloudflare Web Analytics: **Workers & Pages → deadbuff → Metrics** (зняти фільтр «Site is in deadbuff.pages.dev», інакше видно лише pages.dev). За 13–16.11: 41 відвідування, 208 переглядів, топ — `/builds`, `/`, `/heroes` |
| Деплой 16.11 | ✅ Запушено 16.11: новий драфт-помічник, сторінки `/counters`, блок драфту на головній, свайп вітрини й «Зрізу мети» на телефоні, партнер у футері, текст про ingest tool, сторінка `/about` зі стрімом власника. Збірка проходить (2160 сторінок), перевірено в браузері (EN/UA/DE, 375px) |
| Вікі `/wiki` | ✅ 17.11: «Карта» + 5 статей (душі й рівні, магазин, бій і рух, ранги, словник), закріплена смуга розділів. Перевірено локально (UA/DE, 375px, 1440px), збірка — 2190 сторінок. Запушено 17.11 разом із SEO вікі (h1, якорі, JSON-LD, футер). **Власнику:** перечитати тексти механік (розділ 9, п. 0a3) і попросити індексацію в GSC (розділ 5) |
| Ліміт функцій Cloudflare | ⚠️ 23.11: лист про 90% денного ліміту (100 тис. викликів). Зроблено знімки API в `dist/data/` — сторінки зі стандартними фільтрами більше не викликають проксі (розділ 6, п. 32). Запушено 23.11 (`c0d32b5`), на живому сайті перевірено: сторінка героя й головна — 0 викликів проксі, лише `/api/nav`; 705 знімків + 508 профілів Steam. Cloudflare за ту добу: 4,26 тис. унікальних IP, 152 тис. запитів (з них ~90 тис. — функції). 23.11 ввечері прийшов другий лист (94%) — він про ту саму добу, що скінчилась о 02:00 Київ 23.11, тобто ще без знімків (пуш був о 01:20). Перевірено 23.11 о 23:05 Київ (21 година нової доби вже пройшла): функції живі — проксі віддає 200 з `x-proxy-upstream`, маячок `/api/nav` — 204, тобто ліміт не вичерпано. На живому сайті: головна, сторінка героя, білди, контрпіки, предмети — по 1 виклику функції (`/api/nav`), лідерборд — 3 (проксі, як і має бути); `robots.txt` закриває `/api/nav` від ботів, тож рендери Googlebot тепер не витрачають виклики. ⚠️ **01.12: ліміт уже вичерпано** («exceeded its daily requests limit», скидання 02.12 о 00:00 UTC), плюс лист про 90% тієї ж доби. Перевірено 01.12 о 23:55 Київ: функції **живі** (проксі — 200 з `x-proxy-upstream`, `/api/me` — 200), знімки свіжі (збірка 02:02 UTC того ж дня, 749 ключів), сторінка героя й головна — **0 викликів** проксі, лідерборд — 3, `/pros` — 2. Тобто економити на даних уже нічого: майже всі виклики — це **маячок `/api/nav`, по одному на кожен перехід** (вкладки героя теж переходи). 02.12 зроблено: маячок збирає перегляди й надсилає **один запит на візит** (розділ 6, п. 40) — у кілька разів менше викликів і записів у D1 (один запит накриває всі переходи, зроблені поки вкладка активна); плюс проксі тепер відповідає лише на запити зі своїх сторінок. **Власнику:** (1) глянути Workers & Pages → deadbuff → Metrics і порівняти кількість викликів із переглядами в `/admin` — якщо викликів у кілька разів більше, це боти/скрейпери, і тоді (2) додати в Cloudflare безкоштовні правила: Security → WAF → Rate limiting rule на `/api/*` (напр. 60 запитів/хв з одного IP) — вони спрацьовують **до** функції й не рахуються в ліміт; (3) вирішити, чи брати Workers Paid $5/міс (10 млн запитів/міс) — за правилом із розділу 3 «Вартість» саме цей випадок. ⚠️ **20.12: ліміт вичерпано вдруге** (лист «exceeded», скидання 21.12 о 00:00 UTC). О 10:51 UTC функції вже не працювали: `/api/dl/*` віддає `index.html` (Pages перемикається на статику), `POST /api/nav` — 405. Причина: **зміни 02.12 (маячок одним запитом на візит + проксі лише для своїх сторінок) так і не закомічено й не запушено** — `origin/main` = `b03ce60` від 01.12, тож на живому сайті досі виклик функції на кожен перехід. Знімки свіжі (збірка 04:58 UTC), ребілди йдуть 3–4 рази на добу — тут усе гаразд. Фікс 02.12 (`14ad5dd`) і відсів ботів (`8ef7adb`) запушено 20.12, на живому сайті з 11:52 UTC (у скрипті є перевірка `navigator.webdriver`). Функції оживуть після 00:00 UTC 21.12 — тоді перевірити: маячок — 204, проксі без `sec-fetch-site` — 403. **Справжня причина — ШІ-краулери** (статистика Cloudflare, яку прислав власник): 1,56 млн запитів, з них ~2,5 тис. від звичайних браузерів; ~1,2–1,3 млн — Exa Labs (ШІ-пошук, `198.105.176.0/24`, рендерить сторінки з JS), 172 тис. — OpenAI GPTBot (`74.7.227.1`), ще ReflectionAI (`16.216.94.0/23`, відкриває `/matches/…`); 100,4 тис. POST — це маячок `/api/nav` від рендерів цих ботів. Зроблено: маячок не надсилається для ботів (розділ 6, п. 41). **Власнику:** правило WAF із розділу 9, п. 6. ⚠️ **21.12: ліміт вичерпано втретє** — листи 75% (02:08 UTC), 90% (02:28), «exceeded» (02:43), тобто 100 тис. за 2 год 43 хв (~10 викликів/с, у 4 рази швидше, ніж 20.12, хоч маячок для ботів уже вимкнено). О 08:39 UTC функції лежать (проксі віддає `index.html`, `POST /api/nav` — 405), знімки свіжі. Причина в коді: фікс 20.12 прибрав лише маячок, а рендер сторінки гравця — 4–6 викликів проксі (профіль, ранг, історія, герої, тімейти), матчу — 2; правило WAF (розділ 9, п. 6) активне, але показує 0 спрацювань, тож сьогоднішні виклики, ймовірно, від інших мереж. Зроблено (розділ 6, п. 42): боти, крім пошуковиків, отримують лише знімки — жодного виклику функції; `robots.txt` закриває `/players/` і `/matches/`. **Власнику:** скрін Security → Analytics за 21.12 (розділ 9, п. 6) |
| Ребілд кожні 6 годин | ⚠️ 23.11: фактично не працює. GitHub Actions за добу запустив лише один ребілд (07:36 UTC, крон `06:17`), а `00:17`, `12:17` і `18:17` пропустив — знімки на живому сайті о 21:06 UTC були 13,5 год давнини замість ≤6. Безкоштовні крони GitHub не гарантовані: запізнюються (цей — на 78 хв) і пропускаються під навантаженням. Варіанти: частіші крони (кожні 2–3 год → 240–360 збірок на місяць із 500 на Free) або Cloudflare Cron Trigger у Worker, що сам б'є по deploy hook (точний час, виклики крона не з денного ліміту). **Власнику:** вирішити, чи робити |
| Twitch-набір | ✅ 17.11: `twitch-kit/` — 10 панелей, банер профілю, офлайн-банер, плашка для OBS у стилі сайту + інструкція (`twitch-kit/README.md`). Генерується з `twitch-kit/src/kit.html` через headless Chrome, у збірку сайту не входить. Власник поставив лише панель Deadbuff і попросив решту «у своєму стилі, не Deadlock» → 17.11: `twitch-kit/panels-bethak/` — 8 панелей у стилі його банера (нічна кімната, фіолетовий неон, крейда з короною, шматки банера), з `twitch-kit/src/bethak.html`. Ще не закомічено — **власнику:** вирішити, чи тримати в репозиторії |
| Драфт і адмінка 24.11 | ✅ Запушено 24.11 (`92352cc`): драфт «спершу предмети» + «Лінія» + тімейти, «Драфт» у шапці, ніки Steam в адмінці (розділ 6, п. 34). Збірка — 2190 сторінок. На живому сайті перевірено: «Драфт» п'ятою вкладкою в шапці, Віндікта проти Пейдж/Сон/Швейцар/Севен/Абрамс/Гейз — предмети з причинами, «Струс · 35%» і попередження про повітря. Ніки Steam у нових реєстраціях — перевірити на першій новій реєстрації |
| Драфт + адмінка 25.11 | ✅ Запушено 25.11 (`efc9bd1`): перемикач «Своя команда» в драфті (розділ 6, п. 35); джерела візитів — блок «Звідки приходять», плашки джерела, мітки `?ref=…` (п. 36); місто, область, провайдер у візитах (п. 37). Збірка — 2190 сторінок, на живому сайті нова версія за ~70 с. Нові колонки в D1 додаються з першим візитом після пушу. **Власнику:** відкрити `/admin` і глянути «Звідки приходять» та «Хто заходить» — нові дані з'являтимуться з нових візитів |
| Про-гравці 25.11 | ✅ Запушено 25.11 (`1b1c66a`): вкладка й сторінка `/pros`, блок про на сторінках героїв (розділ 6, п. 38). Збірка — 2195 сторінок, 241 про, їхні ігри на 44 героях; на живому сайті за ~170 с. Перевірено на живому: `data/pros.json`, блок «Про-гравці: Імла» на сторінці героя, `/pros` у sitemap, стрічка через проксі (100 матчів, запит 3179 символів із дозволених 4000) |

Перевірено локально: реєстрація / вхід / вихід / обране через `wrangler pages dev` (D1 локально), захист від
підробленої cookie, унікальність логіна без урахування регістру (і для кирилиці), проксі (повторний запит 0,8 с → 0,008 с),
редірект на Steam. **Повний вхід через Steam не перевірено** — для цього потрібен справжній акаунт Steam (перевірити
після деплою: «Увійти через Steam» на deadbuff.net).

---

## 3. Інфраструктура і акаунти

> ⚠️ Секрети (URL deploy hook, майбутні ключі) — **ніколи не в репозиторій**. Особиста пошта власника — теж.

### Домен
- `deadbuff.net`, куплений у **Namecheap** 13.11.2026 (`.com` власник не хотів — дорогий)
- Nameservers у Namecheap змінено на Cloudflare: `becky.ns.cloudflare.com`, `cody.ns.cloudflare.com`
- Через 60 днів після покупки (≈ з 12.01.2027) можна перенести домен у **Cloudflare Registrar** — продовження за собівартістю

### Cloudflare (Free plan)
- Зона `deadbuff.net`. **Не видаляти TXT-запис підтвердження Google** (`google-site-verification=…`)
- **Pages-проєкт `deadbuff`**, підключений до GitHub-репо:
  - production branch `main` — кожен пуш у `main` автоматично білдить і деплоїть (~1–2 хв)
  - Build command `npm run build`, output `dist`, Node з `.node-version` (22)
  - Змінна середовища `SITE_URL=https://deadbuff.net` (без слеша в кінці) — для canonical, hreflang, sitemap
  - Custom domains: `deadbuff.net` і `www.deadbuff.net` — Active, SSL увімкнено
- **Redirect Rule** (Rules → Redirect Rules, Single Redirect з шаблону): `https://www.*` → `https://${1}`, 301,
  шлях і query зберігаються. Перевірено: www → root 301, http → https 301
- **Deploy hook** (Pages → Settings → Builds → Deploy hooks) створено. Його URL лежить **тільки** в
  GitHub secret `CF_PAGES_DEPLOY_HOOK`. Якщо URL десь засвітився — видалити hook і створити новий
- Ще не налаштовано (можна, по 5 хв): **Crawler Hints** (Caching → Configuration, IndexNow для Bing/Yandex),
  **Web Analytics** (без cookie-банера), **DNSSEC** (увімкнути в Cloudflare → DS-запис у Namecheap),
  **Email Routing** (`contact@deadbuff.net` → пошта власника)

### Бекенд (Pages Functions + D1) — що зробити власнику один раз
1. Cloudflare → **Workers & Pages → D1 SQL Database → Create** → назва `deadbuff` → Create.
   Таблиці створювати не треба — сайт створить їх сам при першому вході
2. **Workers & Pages → deadbuff → Settings → Bindings → Add → D1 database**: Variable name **`DB`**,
   база `deadbuff` → Save (для Production; за бажанням і для Preview)
3. Там же **Settings → Variables and Secrets → Add**: Type **Secret**, name **`SESSION_SECRET`**, value — довгий
   випадковий рядок (32+ символів, наприклад згенерований менеджером паролів). **Нікуди більше його не записувати.**
   Якщо він засвітився — замінити (усіх розлогінить, і це нормально)
4. **Deployments → … → Retry deployment** (або будь-який пуш) — прив'язки діють з нового деплою
5. Перевірити: deadbuff.net → «Увійти» → зареєструватися → зірочка на герої → дашборд
6. **Статистика сайту (`/admin`)**: там же **Settings → Variables and Secrets → Add** → Type **Text**, name
   **`ADMIN_USERS`**, value — свій логін на Deadbuff (видно на `/account`) або посилання на свій Steam-профіль
   (`https://steamcommunity.com/profiles/7656119…`); кілька — через кому → Save → Deployments → Retry deployment
   (або будь-який пуш). Після цього в меню акаунта з'явиться «Статистика сайту». Нові таблиці в D1 створяться самі

Опційно: `PBKDF2_ITERATIONS=100000` — лише якщо перейти на Workers Paid ($5/міс); `DEADLOCK_API_KEY` — якщо API почне обмежувати запити.

### GitHub
- `.github/workflows/daily-rebuild.yml`: кожні 6 годин (00:17, 06:17, 12:17, 18:17 UTC) + ручний запуск → `POST` на deploy hook →
  Cloudflare перебілджує сайт → у статичних сторінках свіжі цифри (вінрейти, топ-білди, контрпіки)
- GitHub ставить cron на паузу після 60 днів без активності в репо — тоді просто зробити будь-який коміт
- Коміти — з noreply-адреси GitHub, не з особистої пошти

### Вартість
- Cloudflare Pages / DNS / SSL / redirects — **$0** (ліміт Free: 500 білдів на місяць; щоденний ребілд ≈ 30)
- Домен — щорічне продовження в Namecheap (єдина регулярна витрата)
- Бекенд (Pages Functions + D1) — **$0** на Free: 100 тис. викликів функцій на день (на весь акаунт), D1 5 ГБ / 5 млн
  читань і **100 тис. записів рядків** на день. Функції викликаються **лише** для `/api/*` (сторінки, картинки, JS,
  знімки API в `/data/` — безкоштовна статика без лімітів). З 23.11 сторінка зі стандартними фільтрами = **1 виклик**
  (`/api/nav`, лише люди); проксі — тільки для інших фільтрів, гравців, матчів, лідерборду (розділ 6, п. 32). До того
  сторінка героя робила 18. **З 02.12 — 1 виклик на візит** замість виклика на кожен перехід (маячок збирає
  перегляди й надсилає їх разом, розділ 6, п. 40), тож ліміту вистачає на кілька десятків тисяч візитів на добу
  замість ~100 тис. окремих переглядів
- Якщо ліміт вичерпано — сайт **не ламається**: SPA сам переходить на прямі запити до Deadlock API (лише повільніше),
  а вхід / обране до півночі UTC не працюють (01.12 ліміт уже вичерпали вперше). Тоді варто взяти **Workers Paid за
  $5/міс** (10 млн запитів, 30 с CPU; D1 — 25 млрд читань і 50 млн записів на місяць) і поставити
  `PBKDF2_ITERATIONS=100000`. Безкоштовний крок перед цим — правило **Rate limiting** на `/api/*` у Security → WAF:
  воно працює до функції й у ліміт не рахується

---

## 4. Деплой і роутинг — коротко

Деталі — Частина I, §3–4. Суть:
- `npm run build` = `tsc -b` → `vite build` → `tsx scripts/prerender.ts`
- Prerender тягне дані з API під час білду і пише в `dist/`: HTML на кожен маршрут × мову, `sitemap.xml` (індекс)
  + `sitemap-pages/heroes/counters/items/wiki.xml`, `robots.txt`, `app.html` (чиста оболонка SPA), `_redirects`
- Cloudflare Pages: `/heroes/haze` → `heroes/haze.html` (pretty URLs), `*.html` → 308 на URL без розширення
- `_redirects`: `/players/*`, `/matches/*`, `/me`, `/login`, `/account`, `/compare` (+ `/uk/…` тощо) → `/app` 200
  (rewrite). **Ціль саме `/app`, не `/app.html`**
- `_routes.json`: функції запускаються лише для `/api/*`
- Локально з бекендом: `npm run dev` + `npm run dev:api` (або `npm run preview:full` для готової збірки)
- Невідомі шляхи → `index.html` (SPA-режим Pages). **Не додавати верхньорівневий `404.html`** — він вимкне SPA-режим
- `vercel.json` дублює ту ж логіку на випадок переїзду на Vercel
- Локальна перевірка продакшн-збірки: `npm run preview` (`scripts/preview.ts` імітує Pages на :4173)

---

## 5. SEO і просування

**Зроблено:**
- Унікальні `<title>`/description на кожну сторінку з «Deadlock» у назві (напр. «Haze Build, Win Rate &
  Abilities — Deadlock | Deadbuff»), українські — у форматі `Імʼя (English) — білд, вінрейт і здібності · Deadlock | Deadbuff`
- canonical + hreflang (en / uk / x-default), Open Graph / Twitter (арт героя), JSON-LD на головній
- Статичний текст сторінки всередині `#root` (`.seo-static`) — React замінює його після завантаження
- sitemap (1930 URL) і robots, сторінки віддають 200 навіть для Googlebot (перевірено 16.11: усі 1930 — 200)
- robots.txt дозволяє `/api/dl/` — без цього Google рендерить сторінки без даних (розділ 6, п. 22). **Не прибирати**
- Цифри-лічильники (вінрейт, пікрейт, матчі в шапці героя / предмета) для ботів одразу справжні, без анімації з нуля
  (розділ 6, п. 30)
- `sitemap.xml` — індекс із 5 файлів: `sitemap-pages.xml` (60: головна, списки, драфт, about…), `sitemap-heroes.xml`
  (1100: герої з вкладками), `sitemap-counters.xml` (220), `sitemap-items.xml` (780), `sitemap-wiki.xml` (30). У GSC:
  «Файли Sitemap» → файл → «Переглянути індексування сторінок» — видно, який тип сторінок Google не бере
- Сторінки контрпіків `/counters/:slug` (44 герої × 5 мов) під запити «who counters haze», «haze counter deadlock»,
  «контрпік Імла». Посилання на них — з драфту, з вкладки «Матчапи» героя, з головної
- **Вікі (17.11):** 6 статей × 5 мов = 30 сторінок у sitemap, у кожної свій title / description, h1 «Вікі Deadlock — …»,
  якорі на розділах, JSON-LD (Article з автором BethakZS + хлібні крихти, у словнику ще 33 терміни як DefinedTermSet).
  Посилання на статті — з футера на кожній сторінці, з `/items` (магазин) і `/leaderboard` (ранги). Цільові запити:
  «deadlock interactive map», «deadlock soul urn», «deadlock midboss / rejuvenator», «deadlock guardian / walker / patron
  health», «deadlock neutral camps respawn», «deadlock flex slots», «deadlock item tiers», «deadlock parry», «deadlock
  dash jump», «deadlock respawn time», «deadlock rank distribution», «deadlock terms», українські й інші аналоги

**Цільові запити:** `haze deadlock build`, `deadlock tier list`, `deadlock builds`, `deadlock <hero> build`,
`deadlock counters`, українські аналоги.

**Що робити далі:**
- Search Console → Перевірка URL → «Надіслати запит на індексування» для `/`, `/heroes`, `/tier-list`,
  `/builds` і популярних героїв (ліміт ≈ 10 на день)
- Bing: додати sitemap вручну (Bing також живить DuckDuckGo і частково ChatGPT search)
- Просування (рішення власника): Reddit r/DeadlockTheGame, Discord-спільноти Deadlock, українська спільнота,
  стрімери/ютубери. Зворотні посилання сильно впливають на позиції
- Нові сторінки (предмети, матчі, патчі) = нові входи з Google — див. розділ 11
- Після деплою вікі: у Search Console «Перевірка URL» → запит на індексування для `/wiki`, `/wiki/souls`, `/wiki/ranks`,
  `/uk/wiki` (ліміт ≈ 10 на день), решту Google знайде сам через sitemap і футер
- Після деплою п. 31: «Файли Sitemap» → перевідправити `sitemap.xml`; «Перевірка URL» → запит на індексування для
  вкладок одного-двох популярних героїв (`/heroes/haze/builds`, `/heroes/haze/items`, `/uk/heroes/haze`) — це
  сигнал Google переглянути шаблон. «Перевірити виправлення» у звітах не тиснути: воно не пришвидшує сканування
- Налаштування → «Статистика сканування»: подивитись середній час відповіді й частку помилок (5xx / 429) — якщо Google
  бачить повільні відповіді чи помилки (зокрема `/api/dl/`), він сам зменшує швидкість сканування всього сайту

**Як читати звіт «Індексування сторінок» (розбір 19.11):**
- «Сторінка з переспрямуванням» — `http://`, `www.` і адреси зі слешем у кінці (308 на адресу без слеша). Норма, внутрішні
  посилання й sitemap на них не ведуть. «Перевірити виправлення» тут завжди дає «Помилка» — не натискати
- «Альтернативна сторінка з належним тегом канонічної сторінки» — адреса з параметрами (напр. `/draft?e=…`), canonical
  веде на чисту. Норма
- «Виявлено – наразі не проіндексовано» — Google знає адресу, але ще не заходив. Для нового домену з ~2190 адресами
  це черга: Google сканує новий сайт порціями і пришвидшує, коли бачить посилання на сайт і живих відвідувачів
- «Проскановано – наразі не проіндексовано» — заходив і поки вирішив не індексувати (якість / дублі / новий домен). Це не
  помилка, тому «Перевірити виправлення» часто закінчується «Помилкою» — Google просто ще не передумав. Дивитись
  приклади адрес і дату сканування: до 16.11 — старий robots.txt, до деплою п. 30 — нулі в цифрах
- Сторінки × 5 мов: 1880 з 2190 адрес — шаблонні (герої з вкладками, предмети, контрпіки). Якщо через місяць після
  деплою п. 30 у `sitemap-items.xml` майже нічого не проіндексовано, варто обговорити (питання власнику): прибрати
  з sitemap предмети або de/es/ru-версії шаблонних сторінок, щоб Google витрачав сканування на героїв, контрпіки й вікі
- Розбір 21.11 (п. 31): Google зараз рендерить сторінки правильно (справжні цифри, повний вміст). Приклади
  «Проскановано» з датою 18.11 — це сканування ще до деплою п. 30. Для нового домену без зовнішніх посилань повна
  індексація ~2190 адрес займає тижні-місяці; найбільше пришвидшують зовнішні посилання (Reddit, Discord, Twitch-панель
  BethakZS → deadbuff.net) і живі відвідувачі з пошуку
- Розбір 26.12 (дані GSC на 21.12, п. 43): «Виявлено» 692, «Проскановано» 0. Черга: 957 (14.11) → 717 (01.12) → 692 (21.12),
  тобто з грудня майже стоїть. Склад: предмети 433 з 790, вкладка героя «Білди» 114 з 220, «Предмети» 102 з 220,
  «Матчапи» і «Лор» по 15 з 220, контрпіки 9 (усі EN), решта 4. По мовах рівно (28–33%) — прибирати de/es/ru з sitemap
  сенсу немає. У межах типу сторінки в черзі не відрізняються від просканованих ні текстом, ні посиланнями

**Запит «deadbuff» без другого слова (24.11):** у власника не знаходить, «deadbuff haze» / «deadbuff deadlock» — знаходить.
Перевірено в чистому браузері (без історії): на «deadbuff» сайт є — 1-ше місце `/ru/items`, далі вікі, драфт, матчі,
але **не головна**; ШІ-огляд Google пише, що «deadbuff» — це Dotabuff, рівень у Geometry Dash, нік на itch.io / NameMC,
а на «deadbuff deadlock» — «друкарська помилка debuff / buff». Тобто Google ще не знає, що Deadbuff — бренд = deadbuff.net.
Видача персоналізована (історія, країна), тому у власника й у чистому браузері різна. Оператор `site:deadbuff.net`
у такому браузері показав 0 — він ненадійний, дивитись лише GSC. Що допомагає: згадки «Deadbuff» з посиланням на
deadbuff.net (Twitch-панель, Reddit, Discord, опис репозиторію GitHub), бренд у h1 головної і `alternateName` / `sameAs`
у JSON-LD — **зроблено 24.11** (розділ 6, п. 33). Коли з'являться власні профілі Deadbuff (Reddit, Discord, X) — дописати
їх у `sameAs` Organization у `scripts/prerender.ts`. У GSC «Ефективність» → фільтр «Запит: deadbuff» показує покази
й середню позицію — так видно, чи бренд росте

**Як передати звіти GSC у сесію:** класти файли в `gsc/` у корені репозиторію (у `.gitignore`), назва з датою.
- «Індексування» → «Сторінки» → кнопка «Експортувати» (справа вгорі) → «Завантажити CSV» — zip з `Chart.csv` (динаміка
  по днях), `Critical issues.csv` (причини й кількість), `Non-critical issues.csv`, `Metadata.csv`. Zip можна не розпаковувати
- Список адрес для однієї причини: клікнути причину → «Експортувати» (до 1000 адрес з датою сканування)
- По типах сторінок: «Файли Sitemap» → файл → «Переглянути індексування сторінок» → «Експортувати»
- Запити: «Ефективність» → «Результати пошуку» → «Експортувати» (запити, сторінки, країни за 28 днів)
- Одна адреса («Перевірка URL») — скріншот

---

## 6. Історія проєкту і рішення власника

Усе відбувалося 12–13.11.2026 в одній довгій сесії.

1. **Старт.** Запит: «сайт типу Dotabuff для Deadlock, білди і вінрейт, скіли героїв, гарний UI не як нейронка,
   з фотками героїв, анімації, документація в md для іншої нейронки». Зроблено весь SPA + Частина I
2. **Тексти й мови.** Прибрати крапки в кінці всіх речень в UI. Українізація з перемикачем EN/UA.
   Трохи більше повітря в заголовках
3. **Білди / картки / позиції:**
   - коментар автора до предмета: пробували гарний стилізований блок — **власник попросив прибрати**, лишився простий «!» з нативним title
   - іконки тегів білда (до 3 штук, як у грі) — додано
   - картки героїв однакової висоти, дворядкові імена піднімаються вгору — зроблено
   - лайни: лишити **тільки** чіп «Кращий лайн: X» останнім у шапці героя, решту лайнового UI прибрати
   - **позиції як у Доті** (carry / playmaker / pick / support, 0–10): спершу зі скріну «Deadlock Role Board» +
     власний аналіз для героїв, яких там нема
4. **Фільтри й головна.** Фільтр білдів за характеристиками (тегами) з урахуванням пагінації. На головній текст
   showcase поверх арту героя. Класи (Стрілець, Містик…) першими, фільтр позицій — справа. Позиції без кольорів
5. **Правки оцінок від власника** (розділ 8). «Не роби героя універсалом — якщо такі є, напиши, я скажу».
   Колонка позиції в таблиці — одразу після тіру. У профілі героя позиції кольорові, панель позицій — найвище в сайдбарі
6. **Дрібні фікси.** Прибрано пояснювальний текст у вкладці білдів. Виправлено обрізані іконки в порядку прокачки.
   Showcase на головній вужчий, справа
7. Showcase — арт впритик до лівого краю. Сторінка `/builds` отримала ту саму логіку фільтра тегів
8. **Деплой.** Обговорили домен (не `.com` через ціну) і хостинг з прицілом на майбутній бекенд (Steam-логін,
   аналіз матчів) → вибрано **Cloudflare Pages**. Етап 1 затверджено: SEO-пререндер, `/uk` URL, sitemap,
   пошук і профіль гравця з «Це я», деплой
9. **Запуск.** Назва й домен `deadbuff.net` (Namecheap) → DNS у Cloudflare → пуш у GitHub → Pages
   (власник спершу потрапив у Workers-флоу, перейшли на Pages) → custom domains → редірект www →
   deploy hook + щоденний workflow → Search Console (sitemap «Успішно», 452) → Bing (в процесі)
10. **Знайдено баг** з профілями гравців на Pages (308 через `.html`) → виправлено локально, чекає пушу
11. Власник побачив `DNS_PROBE_FINISHED_NXDOMAIN` — це роутер власника (192.168.110.1) закешував «домену нема»;
    публічні DNS (1.1.1.1, 8.8.8.8) домен бачать. Проблема не сайту
12. Обговорено етап 2 (вхід через Steam) і ідеї розвитку — розділи 10–11
13. **Друга сесія 13.11 (локально, не запушено):**
    - у шапці таби «Тір-ліст» і «Герої» поміняні місцями (тір-ліст перший)
    - `/builds`: прибрано «All» — за замовчуванням білди першого героя в списку
    - мови: замість EN/UA-перемикача — кнопка-глобус з меню; додано **німецьку, іспанську, російську**
      (свої URL `/de`, `/es`, `/ru`, пререндер, sitemap, hreflang). Словники перекладені з урахуванням офіційних ігрових термінів
    - шрифти: при EN → UA інтерфейс «збільшувався» (Oswald на ~22% ширший за Big Shoulders, у Fira більша x-висота).
      Шрифти лишились ті самі, але вирівняні через `font-size-adjust` — розміри тепер майже однакові. RU — як UA, DE/ES — як EN
    - профіль героя: краї портрета плавно зникають у фон; прибрано темний прямокутник за SVG-іменем
      (його давала анімація появи, що обрізала світіння)
    - лор: у 34 героїв API розділяє абзаци `<br><br>` — тепер це абзаци, курсив з API теж працює
14. **Там само, продовження (локально, не запушено):**
    - ім'я героя: світіння SVG-імені більше не обрізається різким краєм (clip-path знімається після анімації)
    - нові сторінки: `/items/:slug`, `/matches/:id`, `/patches`, `/leaderboard` (опис — розділ 1). У меню тепер
      7 пунктів: Тір-ліст, Герої, Предмети, Білди, Патчі, Лідери, Гравці. Нижче 1100px меню ховається в бургер
    - назви команд у матчі — офіційні з гри: «Таємний Король» / «Архімати»
    - лідерборд на старті рангового сезону короткий (Valve віддає мало гравців); посилання на профіль є лише тоді,
      коли нік однозначно відповідає одному акаунту
15. **Правки власника після цього:**
    - у магазині предметів не показувати предмети без даних (і не пререндерити їхні сторінки)
    - меню: лишити 4 головні таби, решту (Патчі, Гравці, Матчі, Лідери) сховати під кнопку «три риски» в кінці
    - нова сторінка «Матчі» з пошуком за ID; кожен матч у профілі гравця клікабельний → сторінка матчу
    - пошук у шапці: герої + предмети + ID матчу
16. **Наступні правки власника:**
    - предмети 5-го тиру (17 штук, ціна 9999) у грі не існують — прибрані скрізь: магазин, пошук, сторінки, пререндер
    - у лідерборді показувати лише одного найкращого героя
    - сторінка матчу: вкладки Таблиця / Статистика / Лінії / Хронологія з максимумом даних
    - у меню «Білди» перед «Предметами»
    - картки здібностей героя згортаються, зі стрілкою-підказкою
    - маленька стрілка «назад» під логотипом
17. **Фінальні правки:**
    - картки здібностей однакової висоти (назва в один рядок, опис завжди на два), закриваються кліком будь-де
    - лідерборд: колонка топ-героїв як була; якщо нік мають кілька акаунтів, беремо той, у кого найвищий ранг
      (`/players/rank?account_ids=` одним запитом), «×12» більше не показуємо
    - стрілка «назад» вирівняна точно під логотипом
    - у шапці команди підписи: «19 Вбивства · 146,5 тис Душі»
    - таблиця матчу більше не їде вбік: фіксовані колонки, предмети переносяться; на телефоні кожен гравець — картка
      з підписами
    - нова панель «Хто кого вбивав» (з `death_details` матчу)
18. **Ще правки:**
    - на сторінці матчу підсвічується мій профіль (позначка «Це я») — у таблиці, рейтингах, матриці вбивств і на лініях
    - картка лінії: назва лінії та різниця в душах посередині, «виграли / програли лінію» над кожною парою,
      «Нічия» над обома
    - у 4 здібностей API не має опису (ульта Ґрейвз, Mina Rake, Silver Boot Kick, Solomon Develop Queen) —
      тепер беремо офіційний текст з тултипа гри, свій не вигадуємо
    - курсор над розгорнутою здібністю звичайний (був «заборонено»)
19. **І ще:** у картці лінії душі обох пар стоять впритул до центру
20. **Фавікон і пошук:**
    - у Google не було іконки сайту, бо був лише SVG, а `/favicon.ico` віддавав HTML (SPA-фолбек).
      Згенеровано `favicon.ico` (16/32/48) + PNG 48/96/192 + apple-touch-icon зі старого SVG, усе в `public/`
    - у таблиці матчу рядки згруповані по лініях (кольорова дужка зліва, назва лінії та виграли/програли)
    - пошук у шапці тепер знаходить і розділи: «deadlock statistics», «my account», «мої матчі», «тір-ліст»,
      а також «haze build» / «haze counters» → одразу потрібна вкладка героя; слово «deadlock» ігнорується
21. **Третя сесія 13.11 (локально, не закомічено).** Запит: «реалізувати план, можливо з бекендом, оптимізувати
    запити, безкоштовно (або до $5/міс), просто і швидко» + список:
    - **лінії в матчі**: душі зліва і справа стоять рівно одна під одною — середня колонка однакової ширини в усіх
      картках, ромбик душ завжди біля середини (дзеркально)
    - **бекенд** на Cloudflare Pages Functions + D1 (рішення: лишаємось на Cloudflare, $0; $5 — лише якщо впремось у ліміти)
    - **швидкість**: кешувальний проксі `/api/dl` з оновленням у фоні + вікно статистики округлене до дня (запити
      однакові цілу добу → постійні попадання в кеш)
    - **акаунти**: вхід через Steam або логін + e-mail + пароль (без підтвердження пошти, як просив власник), Steam можна
      підключити пізніше або зайти одразу через нього; видалення акаунта
    - **обране** (герої й білди), **особистий дашборд**, **порівняння з другом**, **розбір матчу** (таймінги проти
      Ascendant+), **драфт-помічник** з трьома режимами (контрпік — головний)
    - драфт-помічник у меню «три риски» першим пунктом (4 головні таби не чіпали)
    - модель драфту: поправки рахують лише взаємодію пари героїв, без загальної сили ворога — інакше проти сильних
      героїв «червоними» виходили всі
22. **16.11 — Search Console: «Проскановано – наразі не проіндексовано» (47) + «Сторінка з переспрямуванням» (1).**
    Причина: Google рендерить сторінку з JS і поважає robots.txt для кожного запиту сторінки. Наш robots.txt мав
    `Disallow: /api/`, тобто й проксі `/api/dl/`, а запасний шлях `api.deadlock-api.com` у своєму robots.txt
    забороняє всіх ботів. React стирає статичний текст, дані не вантажаться → Google бачив скелетон або «помилку
    завантаження» на всіх сторінках. Фікс: `Allow: /api/dl/` (довше правило перемагає `Disallow: /api/`), відповіді
    проксі з `X-Robots-Tag: noindex`. Переспрямування (1) — це `http://` або `www.` → норма, нічого робити не треба.
    Запушено 16.11 (`1777df3`)
23. **16.11 — партнерство й драфт.** Deadlock API додали Deadbuff до своїх сайтів-трекерів → у футері плашка
    «Офіційний партнер Deadlock API». Запит власника: «знизу — що ми офіційний партнер; перероби драфт-пікер як вважаєш
    кращим; додай сторінку й індексуй; на головній покажи, що є драфт-пікер; на мобілці не гортаються картки топ-5 героїв»:
    - драфт перероблено повністю: замість трьох режимів — одна дошка (вороги · «Ти» · союзники) і результати, що
      підлаштовуються самі. Подіум топ-3, «відповідь на кожного ворога», «краще не брати», сортування за шансом
      перемоги або силою контрпіку, пошук + Enter, «скопіювати посилання». Старі посилання `?mode=` відкриваються
    - нові сторінки `/counters` і `/counters/:slug` для пошуку («Who counters Haze»), у пререндері й sitemap
    - головна: блок «Кого пікнути проти цього складу» (6 найпопулярніших героїв як ворожий склад → драфт), чип у банері
    - мобілка: вітрину «#N у меті» можна гортати свайпом; три панелі «Зрізу мети» — горизонтальна стрічка зі свайпом
    - текст на профілі гравця: замість «додай бота в Steam» — ingest tool (deadlock-api.com/ingest-cache)
30. **19.11 — Search Console: «Проскановано – не проіндексовано» 192, «Виявлено – не проіндексовано» 957.**
    Власник прислав звіт; доступу до GSC у сесії не було, тому перевірено сам сайт. robots.txt, коди відповідей
    (усе 200, редиректи лише `http`/`www`/слеш), canonical/hreflang і посилання — у порядку. Знайдено: рендер як
    Googlebot (headless Chrome з його юзер-агентом і віртуальним часом, як у Google) показував на
    `/items/express-shot` «Win rate 0.00% · Pick rate 0.0% · Matches 0», а на `/heroes/vindicta` — «7.81% · KDA 0.50»
    замість 49.29% / 3.12: лічильник `<CountUp>` стартує з нуля, і Google знімає сторінку посеред анімації. Тобто
    відрендерена сторінка суперечила title/description («вінрейт 53.8%») і виглядала зламаною. Виправлено: боти й
    `prefers-reduced-motion` одразу бачать справжні числа (`STILL_NUMBERS` у `UI.tsx`), для людей анімація та сама.
    Заодно: час «20:60» / «10:60» (округлення лише секунд) — у `fmtTime` і в пререндері (`mmss`). `sitemap.xml`
    став індексом із 5 файлів за типами сторінок (розділ 5). Перевірено локально (збірка 2190 сторінок, рендер як
    Googlebot до / після). **Власнику після деплою:** у GSC «Файли Sitemap» перевідправити `sitemap.xml` (підхопить 5
    файлів), запит на індексування для `/items/express-shot`, `/heroes/haze`, `/counters/haze`
31. **21.11 — індексація: дублі description і порожня статика вкладок героїв.** Власник прислав звіти GSC
    («Проскановано – не проіндексовано» 192, «Виявлено – не проіндексовано» 957, примітка «Перевірку не пройдено»)
    і попросив, щоб проіндексувалися всі сторінки. Живий сайт перевірено як Googlebot: robots.txt, sitemap, 200, рендер
    із цифрами — у порядку. Аудит усіх 2190 пререндерених сторінок знайшов: (1) 1100 сторінок героїв ділили 220
    description — усі 5 вкладок героя мали опис огляду («білди… контрпіки»), тож для Google це дублі; (2) 54 однакові
    title (лор: DE = EN, UK = RU для частини героїв); (3) статичний HTML вкладок — 44–103 слова і 5 посилань (лише
    вкладки), на вкладці «Предмети» — загальна фраза про магазин замість предметів героя. Виправлено:
    - `meta.desc.hero.builds / items / matchups / lore` у 5 мовах (і в пререндері, і в `HeroPage`), нові title лору DE /
      UK / RU → 0 однакових title і description
    - статика вкладок: білди з усіма предметами за категоріями, предмети героя з пікрейтом / вінрейтом / хвилиною
      покупки, вінрейт проти кожного героя, на огляді — топ-предмети й найкращі контрпіки; на кожній вкладці меню
      сайту, гайд контрпіків і герої того ж класу (400–800 слів, 36–300 посилань замість 44–103 слів і 5 посилань)
    - футер (статті вікі, контрпіки, about) у статиці кожної сторінки; на сторінці предмета — інші предмети того ж
      слоту й тіру
    - категорії білдів з ігровими ключами (`#Citadel_HeroBuilds_EarlyGame`) показувались людям як є → «Рання гра»,
      «Лайнінг», «Середина гри», «Пізня гра» (`buildCategoryName()`, і в застосунку, і в статиці)
    - боти завжди бачать мову з URL, навіть якщо в їхньому сховищі збережена інша
    Перевірено локально: збірка 2190 сторінок, рендер як Googlebot (title / description на кожній вкладці, мова),
    розгорнута картка білда. **Власнику після деплою:** розділ 5 «Що робити далі»
32. **23.11 — ліміт функцій Cloudflare: 90% за день.** Прийшов лист «90% of its daily requests limit for Workers
    and/or Pages Functions» (Free: 100 тис. викликів на добу на весь акаунт, скидається о 00:00 UTC = 02:00 Київ).
    Причина: на живому сайті одна сторінка героя робила **18 викликів** (17 до проксі `/api/dl` + 1 `/api/nav`), а кеш
    проксі живе всередині функції — CDN перед нею нічого не кешує (`cf-cache-status: DYNAMIC`), тож кожен запит
    рахується. 100 тис. = лише ~5,5 тис. переглядів. Людей стільки нема (41 відвідування за 13–16.11), тож найімовірніше
    це боти, що рендерять 2190 сторінок з JS (один прохід Googlebot ≈ 35–40 тис. викликів) — точно не перевірено:
    власник не зміг відкрити статистику Cloudflare ні у вбудованому браузері, ні через Chrome. Рішення: **знімки
    API** — збірка зберігає все, що сторінки запитують зі стандартними фільтрами (усі ранги, 7 днів), як статичні файли
    `dist/data/` (довідники 5 мовами, статистика героїв / предметів / контрпіків, топ-білди, автори), і сайт бере дані
    звідти; статика безкоштовна й без лімітів і працює навіть коли ліміт функцій вичерпано. Ребілд — кожні 6 годин замість
    раз на добу (цифри за замовчуванням ≤ ~6 год, ≈120 білдів на місяць із 500). Інші фільтри, гравці, матчі й
    лідерборд — як і раніше через проксі. Перевірено локально (`wrangler pages dev dist`): головна, тір-ліст, герої, білди,
    предмети, сторінка предмета, вкладки героя, контрпіки, драфт, вікі, патчі — **0 викликів проксі** (лише `/api/nav`).
    Запушено 23.11 (`c0d32b5`), на живому сайті те саме. Статистика Cloudflare за ту добу (власник прислав): 4,26 тис.
    унікальних IP, 152 тис. запитів — ~60% з них були викликами функцій. Workers Paid ($5) поки не потрібен —
    перевірити по графіку викликів через 1–2 дні (розділ 9, п. 5)
33. **24.11 — запит «deadbuff» і сигнали бренду.** Власник: «чомусь не шукає саме deadbuff, а deadbuff haze —
    працює». Розбір — розділ 5: Google ще не знає, що Deadbuff — бренд (ШІ-огляд плутає з Dotabuff і debuff). Власник
    погодив («так, додай»): h1 головної тепер «Deadbuff — <eyebrow> — <слоган>» (бренд і тире — `.sr-only`, eyebrow
    переїхав у h1, вигляд той самий — перевірено на 1024 px і 375 px, розміри збігаються з живим сайтом до пікселя);
    у статиці пререндеру — так само. JSON-LD головної: `@graph` з WebSite (`alternateName`, `url` — завжди корінь домену,
    навіть на `/uk`, як вимагає Google для назви сайту) і Organization (логотип `favicon-192.png`, `sameAs` — репозиторій
    GitHub, засновник BethakZS із Twitch). Збірка — 2190 сторінок. Того ж дня власник прислав перші експорти GSC
    (`gsc/2026-11-24-*.zip`): звіт «Сторінки» в GSC застиг на 16.11 (910 проіндексовано / 1153 ні, покази 23 → 161 на
    день), тобто фікси 19–21.11 у ньому ще не видно
34. **24.11 — адмінка, драфт у шапці, новий драфт-помічник.** Запит: (1) «щоб показувались ніки й посилання на Steam,
    а не цифри» (у «Нових акаунтах» були `player-1579`); (2) «драфт-помічник нагорі в панельці»; (3) «основний флоу — ти
    вводиш себе, потім 6 ворожих, і воно показує прям айтеми, проти кого й навіщо (я за Віндікту, вороги можуть зібрати
    наковальню — покажи предмети проти наковальні); перемикач, щоб додати тімейтів (напр. з Пейдж — вона дасть щит
    проти ульти Швейцара); за замовчуванням я і 6 ворогів; пункт «драфт Line»: я і 2 вороги — що збирати на лінії».
    Зроблено: (1) адмінка показує нік Steam, аватар і посилання на профіль (таблиця акаунтів і візити), логін на сайті —
    дрібно поруч; реєстрація через Steam тепер бере нік із Deadlock API з тим самим user-agent і ключем, що проксі, а
    якщо там порожньо — з публічного XML профілю Steam (перші акаунти отримали `player-…`, бо запит без них імені не
    дав; уже створені логіни не перейменовано). (2) «Драфт» — п'ята головна вкладка. (3) Драфт перероблено: «Ти»
    першим, вороги, тімейти за кнопкою, перемикач «Матч / Лінія»; предмети з причинами, картки загроз, тімейти, лінія
    (Частина I, «Draft items»). «Наковальня» в гравців — це **Струс (Knockdown)**: він довше оглушує героїв у повітрі,
    тож для Віндікти, Сивого Кігтя, Плюща, Кишені й Денні Струс у ворогів важить більше. Найчастіше Струс беруть Пейдж
    (35%), Сон (20%), Швейцар (19%). Перевірено локально (UA / DE / EN, 800 px і 375 px без горизонтального скролу):
    Віндікта проти Пейдж, Сну, Швейцара… — «Струс · 35%» і попередження про політ; з тімейтами Пейдж — «Сюжетні лати —
    дає бар'єр союзнику, тримайся поруч проти Гість готелю (Швейцар)…», «часто бере Священний бар'єр (41%)»; лінія
    Віндікта проти Імли й Абрамса — «Легка лінія», ранні предмети, звичний старт. Адмінка — на локальній базі з
    тестовим акаунтом. **Власнику:** погратися з драфтом на живому сайті після пушу і сказати, які пояснення не так
35. **24.11 — перемикач «Своя команда» в драфті.** Запит: «optional чекбокс вмикати / вимикати — + своя команда чи
    без неї». Зроблено: поруч із «Матч / Лінія» перемикач «Своя команда» (лише в режимі «Матч»; замінив велику кнопку
    «+ Тімейти» і посилання «Сховати тімейтів»). За замовчуванням вимкнено (ти + 6 ворогів), вмикається сам, якщо в
    посиланні є тімейти. Вимкнення не стирає вибраних тімейтів — можна порівнювати «з командою / без» без повторного
    вибору; «Скопіювати посилання» з вимкненим перемикачем дає посилання без тімейтів. Підказка поруч показує склад
    («Ти + 5 тімейтів + 6 ворогів»). Перевірено локально (UA / DE / EN, 800 px і 375 px без горизонтального скролу)
36. **24.11 — більше про джерела візитів в адмінці.** Запит (на рядку візиту «з google.com»): «більше інфи, звідки
    зайшли». Обмеження: **Google не передає пошуковий запит** (лише що прийшли з google.com), а більшість сайтів
    передають лише домен, без сторінки — тож «що саме шукали» для окремого візиту дізнатися неможливо; загальні
    запити є лише в Search Console → «Ефективність» (без прив'язки до людей). Зроблено: (1) візит тепер зберігає
    ще сторінку-джерело (коли сайт її передає), пошукові слова (Bing / інші, якщо передають; `utm_term`) і **мітки
    посилання** (`?ref=…`, `utm_source=…` — напр. ChatGPT сам додає `utm_source=chatgpt.com`; для реклами — лише
    платформа, `via=facebook`). (2) Блок **«Звідки приходять»**: групи «Пошук» (Google, застосунок Google, Bing…),
    «ШІ-асистенти» (ChatGPT, Perplexity, Gemini…), «Соцмережі й стріми» (Twitch, YouTube, Reddit, Discord…),
    «Партнери» (Deadlock API), «Інші сайти», «Посилання з міткою», «Прямий захід» — з кількістю, часткою і для
    кожного джерела «заходять на» (перші сторінки); нижче — «Мітки посилань», «Сторінки, з яких перейшли»,
    «Пошукові слова». Старий список «Джерела» прибрано, решта — у новому блоці «Хто заходить». (3) У кожному
    візиті — плашки «з Google» / «Прямий захід» (підказка: закладка, набрали адресу або Discord / Telegram, які
    джерело не передають), посилання на сторінку-джерело, мітка, запит. (4) Візит без джерела бере перше, що прийде
    пізніше (зайшов напряму, а за 10 хв — з Google у новій вкладці), відоме джерело не перезаписується. Нові
    колонки `visits.ref_path / term / tag` додаються в D1 самі при першому запиті (`server/db.ts` → COLUMNS).
    Перевірено локально (wrangler + D1, тестові візити з Google, застосунку Google, ChatGPT, Reddit, Bing із
    запитом, `?ref=twitch`, fbclid; справжній перехід браузера з `?ref=…`; UA / DE / EN, 800 px і 375 px без
    горизонтального скролу). Старі візити мають лише домен. **Власнику:** у своїх посиланнях (Twitch-панелі,
    Discord, Reddit, опис YouTube) додавати мітку — `https://deadbuff.net/?ref=twitch` (або `?ref=discord`, …),
    тоді в адмінці буде видно, яке саме посилання привело людей
37. **25.11 — місто й провайдер у візитах.** Запит: «визначаєш, що з RU чи з України — можеш з міста і більше інфи,
    з якого району, +- по айпі». Зроблено: візит зберігає ще **місто, область і провайдера** (мобільний оператор /
    домашній інтернет / VPN-компанія) з геолокації Cloudflare (`request.cf`, безкоштовно, без сторонніх сервісів).
    В адмінці: у кожному візиті, напр., «Україна · Kyiv · Kyivstar · комп'ютер · Chrome · Windows · мова сайту UA»
    (область — у дужках, якщо відрізняється від міста), у «Хто заходить» — списки «Міста» і «Провайдери», у
    найактивніших відвідувачів — місто. «RU» / «UA» наприкінці рядка — це **мова сайту**, яку відкрила людина, а не
    країна (тепер підписано «мова сайту RU»). **Район не визначити**: IP-геолокація дає в кращому разі місто, часто
    це місто провайдера (мобільний інтернет може показувати Київ для всієї області), з VPN — місце VPN. Координати й
    поштові індекси навмисно не зберігаються — вони лише вдавали б точність; сама IP-адреса, як і раніше, не
    зберігається. Назви міст — англійською, як їх дає Cloudflare. Колонки `visits.city / region / isp` додаються в
    D1 самі. Перевірено локально (wrangler + D1, UA / DE, 800 px і 375 px без горизонтального скролу). Старі візити
    — лише країна
38. **25.11 — про-гравці (pro tracker).** Запит: «логіка з про-плеєрами, може табу, якщо вона поміщається, типу
    dota pro tracker: бачити останні ігри про-гравців; на сторінці героя знизу — про-гравці на цьому герої і їхні ігри
    (круто б офіційні ігри); матч-айді веде на мій сайт; і ще логіки з про-плеєрами, якщо можна». Що є в API:
    **офіційного списку про й турнірних матчів немає**. Тому «про» = **топ-60 рейтингу Valve у кожному з 5 регіонів**
    (241 акаунт на 25.11; ніки, які мають кілька акаунтів, зводяться до найвищого рангу, як у таблиці лідерів).
    «Офіційні» ігри — найближче до них **приватні лобі**: топ-гравці грають там 6×6 по 25–45 хв (турніри й скріми) —
    окремий фільтр «Лобі». Зроблено: (1) вкладка **«Про-гравці»** в шапці (шоста; влазить від 1081 px, нижче — у
    меню «три лінії», тож поріг меню піднято з 900 до 1080 px). (2) Сторінка **`/pros`**: «Зараз грають» (живі матчі
    з топ-200 вкладки «Дивитися» в грі, де є про: герой, перевага команди в душах, глядачі); «Останні ігри» за 3 дні
    (лобі — за 14): результат, герой, про (EU #5 — регіон і місце в рейтингу, посилання на профіль), K/D/A, душі,
    **фінальна збірка**, тривалість, коли, **номер матчу → сторінка матчу на сайті**; фільтри регіон / тип гри
    (усі / рейтингові / лобі) / герой; збоку «Мета серед про» (які герої в цих іграх, вінрейт, клік = фільтр) і список
    про з їхніми топ-героями. (3) **На сторінці кожного героя внизу** (вкладка «Огляд»): ігри про на цьому герої за 2
    тижні, «Хто з про грає» (ігри, вінрейт, KDA) і «Що збирають про» (частка ігор із предметом у фінальній збірці).
    Цей блок рахується під час збірки сайту (статичний файл) — сторінки героїв, як і раніше, не роблять запитів;
    `/pros` і «Зараз грають» — живі, через проксі (кеш 5 хв / 1 хв). Статичний текст для Google: на сторінках героїв
    — ігри про й що вони збирають, нова сторінка `/pros` у sitemap. Перевірено локально (UA / DE / EN / RU / ES,
    1081 / 1000 / 375 px без горизонтального скролу; номер матчу відкриває матч). Ідеї на потім: збірки про по
    героях детальніше (порядок покупки, таймінги), профіль про з його героями, «про проти про» в одному матчі,
    сповіщення, коли улюблений про в грі
39. **30.11 — дві нові вкладки на сторінці героя: «Як контрити» і «Мої матчі».** Запит: «в табі героя зроби табу
    як контрити його і там айтеми які збирати проти нього, які герої і шо робить — дуже коротко, 1 речення, щоб не
    було як АІ» та «додати табу, де мої останні матчі з цього героя + пагінація». Зроблено:
    (1) Вкладка **«Як контрити»** (`/heroes/:slug/counters`) — зверху один рядок «Що робити проти цього героя:
    предмет — <предмет> (+3,2%), пік — <герой> (+1,9%)», зібраний із двох найсильніших чисел самої вкладки (жодних
    «порад» без даних, обидві цифри підписані, щоб їх не плутали); далі дві рівні панелі — предмети, вінрейт яких
    найбільше росте в іграх проти цього героя, і хто обігрує його понад власну силу; знизу «Чим небезпечний» з його
    ж кіту (стани / лікування / ульта, яку можна перебити — теги з `lib/threats.ts`) і посилання на повний гайд
    `/counters/:slug` та в драфт. Числа ті самі, що на `/counters/:slug` (`lib/draft.ts`), фільтри рангу й періоду
    працюють.
    (2) Вкладка **«Мої матчі»** (`/heroes/:slug/matches`) — мої ігри саме на цьому герої: смужка перемог / поразок,
    вінрейт, KDA, K/D/A і душі за всі ігри, далі список по **10 на сторінку** з нумерованою пагінацією (новий
    `<Pager>` в `UI.tsx`; `MatchList` отримав `perPage` — на сторінці гравця лишилось «Показати ще»). «Я» — акаунт
    Steam із логіна, інакше профіль із позначкою «Це я» (`lib/me.ts`); без нього вкладка пропонує знайти свій
    профіль. Один запит історії на акаунт — той самий, що й на сторінці гравця, фільтрується на місці. Фільтри
    рангу / періоду на цій вкладці сховані (вони на неї не впливають).
    **SEO:** обидві вкладки живуть тільки в застосунку — не пререндеряться, переписуються на `/app` (`_redirects`)
    і віддають `noindex` (новий третій параметр `useDocumentMeta`): інакше «Як контрити» дублювала б `/counters/:slug`
    (а саме дублі вже били по індексації, п. 31), а особисті матчі взагалі не для пошуку. Пошук по сайту тепер
    веде «haze counters» на нову вкладку, а «matchups» — на стару. Перевірено локально: збірка, UA / EN / DE / RU,
    375 px без горизонтального скролу, пагінація на акаунті з 670 іграми на Імлі
40. **01–02.12 — денний ліміт функцій Cloudflare вичерпано (вже не 90%, а 100%).** Прийшли два листи: «exceeded
    its daily requests limit for Workers and/or Pages Functions» (скидання 02.12 о 00:00 UTC) і 90% за ту саму добу.
    Перевірка живого сайту 01.12 о 23:55 Київ: функції **працювали** (проксі віддавав 200 з `x-proxy-upstream`,
    `/api/me` — 200; Cloudflare на Free глушить не завжди), знімки свіжі (збірка того ж дня о 02:02 UTC, 749 ключів),
    і по викликах сторінки чисті: головна й сторінка героя — **0** запитів до `/api/*` крім маячка, лідерборд — 3
    (`/leaderboard/Europe` + 2 довідки рангів для однакових ніків), `/pros` — 2 (живі матчі + стрічка). Тобто знімки
    (п. 32) тримаються, а майже весь ліміт з'їдає **`POST /api/nav` — один виклик на кожен перехід**; вкладки героя,
    драфт і вікі — теж переходи, тож один відвідувач легко робить 10–20 викликів, а 100 тис. на добу = всього
    ~5–10 тис. візитів (сайт зараз рекламується на стрімі, трафік виріс). Той самий маячок писав **4–6 рядків у D1
    на кожен перегляд**, а Free дає 100 тис. записів на добу — тобто частина статистики вже могла не записуватись.
    **Зроблено:** (1) маячок **збирає перегляди в пам'яті й надсилає їх одним запитом на візит** — коли вкладку
    згорнули або закрили (`visibilitychange` → hidden + `pagehide`), коли накопичилось 10, або через 4 хвилини після
    першого; кожен перегляд несе `a` = «скільки секунд тому», тож у статистиці час справжній, порядок сторінок і
    джерело візиту не змінились. Сторінка, відкрита у фоновій вкладці, надсилається відразу. Старий формат
    (`{"p":…}`) сервер і далі приймає — у браузерів якийсь час лежить закешований старий скрипт. Сервер обмежує
    запит 20 переглядами, групує лічильники по шляху, зачіпає візит один раз і тримає максимум 60 сторінок на візит:
    тепер це **1 виклик і ~3 + по рядку на перегляд** замість виклика й 4–6 рядків на кожен перегляд — у кілька
    разів менше і того, і того (один запит накриває всі переходи, зроблені поки вкладка активна; згорнули —
    надіслали, повернулись — збираємо далі). (2) **Проксі `/api/dl` відповідає лише своїм сторінкам** (`sec-fetch-site: same-origin`,
    який браузер — і рендер Googlebot — надсилає завжди, а скрейпери ні): відкритий кеш-проксі на безкоштовному
    плані легко перетворюється на чужий безкоштовний API. Решта отримує `403` без `x-proxy-upstream`, тож
    старий браузер (Safari < 16.4) просто піде до API напряму, як при вичерпаному ліміті. Перевірка руками тепер
    потребує заголовка: `curl -H 'sec-fetch-site: same-origin' …`. Перевірено локально (`wrangler pages dev` + D1):
    4 переходи в застосунку = **один** `POST /api/nav` і один візит із 4 сторінками й правильними часами; старий
    формат домалював п'яту сторінку в той самий візит; проксі без заголовка — 403, з ним — 200.
    **Чого це не лікує:** виклики витрачають і запити ботів / скрейперів до `/api/*` (навіть ті, що отримують 403
    або 404 — функція все одно запускається). Якщо в Metrics викликів у кілька разів більше, ніж переглядів у
    `/admin`, це вони; тоді безкоштовне правило **Rate limiting** на `/api/*` (Security → WAF, напр. 60 запитів/хв
    з IP) ріже їх **до** функції й у ліміт не рахується. Якщо ж це справжні люди — за правилом розділу 3
    «Вартість» настав саме той випадок, коли беремо **Workers Paid $5/міс** (10 млн запитів на місяць).
    **Власнику:** кроки — у розділі 2, рядок «Ліміт функцій Cloudflare»
41. **20.12 — ліміт функцій вичерпано вдруге, бо фікс п. 40 не був задеплоєний.** Власник переслав лист «exceeded its
    daily requests limit» (скидання 21.12 о 00:00 UTC = 02:00 Київ). Перевірка: зміни п. 40 (`functions/api/nav.ts`,
    `functions/api/dl/[[path]].ts`, `server/stats.ts`, `src/lib/admin.ts` і цей README) з 02.12 лежали в робочій копії
    **незакомічені** — останній коміт `b03ce60` (01.12), `origin/main` той самий. Тобто живий сайт усі ці 18 днів слав
    маячок на кожен перехід, а проксі відповідав будь-кому. 20.12 о 10:51 UTC (неділя, ще до обіду за Києвом) функції вже
    не працювали — 100 тис. викликів менш ніж за 11 годин, ~2,5 на секунду. Для живих людей це багато навіть зі старим
    маячком, тож можливо, частину з'їдають боти (рендери сторінок гравців і матчів, на які ведуть посилання з про-трекера
    й лідерборду, або скрейпери проксі). Перевірити неможливо: доступу до статистики Cloudflare й D1 у сесії немає
    (`wrangler` не залогінений). Сайт при цьому працює: SPA сам іде в Deadlock API напряму, знімки — статика; до півночі
    UTC не працюють вхід, обране й статистика `/admin`. Фікс п. 40 перевірено ще раз і закомічено (`14ad5dd`).
    **Хто насправді.** Власник прислав Security → Analytics («Top statistics»): **1,56 млн запитів**, майже всі —
    «Desktop», браузер і система «Unknown/Others», США, HTTP/2. Звичайних браузерів (Chrome, Edge, Firefox, Safari) —
    ~2,5 тис. запитів, Googlebot і Bingbot — по ~100. Власники IP за реєстрами (ARIN / RIPE / списки OpenAI):
    `198.105.176.0/24` — **Exa Labs** (ШІ-пошуковик; ~250 адрес по ~4,9 тис. = ~1,2–1,3 млн; у логах тягне
    `/assets/vendor-*.js`, `/data/*.json`, `/players/…` — тобто **рендерить сторінки з JS**), `74.7.227.1` — **OpenAI
    GPTBot** (172 тис., діапазон із `openai.com/gptbot.json`), `16.216.94.0/23` — **ReflectionAI** (відкриває
    `/matches/…`). Адреси орендовані в AWS / Google Cloud / Microsoft, тож блокувати весь провайдер (ASN) не можна.
    **100,4 тис. POST** — це маячок `/api/nav`: кожен рендер сторінки ботом запускав функцію, і лише потім `isBot()`
    відкидав запит (тому в `/admin` їх не видно, а ліміт з'їдено). `robots.txt` (`Disallow: /api/`) їх не стримує:
    браузер-краулер не перевіряє robots для запитів самої сторінки. Пакетний маячок п. 40 тут майже не допомагає — бот
    відкриває кожну сторінку окремо, тож це той самий один запит на сторінку. Сторінки гравців і матчів — нескінченний
    граф посилань (про-трекер, лідерборд, склади матчів), і кожен такий рендер ще й кличе проксі.
    **Зроблено:** список ботів винесено в `src/lib/bots.ts`, і SPA **не надсилає маячок**, якщо user-agent ботівський або
    `navigator.webdriver = true` (браузер під автоматизацією) — виклик функції не витрачається взагалі; сервер
    відкидає за тим самим списком. Чи мають ці краулери такий user-agent — невідомо (Cloudflare не впізнав у них
    браузер, тож найімовірніше так), тому головний захист — правило WAF (розділ 9, п. 6): блокує ці мережі на `/api/`,
    `/players/` і `/matches/` ще **до** функції; решта сайту для них лишається відкритою (статика безкоштовна).
    Без нього бот, якому проксі відмовив, ішов би з наших сторінок гравців прямо в Deadlock API — тобто навантаження
    перейшло б на партнера, тому сторінки гравців і матчів закриті для них теж.
    **Вхід під час вичерпаного ліміту.** Власник не зміг увійти: «Увійти через Steam» вело на «404 Загубився в
    Проклятому Яблуці» — замість функції `/api/auth/steam/login` Pages віддавав `index.html`, а SPA не знав такої
    сторінки (вхід за паролем мовчки писав «Щось пішло не так»). Запит власника — замість 404 писати «Вхід тимчасово
    недоступний — спробуй пізніше». Зроблено: сторінка для `/api/*` (`ServerDown.tsx`) — «Вхід тимчасово недоступний»,
    «Сервер акаунтів узяв перерву — спробуй трохи пізніше, решта сайту працює як завжди», кнопки «Повторити» і «На
    головну»; форма входу / реєстрації й дії на `/account` пишуть «Вхід тимчасово недоступний — спробуй трохи пізніше».
    Нюанс: сайт сам додає мовний префікс (`/uk/api/…`), а функції живуть лише на `/api/…`, тож «Повторити» йде на адресу
    без префікса. Перевірено локально (`deadbuff-preview` — статика без функцій, як на живому сайті з вичерпаним
    лімітом): справжній клік «Увійти через Steam» з `/uk/login`, «Повторити», форма за паролем; EN / UA / DE / ES / RU,
    375 px без горизонтального скролу
42. **21.12 — ліміт функцій вичерпано втретє, за 2 год 43 хв.** Власник переслав три листи: 75% о 04:08, 90% о 04:28 і
    «exceeded» о 04:43 за Києвом (02:08–02:43 UTC), тобто 100 тис. викликів за 2 год 43 хв після скидання — ~10 на
    секунду, у 4 рази швидше, ніж 20.12, хоча коміти 20.12 (маячок не шлеться для ботів) були на живому сайті вже
    з 11:52 UTC 20.12. Перевірка о 08:39 UTC: функції лежать (`/api/dl/*` → `index.html`, `POST /api/nav` → 405),
    знімки свіжі; `wrangler` не залогінений, тож статистики Cloudflare в сесії немає. **Чому фікс 20.12 не допоміг:** він
    прибрав лише маячок (1 виклик на сторінку), а боти рендерять сторінки гравців і матчів, де дані не з знімків, а
    з проксі: сторінка гравця — 4–6 викликів (профіль Steam, ранг, історія матчів, герої, тімейти + їхні профілі),
    матчу — 2 (метадані + профілі 12 гравців). Хромоподібний рендер бота надсилає `sec-fetch-site: same-origin`, тож
    перевірка п. 40 його пропускає, а матч → 12 гравців → їхні матчі — нескінченний граф. Правило WAF із розділу 9,
    п. 6 (єдине, що ріже ботів **до** функції) власник додав — 21.12 воно активне, але **0 спрацювань**: або Exa,
    ReflectionAI і GPTBot ще не поверталися, або ліміт цієї доби з'їли інші мережі (потрібен скрін Security → Analytics).
    **Зроблено:** (1) **боти отримують лише знімки** (`src/lib/bots.ts` → `isCrawlerWithoutLiveData()`, `api.ts`):
    браузер із ботівським user-agent або `navigator.webdriver` (крім пошуковиків — Googlebot, Bingbot, Applebot,
    DuckDuckBot, Yandex) бачить усе, що є в статичних файлах (герої, предмети, білди, контрпіки, про-ігри героїв —
    для ШІ-пошуку сайт лишається видимим), а на все інше SPA одразу показує помилку — без виклику проксі й без
    запиту в Deadlock API (тобто і навантаження на партнера не переходить). (2) **`robots.txt` закриває
    `/players/` і `/matches/`** у всіх мовах (`/uk/players/` …) — відповідь на відкрите питання розділу 9, п. 6:
    ці сторінки особисті, їх нема в sitemap, Googlebot туди майже не ходив (~100 запитів), а чесні краулери (GPTBot,
    за заявою і Exa) перестануть їх рендерити. `/players` (пошук гравця) і `/heroes/…/matches` не зачеплені.
    **Чого це не лікує:** бот із user-agent звичайного Chrome без `navigator.webdriver`, який ігнорує robots, і далі
    витрачає виклики — проти нього лише правило WAF (розділ 9, п. 6)
43. **26.12 — черга «Виявлено – не проіндексовано» (692) і посилання на вкладки героїв.** Власник прислав звіт GSC і
    експорти причин (склад черги — розділ 5). Живий сайт перевірено як Googlebot: усі 2205 адрес sitemap — 200, на
    вибірці зі 147 сторінок canonical / noindex / title / description у порядку, рендер із цифрами. На вкладки «Білди» й
    «Предмети» героя вели лише 4 посилання (сусідні вкладки). Власник погодив («Додай посилання») — лише на `/builds`,
    предметах і контрпіках: під іменем героя маленькі «Білди · Предмети» (таблиця «Хто купує», рядки контрпіків і шапка
    `/counters/:slug`), унизу `/builds` — сітка всіх героїв «Білди й предмети героїв» (вибір героя зверху — кнопки, Google
    по них не ходить). Те саме в статиці. Тепер на кожну з цих вкладок веде 37–71 сторінка (медіана 52). Чи це
    пришвидшить індексацію — не доведено («Матчапи» і «Лор» Google обійшов і з 4 посиланнями): порівняти чергу за
    3–4 тижні після деплою. Перевірено локально: збірка 2205 сторінок, 0 однакових title / description, 1280 і 375 px
    (UA / DE / ES). **Помічено, не змінено:** `lastmod` у sitemap — завжди дата збірки, для всіх сторінок
44. **26.12 — статистику відвідувань обнулено.** Запит: «почисти мені статистику, щоб з нуля була (бо боти накрутили)».
    Було 118 384 перегляди й 7 785 візитів, з них ~70% — три мережі (UAB code200, Wookra, Amazon), що рендерили сторінки
    гравців і матчів. У візитах ці мережі є до 18.12 включно, з 19.12 — жодного разу (20.12 вийшов фікс маячка, п. 41;
    19–21.12 функції частково лежали). Власник погодив видалення й увійшов у Cloudflare (`wrangler login`, лише D1).
    26.12 о 12:40 UTC у базі `deadbuff` видалено таблиці `visit_pages`, `visits`, `page_views`, `day_visitors`; `users`,
    `favorites`, `auth_events`, `user_days` не зачеплено (13 акаунтів до і після). Таблиці сайт створює сам (`q()` у
    `server/db.ts`). **Саме `DROP TABLE`, не `DELETE`:** `DELETE` рахується як запис кожного рядка (понад 118 тис. за
    ліміту Free 100 тис. на добу — база відмовляла б і у вході), `DROP` — 0 записів (перевірено локально й на живій).
    Відкат: D1 Time Travel до 02.01.2027, закладка `0000063e-00000000-0000514d-784ef545871227b7df0120cf8f6013f0`
    (повертає всю базу, разом з акаунтами)
45. **27.12 — нові патчі гри.** Запит: «подивись, які вийшли оновлення, і додай нову інфу». Знайдено: сайт показував
    останнім патчем 29.09, бо Deadlock API бере список із форуму, а Valve після 29.09 публікує патчноути лише в Steam.
    Пропущено 05.10, 14.10, 30.10 (великий, Гелловін), 04.11, 26.11 (великий), 27.11, 29.11, 30.11, 19.12 (лише Street
    Brawl), 22.12 (Брокер); так само влітку 04.06, 11.06, 01.07, 09.07, 28.07. Зроблено: (1) **патчноути зі Steam** —
    збірка зливає обидва списки (`mergeSteamNews()`), посилання ведуть на сам текст у Steam; на головній 6 останніх замість 4
    і дата замість назви в блоці цифр. (2) **Патч із хотфіксами = один запис**: оновлення з проміжком ≤ 2 дні (26–30.11)
    порівнюються разом, інакше між ними не лишалось жодного чистого дня. (3) **Предмети Брокера**: 69 тимчасових
    різдвяних предметів без назв (`upgrade_snow_boots`) потрапили в магазин — лічильник показував 225 предметів замість 156,
    а два мали навіть сторінки в sitemap; тепер відфільтровані. (4) **Вікі, 5 мов**, за патчноутами 26–30.11: респавн
    середніх кемпів 4:40 і великих 5:20, ящиків 2:45, хілок 2 хв; душі з ящиків 18 + 2/хв і 36 + 4/хв; бонус за перше
    вбивство 175; душі вояка в межах 42 м; відставання ≈ 28% і ≈ 120% (Valve: «на ~5% менше», тобто 30 × 0,95 і 127 × 0,95);
    до 80% душ за відставання йде двом найбіднішим; довший респавн рахується від середнього ворожої команди; вояки
    сильніше б'ють об'єкти з 10:00; здоров'я мідбоса 12 500 + 250/хв; новий абзац про складання підсилень шкоди.
    Решта (душі кемпів, частка за об'єкти, здоров'я героїв, предмети, здібності) береться з API й оновилась сама.
    **Не робилось:** позиції героїв (оцінки власника) не змінено, хоча Apollo, Baba, Kelvin, Warden і Wraith помітно перероблено
46. **27.12 — новорічний декор.** Запит: «додай якийсь новорічний інтерфейс чуть-чуть». Зроблено стримано, у стилі сайту:
    гірлянда з ромбиків під шапкою на всіх сторінках (їде вгору разом зі сторінкою), легкий сніг лише в банері головної і
    рядок «З Новим 2027 роком — легких ліній і перемог» 5 мовами. Вмикається й вимикається сам за датою відвідувача:
    20 грудня – 10 січня, щороку; рік у привітанні рахується сам. Змінити дати — `src/lib/season.ts`; прибрати зовсім —
    `<Garland />` у `Layout.tsx`, `<Snow />` і `<NewYearGreeting />` у `Home.tsx`
29. **18.11 — статистика без власника + візити детально.** Запит: «щоб моя статистика не показувалась (з мого
    акаунта)» і «трекати, хто на які сторінки заходить — з однією сесією чи з різними, щоб бачити, що перегляди не
    накручують»; старий розділ «Відвідування» лишити, детальніше — нижче. Зроблено: `/api/nav` не рахує акаунти з
    `ADMIN_USERS` (за cookie сесії), а браузер, де власник хоч раз був залогінений, перестає слати маячок узагалі
    (`localStorage deadbuff.nostats`) — тож і без входу на цьому пристрої не рахується; `/admin` не рахується ніколи.
    Входи й «активні» власника вирізаються у звіті — і за минулі дні. Старі перегляди (`page_views` до 18.11)
    відокремити не можна — там нема, чиї вони. Новий блок «Візити детально»: візит = той самий щоденний хеш
    відвідувача з паузою < 30 хв (без cookie, як і раніше); сторінки з колонкою «Макс. від одного» (підсвічено, коли
    одна людина зробила ≥ половини переглядів — ознака накрутки), найактивніші відвідувачі (мітка `#a3f2c1` = той самий
    браузер того дня, нік — якщо залогінений), джерела (реферер: twitch.tv, google.com…), країни, пристрої, браузери
    (окремо «Steam» — оверлей гри), системи, останні візити з ланцюжком сторінок і часом переходів
28. **17.11 — повна вікі.** Запит: «коли гортаю вниз, показуй розділи вгорі, щоб я завжди міг на них перейти» і «починай
    робити повну вікі». Зроблено закріплену смугу розділів і 5 статей. Статті описані один раз у `src/lib/wiki.ts`, і з цього
    опису малюється і сторінка, і статичний текст для Google. Що бере дані з API: ціни тирів, частки душ, душі за об'єкти,
    бонуси Rejuvenator, назви районів і точок карти (офіційний переклад гри), розподіл рангів. Решта фактів — вручну,
    звірено з deadlock.wiki (сторінки Souls / Trooper / Death оновлені у вересні–жовтні 2026). У тексті мідбоса тепер цифри
    Rejuvenator з API (+70% здоров'я воякам, респавн на 50% коротший на 3 хв), колодязі душ перенесено на 2:30
27. **17.11 — вікі.** Запит: «додати wiki з корисною інфою, +- як deadlock.wiki, нова вкладка». Перший розділ — «Карта»
    (`/wiki`, у меню «три риски» після драфту — головні 4 таби не чіпали). Тексти свої, не копія deadlock.wiki (дублі Google
    не ранжує, і в них своя ліцензія). Здоров'я, душі, кількість і позиції всього на карті — з Deadlock API
    (`/assets/map`, `/assets/npc-units`), тож оновлюються з патчами; таймінги й механіки — вручну в `src/lib/map.ts`
    і словниках (звірено з deadlock.wiki 17.11). Назви об'єктів — як в офіційній локалізації гри (Вартовий, Крокер,
    Вартовий штабу, Покровитель); назви районів і точок на лініях лишились англійськими (власні назви)
26. **17.11 — статистика для власника.** Запит: «бачити, скільки користувачів зареєструвалось, скільки входило через
    Steam, скільки переходило на сторінки». Зроблено `/admin` (лише для `ADMIN_USERS`): спосіб реєстрації береться з
    таблиці users для всіх акаунтів; входи, реєстрації й прив'язки Steam логуються з 17.11; перегляди рахує сам сайт
    (маячок `/api/nav`, без cookie, без ботів). Входи до 17.11 не відновити — раніше їх ніде не записували
25. **17.11 — швидкість головної.** Cloudflare Web Analytics: 41 відвідування / 208 переглядів за 7 днів, 95% Core Web
    Vitals зелені, червоні лише на головній (`/`, `/uk`). Причина — фон вітрини «#N у меті» (0,8–1,7 МБ на героя):
    телефон за перші секунди тягнув ~4 МБ. Тепер на телефонах фон не вантажиться (градієнт у кольорі героя), на
    десктопі перший фон — без анімації й з пріоритетом. Власник погодив («так, прискор»)
24. **16.11 — сторінка `/about`.** Запит: «коротко, але чітко й круто; я стрімер BethakZS, Twitch можна лишити».
    Власник — **стрімер Deadlock BethakZS** (twitch.tv/bethakzs). На сторінці: заголовок «Від гравця — для гравців»,
    цифри, три картки (чесні цифри · контрпіки й драфт · твої ігри), блок стрімера з кнопкою Twitch у фіолетовому
    кольорі Twitch, блок «Звідки цифри» з плашкою партнера. Посилання — у футері й у пошуку («twitch», «about»)

---

## 7. Правила роботи з власником

- Спілкування — **українською**. Коротко, по ділу, з конкретними кроками («куди натиснути»)
- **Комітити й пушити тільки коли власник прямо скаже** («пуш», «закомить»). Готові зміни — назвати і спитати
- Секрети (deploy hook, ключі API, `SESSION_SECRET`) — тільки в GitHub Secrets / Cloudflare env
- Бекенд має лишатись **безкоштовним** (або до $5/міс) і простим: Cloudflare Pages Functions + D1, без окремих серверів
- **UI-тексти без крапки в кінці.** Усі рядки через `useT()`, обидві мови
- Дизайн: тема «occult noir / art-deco», тільки токени з `tokens.css`, ніякого «generic AI dashboard»
- **Оцінки позицій з `o(…)` — від власника, ніколи не «виправляти» назад.** Нової «універсальної» позиції не вигадувати:
  якщо герой рівний в усьому — назвати його власнику і попросити цифри
- **Не повертати те, що власник прибрав:**
  - лайновий UI: фільтр, колонку, панель, вкладку лайн-партнерів
  - стилізований блок коментаря автора
  - кольорові позиції поза профілем героя
  - позицію «Flex / Універсал»
  - пояснювальний текст у вкладці білдів
  - колонку «остання гра» в таблиці героїв гравця
  - кнопку «All / Усі» в пікері героїв на `/builds`
- Після змін архітектури / маршрутів / даних — оновити Частина I; після сесії — цей файл
- Перед завершенням: `npm run build`, перевірка на 375px без горизонтального скролу, усі мови — мінімум EN, UA і DE
  (у німецькій найдовші слова) — Частина I, §11

---

## 8. Позиції героїв — оцінки власника

Джерело правди — `src/data/roles.ts`. Аргументи: **`(support, pick, playmaker, carry)`**.
`b()` — зі скріну Role Board, `a()` — наш аналіз, `o()` — **правка власника (головніша за все)**.

| Герой (slug) | Support | Pick | Playmaker | Carry |
|---|---|---|---|---|
| apollo | 1 | 1 | 9 | 2 |
| drifter (Блукач) | 0 | 1 | 8 | 6 |
| dynamo | 7 | 4 | 6 | 1 |
| graves | 7 | 1 | 5 | 4 |
| ivy (Плющ) | 7 | 5 | 5 | 4 |
| mcginnis | 6 | 3 | 3 | 3 |
| paige | 10 | 6 | 3 | 4 |
| rem (Сон) | 10 | 7 | 6 | 4 |
| victor | 1 | 0 | 4 | 8 |
| viscous (Вʼязкий) | 7 | 2 | 6 | 4 |
| warden (Постовий) | 3 | 1 | 6 | 6 |
| deadman-danny (Дохлий Дені) | 1 | 8 | 7 | 5 |

Наш аналіз `a()` (можна попросити власника перевірити): rat-king 6/2/7/4, solomon 7/6/5/2, violet 5/6/8/4,
nurse-harrow 10/3/5/0, baba 4/6/8/5.

Логіка: позиції героя = усі ролі з оцінкою ≥ 7 + найвища роль (щоб у кожного була хоч одна). Зараз героїв
без визначеної позиції немає.

---

## 9. Відкриті питання до власника

0. ✅ Третя сесія задеплоєна. **Власнику:** перевірити на deadbuff.net «Увійти через Steam» → дашборд, зірочку на
   герої → «Обране»
0a. **Відновлення пароля** немає (немає відправки пошти — власник не хотів підтвердження e-mail). Якщо потрібне —
   знадобиться поштовий сервіс (наприклад, Resend, безкоштовно до 3 тис. листів/міс) або Cloudflare Email Workers
0. ✅ Зміни 16.11 (драфт, контрпіки, головна, футер, `/about`) запушено. **Власнику:** глянути /draft, /counters/haze, /about на телефоні
0a0. ⏳ Додати `ADMIN_USERS` (SteamID64 власника) у Cloudflare (розділ 3 → «Бекенд», крок 6) — `/admin` запушено 17.11
0a0a. ✅ Статистику відвідувань обнулено 26.12 (розділ 6, п. 44). Також: на телефоні, де власник ніколи не входив в акаунт, перегляди рахуються — досить
   один раз увійти там (або відкрити `/admin`)
0a1. Перевірити, що посилання на Twitch правильне: **twitch.tv/bethakzs** (на `/about`, у `About.tsx` → `TWITCH_URL` і в
   `scripts/prerender.ts`)
0a2. Попросити Deadlock API зробити іконку Deadbuff на їхній головній **посиланням** на deadbuff.net (зараз це лише
   картинка — для Google не рахується). Посилання з тематичного сайту — найцінніше для SEO нового домену
0a3. **Вікі (`/wiki`)**: перечитати як гравець тексти механік — мідбос і Rejuvenator, урна, розлом, бафи на мостах,
   Вартовий штабу, таймінги (особливо «хвилі вояк кожні 30 / 25 / 20 с» і «постійні бафи сильнішають о 10:00 і 30:00»).
   Їх нема в API, вони взяті з deadlock.wiki, а та сторінка позначена як застаріла. Здоров'я Святилища
   в API немає — не показуємо (мідбоса — з 27.12 з патчноутів). Також: чи лишати вікі в меню «три риски», чи винести в головні таби
0a4. Статті вікі (душі, магазин, бій, ранги, словник) теж варто перечитати. Сумнівні місця: душі за Пожертву грішника — API
   каже 155, а deadlock.wiki 310 (у таблиці кемпів показуємо 155 з API); таблиця бонусу за вкладення в магазині без цифр,
   бо точних даних нема; список контролю спрощений
0a5. Що ще можна додати у вікі: сторінки героїв уже є, тож далі — гайди від BethakZS на героїв, постійні бафи зі статуй
   (рівні 1–3), детальніше про об'єкти
0a6. **Патчі 27.12:** перевірити в грі дві речі, які Valve описала неоднозначно: бонус 175 душ — за перше вбивство матчу чи
   за перше вбивство кожного гравця (у вікі нейтрально: «бонус за перше вбивство»), і чи досі довший респавн — до 22 с.
   Також чи змінити позиції Apollo, Baba, Kelvin, Warden, Wraith після патчів 26–30.11
0b. Переклади нових текстів DE / ES / RU — підібрані вручну, варто глянути носіям (16.11 додано ~60 рядків драфту
   й контрпіків: DE «Wer kontert …», ES «Counters contra …», RU «Контрпики: …»): DE «Draft-Helfer», «Jäger»;
   ES «Asistente de draft», «Panel»; RU «Драфт-помощник»
1. ✅ Запушено. **Що зробити власнику в Search Console:** «Перевірка URL» → `https://deadbuff.net/` → «Запит на
   індексування» (щоб швидше підхопилась іконка сайту й нові сторінки). Іконка в Google зʼявляється за кілька днів.
   Bing — додати sitemap вручну
1a. **Переклади DE / ES / RU** — терміни, яких нема в API, підібрані вручну; варто показати носіям мови:
   ES «Definitiva» (ульта), «{n} PH» (очки здібностей), «hace 3 mes»; DE «Ultimative Fähigkeit», «{n} FP»,
   «Schütze» (Marksman), «Jäger» (pick); RU «Живучесть» (vitality), «Спиритизм» (spirit), «Матчапы», «{n} ОУ»
2. **«плеймейкер 6» без імені героя** у списку правок: зараз playmaker 6 стоїть і в Warden, і у Viscous —
   підтвердити, до кого стосувався другий «плеймейкер 6»
3. **Класи для 6 героїв без `hero_type` в API** (Dynamo, Kelvin, Ivy, Paige, Rem, Nurse Harrow) — зараз показані
   як «Універсал». Власник може дати їм справжні класи (Стрілець, Містик…)
4. З чого починати розробку далі (розділ 11): рекомендація — сторінки предметів, потім матчів, потім Steam-логін
5. **Ліміт функцій (23.11, розділ 6, п. 32).** Після деплою знімків API: Cloudflare → Workers & Pages → deadbuff →
   Metrics — виклики функцій за добу мають упасти в рази. Якщо ні — дивитись Analytics & Logs → HTTP Traffic з фільтром
   шляху `/api/`: хто саме смикає (user-agent, IP / ASN). Якщо це сторонній клієнт або SEO-/AI-боти — правило WAF
   (Security → WAF → Custom rules, безкоштовно, спрацьовує ДО функції і не рахується), Googlebot / Bingbot не чіпати.
   Якщо і це не допоможе — Workers Paid $5/міс (10 млн викликів) + `PBKDF2_ITERATIONS=100000`
6. **Ліміт функцій вдруге (20.12, розділ 6, п. 41) — ШІ-краулери.** ✅ Коміти 20.12 запушено (на живому сайті з 11:52 UTC). ✅ Правило WAF (21.12 активне, 0 спрацювань)
   (безкоштовне; відсічені ним запити до функції не доходять і в ліміт не рахуються): Security → WAF → Custom rules →
   Create rule → назва `AI crawlers`, «Edit expression», дія **Block**:
   `(http.user_agent contains "GPTBot" or ip.src in {198.105.176.0/24 16.216.94.0/23 74.7.227.0/24}) and (http.request.uri.path contains "/api/" or http.request.uri.path contains "/players/" or http.request.uri.path contains "/matches/")`
   — Exa, ReflectionAI і GPTBot не можуть запускати функції й відкривати сторінки гравців і матчів; решта сайту для них
   відкрита. Через день-два глянути Security → Analytics: якщо з'явились нові мережі з «Unknown/Others» і тисячами
   запитів — дописати їх у фігурні дужки. Якщо редактор не прийме вираз — надіслати скрін помилки в сесію.
   ~~Відкрите питання: чи закрити сторінки гравців і матчів у `robots.txt`~~ — 21.12 закрито в коді (розділ 6, п. 42),
   разом із «боти отримують лише знімки»; ⏳ чекає пушу.
   **21.12 ліміт вичерпано втретє за 2 год 43 хв**, а правило WAF при цьому — 0 спрацювань. **Власнику:** надіслати
   скрін Security → Analytics за 21.12 (IP / ASN / user-agent / шляхи) — щоб дописати в правило нові мережі

---

## 10. Етап 2: вхід через Steam — план реалізації

✅ **Реалізовано в третій сесії** (Частина I, §3 «Backend»). Відмінності від плану нижче: є ще вхід за логіном і
паролем (власник попросив), база прив'язана до користувача (`users.id`), а не до Steam-акаунта, тож Steam можна
підключити пізніше; D1-схема створюється автоматично; додано кешувальний проксі `/api/dl`. План лишається для історії.

### Де
**Cloudflare Pages Functions** — папка `functions/` у цьому ж репо, деплоїться разом із сайтом на той самий
домен → cookie first-party, без CORS. Окремого сервера не треба. Спільний серверний код — у `server/`
(поза `functions/`, щоб файли не ставали маршрутами). Статичні сторінки функції не чіпають.

### Протокол
Steam не має OAuth — лише **OpenID 2.0**. Пароль через наш сайт не проходить, ключі не потрібні.

1. Кнопка «Увійти через Steam» → `GET /api/auth/steam/login` → 302 на `https://steamcommunity.com/openid/login` з:
   `openid.ns=http://specs.openid.net/auth/2.0`, `openid.mode=checkid_setup`,
   `openid.return_to=https://deadbuff.net/api/auth/steam/callback`, `openid.realm=https://deadbuff.net`,
   `openid.identity` = `openid.claimed_id` = `http://specs.openid.net/auth/2.0/identifier_select`
   (куди повернути користувача після входу — у короткоживучому cookie або параметрі `return_to`)
2. Користувач логіниться на сторінці Steam
3. Steam повертає на `/api/auth/steam/callback?openid.*=…`
4. **Обовʼязкова перевірка:** відправити всі `openid.*` назад POST-ом на той самий endpoint Steam з
   `openid.mode=check_authentication` → у відповіді має бути `is_valid:true`. Додатково: `openid.return_to`
   починається з нашого callback, `openid.op_endpoint` — Steam, `claimed_id` відповідає
   `^https://steamcommunity\.com/openid/id/(\d{17})$`. Без цього кроку можна підробити вхід під чужим акаунтом
5. SteamID64 → `account_id = steam64 − 76561197960265728` (`lib/steam.ts`)
6. Сесія: cookie `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=30 днів`, значення =
   `accountId.expires` + HMAC-SHA256 (Web Crypto) з секретом `SESSION_SECRET` у Cloudflare env (encrypted)
7. `GET /api/me` → `{ accountId, name, avatar }` або 401. Нік і аватар — з Deadlock API `/players/steam?account_ids=`
   (як зараз; Steam Web API key не потрібен). `POST /api/auth/logout` — стерти cookie

### Файли
```
functions/api/auth/steam/login.ts
functions/api/auth/steam/callback.ts
functions/api/auth/logout.ts
functions/api/me.ts
server/session.ts          sign / verify cookie (HMAC)
server/steam-openid.ts     build redirect URL, verify callback
```

### Фронтенд
- `lib/api.ts`: `fetchMe()` → відносний `/api/me`
- `lib/me.ts`: `useMe()` бере дані з `/api/me` (react-query `['me']`); гості й далі можуть користуватись «Це я»
- `Layout.tsx`: кнопка «Увійти через Steam» / аватар з меню «Мій профіль · Вийти»
- `/me` → профіль залогіненого. Нові ключі в `i18n/en.ts` + `uk.ts`
- SEO не змінюється: статичні сторінки лишаються статичними, стан входу підвантажується в браузері

### База (коли знадобиться зберігати дані) — Cloudflare D1 (SQLite)
```sql
users     (account_id INTEGER PRIMARY KEY, created_at INTEGER, last_login_at INTEGER, settings TEXT)
favorites (account_id INTEGER, kind TEXT /* 'hero' | 'build' */, ref_id INTEGER, created_at INTEGER,
           PRIMARY KEY (account_id, kind, ref_id))
```
Таблиця `sessions` — тільки якщо знадобиться відкликати сесії (вихід на всіх пристроях).

### Безпека
- `account_id` береться тільки із сесії, ніколи з тіла запиту / URL
- Усі зміни даних — лише `POST` / `DELETE` + перевірка заголовка `Origin`
- Секрети тільки в Cloudflare env; ключ Deadlock API (`X-API-KEY`, якщо впремось у ліміти) — теж тільки там

### Локальна розробка
`wrangler pages dev dist` (функції на :8788) + проксі `/api` у `vite.config.ts` → `http://localhost:8788`.
Steam приймає `realm`/`return_to` з `http://localhost:8788` для тестів.

### Що дасть вхід
- Свій профіль на будь-якому пристрої, аватар у шапці
- **Особистий дашборд:** WR на кожному герої проти середнього на твоєму ранзі (`/players/hero-stats` +
  `/analytics/hero-stats?min_average_badge=…`), сильні / слабкі герої
- Улюблені герої та білди, порівняння з другом
- Розбір матчу: твої таймінги предметів проти топ-гравців на цьому герої

Оцінка: сам вхід — ~6 файлів і вечір роботи; дашборд — окремий етап.

---

## 11. Ідеї і план розвитку

Рекомендований порядок: **P1 → P2 → P3**. Нові сторінки варто додавати раніше — Google індексує їх тижнями.

### P1 — швидко і дає трафік
- **Запушити фікс профілів гравців** і правки другої сесії
- ~~Сторінки предметів `/items/:slug`~~ — зроблено (локально)
- **Стиснути фони героїв** (~2 МБ webp) — швидкість сторінки впливає на позиції в Google
- Налаштування Cloudflare з розділу 3 (Crawler Hints, Web Analytics, DNSSEC, Email Routing)

### P2 — ядро Dotabuff
- ~~Сторінки матчів `/matches/:id`~~ — зроблено (локально). Далі можна: таймлайн об'єктів, карта смертей
- ~~Патчі: хто виріс / впав~~ — зроблено (локально)
- **Графік вінрейту героя** по днях / патчах (`hero-stats?bucket=start_time_day`)

### P3 — для утримання
- ~~Вхід через Steam + особистий дашборд~~ — зроблено (третя сесія)
- ~~Улюблені герої / білди~~ — зроблено
- ~~Порівняння двох гравців~~ — зроблено
- Далі: відновлення пароля, «вийти на всіх пристроях», сповіщення про нові матчі

### Далі
- ~~Лідерборд по регіонах~~ — зроблено (локально)
- ~~Драфт-помічник~~ — перероблено 16.11 (одна дошка + сторінки `/counters`). Далі можна: бани, лайни в драфті,
  «чий пік наступний», OG-картинка драфту для Discord
- ~~Сторінка `/about`~~ — зроблено 16.11. Далі можна: статус «зараз у ефірі» (потрібен ключ Twitch API, лише на бекенді)
- Щотижневий мета-звіт з постійною адресою (`/meta/2026-w47`): хто виріс / впав, нові контрпіки — готовий пост для Reddit
- Discord-бот (`/deadbuff haze` → білд і контрпіки) на Cloudflare Worker — безкоштовно, той самий проксі
- Рефакторинг: `Draft.tsx` (~800 рядків) розбити на `pages/draft/*`; словники (~650 ключів) — по файлах на розділ;
  `@types/node` у devDependencies, щоб `scripts/` теж проходили typecheck
- Сторінки «Haze vs Infernus» — тільки популярні пари (щоб не плодити порожніх сторінок)
- Win rate предметів за часом покупки (прибирає перекіс на користь пізніх предметів)
- Ще мови інтерфейсу (французька, польська, португальська…) — API віддає ігрову локалізацію, додати = словник +
  запис у `LANGS` (див. Частину I, §8)
- OG-картинки під кожен білд для гарних превʼю в Discord / Reddit

---

## 12. Відомі нюанси

- Повнота даних гравця залежить від Deadlock API: повна історія — лише для акаунтів, що додали їхнього бота в Steam
- Профіль гравця рахує тільки звичайний режим (`game_mode = 1`); перемога = `match_result === player_team`
- `/analytics/lane-matchup-stats` позначений в API як «subject to change» — якщо впаде, чіп лайну просто зникне
- Старий хост `assets.deadlock-api.com` більше не резолвиться — ассети тільки з `/v1/assets/*`
- Матч з'являється в API (і на всіх трекерах), лише коли хтось його надіслав. Гравцям радимо ingest tool від Deadlock API
  (deadlock-api.com/ingest-cache) — посилання в примітці на профілі гравця
- «Найкращий контрпік» може мати вінрейт < 50% проти героя: контрпік = ефект понад власну силу обох героїв. Тому в рядку
  є «очікувано» (вінрейт героя з поправкою на силу ворога) — різниця між ним і фактичним і є ефектом
- Пререндерні цифри і знімки API в `/data/` — стан на момент білду (кожні 6 годин); зі стандартними фільтрами (усі ранги,
  7 днів) сайт показує саме їх, з іншими фільтрами — живі дані через проксі. Якщо ребілди зупинились більш ніж на 2 дні,
  сайт сам перестає брати знімки й повертається до проксі
- Новий герой / предмет після патча з'явиться на сайті з наступним ребілдом (≤ 6 год). Пришвидшити: GitHub → Actions →
  «Daily rebuild» → Run workflow
- Google індексує **відрендерену** сторінку (після JS), а не статичний текст. Якщо дані не вантажаться (robots.txt,
  ліміт функцій) — Google бачить скелетон. Перевірка: Search Console → Перевірка URL → «Перевірити URL у реальному часі»
  → «Переглянути перевірену сторінку» → знімок екрана і «Ресурси сторінки» (нічого не має бути «Заблоковано robots.txt»
  з `/api/dl/`)
- Google знімає сторінку, не чекаючи кінця анімацій: число, що «набігає» з нуля, він бачить як 0 або проміжне.
  Для ботів лічильники вже без анімації (розділ 6, п. 30) — нові анімовані цифри робити так само
- Якщо в когось сайт «не відкривається» (`NXDOMAIN`), а 1.1.1.1 / 8.8.8.8 домен бачать — це кеш DNS роутера
  або провайдера: перезапуск роутера або «Безпечний DNS» у Chrome

---

## 13. Журнал оновлень цього файлу

- **13.11.2026** — створено після запуску сайту: стан, інфраструктура, історія, правила, план етапу 2
- **13.11.2026 (друга сесія)** — 5 мов + глобус, вирівнювання шрифтів, `/builds` без «All», портрет і лор героя
  (розділ 6, п. 13); оновлено розділи 1, 2, 7, 9, 11
- **13.11.2026 (друга сесія, продовження)** — сторінки предметів, матчів, патчів, лідерборду; фікс світіння імені героя;
  меню на 7 пунктів (розділ 6, п. 14); оновлено розділи 1, 2, 9, 11
- **13.11.2026 (друга сесія, ще правки)** — меню «4 таби + три риски», сторінка `/matches`, клікабельні матчі в профілі,
  пошук героїв / предметів / матчів, магазин без предметів без даних (розділ 6, п. 15)
- **13.11.2026 (друга сесія, фінал)** — прибрано tier 5, вкладки на сторінці матчу (статистика, лінії, хронологія),
  згортання здібностей, стрілка «назад» (розділ 6, п. 16); далі — рівні картки здібностей, вибір акаунта за рангом
  у лідерборді, таблиця матчу без горизонтального скролу, матриця вбивств (п. 17); підсвітка себе в матчі,
  нові картки ліній, опис ульти Ґрейвз з API (п. 18); фавікон для Google, групування по лініях у таблиці матчу,
  пошук по розділах (пп. 19–20)
- **13.11.2026 (третя сесія)** — бекенд (Pages Functions + D1), кешувальний проксі, акаунти (Steam + логін), обране,
  дашборд, порівняння, розбір матчу, драфт-помічник, рівні душі в лініях (розділ 6, п. 21); оновлено розділи 1–4, 7, 9–11
  і Частину I (§1–11)
- **16.11.2026** — розбір звіту Search Console про неіндексовані сторінки, фікс robots.txt для `/api/dl/` (розділ 6, п. 22);
  оновлено розділи 2, 5, 12 і Частину I (SEO prerender)
- **16.11.2026 (друга частина)** — партнерство з Deadlock API, новий драфт-помічник, сторінки контрпіків, блок драфту на
  головній, свайпи на мобілці, ingest tool (розділ 6, п. 23); оновлено розділи 1, 2, 5, 9, 12 і Частину I (§1, §4, §6–8, §10)
- **16.11.2026 (третя частина)** — сторінка `/about` зі стрімером BethakZS (розділ 6, п. 24); оновлено розділи 1, 2, 9, 11 і
  Частину I (§3, §4, §8)
- **18.11.2026** — `/admin`: власник не рахується, блок «Візити детально» (розділ 6, п. 29); оновлено розділи 1, 2, 9 і
  Частину I (§3 бекенд, §4)
- **17.11.2026 (друга частина)** — статистика сайту `/admin` для власника (розділ 6, п. 26); оновлено розділи 1–3, 9 і
  Частину I (§3 бекенд, §4, маршрути)
- **17.11.2026** — розбір Web Analytics і GSC, швидкість головної на телефонах (розділ 6, п. 25); оновлено розділ 2 і
  Частину I (§4, §8, §10)
- **17.11.2026 (шоста частина)** — SEO вікі: h1 з «Deadlock», якорі розділів, JSON-LD, колонка «Вікі» у футері, посилання
  з предметів і лідерборду; оновлено розділи 2, 5 і Частину I (§4, §8)
- **17.11.2026 (п'ята частина)** — повна вікі: закріплена смуга розділів, статті душі / магазин / бій / ранги / словник
  (розділ 6, п. 28); оновлено розділи 1, 2, 6, 9 і Частину I (§4, §6, §8, §10)
- **17.11.2026 (четверта частина)** — вікі `/wiki`: карта (розділ 6, п. 27); оновлено розділи 1, 2, 6, 9 і Частину I
  (§4 файли й маршрути, §6 `/assets/map` і `/assets/npc-units`, §8 дизайн вікі)
- **17.11.2026 (третя частина)** — Twitch-набір для каналу BethakZS у `twitch-kit/` (панелі, банери, плашка OBS,
  поради щодо Social Links і біо); оновлено розділ 2
- **19.11.2026** — розбір звіту GSC (192 / 957), лічильники без анімації для ботів, час без «:60», sitemap-індекс із
  5 файлів (розділ 6, п. 30); оновлено розділи 2, 4, 5, 12 і Частину I (§4 файли й SEO prerender, §8 числа)
- **21.11.2026** — індексація: окремі description вкладок героїв, повна статика вкладок, футер і посилання між
  предметами, переклад категорій білдів (розділ 6, п. 31); оновлено розділи 2, 5 і Частину I (§4 builds.ts, SEO
  prerender, мова для ботів)
- **23.11.2026** — 90% ліміту функцій Cloudflare → знімки API в `dist/data/`, ребілд кожні 6 годин (розділ 6, п. 32);
  оновлено розділи 2, 3, 9, 12 і Частину I (§1, §3 бекенд і деплой, §4 файли й SEO prerender, §5)
- **23.11.2026 (друга частина)** — перевірка ліміту функцій після знімків: функції живі, 1 виклик на сторінку;
  знайдено, що ребілд кожні 6 годин фактично запускається раз на добу; оновлено розділ 2 (два рядки стану)
- **24.11.2026** — розбір запиту «deadbuff» (Google ще не знає бренд) і як передавати звіти GSC (папка `gsc/`); бренд
  у h1 і JSON-LD головної (розділ 6, п. 33); оновлено розділи 5, 6 і Частину I (SEO prerender), `.gitignore`
- **24.11.2026 (друга частина)** — ніки Steam в адмінці, «Драфт» у шапці, драфт-помічник «спершу предмети» з режимом
  «Лінія» і тімейтами (розділ 6, п. 34); оновлено розділи 1, 2, 6 і Частину I (§1, §3, §4 файли, маршрути, правила драфту, шапка)
- **24.11.2026 (третя частина)** — перемикач «Своя команда» в драфті замість кнопки «+ Тімейти» (розділ 6, п. 35);
  оновлено розділи 1, 2, 6 і Частину I (§4 файли, маршрути)
- **24.11.2026 (четверта частина)** — джерела візитів в адмінці: групи, сторінки входу, мітки `?ref=…`, сторінка-джерело,
  пошукові слова; міграція колонок D1 (розділ 6, п. 36); оновлено розділи 1, 2, 6 і Частину I (§3 бекенд, §4 файли, маршрути)
- **25.11.2026** — місто, область і провайдер у візитах з геолокації Cloudflare, підпис «мова сайту» (розділ 6, п. 37);
  оновлено розділи 1, 2, 6 і Частину I (§3 бекенд, §4 файли, маршрути)
- **25.11.2026 (друга частина)** — про-гравці: вкладка й сторінка `/pros`, блок про на сторінках героїв, поріг
  меню-бургера 1080 px (розділ 6, п. 38); оновлено розділи 1, 2, 6 і Частину I (§1, §3 проксі й знімки, §4 файли,
  маршрути, API, шапка, брейкпоінти)
- **02.12.2026** — денний ліміт функцій Cloudflare вичерпано: маячок статистики одним запитом на візит замість
  запиту на кожен перехід, проксі `/api/dl` лише для своїх сторінок (розділ 6, п. 40); оновлено розділи 2
  (рядок «Ліміт функцій Cloudflare»), 3 («Вартість») і Частину I (§3 проксі й статистика власника, §4 файли)
- **20.12.2026** — ліміт функцій вичерпано вдруге: фікс 02.12 лежав незакомічений і на живий сайт не потрапив
  (розділ 6, п. 41); оновлено розділи 2 (рядок «Ліміт функцій Cloudflare»), 6, 9 (п. 6: правило WAF, питання про robots).
  Того ж дня — розбір статистики Cloudflare: ліміт з'їдають ШІ-краулери (Exa, GPTBot, ReflectionAI), маячок більше
  не надсилається для ботів (`src/lib/bots.ts`), правило WAF під їхні мережі; оновлено Частину I (§3 статистика, §4 файли).
  Потім — сторінка «Вхід тимчасово недоступний» замість 404, коли функції лежать (розділ 6, п. 41); оновлено Частину I
  (§4 файли й маршрути)
- **21.12.2026** — ліміт функцій вичерпано втретє, за 2 год 43 хв після скидання: боти рендерять сторінки гравців і
  матчів (2–6 викликів проксі кожна). Боти, крім пошуковиків, тепер отримують лише знімки, `robots.txt` закриває
  `/players/` і `/matches/` (розділ 6, п. 42); оновлено розділи 2, 6, 9 (п. 6) і Частину I (§3 статистика, §4 файли
  і robots)
- **26.12.2026** — розбір черги GSC (692 «Виявлено») і посилання на вкладки «Білди» й «Предмети» героїв з `/builds`,
  предметів і контрпіків (розділ 6, п. 43); оновлено розділи 5, 6 і Частину I (§4 файли, SEO prerender)
- **26.12.2026 (друга частина)** — статистику відвідувань у D1 обнулено, акаунти лишились (розділ 6, п. 44); оновлено
  розділи 6, 9 (п. 0a0a)
- **27.12.2026** — патчі жовтня – грудня: патчноути зі Steam, патч із хотфіксами одним записом, предмети Брокера прибрано
  з магазину, цифри вікі за патчами 26–30.11 (розділ 6, п. 45); оновлено розділи 2, 6, 9 (п. 0a3, 0a6) і Частину I (§4
  файли, §6 API, §8 правила магазину)
- **27.12.2026 (друга частина)** — новорічний декор: гірлянда, сніг у банері, привітання (розділ 6, п. 46); оновлено розділи 2, 6
  і Частину I (§4 файли, §8 правило 6)
