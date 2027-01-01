'use client';

import { Action, HeadlineFigure, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { ChartKeys, SplitBar } from '@/components/ScreenKitCharts';
import { Chips } from '@/components/ScreenKitForms';
import { atLeast, oneOf, useKeptChoice } from '@/components/use-kept-choice';
import { TryAgain } from '@/components/TryAgain';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { useBookSymbols } from '@/components/briefing/useDeviceSymbols';
import { useOpenedRow } from '@/components/data/useOpenedRow';
import { Beside, OPENED_COLUMN, useBeside } from '@/components/radar/Beside';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { useRowCloses, type RowPrice } from '@/components/radar/useRowCloses';
import type { BriefingBook } from '@/lib/updates/book';
import type { LiveFiling, LiveFilingsBoard } from '@/lib/sec/filings-live';
import { accessionFromUrl } from '@/lib/sec/filing-accession';
import { withWeekday } from '@/lib/local-day';
import { FilingRow } from './FilingRow';
import { OpenedFiling } from './OpenedFiling';
import { KINDS, kindOf } from './filing-kinds';

const names = new Map<string, string>(SCANNED_NAMES);
function companyLabel(symbol: string) {
  const name = names.get(symbol);
  return name ? `${name} (${symbol})` : symbol;
}

const FIRST = 15;
const STEP = 15;
const keptKind = oneOf<string>(['', 'results', 'annual', 'mine']);

/** What a chip that finds nothing says. */
const NONE: Record<string, string> = { mine: 'No filings for your companies', results: 'No results filed', annual: 'No annual reports filed' };

/** Which of the two lists were not read in full. */
export interface Unchecked {
  summaries: boolean;
  comparisons: boolean;
}

const uncheckedWords = ({ summaries, comparisons }: Unchecked) => `Lyra could not check for ${[summaries ? 'summaries' : '', comparisons ? 'what changed in reports' : ''].filter(Boolean).join(' or ')}.`;

/** One row's own name. GOOGL and GOOG are one company, so SEC's one filing is listed under each ticker: the name needs both. */
const filingId = (filing: LiveFiling) => `${filing.symbol}:${accessionFromUrl(filing.url) ?? filing.url}`;

/**
 * What the scanned companies filed with SEC in the last 30 days (row 524), as explore-filings-v3.html draws it: the
 * count over a bar split by kind, four chips, then a card a day whose rows lead with the company, its price and the
 * day's move. On a phone a row opens the filing on SEC EDGAR, or its page in Lyra where a checked
 * summary (migration 117) or a comparison with the report a year before (migration 173) is stored. On a laptop it opens beside the list, with what the price has done since. Nothing is summarised or
 * invented here.
 */
export function LiveFilingsSection({
  board,
  book,
  summarised = [],
  compared = [],
  unchecked,
  groups = {},
  read,
  prices = {},
}: {
  board: LiveFilingsBoard;
  book?: BriefingBook;
  /** The accessions with a stored, checked summary. */
  summarised?: string[];
  /** The accessions of the reports set against the one a year before. */
  compared?: string[];
  /** Said once above the list: a row with no page in Lyra may have one. */
  unchecked?: Unchecked;
  /** Each scanned name's group, for the opened filing's second line: "AMAT · Applied Materials · Semiconductors". */
  groups?: Record<string, string>;
  /** When the list was read, in the reader's zone: "5:35pm, 13 Dec". */
  read?: string;
  /** Each company's price and move from the scan. A company with none shows its last close. */
  prices?: Record<string, RowPrice>;
}) {
  const hasSummary = new Set(summarised);
  const hasComparison = new Set(compared);
  const pagesOf = (filing: LiveFiling) => {
    const accession = accessionFromUrl(filing.url);
    const page = `/filings/${accession}`;
    return {
      summary: accession && hasSummary.has(accession) ? page : null,
      changes: accession && hasComparison.has(accession) ? `${page}/changes` : null,
      inLyra: accession && (hasSummary.has(accession) || hasComparison.has(accession)) ? page : null,
    };
  };
  const symbols = useBookSymbols(book);
  // Kept with the page's place in history, so Back from a filing's own page finds the list as it was left. An opened
  // filing writes its own entry: the choices are put on it on the next draw.
  const [selected, setSelected] = useKeptChoice<string>('filings.kind', '', keptKind);
  const [shown, setShown] = useKeptChoice('filings.shown', FIRST, atLeast(FIRST));
  const beside = useBeside();
  // The rows on screen are known only once the open one is, so the hook is given them through this list.
  const onScreen: string[] = [];
  const { opened, open, close, list, view } = useOpenedRow(beside, onScreen);

  const every = [...board.rows, ...(board.older ?? [])];
  const total = board.total ?? every.length;
  const unresolved = (board.unclear?.length ?? 0) + (board.notListed?.length ?? 0);
  const linked = Math.max(0, board.read - unresolved);
  const incomplete = board.pending > 0 || unresolved > 0;
  const partial = incomplete || Boolean(board.conflicting?.length);
  // A board can count more filings than it carries. What is said of the list is then said of the newest ones only.
  const capped = total > every.length;
  const counts = KINDS.map((look) => ({ ...look, count: every.filter((filing) => kindOf(filing).kind === look.kind).length })).filter(({ count }) => count > 0);
  const options = [
    { value: '', label: 'All' },
    { value: 'results', label: 'Results' },
    { value: 'annual', label: 'Annual' },
    ...(symbols.length ? [{ value: 'mine', label: 'Yours' }] : []),
  ];
  const chip = options.some((o) => o.value === selected) ? selected : '';
  const visible = every.filter((filing) => {
    if (chip === 'mine') return symbols.includes(filing.symbol);
    return !chip || kindOf(filing).kind === chip;
  });
  const openFiling = opened ? every.find((filing) => filingId(filing) === opened) : undefined;
  // A filing opened by its address is on the list beside it, however far down it is.
  const listed = visible.slice(0, Math.max(shown, visible.findIndex((filing) => filingId(filing) === opened) + 1));
  onScreen.push(...listed.map(filingId));
  const days = new Map<string, LiveFiling[]>();
  for (const filing of listed) days.set(filing.filed, [...(days.get(filing.filed) ?? []), filing]);

  const closes = useRowCloses(listed.flatMap(({ symbol }) => (prices[symbol] ? [] : [symbol])));
  const priceOf = (symbol: string) => prices[symbol] ?? closes.rows[symbol]?.price;
  const source = [read ? `Filings: SEC EDGAR, read ${read}` : 'Filings: SEC EDGAR', listed.some(({ symbol }) => priceOf(symbol)) ? 'Prices: Yahoo Finance' : ''].filter(Boolean).join(' · ');
  const openedPages = openFiling ? pagesOf(openFiling) : null;
  const openedView = (className?: string) =>
    openFiling ? <OpenedFiling key={opened} filing={openFiling} group={groups[openFiling.symbol]} summary={openedPages?.summary} changes={openedPages?.changes} onBack={close} view={view} className={className} /> : null;

  if (board.unavailable) {
    // Nothing was kept from an earlier read, so nothing is shown in its place.
    return (
      <section className="space-y-[12px]" aria-label="Recent filings · SEC EDGAR">
        <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
        <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>
        <SourceLine words="Filings: SEC EDGAR, no earlier read kept" />
      </section>
    );
  }

  return (
    <section className="space-y-[12px]" aria-label="Recent filings · SEC EDGAR">
      {openFiling && !beside ? openedView() : (
        <Beside opened={beside ? openedView(OPENED_COLUMN) : null}>
          <div role="status" className="terminal-panel grid gap-[8px] rounded-panel p-[16px]">
            <div className="grid gap-[8px]">
              {total > 0 ? (
                <HeadlineFigure
                  label="Filed in the last 30 days"
                  value={String(total)}
                  note={capped ? `Newest ${every.length} shown` : 'Newest first'}
                />
              ) : (
                <h2 className="text-lg font-semibold leading-snug text-ink">
                  {partial ? 'No confirmed filings in the past 30 days' : 'No matching filings in the past 30 days'}
                </h2>
              )}
              {incomplete && (
                <p className="text-sub text-ink-2">
                  {linked} of {board.read + board.pending} tickers matched
                  {board.pending > 0 ? ' · ' + board.pending + ' pending' : ''}
                  {unresolved > 0 ? ' · ' + unresolved + ' unmatched' : ''}
                </p>
              )}
              {board.conflicting?.length ? (
                <p className="text-sub text-ink-2">
                  We left out conflicting SEC records for {board.conflicting.map(companyLabel).join(', ')}.
                </p>
              ) : null}
              {board.pending > 0 && <p className="text-sub text-ink-2">Check again in a minute.</p>}
            </div>
            {/* The parts add up to the figure over them, or there is no bar. */}
            {counts.length > 0 && !capped ? (
              <div className="grid gap-[8px]">
                <SplitBar parts={counts.map(({ name, count, slot }) => ({ name, share: count, tone: slot }))} label={counts.map(({ name, count }) => `${name} ${count}`).join(', ')} />
                <ChartKeys label="Filings by kind" keys={counts.map(({ name, count, slot }) => ({ name, value: String(count), slot }))} />
              </div>
            ) : null}
            <details className="border-t border-line text-sub text-ink-2">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold text-accent">What’s included</summary>
              <div className="grid gap-2">
                <p>Lyra counts annual and quarterly reports, company updates and registration statements.</p>
                <p>We exclude amendments such as 10-K/A and 10-Q/A.</p>
                {board.amended?.length ? <p>Filed an amendment in the last 30 days: {board.amended.map(companyLabel).join(', ')}.</p> : null}
                <p>We count each filing once per ticker.</p>
                <p>A company with two share classes can appear twice.</p>
              </div>
            </details>
          </div>
          {every.length > 0 ? (
            <Chips label="Show filings" options={options} value={chip} onChange={(value) => { setSelected(value); setShown(FIRST); }} />
          ) : null}
          {every.length > 0 && (unchecked?.summaries || unchecked?.comparisons) ? (
            <div className="space-y-[8px]">
              <Notice kind="caution" headline={uncheckedWords(unchecked)} lines={['Some may be missing from this list.', 'The links to SEC EDGAR still work.']} />
              <TryAgain />
            </div>
          ) : null}
          {every.length === 0 ? null : visible.length === 0 ? (
            <Notice
              headline={partial ? (capped ? `No matches in the newest ${every.length} filings available so far.` : 'No matches in the filings checked so far.') : `${NONE[chip]} ${capped ? `in the newest ${every.length}` : 'in the last 30 days'}.`}
              lines={chip === 'mine' ? ['Only the companies Lyra scans are listed here.'] : undefined}
            />
          ) : (
            <div ref={list} className="space-y-3">
              {Array.from(days, ([day, filings]) => (
                <ListCard key={day} title={withWeekday(day)}>
                  {filings.map((filing) => {
                    const id = filingId(filing);
                    const { inLyra } = pagesOf(filing);
                    return (
                      <FilingRow
                        key={id}
                        filing={filing}
                        price={priceOf(filing.symbol)}
                        href={inLyra ?? filing.url}
                        external={!beside && !inLyra}
                        onOpen={beside ? () => open(id) : undefined}
                        picked={beside && id === opened}
                      />
                    );
                  })}
                </ListCard>
              ))}
            </div>
          )}
          {visible.length > listed.length ? <Action quiet wide onClick={() => setShown(listed.length + STEP)}>Show older</Action> : null}
          {board.unclear?.length ? (
            <p className="px-1 text-xs leading-relaxed text-ink-3">We couldn’t verify which company filed under {board.unclear.join(', ')}.</p>
          ) : null}
          {board.notListed?.length ? (
            <p className="text-small text-ink-3">No SEC ticker match for {board.notListed.join(', ')}.</p>
          ) : null}
          {closes.status === 'failed' ? (
            <div>
              <p role="status" className="text-xs text-ink-3">{listed.some(({ symbol }) => priceOf(symbol)) ? 'Some prices could not be read just now.' : 'Prices could not be read just now.'}</p>
              <RetryPrices again={closes.again} />
            </div>
          ) : null}
          <SourceLine source={source} />
        </Beside>
      )}
    </section>
  );
}
