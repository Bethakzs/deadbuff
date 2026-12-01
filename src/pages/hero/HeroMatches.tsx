import { motion } from 'framer-motion';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorState, Panel, SectionTitle, Skeleton } from '../../components/UI';
import { WinRate } from '../../components/WinRate';
import { useMatchHistory } from '../../hooks/usePlayer';
import { useT } from '../../i18n';
import { fmtCompact, fmtNum } from '../../lib/format';
import { useMe } from '../../lib/me';
import type { Hero, PlayerMatch } from '../../lib/types';
import { MatchList, normalMatches } from '../Player';

/*
 * Hero tab "My matches" — my own games on this hero, newest first, in pages of ten.
 * "Me" = the Steam account of the logged-in user, else the profile marked "It's me" (lib/me.ts).
 * One request per account (the whole history), filtered here — the same query the player page uses,
 * so switching between the two tabs costs nothing. Personal data: SPA-only and noindex (HeroPage).
 */

const PER_PAGE = 10;
const won = (m: PlayerMatch) => m.match_result === m.player_team;

/** Result strip + averages over the games on this hero (same look as the player page's recent form). */
function OnHero({ hero, matches }: { hero: Hero; matches: PlayerMatch[] }) {
  const { t } = useT();
  const wins = matches.filter(won).length;
  const sum = (f: (m: PlayerMatch) => number) => matches.reduce((a, m) => a + f(m), 0);
  const k = sum((m) => m.player_kills) / matches.length;
  const d = sum((m) => m.player_deaths) / matches.length;
  const a = sum((m) => m.player_assists) / matches.length;
  return (
    <Panel title={t('hmy.onHero', { name: hero.name })} right={<span className="muted small">{t('hero.matchesN', { n: matches.length })}</span>}>
      <div className="form-strip" aria-hidden>
        {[...matches]
          .slice(0, 20)
          .reverse()
          .map((m, i) => (
            <motion.i key={m.match_id} className={won(m) ? 'is-win' : 'is-loss'} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: i * 0.02 }} />
          ))}
      </div>
      <dl className="form-stats">
        <div>
          <dt>{t('stat.winRate')}</dt>
          <dd>
            <WinRate value={wins / matches.length} />
          </dd>
        </div>
        <div>
          <dt>{t('stat.kda')}</dt>
          <dd className="num">{fmtNum((k + a) / Math.max(d, 0.01), 2)}</dd>
        </div>
        <div>
          <dt>K / D / A</dt>
          <dd className="num">
            {fmtNum(k)} / {fmtNum(d)} / {fmtNum(a)}
          </dd>
        </div>
        <div>
          <dt>{t('stat.souls')}</dt>
          <dd className="num">{fmtCompact(sum((m) => m.net_worth) / matches.length)}</dd>
        </div>
      </dl>
    </Panel>
  );
}

export function HeroMatches({ hero }: { hero: Hero }) {
  const { t } = useT();
  const me = useMe();
  const history = useMatchHistory(me ?? 0);
  const mine = useMemo(() => normalMatches(history.data).filter((m) => m.hero_id === hero.id), [history.data, hero.id]);

  return (
    <div>
      <SectionTitle
        eyebrow={t('hmy.eyebrow')}
        title={t('hmy.title', { name: hero.name })}
        right={
          me ? (
            <Link className="btn btn--ghost" to={`/players/${me}`}>
              {t('hmy.all')}
            </Link>
          ) : undefined
        }
      />
      <p className="muted section-blurb">{t('hmy.sub', { name: hero.name })}</p>

      {!me ? (
        <Empty>
          {t('hmy.noMe', { name: hero.name })} ·{' '}
          <Link to="/players" className="link-more">
            {t('matches.findMe')}
          </Link>
        </Empty>
      ) : history.error ? (
        <ErrorState error={history.error} onRetry={() => history.refetch()} />
      ) : history.isLoading ? (
        <div className="match-list">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} h={52} r={10} />
          ))}
        </div>
      ) : !mine.length ? (
        <Empty>{t('hmy.none', { name: hero.name })}</Empty>
      ) : (
        <>
          <OnHero hero={hero} matches={mine} />
          <MatchList key={hero.id} matches={mine} perPage={PER_PAGE} title={t('hmy.list', { name: hero.name })} />
        </>
      )}

      <p className="muted small-note">
        {t('player.dataNote')} ·{' '}
        <a className="link-more" href="https://deadlock-api.com/ingest-cache" target="_blank" rel="noopener">
          {t('player.howTo')}
        </a>
      </p>
    </div>
  );
}
