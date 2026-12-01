import { motion } from 'framer-motion';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { HeroAvatar } from '../../components/HeroChip';
import { ItemIcon } from '../../components/ItemIcon';
import { Empty, ErrorState, Panel, SectionTitle, SkeletonRows } from '../../components/UI';
import { Delta, WinRate } from '../../components/WinRate';
import { useHeroes, useItems, useShopItemSlugs } from '../../hooks/useAssets';
import { useCounterStats, useHeroRows, useItemStats, useItemStatsVsEnemy } from '../../hooks/useStats';
import { useT, type MsgKey } from '../../i18n';
import { countersOf, itemsVsLineup, pairIndex } from '../../lib/draft';
import { fmtDelta } from '../../lib/format';
import { heroRgb } from '../../lib/heroes';
import { isShopItem } from '../../lib/items';
import { heroKit, type KitTag, type ThreatId } from '../../lib/threats';
import type { Hero, Item } from '../../lib/types';

/*
 * Hero tab "Counters" — the short answer to "they picked this hero, what do I do?": the items that
 * gain the most in games against it, the heroes that beat it, and what its own kit threatens.
 * Same numbers as /counters/:slug (lib/draft.ts) in half the space — that page stays the long guide
 * for search engines, this tab is SPA-only and noindex (HeroPage), so the two never compete.
 */

const CC_TAGS: KitTag[] = ['stun', 'root', 'silence', 'sleep', 'lift'];

/** The threat groups a kit alone shows (lib/threats.ts reads the rest from items) → the abilities that bring them. */
function kitThreats(hero: Hero, byClass: Map<string, Item>): { id: ThreatId; abilities: string[] }[] {
  const out = new Map<ThreatId, string[]>();
  const add = (id: ThreatId, name: string) => out.set(id, [...(out.get(id) ?? []), name]);
  for (const a of heroKit(hero, byClass)) {
    if (a.tags.some((tag) => CC_TAGS.includes(tag))) add('cc', a.ability.name);
    if (a.tags.includes('heal') || a.tags.includes('allyHeal')) add('heal', a.ability.name);
    if (a.tags.includes('channelUlt')) add('channel', a.ability.name);
  }
  return [...out].map(([id, abilities]) => ({ id, abilities }));
}

export function HeroCounters({ hero }: { hero: Hero }) {
  const { t } = useT();
  const heroes = useHeroes();
  const items = useItems();
  const { slugOf } = useShopItemSlugs();
  const { rows, isLoading, error } = useHeroRows();
  const counters = useCounterStats();
  const baseItems = useItemStats();
  const vsItems = useItemStatsVsEnemy(hero.id);

  const baseWr = useMemo(() => new Map(rows.map((r) => [r.hero.id, r.winRate])), [rows]);
  const idx = useMemo(() => pairIndex(counters.data), [counters.data]);
  const res = useMemo(() => countersOf(hero, heroes.list, baseWr, idx), [hero, heroes.list, baseWr, idx]);
  const itemList = useMemo(
    () =>
      baseItems.data && vsItems.data
        ? itemsVsLineup(baseItems.data, [{ enemyId: hero.id, stats: vsItems.data }], (id) => {
            const it = items.byId.get(id);
            return !!it && isShopItem(it);
          })
            .filter((x) => x.score > 0.002)
            .slice(0, 8)
        : [],
    [hero.id, baseItems.data, vsItems.data, items.byId],
  );
  const kit = useMemo(() => (items.byClass.size ? kitThreats(hero, items.byClass) : []), [hero, items.byClass]);

  const heroesLoading = isLoading || counters.isLoading;
  const itemsLoading = baseItems.isLoading || vsItems.isLoading;
  const topItem = itemList[0] ? items.byId.get(itemList[0].itemId) : undefined;
  const best = res.counters[0];
  // One line, built from the two strongest numbers on this tab — no advice the matches don't back.
  // Both deltas are named, so neither number can be read as belonging to the other answer.
  const tip =
    topItem && best
      ? t('hc.tip', {
          name: hero.name,
          item: topItem.name,
          itemDelta: fmtDelta(itemList[0].score),
          hero: best.hero.name,
          heroDelta: fmtDelta(best.fx.delta),
        })
      : topItem
        ? t('hc.tipItem', { name: hero.name, item: topItem.name, itemDelta: fmtDelta(itemList[0].score) })
        : best
          ? t('hc.tipHero', { name: hero.name, hero: best.hero.name, heroDelta: fmtDelta(best.fx.delta) })
          : undefined;

  return (
    <div>
      <SectionTitle
        eyebrow={t('hc.eyebrow', { name: hero.name })}
        title={t('hc.title', { name: hero.name })}
        right={
          <Link className="btn btn--ghost" to={`/draft?e=${hero.slug}`}>
            {t('ctr.openDraft')}
          </Link>
        }
      />
      {tip && !heroesLoading && !itemsLoading && (
        <motion.p className="hc-tip" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
          {tip}
        </motion.p>
      )}

      {error || counters.error ? (
        <ErrorState error={error ?? counters.error} onRetry={() => counters.refetch()} />
      ) : (
        <div className="match-grid">
          <Panel title={t('ctr.items', { name: hero.name })}>
            <p className="muted small draft-aside__sub">{t('ctr.itemsSub', { name: hero.name })}</p>
            {baseItems.error || vsItems.error ? (
              <ErrorState error={baseItems.error ?? vsItems.error} />
            ) : itemsLoading ? (
              <SkeletonRows rows={6} h={40} />
            ) : !itemList.length ? (
              <Empty>{t('draft.noItems')}</Empty>
            ) : (
              <ul className="ctr-items">
                {itemList.map((x) => {
                  const item = items.byId.get(x.itemId)!;
                  const slug = slugOf.get(item.id);
                  return (
                    <li key={x.itemId}>
                      <ItemIcon item={item} size="sm" />
                      {slug ? (
                        <Link className="ctr-items__name" to={`/items/${slug}`}>
                          {item.name}
                        </Link>
                      ) : (
                        <span className="ctr-items__name">{item.name}</span>
                      )}
                      <Delta value={x.score} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title={t('hc.heroes', { name: hero.name })}>
            <p className="muted small draft-aside__sub">{t('ctr.bestSub', { name: hero.name })}</p>
            {heroesLoading ? (
              <SkeletonRows rows={6} h={40} />
            ) : !res.counters.length ? (
              <Empty>{t('ctr.noData')}</Empty>
            ) : (
              <ul className="avoid-list">
                {res.counters.slice(0, 8).map((x) => (
                  <li key={x.hero.id} style={{ ['--hero' as string]: heroRgb(x.hero) }}>
                    <Link to={`/heroes/${x.hero.slug}`} className="avoid-list__hero">
                      <HeroAvatar hero={x.hero} size={30} />
                      <span>{x.hero.name}</span>
                    </Link>
                    <span className="avoid-list__val">
                      <Delta value={x.fx.delta} />
                      <WinRate value={x.fx.wr} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {kit.length > 0 && (
        <Panel title={t('hc.kit', { name: hero.name })} className="hc-kit">
          <ul>
            {kit.map((k) => (
              <li key={k.id}>
                <b>{t(`draft.threat.${k.id}` as MsgKey)}</b>
                <span className="muted">{k.abilities.join(' · ')}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <p className="muted section-blurb">
        <Link className="link-more" to={`/counters/${hero.slug}`}>
          {t('ctr.fullGuide', { name: hero.name })}
        </Link>
      </p>
      <p className="muted small-note">{t('draft.method')}</p>
    </div>
  );
}
