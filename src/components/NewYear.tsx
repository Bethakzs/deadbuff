import { useT } from '../i18n';
import { newYear } from '../lib/season';

/** String of diamond lights hanging under the header; it scrolls away with the page. */
export function Garland() {
  if (!newYear()) return null;
  return (
    <div className="garland" aria-hidden>
      <i />
      <i />
      <i />
    </div>
  );
}

/** Light snow behind the text of the home banner (its parent clips it). */
export function Snow() {
  if (!newYear()) return null;
  return (
    <div className="snow" aria-hidden>
      <i />
      <i />
    </div>
  );
}

/** One greeting line for the home banner. */
export function NewYearGreeting() {
  const { t } = useT();
  const year = newYear();
  if (!year) return null;
  return (
    <p className="serif ny-greeting">
      <svg viewBox="0 0 24 24" aria-hidden>
        {[0, 60, 120].map((a) => (
          <path key={a} d="M12 2v20M9.6 4.4 12 6.8l2.4-2.4M9.6 19.6 12 17.2l2.4 2.4" transform={`rotate(${a} 12 12)`} />
        ))}
      </svg>
      {t('home.newYear', { year: String(year) })}
    </p>
  );
}
