/* ------------------------------------------------------------------ *
 * Owner-only site statistics (/admin ← GET /api/admin/stats) and the page-view beacon (POST /api/nav).
 * The shape mirrors server/stats.ts → AdminStats (the server file uses Workers types, so it is copied).
 * ------------------------------------------------------------------ */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { own } from './auth';
import { isBotUa } from './bots';

export type AuthEvent = 'register_password' | 'register_steam' | 'login_password' | 'login_steam' | 'link_steam';

export interface AdminStats {
  days: number;
  users: {
    total: number;
    steam: number;
    password: number;
    passwordLinked: number;
    newTotal: number;
    newSteam: number;
    newPassword: number;
    active: number;
    favorites: number;
    favoriteUsers: number;
  };
  signups: { day: string; steam: number; password: number }[];
  events: Record<AuthEvent, number>;
  eventsSince: number | null;
  recent: { username: string; accountId: number | null; viaSteam: boolean; steamLinked: boolean; createdAt: number; lastLoginAt: number }[];
  traffic: {
    since: string | null;
    views: number;
    visitors: number;
    byDay: { day: string; views: number; visitors: number }[];
    top: { path: string; views: number }[];
    langs: { lang: string; views: number }[];
  };
  visits: VisitStats;
}

export interface Count {
  key: string;
  n: number;
}

/** Visits (sessions): the same daily visitor hash with less than 30 minutes between pages. */
export interface VisitStats {
  since: string | null;
  sessions: number;
  visitors: number;
  views: number;
  bounces: number;
  /** total seconds of the visits with 2+ pages */
  seconds: number;
  signedIn: number;
  pages: { path: string; views: number; visitors: number; sessions: number; top: number }[];
  people: {
    id: string;
    day: string;
    username: string | null;
    accountId: number | null;
    views: number;
    sessions: number;
    pages: number;
    country: string | null;
    city: string | null;
    device: string;
    browser: string;
    os: string;
    lastAt: number;
  }[];
  /** key = referrer host, "#<tags>" = tagged link without a referrer, "" = direct — see lib/sources.ts */
  sources: Count[];
  /** first page of the visits per source key */
  landings: { key: string; path: string; n: number }[];
  tags: Count[];
  /** "reddit.com/r/…" */
  refPages: Count[];
  terms: Count[];
  countries: Count[];
  /** key = "UA|Kyiv" */
  cities: Count[];
  isps: Count[];
  devices: Count[];
  browsers: Count[];
  systems: Count[];
  recent: {
    id: number;
    visitor: string;
    username: string | null;
    accountId: number | null;
    startedAt: number;
    lastAt: number;
    views: number;
    lang: string;
    country: string | null;
    /** rough place from the IP (Cloudflare): city, region, network owner */
    city: string | null;
    region: string | null;
    isp: string | null;
    device: string;
    browser: string;
    os: string;
    ref: string | null;
    /** the referrer's page path, when that site sends it */
    refPath: string | null;
    /** search words, when passed (Google never does) */
    term: string | null;
    /** landing-link tags: "ref=twitch · utm_medium=panel" */
    tag: string | null;
    pages: { path: string; t: number }[];
  }[];
}

export const ADMIN_PERIODS = [7, 30, 90, 0] as const;
export type AdminPeriod = (typeof ADMIN_PERIODS)[number];

export function useAdminStats(days: AdminPeriod, enabled: boolean) {
  return useQuery({
    queryKey: ['admin-stats', days],
    queryFn: ({ signal }) => own<AdminStats>(`/api/admin/stats?days=${days}`, { signal }),
    enabled,
    retry: false,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** localStorage flag: this browser is the owner's — its views are not sent (set when /admin opens). */
const SKIP_KEY = 'deadbuff.nostats';

export function skipThisBrowser() {
  try {
    localStorage.setItem(SKIP_KEY, '1');
  } catch {
    /* private mode — the server still skips the owner's account */
  }
}

const skipped = () => {
  try {
    return localStorage.getItem(SKIP_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Crawlers that render the SPA (bot user agent, or a browser driven by automation: `navigator.webdriver`)
 * send no beacon at all. The server drops them too, but by then the Function call is already counted.
 */
const automated = () => isBotUa(navigator.userAgent) || navigator.webdriver === true;

/* ----------------------------- page views ----------------------------- */

/** The external referrer goes with the first view of a page load only (later views are clicks inside the site). */
let referrerSent = false;
/** The landing link's `?query` (`?ref=twitch`, `utm_source=…`), read before the router rewrites the address. */
const landingQuery = typeof location === 'undefined' ? '' : location.search.slice(0, 400);

/** A view waiting to be sent: the path, the page load's referrer / landing query and when it happened. */
interface QueuedView {
  p: string;
  r?: string;
  q?: string;
  /** Date.now() of the view */
  t: number;
}

/**
 * Views are collected and sent in ONE beacon, not one request per page: every `/api/nav` is a Pages
 * Function call and a few D1 rows (Free plan: 100k of each a day), and a visitor clicking through pages
 * and hero tabs used to cost one of each per click. The queue is sent when the tab goes away
 * (`visibilitychange` → hidden and `pagehide` — the standard pair; iOS fires only `pagehide`), when it
 * holds QUEUE_MAX views, and QUEUE_MS after the first view at the latest, so a tab left open all evening
 * still reports. Each view carries `a` = seconds ago, so the server stores the time it happened.
 */
const QUEUE_MAX = 10;
const QUEUE_MS = 4 * 60_000;
const queue: QueuedView[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

/** Sends what is queued (nothing when the queue is empty, so a second "hidden" costs no request). */
function flushViews() {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (!queue.length) return;
  const now = Date.now();
  const views = queue.splice(0, queue.length).map(({ p, r, q, t }) => ({ p, r, q, a: Math.max(0, Math.round((now - t) / 1000)) }));
  try {
    navigator.sendBeacon('/api/nav', new Blob([JSON.stringify({ v: views })], { type: 'text/plain' }));
  } catch {
    /* a refused beacon only loses statistics */
  }
}

/**
 * One page view for the owner's stats. Production builds only (dev has no Functions); a plain-text Blob
 * keeps it a simple request. Never throws — statistics must not break the page.
 */
export function sendPageView(path: string) {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function' || skipped() || automated()) return;
  try {
    queue.push({ p: path, r: referrerSent ? undefined : document.referrer || undefined, q: referrerSent ? undefined : landingQuery || undefined, t: Date.now() });
    referrerSent = true;
    if (!listening) {
      listening = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushViews();
      });
      window.addEventListener('pagehide', flushViews);
    }
    // a page opened in a background tab never goes "hidden" — send it right away
    if (queue.length >= QUEUE_MAX || document.visibilityState === 'hidden') flushViews();
    else timer ??= setTimeout(flushViews, QUEUE_MS);
  } catch {
    /* ignore */
  }
}

/** UTC days from `from` to today ("2026-11-13", …) — the charts show empty days too. */
export function dayRange(from: string): string[] {
  const out: string[] = [];
  const end = new Date().toISOString().slice(0, 10);
  for (let d = new Date(`${from}T00:00:00Z`); out.length < 400; d = new Date(d.getTime() + 86400_000)) {
    const iso = d.toISOString().slice(0, 10);
    out.push(iso);
    if (iso >= end) break;
  }
  return out;
}
