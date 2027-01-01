'use client';

import Link from 'next/link';
import { HeadlineLinks } from './HeadlineLinks';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { LogoTile } from '@/components/LogoTile';
import { ListCard, TickerRow } from '@/components/ScreenKit';
import { CheckDots, DatesLine, MoveBars, Spark, oneScale, percentFromStart, seriesSlots, type DateDot } from '@/components/ScreenKitCharts';
import { Outline } from '@/components/updates/OneRead';
import { dayLabel } from '@/lib/local-day';
import { YIELD_FIGURE } from '@/lib/market-story/build-facts';
import { yieldHasLine, yieldText, yieldWords, type StoryPictures, type StoryYield } from '@/lib/market-story/pictures';
import type { Fact, FactSource, StoryBeat } from '@/lib/market-story/types';
import { formatInZone } from '@/lib/market-story/zone';
import { outletWords } from '@/lib/news/outlet-name';
import { NO_CHANGE, NO_SCORE_YET } from '@/lib/score-words';
import { panelClass } from '@/lib/ui';
import { formatMove } from '@/lib/updates/flat-band';
import { sourceCount } from '@/lib/market-story/source-count';
import { pulseLines, barGroup } from '@/lib/updates/pulse';
import { sideOf } from '@/lib/updates/your-names';

/**
 * The cards of /story as market-story-v3.html draws them: the pulse line and bars for what moved, a dot a
 * source where sources agree, the reader's names with a price and a 30-day line, and a line of dates for
 * what is next. Every figure is one Lyra already holds (src/lib/market-story/pictures.ts) and every fact
 * keeps its source and the time it was read. A reply with no pictures draws the facts alone.
 */

const isWeb = (url: string): boolean => /^https?:\/\//i.test(url);

/** A card's own title, as ListCard draws one. */
const TITLE = '-mx-4 px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink';
/** The small line that names a picture's source, inside its card. */
const SOURCE = 'pb-[12px] pt-[6px] text-small leading-[1.6] text-ink-3';
const ROW = 'flex min-h-[44px] items-center gap-3 py-[10px]';
const LINED = 'border-t border-line first:border-t-0';
const EMPTY = 'py-[10px] text-sub text-ink-3';

/** "Yahoo Finance · Read Thu, 17 Dec, 3:21 pm" for one source. */
export function sourceWords(source: FactSource, fact: Fact, timeZone: string): string {
  const at = source.readAt ?? fact.observedAt;
  const parts = [outletWords({ sourceName: source.name, opensAt: source.opensAt })];
  if (source.publishedAt) parts.push(`Published ${formatInZone(source.publishedAt, timeZone)}`);
  if (at) parts.push(`Read ${formatInZone(at, timeZone)}`);
  return parts.join(' \u00b7 ');
}

function RowWords({ text, second }: { text: string; second: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-body font-semibold leading-snug text-ink">{text}</span>
      <span className="mt-[2px] block text-xs text-ink-3">{second}</span>
    </span>
  );
}

const CHEVRON = <ChevronRight aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-3" />;

/**
 * One stored fact: the fact first and "source · read time" under it. With one source that has a page the
 * whole row opens it; with several, each is its own link. `lead` is the row's picture (dots, a logo).
 */
export function FactRow({ fact, timeZone, lead }: { fact: Fact; timeZone: string; lead?: ReactNode }) {
  const sources = [fact.source, ...(fact.moreSources ?? [])];
  const [only] = sources;
  if (sources.length === 1 && only?.url) {
    const inside = (
      <>
        {lead}
        <RowWords text={fact.text} second={sourceWords(only, fact, timeZone)} />
        {CHEVRON}
      </>
    );
    return (
      <li className={LINED}>
        {isWeb(only.url) ? (
          <a href={only.url} target="_blank" rel="noopener noreferrer" className={ROW}>
            {inside}
          </a>
        ) : (
          <Link href={only.url} className={ROW}>
            {inside}
          </Link>
        )}
        {fact.kind === 'headline' && isWeb(only.url) && <HeadlineLinks links={fact.headlineLinks} zone={timeZone} />}
      </li>
    );
  }
  return (
    <li className={`${LINED} ${ROW} flex-wrap`}>
      {lead}
      <RowWords
        text={fact.text}
        second={sources.map((source) => (
          <span key={`${source.name}|${source.url ?? ''}`} className="block">
            {source.url ? (
              <a
                href={source.url}
                {...(isWeb(source.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="inline-flex min-h-[44px] items-center text-blue-info underline underline-offset-2"
              >
                {sourceWords(source, fact, timeZone)}
              </a>
            ) : (
              sourceWords(source, fact, timeZone)
            )}
          </span>
        ))}
      />
      {fact.kind === 'headline' && fact.headlineLinks?.length ? (
        <div className="basis-full"><HeadlineLinks links={fact.headlineLinks} zone={timeZone} /></div>
      ) : null}
    </li>
  );
}

/**
 * The oldest of some read times, in the reader's zone; empty when none is a time. One time stands for
 * several figures, so it is the oldest: no figure under it is older than it says.
 */
function oldestRead(times: Array<string | null | undefined>, timeZone: string): string {
  const [oldest] = times.filter((at): at is string => Boolean(at) && Number.isFinite(Date.parse(at ?? ''))).sort((a, b) => Date.parse(a) - Date.parse(b));
  return oldest ? formatInZone(oldest, timeZone) : '';
}

function YieldRow({ yield10y, now }: { yield10y: StoryYield; now: Date }) {
  const { moved, span } = yieldWords(yield10y, now);
  return (
    <li data-yield className="flex min-h-[52px] items-center gap-3 py-1.5">
      {yieldHasLine(yield10y) ? <Spark values={yield10y.closes} /> : null}
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-ink">US 10-year yield</span>
        {moved || span ? (
          <span className="block text-xs text-ink-3">
            {moved}
            {/* The line is dropped under 360px wide (Spark), so the words that name its span go with it. */}
            {span ? <span className="max-[359px]:hidden">{moved ? ' \u00b7 ' : ''}{span}</span> : null}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-right font-mono text-body font-semibold tabular-nums text-ink">{yieldText(yield10y.level)}</span>
    </li>
  );
}

/**
 * What moved: the pulse line first, in the words Updates gives it, then each group's average move as a bar
 * and the 10-year yield with its 30 days. The stored facts follow, each with its own source. A part that
 * was not read is not drawn: one bar where one group is held, the yield's figure alone where it has no line.
 */
export function MovedCard({ facts, pictures, timeZone, now, empty, headingDay }: { facts: Fact[]; pictures?: StoryPictures; timeZone: string; now: Date; empty: string; headingDay: string | null }) {
  const session = pictures?.session ?? null;
  const pulse = session ? pulseLines(session) : [];
  const groups = session?.groups ?? [];
  const yield10y = pictures?.yield10y ?? null;
  const pictured = pulse.length > 0 || groups.length > 0 || yield10y !== null;
  // The pulse and the bars are the last published session's. Where the page is headed with another day, or with none, they say their own.
  const ownDay = session && (pulse.length > 0 || groups.length > 0) && session.day !== headingDay ? dayLabel(session.day) : null;
  // The row gives the yield and which way it went, so its sentence is not said again under it.
  const told = yield10y ? facts.filter((fact) => !(fact.kind === 'cross_asset' && YIELD_FIGURE in fact.values)) : facts;
  const read = oldestRead([session && (pulse.length > 0 || groups.length > 0) ? session.readAt : null, yield10y?.readAt], timeZone);
  const source = [session && (pulse.length > 0 || groups.length > 0) ? `Closes to ${dayLabel(session.day)}` : '', 'Yahoo Finance', read ? `read ${read}` : ''].filter(Boolean).join(' \u00b7 ');
  return (
    <section aria-label="What moved" className={`${panelClass} px-4`}>
      <h2 className={TITLE}>What moved</h2>
      {pulse.length > 0 ? (
        <p data-pulse className="pb-[8px] pt-[4px] text-body font-semibold leading-snug text-ink">
          {pulse.map((line, place) => (
            <span key={line} className="block text-pretty">{place === 0 ? `Pulse${ownDay ? `, ${ownDay}` : ''}: ${line}` : line}</span>
          ))}
        </p>
      ) : ownDay ? (
        <p data-bars-day className="pb-[4px] pt-[4px] text-xs text-ink-3">{ownDay}</p>
      ) : null}
      {groups.length > 0 ? (
        <div className="pb-[4px]">
          <MoveBars words label="Average move by group" rows={groups.map((group) => ({ name: barGroup(group.name), value: group.mean, text: formatMove(group.mean) }))} />
        </div>
      ) : null}
      {yield10y ? (
        <ul>
          <YieldRow yield10y={yield10y} now={now} />
        </ul>
      ) : null}
      {pictured ? <p data-picture-source className={SOURCE}>{source}</p> : null}
      {told.length > 0 ? (
        <ul className={pictured ? 'border-t border-line' : undefined}>
          {told.map((fact) => (
            <FactRow key={fact.id} fact={fact} timeZone={timeZone} />
          ))}
        </ul>
      ) : pictured ? null : (
        <p className={EMPTY}>{empty}</p>
      )}
    </section>
  );
}

/** A card of stored facts with no picture of its own (Why). */
export function FactsCard({ title, facts, timeZone, empty }: { title: string; facts: Fact[]; timeZone: string; empty: string }) {
  return (
    <ListCard title={title} sub={facts.length ? 'The cause of the move is unconfirmed.' : undefined}>
      {facts.length === 0 ? <li className={EMPTY}>{empty}</li> : facts.map((fact) => <FactRow key={fact.id} fact={fact} timeZone={timeZone} />)}
    </ListCard>
  );
}

export { sourceNames } from '@/lib/market-story/source-count';

/**
 * Where sources agree: a filled dot a source before the fact, and each source as its own link under it.
 * `looked` is false when the read behind the card did not answer: the card then says that, never "none".
 */
export function AgreeCard({ beat, timeZone, looked }: { beat: StoryBeat; timeZone: string; looked: boolean }) {
  const only = beat.facts.length === 1 ? beat.facts[0] : undefined;
  // Outlets that report one event do say the same. Sources active on one name are counted by their dots alone.
  const same = only && only.kind === 'world_event' ? sourceCount(only) : 0;
  return (
    <ListCard title="Where sources agree" sub={same > 1 ? `${same} sources say the same` : undefined}>
      {beat.facts.length === 0 ? (
        <li className={EMPTY}>{looked ? 'Nothing several sources agree on yet' : beat.emptyNote}</li>
      ) : (
        beat.facts.map((fact) => {
          const count = sourceCount(fact);
          return <FactRow key={fact.id} fact={fact} timeZone={timeZone} lead={<CheckDots passed={count} total={count} quiet />} />;
        })
      )}
    </ListCard>
  );
}

/**
 * "Score 70 (+2)", "Score 70 (no change)" or "No score yet", from the fact's own stored values. While a
 * session is open the score counts to the close before it, and says which: "Score 70 (+2) at the Wed 23 Dec close".
 */
export function scoreLine(fact: Fact): string | null {
  const { score, scoreDelta, scoreDay } = fact.values;
  if (typeof score !== 'number') return score === NO_SCORE_YET ? 'No score yet' : null;
  const change = typeof scoreDelta === 'number' ? (scoreDelta === 0 ? NO_CHANGE : scoreDelta > 0 ? `+${scoreDelta}` : `-${Math.abs(scoreDelta)}`) : scoreDelta;
  const when = typeof scoreDay === 'string' ? ` at the ${dayLabel(scoreDay)} close` : '';
  return `Score ${score}${change ? ` (${change})` : ''}${when}`;
}

/**
 * Your names: each leads with its price, the day's move and a 30-day line, with its score under it. The
 * names are the story's own (held first, then watched). A name with no price sent is told as its stored
 * sentence, with its source, as before.
 */
export function YoursCard({ beat, pictures, timeZone, held, hasBook }: { beat: StoryBeat; pictures?: StoryPictures; timeZone: string; held: string[]; hasBook: boolean }) {
  const quotes = pictures?.quotes ?? {};
  const closes = pictures?.lines ?? {};
  const rows = beat.facts.map((fact) => {
    const symbol = (fact.symbols[0] ?? '').toUpperCase();
    const prices = closes[symbol]?.map(({ close }) => close) ?? [];
    return { fact, symbol, quote: quotes[symbol], line: prices.filter((close) => close !== null).length > 1 ? percentFromStart(prices) : null };
  });
  const priced = rows.filter((row) => row.quote);
  const range = oneScale(priced.map((row) => row.line ?? undefined));
  const read = oldestRead(priced.map((row) => row.fact.observedAt), timeZone);
  // The price, the move and the line are Yahoo Finance's. The story's own source is the scan that scored the name.
  const from = [...new Set(priced.map((row) => row.fact.source.name))];
  const source = [from.some((name) => name.startsWith('Yahoo Finance')) ? '' : 'Prices: Yahoo Finance', ...from, read ? `read ${read}` : ''].filter(Boolean).join(' \u00b7 ');
  return (
    <ListCard title="Your names" foot={priced.length > 0 && source ? [source] : undefined}>
      {/* The small line is dropped under 360px wide (Spark), so the words that name its span go with it. */}
      {priced.some((row) => row.line) ? <li className="pb-[6px] text-xs text-ink-3 max-[359px]:hidden">Lines show 30 days</li> : null}
      {rows.length === 0 ? <li className={EMPTY}>{hasBook ? 'Nothing on your names yet' : 'Add a holding or a watched name to see it here'}</li> : null}
      {rows.map(({ fact, symbol, quote, line }) => {
        if (!quote) return <FactRow key={fact.id} fact={fact} timeZone={timeZone} />;
        const score = scoreLine(fact);
        return (
          <TickerRow
            key={fact.id}
            symbol={symbol}
            company={held.includes(symbol) ? quote.company : 'Watching'}
            value={quote.price}
            sub={quote.moveText}
            subTone={sideOf(quote.move)}
            href={`/tickers/${encodeURIComponent(symbol)}`}
            prefetch={false}
            spark={line ? <Spark values={line} range={range} /> : undefined}
            below={score ? <p data-name-score className="text-xs text-ink-3">{score}</p> : undefined}
          />
        );
      })}
    </ListCard>
  );
}

/** "What is next" looks this far ahead, as the story does. */
const NEXT_DAYS = 14;
const DAY_MS = 86_400_000;
/** Words under two dates nearer than this share of the line would run into each other. */
const TICKS_APART = 0.25;

const dayOf = (fact: Fact): string | null => {
  const date = fact.values.date;
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null;
};

/**
 * What is next: the dated facts on one line of the next two weeks, each day named under its mark where
 * there is room, then each fact with its source. `today` is the reader's own day, YYYY-MM-DD.
 */
export function NextCard({ beat, timeZone, today }: { beat: StoryBeat; timeZone: string; today: string }) {
  const start = Date.parse(`${today}T12:00:00Z`);
  const dated = beat.facts.flatMap((fact) => {
    const day = dayOf(fact);
    const at = day ? (Date.parse(`${day}T12:00:00Z`) - start) / (NEXT_DAYS * DAY_MS) : Number.NaN;
    return day && Number.isFinite(at) && at >= 0 && at <= 1 ? [{ fact, day, at }] : [];
  });
  const slots = seriesSlots(dated.map(({ fact }) => fact.id));
  const dots: DateDot[] = dated.map(({ fact, at }) => ({ name: fact.text, at, slot: slots.get(fact.id) ?? 'other' }));
  const ticks = [{ text: 'Today', at: 0 }];
  for (const { day, at } of [...dated].sort((a, b) => a.at - b.at)) {
    // Near the end the day leans back from the edge, so it is never cut.
    const place = at > 0.9 ? 1 : at;
    if (place - ticks[ticks.length - 1]!.at >= TICKS_APART) ticks.push({ text: dayLabel(day), at: place });
  }
  return (
    <ListCard title="What is next" sub={beat.facts.length > 0 ? 'The next two weeks' : undefined}>
      {beat.facts.length === 0 ? <li className={EMPTY}>Nothing dated in the next two weeks</li> : null}
      {dots.length > 0 ? (
        <li className="pb-[6px]">
          <DatesLine dots={dots} ticks={ticks} label={`${dots.length} dated ${dots.length === 1 ? 'event' : 'events'} in the next two weeks`} />
        </li>
      ) : null}
      {beat.facts.map((fact) => (
        <FactRow key={fact.id} fact={fact} timeZone={timeZone} lead={fact.symbols[0] ? <LogoTile symbol={fact.symbols[0]} /> : undefined} />
      ))}
    </ListCard>
  );
}

/**
 * The page in outline while the story is read (the drawing's loading frame): two cards of grey bars, so
 * the page keeps its shape. Silent: the caller says once that the story is being read.
 */
export function StoryOutline() {
  return (
    <>
      <div aria-hidden className={`${panelClass} grid gap-[12px] p-[16px]`}>
        <Outline className="h-[16px] w-[40%]" />
        <Outline className="h-[16px] w-[80%]" />
        <Outline className="h-[28px] w-full" />
        <Outline className="h-[28px] w-full" />
        <Outline className="h-[28px] w-full" />
        <Outline className="h-[36px] w-full" />
      </div>
      <div aria-hidden className={`${panelClass} grid gap-[12px] p-[16px]`}>
        <Outline className="h-[16px] w-[50%]" />
        <Outline className="h-[52px] w-full" />
      </div>
    </>
  );
}
