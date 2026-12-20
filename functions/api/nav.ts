/*
 * POST /api/nav {"v":[{"p":"/uk/heroes/haze","r":"https://www.twitch.tv/…","q":"?ref=twitch","a":42}, …]} —
 * the page views of one visit, sent by the SPA with navigator.sendBeacon when the tab is hidden or closed
 * (production builds only; `r` = document.referrer and `q` = the landing page's query string ride with the
 * first view of a page load, `a` = how many seconds before the beacon the view happened). One request per
 * visit instead of one per page: every call is a Pages Function invocation and a few D1 rows, both capped
 * at 100k a day on the Free plan (see src/lib/admin.ts). A single `{"p":…}` is still accepted — browsers
 * keep the previous script in cache for a while. Always answers 204: the page never waits for it or sees errors.
 * Bots, other origins, odd paths, /admin and the owner's accounts (ADMIN_USERS) are dropped. No cookie is set:
 * unique visitors and visits are a salted daily hash (server/stats.ts); the session cookie, when there is one,
 * only tells whose visit it is. robots.txt disallows /api/ except /api/dl/, so Googlebot's renders don't count.
 */
import { isAdmin } from '../../server/auth';
import { userById } from '../../server/db';
import { accountEnv, type Fn } from '../../server/env';
import { nowSec, sameOrigin } from '../../server/http';
import { readSession } from '../../server/session';
import { isBot, normalizePath, recordViews, visitGeo, visitSource, visitorId } from '../../server/stats';

const done = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

/** Views per request, and how far back one may be dated (the SPA flushes after at most a few minutes). */
const MAX_VIEWS = 20;
const MAX_AGE = 6 * 3600;

interface Item {
  p?: unknown;
  r?: unknown;
  q?: unknown;
  a?: unknown;
}

export const onRequestPost: Fn = async ({ request, env, waitUntil }) => {
  const ctx = accountEnv(env);
  if (!ctx || !sameOrigin(request) || isBot(request)) return done();
  const text = await request.text().catch(() => '');
  if (!text || text.length > 4000) return done();
  let body: Item & { v?: unknown };
  try {
    body = JSON.parse(text) as Item & { v?: unknown };
  } catch {
    return done();
  }
  const items = (Array.isArray(body?.v) ? (body.v as Item[]) : [body]).slice(0, MAX_VIEWS);
  const now = nowSec();
  const views: { path: string; at: number }[] = [];
  for (const it of items) {
    const path = normalizePath(it?.p);
    if (!path) continue;
    const ago = typeof it?.a === 'number' && it.a > 0 && it.a <= MAX_AGE ? Math.round(it.a) : 0;
    views.push({ path, at: now - ago });
  }
  if (!views.length) return done();
  views.sort((a, b) => a.at - b.at);
  // the referrer and the landing query come with the first view of a page load; the rest carry none
  const from = items.find((it) => typeof it?.r === 'string' || typeof it?.q === 'string');
  const source = visitSource(from?.r, from?.q, request);
  const geo = visitGeo(request);
  const ua = request.headers.get('user-agent') ?? '';
  waitUntil(
    (async () => {
      const uid = await readSession(ctx.secret, request);
      const user = uid ? await userById(ctx.db, uid) : null;
      if (isAdmin(env, user)) return; // the owner's own views are not counted
      const vid = await visitorId(ctx.secret, request);
      await recordViews(ctx.db, { views, vid, userId: user?.id ?? null, geo, ua, source });
    })().catch(() => undefined),
  );
  return done();
};
