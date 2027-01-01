'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, Newspaper } from 'lucide-react';
import { briefingAgeLabel, briefingDayLabel, briefingHasStopped, briefingSections, briefingStamp, itemStyle, storyId, type Briefing, type BriefingItem } from '@/lib/briefing';
import { onDemoTour } from '@/lib/account-save';
import type { BriefingBook } from '@/lib/updates/book';
import { itemSymbols, personalise } from '@/lib/updates/personalise';
import { useCompanySizes } from '@/lib/updates/use-company-sizes';
import { loadDeviceProfile } from '@/lib/preferences/device';
import { normaliseProfile, type CapTier } from '@/lib/preferences/profile';
import { writtenBy } from '@/lib/updates/view';
import { Chips, OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { Action, EmptyState, HeadlineRow, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { panelClass, panelSoftClass, tagPillClass } from '@/lib/ui';
import { useBookSymbols } from '@/components/briefing/useDeviceSymbols';
import { onOrOff, useKeptChoice, type Fit } from '@/components/use-kept-choice';
import { EditionWeek } from './EditionWeek';
import { StoryView } from './StoryView';
import { movesWords, type BriefingPrice } from './item-prices';
import { chipLabel, itemLine, itemsWords, researcher, researchLine, rowTitle, type BriefingCompany } from './item-words';
import { useBriefingPlace } from './useBriefingPlace';
export { useBookSymbols } from '@/components/briefing/useDeviceSymbols';
export { chipLabel, researchLine, rowLine, rowTitle, type BriefingCompany } from './item-words';

interface BriefingViewProps {
  briefings: Briefing[];
  source: 'live' | 'none';
  /** A source did not answer: what was found, if anything, may not be the newest. */
  failed?: boolean;
  /** The companies Lyra follows among the editions' names, by symbol. */
  companies?: Record<string, BriefingCompany>;
  /** Their latest prices, by symbol. A name with no price here was not read. */
  prices?: Record<string, BriefingPrice>;
  book?: BriefingBook;
  /** The item the address asked for (storyId): it opens in a view of its own, whichever evening it is from. */
  story?: string;
  /** The evening the address asked for (yyyy-mm-dd). */
  edition?: string;
}

/** Account choices belong to the account, even on a fresh device with no local profile. */
export function useBriefingCapTiers(mode: BriefingBook['mode']): CapTier[] {
  const [capTiers, setCapTiers] = useState<CapTier[]>([]);
  useEffect(() => {
    if (mode === 'device') {
      setCapTiers(loadDeviceProfile().capTiers);
      return;
    }
    setCapTiers([]);
    // The read-only demo has no session: asking would only be refused.
    if (mode !== 'account' || onDemoTour()) return;
    let active = true;
    fetch('/api/preferences', { cache: 'no-store' })
      .then(async (response) => response.ok ? response.json() : null)
      .then((body: { ok?: boolean; profile?: unknown } | null) => {
        if (active && body?.ok) setCapTiers(normaliseProfile(body.profile).capTiers);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [mode]);
  return capTiers;
}

/** A small link is still a 44px target on a phone or under a finger, and 28px at the least with a mouse. */
const linkTarget = 'inline-flex min-h-7 items-center max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 [@media(pointer:coarse)]:items-center';

/** A name's page link. Not prefetched: the same card is listed under Your book, ordered by the reader's own names. */
function SymbolLinks({ symbols, className }: { symbols: string[]; className: string }) {
  return (
    <>
      {symbols.map((symbol) => (
        <Link prefetch={false} key={symbol} href={`/tickers/${symbol}`} className={className}>
          {symbol}
        </Link>
      ))}
    </>
  );
}

function ItemCard({ item }: { item: BriefingItem }) {
  const style = itemStyle(item);
  return (
    <article className={`${panelClass} space-y-2 p-3`}>
      <header className="flex flex-wrap items-center gap-2">
        <span className="text-base leading-none" aria-hidden="true">
          {style.emoji}
        </span>
        <h4 className="text-sm font-semibold text-ink">{item.headline}</h4>
        {/* The theme pill opens the theme's own page - the briefing's spine is the app's. */}
        {item.theme === 'other' ? (
          <span className={tagPillClass}>{style.label}</span>
        ) : (
          <Link href={`/themes/${item.theme}`} className={`${tagPillClass} ${linkTarget}`}>
            {style.label}
          </Link>
        )}
        {item.catchUp && <span className={tagPillClass}>catch-up</span>}
        <SymbolLinks symbols={item.lyraSymbols} className={`${tagPillClass} font-mono ${linkTarget}`} />
      </header>
      {item.lead && <p className="text-sm font-semibold text-ink">{item.lead}</p>}
      <p className="text-sm text-ink">{item.whatHappened}</p>
      <dl className="space-y-1 text-xs text-ink-muted">
        <div>
          <dt className="inline font-semibold text-ink-soft">Why it matters: </dt>
          <dd className="inline">{item.whyItMatters}</dd>
        </div>
        <div>
          <dt className="inline font-semibold text-ink-soft">Risks: </dt>
          <dd className="inline">{item.risks}</dd>
        </div>
        {item.notDisclosed && (
          <div>
            <dt className="inline font-semibold text-ink-soft">Not disclosed: </dt>
            <dd className="inline">{item.notDisclosed}</dd>
          </div>
        )}
      </dl>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {item.sources.map((source) => (
          <a
            key={source.url}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline ${linkTarget}`}
          >
            {source.label}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        ))}
      </p>
    </article>
  );
}

/** Who wrote a briefing and from what, in a reader's words. */
function provenance(briefing: Briefing): string {
  const count = `${briefing.items.length} item${briefing.items.length === 1 ? '' : 's'}, each checked against the source it was taken from`;
  const removed = briefing.removed > 0 ? ` (${briefing.removed} removed by those checks)` : '';
  if (briefing.provider) {
    // The free briefing: an open model wrote each item from one page Lyra's own job opened.
    const writer = ` ${writtenBy(briefing.provider)}`;
    const pages = briefing.pagesOpened > 0 ? `, from ${briefing.pagesOpened} page${briefing.pagesOpened === 1 ? '' : 's'} Lyra opened itself` : '';
    return `${count}${removed}.${writer}${pages}.`;
  }
  const model = researcher(briefing.model);
  const research = model ? ` Researched by ${model}${briefing.searches > 0 ? ` with ${briefing.searches} searches and ${briefing.pagesOpened} pages opened` : ''}.` : '';
  return `${count}${removed}.${research}`;
}

/**
 * One evening's briefing. With a book, the items that touch it come first under "Your book" - the
 * same order the reader's Telegram or email copy uses (src/lib/updates/personalise.ts mirrors the
 * worker's) - and the rest follow in their sections.
 */
export function BriefingBody({ briefing, symbols = [], capTiers = [] }: { briefing: Briefing; symbols?: string[]; capTiers?: CapTier[] }) {
  // The account choice, or the Solo device choice, orders items inside each group.
  const itemSymbolList = useMemo(() => briefing.items.flatMap((item) => [...itemSymbols(item)]), [briefing]);
  const sizeOf = useCompanySizes(itemSymbolList, capTiers.length > 0);
  const personal = personalise(briefing.items, { holdings: symbols, topics: [], capTiers, sizeOf });
  const book = symbols.length > 0 || personal.sizeMatched > 0 ? personal : null;
  const mine = personal.holdingsItems;
  const rest = { ...briefing, items: personal.topicItems };
  // A desk whose only items moved up to "Your book" says so, rather than "nothing new tonight".
  const sections = briefingSections(rest).map((section) =>
    section.kind === 'desk' && section.items.length === 0 && mine.some((item) => item.desk === section.id) ? { ...section, note: 'Covered under Your book above.' } : section,
  );
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-muted">{provenance(briefing)}</p>
      {book && <p className="text-xs text-ink-soft">{book.note}</p>}
      {mine.length > 0 && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">
            <span aria-hidden="true">📌</span>
            Your book
          </h3>
          {mine.map((item) => (
            <ItemCard key={`${briefing.date}:mine:${item.headline}`} item={item} />
          ))}
        </section>
      )}
      {/* A section per theme with items, in the briefing's order, then every standing desk - its
          items or its one-line note - the same grouping every subscriber's copy uses. */}
      {sections.map((section) => (
        <section key={`${briefing.date}:${section.kind}:${section.id}`} className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">
            <span aria-hidden="true">{section.emoji}</span>
            {section.kind === 'theme' && section.id !== 'other' ? (
              <Link href={`/themes/${section.id}`} className={`hover:underline ${linkTarget}`}>
                {section.label}
              </Link>
            ) : (
              section.label
            )}
          </h3>
          {section.items.map((item) => (
            <ItemCard key={`${briefing.date}:${item.headline}`} item={item} />
          ))}
          {section.items.length === 0 && <p className={`${panelSoftClass} p-3 text-xs text-ink-muted`}>{section.note}</p>}
        </section>
      ))}
      {/* The evening's fact, from Lyra's own facts library - each entry carries the page it was
          checked against (content/finance-facts.jsonl). */}
      {briefing.funFact && (
        <p className={`${panelSoftClass} p-3 text-xs text-ink-muted`}>
          <span aria-hidden="true">💡 </span>
          <span className="font-semibold text-ink-soft">Fun fact: </span>
          {briefing.funFact.text}{' '}
          <a href={briefing.funFact.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline ${linkTarget}`}>
            {briefing.funFact.source}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </p>
      )}
    </div>
  );
}

/**
 * Said when there is no briefing, or the newest is so old that none is coming: what it is, that it is
 * not running, and what there is to read instead. `instead` is the second half, which depends on the
 * screen.
 */
export function BriefingNotRunning({ lastDate, instead }: { lastDate?: string; instead: ReactNode }) {
  const [stopped, setStopped] = useState(!lastDate);
  useEffect(() => setStopped(!lastDate || briefingHasStopped(lastDate, Date.now())), [lastDate]);
  if (!stopped) return null;
  return (
    <div className={`${panelClass} space-y-1 p-4 text-sm text-ink-muted`}>
      <p>The evening briefing is a short round-up of AI news for investors, each item linked to the page it came from.</p>
      <p className="font-semibold text-ink">
        {lastDate ? `No newer checked briefing is available - the last one is from ${briefingDayLabel(lastDate)}.` : 'No checked briefing has been published yet.'}
      </p>
      <p>An edition appears only when at least one source-backed item passes Lyra&apos;s checks.</p>
      <p>{instead}</p>
    </div>
  );
}

/** "3 days old" beside a briefing's date, so an old one never reads as this evening's. */
export function BriefingAge({ date }: { date: string }) {
  // Read after mount: the server and the reader can be on different sides of midnight.
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => setLabel(briefingAgeLabel(date, Date.now())), [date]);
  return label ? <span className="text-xs font-normal text-pending"> · {label}</span> : null;
}

type Group = { key: string; label: string; items: BriefingItem[] };

/** An edition's items in the order the reader's copy uses: Your book first, then a group per section that has items. */
function editionGroups(briefing: Briefing, symbols: string[], capTiers: CapTier[], sizeOf: ReturnType<typeof useCompanySizes>): Group[] {
  const personal = personalise(briefing.items, { holdings: symbols, topics: [], capTiers, sizeOf });
  const groups: Group[] = [];
  if (personal.holdingsItems.length) groups.push({ key: 'book', label: 'Your book', items: personal.holdingsItems });
  for (const section of briefingSections({ ...briefing, items: personal.topicItems })) {
    if (section.items.length) groups.push({ key: `${section.kind}:${section.id}`, label: section.label, items: section.items });
  }
  return groups;
}

/** One evening's items as rows, as drawn: the headline, its ticker and section, and the price over the day's move. */
function EditionItems({ briefing, groups, only, tonight, note, prices, onOpen }: {
  briefing: Briefing;
  groups: Group[];
  only: string;
  tonight: boolean;
  /** What of it touches the reader's own names. */
  note?: string;
  prices: Record<string, BriefingPrice>;
  onOpen: (item: BriefingItem) => void;
}) {
  const items = groups.filter((group) => only === 'all' || group.key === only).flatMap((group) => group.items);
  const all = briefing.items.length;
  const priceOf = (item: BriefingItem) => (item.lyraSymbols[0] ? prices[item.lyraSymbols[0]] : undefined);
  const moves = movesWords(items.map(priceOf));
  return (
    <ListCard
      title={items.length < all ? `${items.length} of ${itemsWords(all)}` : `${itemsWords(all)}${tonight ? ' tonight' : ''}`}
      sub={[all === 1 ? 'Checked against its source' : 'Each checked against its source', moves].filter(Boolean).join(' · ')}
      foot={note ? [note] : undefined}
    >
      {items.map((item) => {
        const [symbol] = item.lyraSymbols;
        const price = priceOf(item);
        return (
          <HeadlineRow
            // Its place in the edition: two items can be on one company, under the same headline.
            key={briefing.items.indexOf(item)}
            title={rowTitle(item)}
            meta={itemLine(item)}
            // A takeaway is a sentence, and a cut one loses its figure: every word shows, on as many lines as it needs.
            whole
            {...(symbol ? { symbol, symbolHref: `/tickers/${symbol}` } : { icon: Newspaper, group: 'research' as const })}
            value={price?.value}
            valueNote={price?.move?.text}
            // Given with no price too: no row on this list has an arrow, as drawn.
            valueNoteTone={price?.move?.side ?? 'flat'}
            onOpen={() => onOpen(item)}
            opensView
          />
        );
      })}
    </ListCard>
  );
}

/** What the page says of the newest edition's age, once it is known in the reader's browser. */
type Age = { tonight: boolean; words: string | null; stopped: boolean };

/** No section picked: every section of the evening shown. */
const NO_SECTION = { date: '', section: 'all' };
/** The section read back on Back. Whether that evening still has it is asked where it is drawn. */
const keptSection: Fit<typeof NO_SECTION> = (kept) => {
  const { date, section } = (kept && typeof kept === 'object' ? kept : {}) as { date?: unknown; section?: unknown };
  return typeof date === 'string' && typeof section === 'string' ? { date, section } : undefined;
};

/**
 * AI Briefing, as explore-briefing-v3.html draws it: a chip for each section with items, the newest edition's items as
 * rows with their price and move, and the week's editions as a line of dots. An item opens to a view of its own, and so
 * does an earlier evening. With no edition it points to Updates; when the read failed it says so and never shows
 * something stale.
 */
export function BriefingView({ briefings, source, failed = false, companies = {}, prices = {}, book, story, edition }: BriefingViewProps) {
  const { place, open, back, view } = useBriefingPlace({ story, edition });
  const symbols = useBookSymbols(book);
  const capTiers = useBriefingCapTiers(book?.mode ?? 'none');
  const [latest, ...earlier] = briefings;
  const holds = (briefing: Briefing) => briefing.items.find((item) => storyId(briefing.date, item) === place.story);
  const asked = place.story ? briefings.find(holds) : undefined;
  const evening = place.edition ? earlier.find((briefing) => briefing.date === place.edition) : undefined;
  const shown = asked ?? evening ?? latest;
  const sizeOf = useCompanySizes(useMemo(() => (shown ? shown.items.flatMap((item) => [...itemSymbols(item)]) : []), [shown]), capTiers.length > 0);
  // A section picked on one evening is not a choice about another. It, and the older evenings once shown, are there
  // again on Back from a company's page.
  const [picked, setPicked] = useKeptChoice('briefing.section', NO_SECTION, keptSection);
  const [older, setOlder] = useKeptChoice('briefing.older', false, onOrOff);
  const [age, setAge] = useState<Age | null>(null);
  // Read after mount: the server and the reader can be on different sides of midnight.
  useEffect(() => {
    if (!latest) return;
    const now = Date.now();
    const words = briefingAgeLabel(latest.date, now);
    setAge({ tonight: words === null, words, stopped: briefingHasStopped(latest.date, now) });
  }, [latest]);

  const frame = (inside: ReactNode) => (
    <div ref={view} tabIndex={-1} className="space-y-3 outline-none">
      {inside}
    </div>
  );

  if (source === 'none' || !shown) {
    return frame(
      failed ? (
        <>
          <PageHeader title="AI Briefing" sub="Could not load" backHref="/" />
          <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
          <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>
          <Action quiet wide href="/updates">Read Updates instead</Action>
        </>
      ) : (
        <>
          <PageHeader title="AI Briefing" sub="No edition yet" backHref="/" />
          <section className="terminal-panel rounded-panel" aria-label="No briefing yet">
            <EmptyState icon={Newspaper} group="research" line="No briefing yet" action={<Action quiet href="/updates">Read Updates instead</Action>} />
          </section>
        </>
      ),
    );
  }

  const groups = editionGroups(shown, symbols, capTiers, sizeOf);
  const inOrder = groups.flatMap((group) => group.items);
  const item = asked && holds(asked);
  if (asked && item) {
    return frame(<StoryView briefing={asked} item={item} place={inOrder.indexOf(item) + 1} of={inOrder.length} companies={companies} prices={prices} back={back} />);
  }

  const personal = personalise(shown.items, { holdings: symbols, topics: [], capTiers, sizeOf });
  const only = picked.date === shown.date && groups.some((group) => group.key === picked.section) ? picked.section : 'all';
  const lost = place.story ? 'That story is not in these briefings.' : place.edition && !evening && place.edition !== shown.date ? 'That evening is not in these briefings.' : null;
  const priced = shown.items.some(({ lyraSymbols: [symbol] }) => symbol && prices[symbol]);
  // When the research for this edition ended: nothing later is in it. A saved edition says its own time.
  const ended = shown.savedCopy ? '' : briefingStamp(shown.generatedAt);
  const sourceLine = <SourceLine source={[ended && `Research finished ${ended} Sydney`, researchLine(shown), priced ? 'Prices: Yahoo Finance' : ''].filter(Boolean).join(' · ') || undefined} />;

  return frame(
    <>
      <PageHeader title="AI Briefing" sub={`${briefingDayLabel(shown.date)} · evening edition`} {...(evening ? back : { backHref: '/' })} />
      {/* An edition that is not tonight's says so first, as drawn: amber once the briefing has stopped, blue for the usual
          gap, since it runs Tuesday to Saturday in the evening. When a source did not answer, this may not be the
          last one at all, so its age is not given as if it were. */}
      {!evening && age?.words ? (failed ? (
        <>
          <Notice kind="caution" headline="A newer briefing may be missing." lines={['Part of this page did not load.']} facts={[`The newest one that did is ${briefingDayLabel(shown.date)}`]} />
          <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>
        </>
      ) : (
        <Notice kind={age.stopped ? 'caution' : 'info'} headline={`The last briefing is ${age.words}.`} facts={[briefingDayLabel(shown.date), ...(age.stopped ? ['The evening AI briefing is paused'] : [])]} />
      )) : null}
      {!evening && age?.stopped ? <Action quiet wide href="/updates">Read Updates instead</Action> : null}
      {lost ? <Notice headline={lost} lines={[failed ? 'Only the editions that loaded are shown.' : 'They are the newest ones Lyra holds.']} /> : null}
      {groups.length > 1 && (
        <Chips label="Sections" value={only} onChange={(section) => setPicked({ date: shown.date, section })}
          options={[{ value: 'all', label: `All ${shown.items.length}` }, ...groups.map((group) => ({ value: group.key, label: chipLabel(group.label) }))]} />
      )}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
        <EditionItems
          briefing={shown}
          groups={groups}
          only={only}
          tonight={!evening && Boolean(age?.tonight)}
          note={symbols.length > 0 || personal.sizeMatched > 0 ? personal.note : undefined}
          prices={prices}
          onOpen={(one) => open({ story: storyId(shown.date, one) })}
        />
        <div className="min-w-0 space-y-3">
          {!evening && (
            <EditionWeek newest={shown} earlier={earlier} tonight={Boolean(age?.tonight)} missing={failed} older={older} onOlder={() => setOlder(true)} onOpen={(date) => open({ edition: date })} />
          )}
          {/* The drawing leaves out the evening's fact; it is one tap deeper here, the only page that has it. */}
          {shown.funFact && (
            <ListCard>
              <OpeningRow name="Fun fact">
                <p>{shown.funFact.text}</p>
                <a href={shown.funFact.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 text-blue-info underline underline-offset-2 ${linkTarget}`}>
                  {shown.funFact.source}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </OpeningRow>
            </ListCard>
          )}
          {sourceLine}
        </div>
      </div>
    </>,
  );
}
