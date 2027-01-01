'use client';

import { useState, type MouseEvent } from 'react';
import { Chips, SpanSwitch } from '@/components/ScreenKitForms';
import { Action, GroupLabel, HeadlineFigure, ListCard, Notice, PlainRow, SourceLine, Tag, TickerRow } from '@/components/ScreenKit';
import { percentFromStart } from '@/components/ScreenKitCharts';
import { PriceChart } from '@/components/ScreenKitPrice';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { Sentences } from '@/components/Sentences';
import { oneOf, onOrOff, useKeptChoice } from '@/components/use-kept-choice';
import { TryAgain } from '@/components/TryAgain';
import { BiggestMove } from '@/components/commodities/BiggestMove';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { COMMODITIES, commodityBySlug, commoditySlug, IMF_PRICES_URL, MONTHLY_SERIES, type Commodity } from '@/lib/commodities';
import { formatSessionDay, formatSharePrice, formatSignedPercent, formatWholeMoney, roundsToNothing } from '@/lib/format';
import { periodLabel } from '@/lib/economy/period';
import { lineSpanWords, noYear } from '@/lib/local-day';
import { opensBeside, useBeside } from '@/lib/open-beside';
import type { CommodityPrice } from '@/lib/world/commodity-prices';
import { changeOverLine, footDaysOf, inPeriod, periodsOf, type ClosesLine, type Period } from '@/lib/world/line-span';
import type { MonthlyPrice, MonthlyPrices } from '@/lib/world/monthly-prices';

/**
 * Commodities as explore-commodities-v3.html draws it: a material with a daily price is a tile, with its line for the
 * month, its price and its move; one without is a row with where it comes from. Each opens its own page. On a laptop
 * a tile's chart shows beside the list first, with a button to the page.
 * A price is the last recorded close of the material's future. A material with no future shows the IMF's
 * average for a month, named as one and with no day's move; one with neither shows no figure.
 */

const groups = ['All', 'AI build-out', 'Metals', 'Energy'] as const;
const keptGroup = oneOf(groups);
const keptPeriod = oneOf<Period>(['1M', '3M', 'Max']);
const energy = new Set(['Crude oil', 'Natural gas', 'Uranium']);
/** The drawing's own order leads; the rest keep the catalogue's. */
const LEADS = ['Gold', 'Crude oil', 'Copper', 'Uranium', 'Natural gas', 'Lithium'];
const place = (name: string) => (LEADS.includes(name) ? LEADS.indexOf(name) : LEADS.length);
const LISTED = [...COMMODITIES].sort((a, b) => place(a.name) - place(b.name));
/** Rows shown before "Show all". */
const FIRST = 5;

/** Whole dollars from a thousand up, cents under it: "US$4,512", "US$58.12". */
export const commodityPrice = (price: number) => (price >= 1000 ? formatWholeMoney(price, 'USD') : formatSharePrice(price, 'USD'));
const toneOf = (pct: number | null) => (pct === null || roundsToNothing(pct) ? 'flat' : pct > 0 ? 'up' : 'down');
const hrefOf = (name: string) => `/commodities/${commoditySlug(name)}`;
/** The newest close among the prices shown, for the source line. */
const newestSession = (prices: Record<string, CommodityPrice>) =>
  Object.values(prices)
    .map((price) => price.session)
    .sort()
    .pop();

/** "November", for a month written "2026-11". */
const monthName = (month: string) => periodLabel(month).split(' ')[0]!;
/** The IMF's month before the one priced, for "+1.4% on October". */
const monthBefore = (month: string) => {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return monthName(number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`);
};
/** "per pound", or "per tonne of lithium metal" where the price is for one form of the material. */
const unitOf = (average: MonthlyPrice) => `per ${average.per}${average.product ? ` of ${average.product}` : ''}`;
const monthlyOf = (read?: MonthlyPrices): Record<string, MonthlyPrice> => (read?.status === 'ok' ? read.prices : {});

/** Names the monthly dataset and links it, wherever its figures are shown. */
function MonthlySource({ label }: { label: string }) {
  return (
    <p className="text-xs leading-relaxed text-ink-3">
      {label}:{' '}
      <a href={IMF_PRICES_URL} target="_blank" rel="noopener noreferrer" className="inline-block py-[calc((44px-1lh)/2)] -my-[calc((44px-1lh)/2)] text-blue-info underline underline-offset-2 hover:text-ink">
        International Monetary Fund, Primary Commodity Prices
      </a>
    </p>
  );
}

/** The drawing's "Could not load": one red notice, Try again, and nothing that could be out of date. */
export function CommoditiesFailed() {
  return (
    <section className="space-y-[12px]">
      <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
      <TryAgain />
      <SourceLine words="Prices: Yahoo Finance, recorded by Lyra" />
    </section>
  );
}

/** A scanned company on a supply-chain link that uses the material: the row leads with its price and move. */
export interface ExposedRow {
  symbol: string;
  /** "Fluence Energy · Grid storage and batteries" */
  company: string;
  price: string;
  /** The day's move, written out ("+1.2%"). Absent when it was not read: never "+0.0%". */
  move?: string;
  tone: 'up' | 'down' | 'flat';
}

/** The first and last day of a line, or null for one that cannot be drawn. */
const endsOf = (line?: ClosesLine) => (line && line.days.length > 1 ? { from: line.days[0]!, to: line.days[line.days.length - 1]! } : null);

function tileOf(name: string, price: CommodityPrice, line: ClosesLine | undefined, newest: string | undefined): SeriesTile {
  const since = line ? changeOverLine(line) : null;
  const ends = endsOf(line);
  const shown = commodityPrice(price.price);
  const day = price.dayPct === null ? undefined : formatSignedPercent(price.dayPct);
  return {
    name,
    since: since === null ? undefined : formatSignedPercent(since),
    sinceTone: toneOf(since),
    values: ends && line ? percentFromStart(line.closes) : undefined,
    price: shown,
    day,
    dayTone: toneOf(price.dayPct),
    // The card's source line gives the newest close; a price from an earlier one says so itself.
    note: price.session === newest ? undefined : `Close ${formatSessionDay(price.session)}`,
    said: [
      `${name}: ${shown} per ${price.per} at the close ${formatSessionDay(price.session)}`,
      day ? `${day} since the close before` : '',
      since !== null && ends ? `${formatSignedPercent(since)} since ${noYear(ends.from)}` : '',
    ]
      .filter(Boolean)
      .join(', '),
    href: hrefOf(name),
  };
}

/**
 * A material's price with its chart: the figure, the periods its record covers, and the line in percent from where
 * the period starts. `named` is for the chart beside the list, where no page heading says which material it is.
 */
function PriceCard({ name, price, line, named = false }: { name: string; price: CommodityPrice; line?: ClosesLine; named?: boolean }) {
  // Kept with the page's place in history, so Back finds the chart on the period left. One chart is drawn a page.
  const [wanted, setWanted] = useKeptChoice<Period>('commodity.period', '3M', keptPeriod);
  const periods = line ? periodsOf(line) : [];
  const period = periods.includes(wanted) ? wanted : periods[periods.length - 1];
  const drawn = line && period ? inPeriod(line, period) : null;
  const points = drawn ? percentFromStart(drawn.closes).flatMap((value) => value ?? []) : [];
  const marks = points.length > 1 ? priceMarks(Math.min(...points), Math.max(...points)) : [];
  // The money moved is the last recorded close against the one before, so only where the line ends on the price shown.
  const [before, last] = (line?.closes ?? []).slice(-2);
  const moved = before !== undefined && last === price.price ? last - before : null;
  const pct = price.dayPct === null ? null : formatSignedPercent(price.dayPct);
  // Under a cent the money prints as nought beside a percent that is not, so the percent stands alone.
  const money = moved === null ? '' : formatSharePrice(moved, 'USD');
  const change = pct === null ? undefined : `${/[1-9]/.test(money) ? `${moved! > 0 ? '+' : ''}${money} (${pct})` : pct} since the close before`;
  return (
    <section aria-label={`${name} price`} className="terminal-panel rounded-panel p-[16px]">
      <HeadlineFigure
        label={named ? `${name}, price per ${price.per}` : `Price per ${price.per}`}
        value={commodityPrice(price.price)}
        // The move is against the recorded close before, which is the day before only when no day was missed.
        change={change}
        tone={toneOf(price.dayPct)}
        note={`Yahoo Finance futures, US dollars · At the close ${formatSessionDay(price.session)}`}
      />
      {drawn && marks.length > 1 ? (
        <>
          {periods.length > 1 && period ? (
            <div className="mt-[8px]">
              <SpanSwitch label={`Period for ${name}`} value={period} onChange={setWanted} options={periods.map((value) => ({ value, label: value }))} />
            </div>
          ) : null}
          <div className="mt-[8px]">
            <PriceChart
              points={points}
              marks={marks}
              markWords={(mark) => `${mark > 0 ? '+' : ''}${markWords(mark, marks)}%`}
              days={footDaysOf(drawn)}
              label={`${name}, from ${commodityPrice(drawn.closes[0]!)} on ${formatSessionDay(drawn.days[0])} to ${commodityPrice(drawn.closes[drawn.closes.length - 1]!)} on ${formatSessionDay(drawn.days[drawn.days.length - 1])}`}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}

export function CommoditiesCard({
  prices = {},
  monthly,
  lines = {},
}: {
  prices?: Record<string, CommodityPrice>;
  monthly?: MonthlyPrices;
  /** Recorded closes by material name, for the tiles and the chart beside them. */
  lines?: Record<string, ClosesLine>;
}) {
  const averages = monthlyOf(monthly);
  // Both kept with the page's place in history, so Back from a material's page finds the list as it was left.
  const [group, setGroup] = useKeptChoice<(typeof groups)[number]>('commodities.group', 'All', keptGroup);
  const [all, setAll] = useKeptChoice('commodities.all', false, onOrOff);
  const [opened, setOpened] = useState<string | null>(null);
  const materials = LISTED.filter((item) => {
    if (group === 'All') return true;
    if (group === 'AI build-out') return item.ai;
    return group === 'Energy' ? energy.has(item.name) : !energy.has(item.name);
  });
  const daily = materials.filter(({ name }) => prices[name]);
  const byMonth = materials.filter(({ name }) => !prices[name] && averages[name]);
  const without = materials.filter(({ name }) => !prices[name] && !averages[name]);
  const shown = all ? without : without.slice(0, FIRST);
  const session = newestSession(prices);

  // Each tile's line is the last month of its record, or all of a shorter one.
  const months: Record<string, ClosesLine> = {};
  for (const { name } of daily) {
    const line = lines[name];
    if (line) months[name] = inPeriod(line, '1M');
  }
  const spans = daily.flatMap(({ name }) => endsOf(months[name]) ?? []);
  // Lines on the same days say them once, over the tiles. Where one starts later, each says its own.
  const together = spans.every(({ from, to }) => from === spans[0]!.from && to === spans[0]!.to);
  const span = together && spans[0] ? lineSpanWords(spans[0].from, spans[0].to) : null;

  // On a laptop the list has one chart beside it: the tile last picked, or the first with a line.
  const charted = daily.filter(({ name }) => endsOf(lines[name]));
  const beside = charted.find(({ name }) => name === opened) ?? charted[0];
  // A tile is marked as the one showing only where the chart is on the screen: a phone draws none beside the list.
  const onScreen = useBeside();
  const openBeside = (event: MouseEvent) => {
    const href = (event.target as Element).closest('a')?.getAttribute('href') ?? '';
    const material = href.startsWith('/commodities/') ? commodityBySlug(href.slice('/commodities/'.length)) : undefined;
    // A material with no line has nothing to show beside the list, so its link goes to its page.
    if (!material || !charted.includes(material) || !opensBeside(event)) return;
    event.preventDefault();
    setOpened(material.name);
  };

  return (
    <section className="space-y-[12px]">
      {/* The finding leads, of every material whatever the chips show. Nothing is drawn where no close has a move. */}
      <BiggestMove names={LISTED.map((material) => material.name)} prices={prices} />
      <Chips
        label="Materials"
        oneRow
        value={group}
        onChange={setGroup}
        options={groups.map((value) => ({ value, label: value === 'All' ? `All ${COMMODITIES.length}` : value }))}
      />
      <div className={`grid min-w-0 gap-[12px] ${beside ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]' : ''}`}>
        <div className="grid min-w-0 gap-[12px]">
          {daily.length > 0 ? (
            <section aria-label="Daily prices" className="terminal-panel rounded-panel p-[16px]" onClickCapture={openBeside}>
              <h2 className="text-body font-[650] text-ink">{`${daily.length} of ${materials.length} ${daily.length === 1 ? 'has' : 'have'} a daily price`}</h2>
              <p className="mt-[2px] text-sub text-ink-2">
                <Sentences plain headline={span ? `Lines run ${span}.` : 'The last figure is the move since the close before.'} lines={span ? ['The last figure is the move since the close before.'] : []} />
              </p>
              <div className="mt-[12px]">
                <SeriesTiles
                  label="Materials with a daily price"
                  tiles={daily.map(({ name }) => {
                    const ends = endsOf(months[name]);
                    return { ...tileOf(name, prices[name]!, months[name], session), days: together || !ends ? undefined : ends, picked: onScreen && name === beside?.name };
                  })}
                />
              </div>
            </section>
          ) : null}
          {byMonth.length > 0 ? (
            <ListCard title="Priced by the month" sub="An average for the month, in US dollars">
              {byMonth.map(({ name, from }) => {
                const average = averages[name]!;
                return <PlainRow key={name} tall name={name} second={`${from} · ${periodLabel(average.month)} average, ${unitOf(average)}`} value={commodityPrice(average.price)} href={hrefOf(name)} />;
              })}
            </ListCard>
          ) : null}
          {without.length > 0 ? (
            <ListCard title="No price yet" sub="Where each comes from" foot={monthly?.status === 'failed' ? ['Monthly averages did not load.'] : undefined}>
              {shown.map(({ name, from }) => (
                <PlainRow key={name} tall name={name} second={from} href={hrefOf(name)} chevron />
              ))}
            </ListCard>
          ) : null}
          {without.length > FIRST && !all ? (
            <Action quiet wide onClick={() => setAll(true)}>
              {`Show all ${without.length}`}
            </Action>
          ) : null}
        </div>
        {beside ? (
          // Only from 1280: on a phone the tile opens the material's own page, which draws this chart.
          <div className="hidden min-w-0 gap-[12px] xl:grid" data-beside={beside.name}>
            <PriceCard key={beside.name} named name={beside.name} price={prices[beside.name]!} line={lines[beside.name]} />
            <Action quiet wide href={hrefOf(beside.name)}>{`Open ${beside.name.toLowerCase()}`}</Action>
          </div>
        ) : null}
      </div>
      {byMonth.length > 0 ? <MonthlySource label="Monthly averages" /> : null}
      <SourceLine words={`${session ? `Prices: Yahoo Finance futures, in US dollars, at the close ${formatSessionDay(session)} · ` : ''}Source countries are reference data`} />
    </section>
  );
}

/**
 * A commodity opened, as the drawing's third frame: its price and chart where there is one, where it comes from, and
 * the scanned companies that sit on a supply-chain link using it. The page's heading names it and carries its line of
 * commentary, which the source line here calls a sample.
 */
export function CommodityOpened({
  commodity,
  price,
  line,
  monthly,
  daily = 0,
  companies,
  pricedBy,
  scanUnread = false,
}: {
  commodity: Commodity;
  price?: CommodityPrice;
  /** Its recorded closes, oldest first. */
  line?: ClosesLine;
  /** The monthly averages, for a material with no recorded close. */
  monthly?: MonthlyPrices;
  /** How many materials have a daily price, for one that has none. */
  daily?: number;
  companies: ExposedRow[];
  /** Whose prices the companies' are; left out for example rows. */
  pricedBy?: string;
  /** The scan could not be read, so which companies are scanned is not known: say so, never "none". */
  scanUnread?: boolean;
}) {
  // Kept with the page's place in history, so Back from a company's page finds every company still listed.
  const [all, setAll] = useKeptChoice('commodity.companies', false, onOrOff);
  const shown = all ? companies : companies.slice(0, FIRST);
  const average = price ? undefined : monthlyOf(monthly)[commodity.name];
  const unread = !price && monthly?.status === 'failed' && commodity.name in MONTHLY_SERIES;
  return (
    <section className="space-y-[12px]">
      {price ? (
        <PriceCard name={commodity.name} price={price} line={line} />
      ) : average ? (
        <div className="terminal-panel rounded-panel p-[16px]">
          <HeadlineFigure
            label={`Price ${unitOf(average)}`}
            value={commodityPrice(average.price)}
            change={average.monthPct === null ? undefined : `${formatSignedPercent(average.monthPct)} on ${monthBefore(average.month)}`}
            tone={toneOf(average.monthPct)}
            note={`US dollars · Average for ${periodLabel(average.month)}`}
          />
          <div className="mt-[4px]">
            <MonthlySource label="Source" />
          </div>
        </div>
      ) : unread ? (
        <Notice headline="The monthly price did not load." lines={['Try again in a minute.']} />
      ) : (
        <Notice headline={`No price for ${commodity.name.toLowerCase()} yet.`} lines={daily > 0 ? [`Lyra records a daily price for ${daily} of ${COMMODITIES.length}.`] : []} />
      )}
      <section aria-label="Where it comes from" className="terminal-panel rounded-panel px-[16px] pb-[4px] pt-[12px]">
        <h2 className="text-body font-[650] text-ink">Where it comes from</h2>
        <ul aria-label="Source countries" className="flex flex-wrap gap-[8px] pb-[8px] pt-[8px]">
          {commodity.from.split(' · ').map((country) => (
            <li key={country}><Tag kind="plain">{country}</Tag></li>
          ))}
        </ul>
        {commodity.ai ? (
          <ul className="border-t border-line">
            <PlainRow tall name="Tied to the AI build-out" href="/supply-chain" chevron />
          </ul>
        ) : null}
      </section>
      {scanUnread ? <Notice headline="Scanned companies did not load." lines={['Try again in a minute.']} /> : null}
      {companies.length > 0 ? (
        <>
          <GroupLabel>Scanned companies exposed</GroupLabel>
          <ListCard label="Scanned companies exposed">
            {shown.map((row) => (
              <TickerRow key={row.symbol} symbol={row.symbol} company={row.company} value={row.price} sub={row.move} subTone={row.tone} href={`/tickers/${row.symbol}`} prefetch={false} />
            ))}
          </ListCard>
          {companies.length > FIRST && !all ? (
            <Action quiet wide onClick={() => setAll(true)}>
              {`Show all ${companies.length}`}
            </Action>
          ) : null}
        </>
      ) : null}
      <SourceLine words={`The line under the name is sample commentary · ${companies.length > 0 ? `Companies come from Lyra's own supply-chain research, not from filings${pricedBy ? ` · Their prices: ${pricedBy}` : ''}` : 'Source countries are reference data'}`} />
    </section>
  );
}
