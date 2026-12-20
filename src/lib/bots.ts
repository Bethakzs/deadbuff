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
