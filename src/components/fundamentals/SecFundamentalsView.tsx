'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { File as FiledReport } from 'lucide-react';
import { CompanyFiguresView } from '@/components/fundamentals/CompanyFiguresView';
import { QualityWords } from '@/components/fundamentals/QualityWords';
import { RANK_NAMES, RANKS, rankedBy, type FiledRow, type Rank, type RankName } from '@/components/fundamentals/company-figures';
import { useOpenedRow } from '@/components/data/useOpenedRow';
import { FALLBACK_ZONE, formatDay } from '@/components/LocalTime';
import { Beside, OPENED_COLUMN, useBeside } from '@/components/radar/Beside';
import { useRowCloses, type RowCloses } from '@/components/radar/useRowCloses';
import { Action, EmptyState, ListCard, SourceLine, TextAction, TickerRow } from '@/components/ScreenKit';
import { Chips, OpeningRow, PageHeader, Sheet } from '@/components/ScreenKitForms';
import { RowBar } from '@/components/ScreenKitPlan';
import { Sentences } from '@/components/Sentences';
import { noYear, withinTheWeek, withWeekday } from '@/lib/local-day';
import type { AnnualPeers } from '@/lib/sec/annual-peers';
import type { FundamentalsRow } from '@/lib/sec/read';

/** The list opens on this many companies; Show more opens the rest (explore-fundamentals-v3.html). */
const FIRST = 4;

/** Alphabet lists two share classes with one set of figures: one row, and the company opened names both tickers. */
const SHARE_CLASSES: ReadonlyArray<readonly [string, string]> = [['GOOGL', 'GOOG']];

const PAGE = 'mx-auto max-w-3xl space-y-3 pb-28 xl:max-w-none xl:pb-6';

const names = (rows: FundamentalsRow[], state: FundamentalsRow['state']) => rows.filter((row) => row.state === state).map((row) => row.symbol);

/** "Wed close", or "23 Dec close" once Wednesday could be another one. Names that last closed on different days say neither. */
function closeWords(shown: RowCloses[]): string {
  const days = [...new Set(shown.map(({ to }) => to))];
  if (days.length !== 1) return 'last close';
  return `${withinTheWeek(days[0]!) ? withWeekday(days[0]!).split(' ')[0] : noYear(days[0]!)} close`;
}

/** The bar under a row: its figure against `full`, which no row on screen decides, so Show more never changes a bar above it. */
function RankBar({ value, full, moves }: { value: number; full: number; moves?: boolean }) {
  const tone = value < 0 ? 'negative' : !moves ? 'own' : value > 0 ? 'positive' : 'quiet';
  return <RowBar share={full > 0 ? Math.min(1, Math.abs(value) / full) : 0} tone={tone} />;
}

/**
 * Company figures, as explore-fundamentals-v3.html draws them: each name's latest annual figures from SEC EDGAR, in a
 * list that is its own bar chart. A chip picks the figure it is ranked by, and the bars follow. A row leads with the
 * price and the day's move, and opens to every figure: a view of its own on a phone, beside the list on a laptop. A
 * company that does not report a figure goes last and has no bar. Prices are public closes, asked for by ticker once
 * the page is up; no price ratio is worked out from them.
 */
export function SecFundamentalsView({ rows, industries = {}, industryPeers = {} }: { rows: FundamentalsRow[]; industries?: Record<string, string>; industryPeers?: Record<string, AnnualPeers | null> }) {
  const [by, setBy] = useState<RankName>('revenue');
  const [more, setMore] = useState(false);
  const [explained, setExplained] = useState(false);
  // The second class of a pair is left out when the first has figures, and the first names both.
  const [shown, tickers] = useMemo(() => {
    const ok = new Set(rows.filter((row) => row.state === 'ok').map((row) => row.symbol));
    const pairs = SHARE_CLASSES.filter(([first, second]) => ok.has(first) && ok.has(second));
    const label: Record<string, string> = Object.fromEntries(pairs.map(([first, second]) => [first, `${first}, ${second}`]));
    const joined = rows
      .filter((row) => !pairs.some(([, second]) => row.symbol === second))
      // The joined row is the company, not the one class: "Alphabet", never "Alphabet Class A".
      .map((row) => (label[row.symbol] ? { ...row, name: row.name.replace(/ Class [A-Z]$/, '') } : row));
    return [joined, label];
  }, [rows]);
  // The first paint is Sydney time on server and browser; then the reader's own zone.
  const [zone, setZone] = useState(FALLBACK_ZONE);
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_ZONE), []);

  const rank: Rank = RANKS[by];
  const ranked = useMemo(() => rankedBy(shown.filter((row): row is FiledRow => row.state === 'ok'), rank), [shown, rank]);
  // A margin is a share of 100% and quality a score out of 80, so a full bar means that. Revenue and growth have no end.
  const full = rank.end ?? Math.max(0, ...ranked.map((row) => Math.abs(rank.value(row) ?? 0)));

  const beside = useBeside();
  // The rows on screen are known only once the open one is, so the hook is given them through this list.
  const listed: string[] = [];
  const { opened, open, close, list, view } = useOpenedRow(beside, listed);
  const openRow = opened ? ranked.find((row) => row.symbol === opened) : undefined;
  // A company opened by its address, or ranked lower by another chip, is still on the list beside it.
  const all = more || (openRow !== undefined && ranked.indexOf(openRow) >= FIRST);
  const onScreen = all ? ranked : ranked.slice(0, FIRST);
  listed.push(...onScreen.map((row) => row.symbol));
  const prices = useRowCloses(listed);
  const page = useRef<HTMLDivElement>(null);
  // The button goes away while it reads, so focus moves to the page: a keyboard is not sent back to the top.
  const readPrices = () => {
    page.current?.focus({ preventScroll: true });
    prices.again?.();
  };

  const explain = (
    <Sheet open={explained} title="How quality is worked out" onClose={() => setExplained(false)}>
      <QualityWords />
    </Sheet>
  );
  const company = (className: string) => openRow && (
    <CompanyFiguresView
      row={openRow}
      tickers={tickers[openRow.symbol] ?? openRow.symbol}
      industry={industries[openRow.symbol]}
      peers={industryPeers[openRow.symbol] ?? null}
      zone={zone}
      onBack={close}
      onExplain={() => setExplained(true)}
      view={view}
      className={className}
    />
  );
  if (openRow && !beside) {
    return (
      <>
        {company('mx-auto max-w-3xl pb-28 xl:pb-6')}
        {explain}
      </>
    );
  }

  const [none, failed, pending, unclear] = [names(shown, 'none'), names(shown, 'failed'), names(shown, 'pending'), names(shown, 'unclear')];
  const oldestRead = ranked.map((row) => row.readAt).sort()[0] ?? null;
  const oneReadDay = oldestRead !== null && ranked.every((row) => formatDay(row.readAt, zone) === formatDay(oldestRead, zone));
  const priced = listed.flatMap((symbol) => prices.rows[symbol] ?? []);
  const source = [
    `Figures: SEC EDGAR, each company's latest yearly report, in US dollars${oldestRead ? `, read ${formatDay(oldestRead, zone)}${oneReadDay ? '' : ' or later'}` : ''}`,
    priced.length ? `Prices: Yahoo Finance, ${closeWords(priced)}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div data-follows-text ref={page} tabIndex={-1} className={`${PAGE} outline-none`}>
      <PageHeader title="Company figures" sub="Latest annual figures, as filed" backHref="/" />
      <Chips oneRow label="Rank companies by" value={by} options={RANK_NAMES.map((name) => ({ value: name, label: RANKS[name].chip }))} onChange={setBy} />
      <Beside opened={company(OPENED_COLUMN)}>
        {ranked.length ? (
          <div ref={list} className="space-y-3">
            <p className="sr-only" role="status">{rank.chip} · Highest first</p>
            <ListCard title={rank.title} sub={rank.bars}>
              {onScreen.map((row) => {
                const value = rank.value(row);
                const price = prices.rows[row.symbol]?.price;
                return (
                  <TickerRow
                    key={row.symbol}
                    symbol={row.symbol}
                    note={<span className="block text-xs text-ink-3">{rank.line(row)}</span>}
                    value={price?.value}
                    sub={price?.sub}
                    subTone={price?.tone ?? 'flat'}
                    below={value === null ? undefined : <RankBar value={value} full={full} moves={rank.moves} />}
                    picked={row.symbol === openRow?.symbol}
                    onOpen={() => open(row.symbol)}
                  />
                );
              })}
            </ListCard>
            {!all && ranked.length > FIRST ? <Action quiet wide onClick={() => setMore(true)}>Show more</Action> : null}
          </div>
        ) : !failed.length && !pending.length ? (
          <section className="terminal-panel rounded-panel"><EmptyState icon={FiledReport} group="research" line="No company has filed a full year yet" /></section>
        ) : null}

        {/* A read that failed or has not happened is said on the page; the rest is one tap deeper. */}
        {failed.length || pending.length || prices.status === 'failed' ? (
          <div className="space-y-1 text-xs leading-relaxed text-ink-3">
            {prices.status === 'failed' ? <p role="status">{priced.length > 0 ? 'Some prices could not be read just now.' : 'Prices could not be read just now.'}</p> : null}
            {prices.again ? <TextAction label="Try again" ariaLabel="Try again to read the prices" onClick={readPrices} /> : null}
            {failed.length ? <p>Data unavailable - SEC did not answer for: {failed.join(', ')}.</p> : null}
            {pending.length ? <p><Sentences plain headline={`Not read yet: ${pending.join(', ')}.`} lines={['Reload in a minute.']} /></p> : null}
          </div>
        ) : null}

        <SourceLine source={source} />

        {/* Not in the drawing: what the score is, for the Quality chip, and the names that have no figures to rank. */}
        <ListCard label="About these figures">
          <OpeningRow name="How quality is worked out"><QualityWords /></OpeningRow>
          {none.length ? (
            <OpeningRow name="Names without figures">
              <p className="text-sub leading-relaxed text-ink-2">No recent US-dollar annual figures at SEC for: {none.join(', ')}.</p>
            </OpeningRow>
          ) : null}
          {unclear.length ? (
            <OpeningRow name="Tickers the SEC does not tie to one company">
              <p className="text-sub leading-relaxed text-ink-2">The SEC lists each of these for two companies, or answered with another company&apos;s file, so Lyra shows no figures for them: {unclear.join(', ')}.</p>
            </OpeningRow>
          ) : null}
        </ListCard>
      </Beside>
      {explain}
    </div>
  );
}
