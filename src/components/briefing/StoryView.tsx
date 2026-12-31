import { Newspaper } from 'lucide-react';
import { HeadlineRow, ListCard, PlainRow, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { BRIEFING_THEME_STYLE, briefingDayLabel, type Briefing, type BriefingItem } from '@/lib/briefing';
import { moveOnDay, type BriefingPrice } from './item-prices';
import { researchLine, rowLine, rowTitle, type BriefingCompany } from './item-words';

/**
 * One item on its own, as explore-briefing-v3.html draws it: the row with its price and move, then what happened, why
 * it matters, the risks and what was not disclosed, one sentence to a line, then its theme and where it came from.
 */
export function StoryView({ briefing, item, place, of, companies, prices, back }: {
  briefing: Briefing;
  item: BriefingItem;
  /** Which row it is in the reader's own order, from 1. */
  place: number;
  of: number;
  companies: Record<string, BriefingCompany>;
  prices: Record<string, BriefingPrice>;
  back: { onBack: () => void } | { backFallback: string };
}) {
  const [first, ...more] = item.lyraSymbols;
  const price = first ? prices[first] : undefined;
  const said: [string, string][] = [
    ['What happened', item.whatHappened],
    ['Why it matters', item.whyItMatters],
    ['Risks', item.risks],
    ['Not disclosed', item.notDisclosed],
  ];
  return (
    <>
      <PageHeader title="AI Briefing" sub={`${briefingDayLabel(briefing.date)} · item ${place} of ${of}`} {...back} />
      {/* The same two columns as the list on a laptop, so the head and the cards do not move as an item opens. */}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
        <div className="min-w-0 space-y-3">
          <ListCard label="The item">
            <HeadlineRow
              whole
              title={rowTitle(item)}
              meta={rowLine(item, companies)}
              {...(first ? { symbol: first, symbolHref: `/tickers/${first}` } : { icon: Newspaper, group: 'research' as const })}
              {...(price ? { value: price.value, valueNote: price.move ? moveOnDay(price.move) : undefined, valueNoteTone: price.move?.side ?? 'flat' } : {})}
            />
          </ListCard>
          <ListCard label="What it says">
            {said.filter(([, words]) => words).map(([name, words]) => (
              <HeadlineRow key={name} whole title={name} meta={<Sentences plain headline={words} />} />
            ))}
            {item.theme === 'other' ? null : <PlainRow tall chevron name="Theme" second={BRIEFING_THEME_STYLE[item.theme].label} href={`/themes/${item.theme}`} />}
            {more.map((symbol) => (
              <HeadlineRow key={symbol} title={symbol} meta={companies[symbol]?.name} symbol={symbol} href={`/tickers/${symbol}`} />
            ))}
            {item.sources.map((source) => (
              <HeadlineRow key={source.url} title="Source" meta={source.label} metaWraps href={source.url} external />
            ))}
          </ListCard>
        </div>
        <SourceLine source={[researchLine(briefing), price ? 'Prices: Yahoo Finance' : ''].filter(Boolean).join(' · ') || undefined} />
      </div>
    </>
  );
}
