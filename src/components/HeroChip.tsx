import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n';
import { heroIcon, heroRgb } from '../lib/heroes';
import type { Hero } from '../lib/types';

export function HeroAvatar({ hero, size = 36 }: { hero: Hero; size?: number }) {
  return (
    <span className="hero-avatar" style={{ ['--hero' as string]: heroRgb(hero), width: size, height: size }}>
      <img src={heroIcon(hero)} alt="" loading="lazy" />
    </span>
  );
}

/** Avatar + name, linking to the hero page. */
export function HeroChip({ hero, size = 36, sub }: { hero: Hero; size?: number; sub?: ReactNode }) {
  return (
    <Link to={`/heroes/${hero.slug}`} className="hero-chip" style={{ ['--hero' as string]: heroRgb(hero) }}>
      <HeroAvatar hero={hero} size={size} />
      <span className="hero-chip__text">
        <span className="hero-chip__name">{hero.name}</span>
        {sub && <span className="hero-chip__sub">{sub}</span>}
      </span>
    </Link>
  );
}

/** "Builds · Items": small links to the hero's two tabs. They are what leads Google to those tabs (README §5). */
export function HeroTabLinks({ hero }: { hero: Hero }) {
  const { t } = useT();
  return (
    <span className="hero-tab-links">
      {(['builds', 'items'] as const).map((tab) => (
        <Link key={tab} to={`/heroes/${hero.slug}/${tab}`} aria-label={`${hero.name}: ${t(`hero.tab.${tab}`)}`}>
          {t(`hero.tab.${tab}`)}
        </Link>
      ))}
    </span>
  );
}

/** Avatar + name (hero page) with the Builds / Items links under the name. */
export function HeroTabsChip({ hero, size = 36 }: { hero: Hero; size?: number }) {
  return (
    <div className="hero-chip" style={{ ['--hero' as string]: heroRgb(hero) }}>
      <Link to={`/heroes/${hero.slug}`} className="hero-chip__pic" tabIndex={-1} aria-hidden>
        <HeroAvatar hero={hero} size={size} />
      </Link>
      <span className="hero-chip__text">
        <Link to={`/heroes/${hero.slug}`} className="hero-chip__name">
          {hero.name}
        </Link>
        <HeroTabLinks hero={hero} />
      </span>
    </div>
  );
}
