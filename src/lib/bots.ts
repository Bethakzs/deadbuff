/**
 * User agents of crawlers, link previewers and scripts — shared by the SPA (the page-view beacon is not sent
 * at all, so no Pages Function call is spent) and server/stats.ts (`/api/nav` drops what still arrives).
 * On 20.12 AI crawlers that render pages with JS (Exa, ReflectionAI) sent ~100k beacons a day — the whole
 * Free quota — and the server only threw them away after the call had been counted.
 */
export const BOT_UA =
  /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|discord|telegram|whatsapp|curl|wget|python|axios|node-fetch|go-http/i;

/** True for a crawler / previewer / script user agent, and for none at all. */
export const isBotUa = (ua: string | null | undefined) => !ua || BOT_UA.test(ua);

/**
 * Search engines that index what they render: their renders keep the live data (proxy, then the API), so a
 * page Google indexes is never an error state. Everything else automated gets the static snapshots only.
 */
export const SEARCH_UA = /googlebot|google-inspectiontool|bingbot|applebot|duckduckbot|yandex/i;

/**
 * This tab is a crawler / previewer, or a browser driven by automation (`navigator.webdriver`).
 * Browser-only; the cast keeps the file compiling for server/stats.ts (Workers types have no `webdriver`).
 */
export const isAutomatedBrowser = () =>
  typeof navigator !== 'undefined' && (isBotUa(navigator.userAgent) || (navigator as { webdriver?: boolean }).webdriver === true);

/**
 * An automated browser that is not a search engine — it gets no live data at all (lib/api.ts): every proxy
 * call is a Pages Function call, and on 21.12 crawlers rendering player and match pages (2–6 proxy calls
 * each) used up the day's 100k in under 3 hours after the beacon was already gone for them.
 */
export const isCrawlerWithoutLiveData = () => isAutomatedBrowser() && !SEARCH_UA.test(navigator.userAgent);
