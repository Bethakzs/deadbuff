/* ------------------------------------------------------------------ *
 * Patch list, timeline + before/after windows for the patch impact page.
 * Pure functions — also used by scripts/prerender.ts.
 *
 * The Deadlock API's /patches is the forum changelog, and Valve stopped posting there after 09-29-2026:
 * patch notes now appear only on Steam. Steam's news API has no CORS, so the prerender reads it at build
 * time and saves the merged list (mergeSteamNews) as the /patches snapshot the SPA loads.
 * ------------------------------------------------------------------ */
import { buildHeroRows } from './heroes';
import type { Hero, HeroStat, Patch, SteamNewsItem } from './types';

const DAY = 86400;

const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000;

/** "09-29-2026 Update" → "2026-09-29" (the forum post date can be weeks later than the patch). */
function dayFromTitle(title: string): string | undefined {
  const m = title.match(/(\d{2})-(\d{2})-(\d{4})/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : undefined;
}

/** The day a patch went live, "YYYY-MM-DD". */
export const patchDay = (p: Patch) => p.day ?? dayFromTitle(p.title) ?? p.pub_date.slice(0, 10);

/* ----------------------------- patch list --------------------------- */

/** Patch notes this long (BBCode characters) are a big gameplay update: 20k+ for those, under 14k for the rest. */
const BIG_NOTES = 15_000;

/** "Minor Update - 11-26-2026" → "11-26-2026 Update" (as on the forum), "Street Brawl Hotfix - 12-19-2026" → "Street Brawl Hotfix". */
function patchTitle(raw: string): string {
  const title = raw.trim();
  const plain = title.match(/^(?:Minor|Gameplay) Update - (\d{2}-\d{2}-\d{4})$/);
  if (plain) return `${plain[1]} Update`;
  return title.replace(/\s+-\s+\d{2}-\d{2}-\d{4}$/, '').replace(/[.…]+$/, '');
}

/** Only names worth showing instead of a date: "Halloween 2026 + Gameplay Update", not "11-26-2026 Update". */
export const isNamedPatch = (title: string) => !/^\d{2}-\d{2}-\d{4}/.test(title);

/**
 * The API's changelog + Steam's announcements → one list, newest first, one entry per day. Steam wins when both have
 * the day (its post holds the notes, the forum thread only links to it). Announcements that aren't patches (a new
 * hero, a ranked season, an event) are left out: Valve tags notes "patchnotes", older ones say "Gameplay Update"
 * or fall on a day the API knows as a patch.
 */
export function mergeSteamNews(patches: Patch[], bigDays: string[], news: SteamNewsItem[]): Patch[] {
  const big = new Set(bigDays.map((iso) => iso.slice(0, 10)));
  const known = new Set(patches.map((p) => dayFromTitle(p.title)));
  const byDay = new Map<string, Patch>();
  for (const n of news) {
    const pub_date = new Date(n.date * 1000).toISOString();
    const day = dayFromTitle(n.title) ?? pub_date.slice(0, 10);
    if (!n.tags?.includes('patchnotes') && !/gameplay update/i.test(n.title) && !known.has(day) && !big.has(day)) continue;
    byDay.set(day, { title: patchTitle(n.title), pub_date, link: n.url, day, big: big.has(day) || n.contents.length >= BIG_NOTES });
  }
  for (const p of patches) {
    const day = patchDay(p);
    if (!byDay.has(day)) byDay.set(day, { title: p.title, pub_date: p.pub_date, link: p.link, day, big: big.has(day) });
  }
  return [...byDay.values()].sort((a, b) => (a.day! < b.day! ? 1 : -1));
}

/* ------------------------------ timeline ---------------------------- */

export interface PatchPost {
  /** "YYYY-MM-DD" */
  day: string;
  title: string;
  link: string;
}

export interface PatchPoint {
  /** "YYYY-MM-DD" — the day the patch went live (the first one of a series); also the ?patch= URL value */
  day: string;
  /** unix seconds, 00:00 UTC of that day */
  start: number;
  /** unix seconds, 00:00 UTC after the day the patch (the last one of a series) went live */
  end: number;
  /** official notes, oldest first — several when hotfixes followed within SERIES_GAP days; empty = no post for that day */
  posts: PatchPost[];
  /** a big gameplay update */
  big: boolean;
}

/** Updates at most this many days apart are judged as one: a patch and its hotfixes leave no clean days in between. */
const SERIES_GAP = 2;

/** Street Brawl has its own balance — its hotfixes don't touch the normal matches these stats are made of. */
const otherMode = (title: string) => /^street brawl/i.test(title);

/** Patch notes + big patch days merged into one list, newest first. */
export function patchTimeline(patches: Patch[] = [], bigDays: string[] = [], limit = 16): PatchPoint[] {
  const map = new Map<string, PatchPoint>();
  for (const iso of bigDays) {
    const day = iso.slice(0, 10);
    map.set(day, { day, start: dayStart(day), end: dayStart(day) + DAY, posts: [], big: true });
  }
  for (const p of patches) {
    if (otherMode(p.title)) continue;
    const posted = p.pub_date.slice(0, 10);
    const day = patchDay(p);
    const start = dayStart(day);
    // titles carry the US date: an evening patch there is already the next day in UTC
    const live = dayStart(posted) - start === DAY ? start + DAY : start;
    map.set(day, { day, start, end: live + DAY, posts: [{ day, title: p.title, link: p.link }], big: p.big || (map.get(day)?.big ?? false) });
  }
  const out: PatchPoint[] = [];
  for (const p of [...map.values()].filter((x) => Number.isFinite(x.start)).sort((a, b) => a.start - b.start)) {
    const prev = out[out.length - 1];
    const lastStart = prev && dayStart(prev.posts[prev.posts.length - 1]?.day ?? prev.day);
    if (prev && p.start - lastStart <= SERIES_GAP * DAY) {
      prev.end = Math.max(prev.end, p.end);
      prev.posts.push(...p.posts);
      prev.big ||= p.big;
    } else out.push(p);
  }
  return out.reverse().slice(0, limit);
}

/** Position of ?patch=YYYY-MM-DD in the timeline (any day of a series works), -1 = not there. */
export const findPatch = (timeline: PatchPoint[], day: string | null) =>
  timeline.findIndex((p) => p.day === day || p.posts.some((x) => x.day === day));

export interface PatchWindows {
  before: { min: number; max: number };
  after: { min: number; max: number };
  /** length of the "after" window in days (0 = the patch is too fresh to judge) */
  afterDays: number;
}

/**
 * Up to `span` days before the patch day vs up to `span` days from the day after it.
 * The patch day itself is skipped (mixed versions; for a series — everything up to its last hotfix), and each window
 * stops at the neighbouring patch so another update doesn't leak into the comparison. Rounded to the hour (stable
 * cache keys).
 */
export function patchWindows(timeline: PatchPoint[], index: number, nowS = Date.now() / 1000, span = 7): PatchWindows {
  const p = timeline[index];
  const newer = timeline[index - 1];
  const older = timeline[index + 1];
  const hour = (t: number) => Math.floor(t / 3600) * 3600;
  const before = {
    min: Math.max(p.start - span * DAY, older ? older.end : -Infinity),
    max: p.start,
  };
  const afterMin = p.end;
  const afterMax = hour(Math.min(afterMin + span * DAY, newer ? newer.start : Infinity, nowS));
  return {
    before,
    after: { min: afterMin, max: Math.max(afterMin, afterMax) },
    afterDays: Math.max(0, (afterMax - afterMin) / DAY),
  };
}

export interface PatchImpactRow {
  hero: Hero;
  wrBefore: number;
  wrAfter: number;
  prBefore: number;
  prAfter: number;
  matchesAfter: number;
  dWr: number;
  dPr: number;
}

/** Per-hero win rate / pick rate change; heroes with too few games on either side are left out. */
export function patchImpact(heroes: Hero[], before: HeroStat[], after: HeroStat[], minMatches = 200): PatchImpactRow[] {
  const a = new Map(buildHeroRows(heroes, before).map((r) => [r.hero.id, r]));
  const b = new Map(buildHeroRows(heroes, after).map((r) => [r.hero.id, r]));
  const out: PatchImpactRow[] = [];
  for (const [id, x] of a) {
    const y = b.get(id);
    if (!y || x.stat.matches < minMatches || y.stat.matches < minMatches) continue;
    out.push({
      hero: x.hero,
      wrBefore: x.winRate,
      wrAfter: y.winRate,
      prBefore: x.pickRate,
      prAfter: y.pickRate,
      matchesAfter: y.stat.matches,
      dWr: y.winRate - x.winRate,
      dPr: y.pickRate - x.pickRate,
    });
  }
  return out.sort((p, q) => q.dWr - p.dWr);
}
