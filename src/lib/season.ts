/**
 * New Year decor (owner's request, 27.12.2026): a garland under the header on every page, light snow and
 * a greeting in the home banner — see components/NewYear.tsx. It turns itself on and off by the visitor's
 * date, every year: 20 December – 10 January.
 */
const FROM_DAY = 20; // December
const TO_DAY = 10; // January

/** The year being greeted (2027 from 20.12.2026 to 10.01.2027), or null outside the season. */
export function newYear(now = new Date()): number | null {
  const month = now.getMonth();
  const day = now.getDate();
  if (month === 11 && day >= FROM_DAY) return now.getFullYear() + 1;
  if (month === 0 && day <= TO_DAY) return now.getFullYear();
  return null;
}
