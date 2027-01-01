'use client';

import Link from 'next/link';
import { Fragment, useEffect, useMemo, useState, type RefObject } from 'react';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { ListingPriceCard } from '@/components/ipos/ListingPrice';
import { LEAST_CLOSES, closesSoFar } from '@/components/ipos/listing-run';
import { useListingRuns, type ListingRuns } from '@/components/ipos/useListingRuns';
import { Beside, OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { rowCloses } from '@/components/radar/useRowCloses';
import { DEFAULT_DAY_ZONE, localDayIso, noYear, writtenDay } from '@/lib/local-day';
import { todayHere } from '@/lib/today-here';
import { deviceTimezone } from '@/lib/timezone';
import { SourceFavicon } from '@/components/SourceFavicon';
import { DataMark } from '@/components/phone/DataLabel';
import { Action, HeadlineFigure, ICON, ListCard, Notice, PlainRow, SourceLine, TickerRow } from '@/components/ScreenKit';
import { ChartKeys, DatesLine, HoldingTiles, percentFromStart, type HoldingTile } from '@/components/ScreenKitCharts';
import { ChoiceList, OpeningRow, PageHeader, Segmented, Sheet } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { ArrowUpDown, CalendarX } from 'lucide-react';
import { TableHeading, sortedTableRows, useTableSort } from '@/components/tables/heading';
import { oneOf, onOrOff, useKeptChoice, type Fit } from '@/components/use-kept-choice';
import {
  compareIpoDates,
  hasListingDay,
  ipoCategoryLabel,
  isSpacUnit,
  ipoStatusClass,
  ipoStatusLabel,
  listingDayWords,
  listingRows,
  offerPriceLabel,
  type IpoCompany,
  type IpoCategory,
  type IpoStatus,
} from '@/lib/ipos';
import type { IpoSource } from '@/lib/ipos-live';
import { formatCurrency, formatSignedPercent, formatPercent, toneClass } from '@/lib/format';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

interface IpoFace {
  label: string;
  value: string;
  detail: string;
  ending?: string;
  tone: string;
}

function IpoFaceBlock({ face }: { face: IpoFace }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-[0.08em] text-ink-3">{face.label}</p>
      <p className={`mt-0.5 md:truncate font-mono text-sm font-semibold md:text-base ${face.tone}`}>{face.value}</p>
      <p className="mt-0.5 md:truncate text-xs text-ink-3">{face.detail}</p>
      {face.ending ? <p className="text-xs text-ink-3">{face.ending}</p> : null}
    </div>
  );
}

type SortKey = 'valuationUsdM' | 'proceedsUsdM' | 'returnSinceIpoPct' | 'revenueGrowthPct' | 'ipoDate';

/** What the list can be sorted by, as the phone's sheet and the table's menu each name it. */
const SORTS: { value: SortKey; label: string; menu: string }[] = [
  { value: 'returnSinceIpoPct', label: 'Return since listing', menu: 'Sort: Return' },
  { value: 'ipoDate', label: 'Newest first', menu: 'Sort: Date' },
  { value: 'valuationUsdM', label: 'Value at listing', menu: 'Sort: Valuation' },
  { value: 'proceedsUsdM', label: 'Amount raised', menu: 'Sort: Raised' },
  { value: 'revenueGrowthPct', label: 'Revenue growth', menu: 'Sort: Rev growth' },
];
const SORT_KEYS = SORTS.map(({ value }) => value);
/** What a kept choice may be: one the page offers. A sort can also be none, which is the page's own order. */
const keptSort: Fit<SortKey | null> = (kept) => (kept === null ? null : oneOf(SORT_KEYS)(kept));
const keptStatus = oneOf<IpoStatus | 'all'>(['all', 'recent', 'priced', 'upcoming', 'filed', 'unconfirmed']);
const keptTab = oneOf(['recent', 'upcoming'] as const);

function billions(usdM: number): string {
  // '-' for unmeasured - the live sync writes placeholder zeros which map to NaN, and
  // '$0.0B' read as a measured raise/valuation (2026-08-14 audit).
  if (!Number.isFinite(usdM)) return '-';
  return `$${(usdM / 1000).toFixed(1)}B`;
}
/** Sum of the known figures only; NaN (shown as '-') when none is known, never a $0.0B made of unknowns. */
function sumKnown(values: number[]): number {
  const known = values.filter((v) => Number.isFinite(v));
  return known.length ? known.reduce((a, b) => a + b, 0) : Number.NaN;
}

interface IpoExplorerProps {
  /** Server-fetched set: live Supabase rows when configured, bundled sample otherwise. */
  ipos: IpoCompany[];
  source: IpoSource;
  updatedAt: string | null;
}

/** A listing opens on its own page, as explore-ipos.html draws "A listing opened". */
const listingHref = (symbol: string) => `/ipos/${encodeURIComponent(symbol)}`;

/** The visible mark on every sample row and tile: no invented figure sits unmarked beside a real company name. */
function ExampleChip() {
  return (
    <span data-example-mark className="inline-flex items-center gap-1 text-xs text-ink-2">
      <DataMark kind="example" />, made-up figures
    </span>
  );
}

function SpacChip() {
  return (
    <span data-spac-mark className="mt-0.5 inline-block rounded border border-line-strong bg-well px-1.5 py-0.5 font-mono text-xs font-medium uppercase tracking-[0.08em] text-ink-3">
      SPAC - a blank-cheque shell
    </span>
  );
}

/** Companies with no listing day to give, behind one row on a phone that opens: each with its own day words and its mark. */
function PhoneGroup({ label, name, second, ipos }: { label: string; name: string; second: string; ipos: IpoCompany[] }) {
  if (ipos.length === 0) return null;
  return (
    <ul className="hidden border-t border-line px-3 max-md:block" aria-label={label}>
      <OpeningRow name={name} second={second}>
        <div className="divide-y divide-line">
          {ipos.map((ipo) => (
            <Link key={ipo.symbol} href={listingHref(ipo.symbol)} prefetch={false} className="block min-h-11 w-full py-3 text-left">
              <p className="font-mono font-semibold text-ink">{ipo.companyName}</p>
              <p className="font-mono text-xs text-ink-3">{ipo.symbol} · {listingDayWords(ipo, ipo.status)}</p>
              {isSpacUnit(ipo) && <SpacChip />}
            </Link>
          ))}
        </div>
      </OpeningRow>
    </ul>
  );
}

/** Listings shown on a phone before "Show all". */
const PHONE_TOP = 5;
/** Charts shown before "Show all", two across. */
const TILES = 4;
/** How far back "Recent" goes. */
const RECENT_DAYS = 90;
const DAY_MS = 86_400_000;

/** The heading over the charts says the order they run in. */
const TILES_TITLE: Record<SortKey, string> = {
  returnSinceIpoPct: 'Best first',
  ipoDate: 'Newest first',
  valuationUsdM: 'Largest value first',
  proceedsUsdM: 'Most raised first',
  revenueGrowthPct: 'Fastest growing first',
};

/** A change since listing in the colour of its own direction: the best of a bad month is still a fall. */
const RETURN_TONE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' } as const;

/** Companies with a change since they listed, best first. Null under two: one company is not the best of anything. A blank-cheque shell is not one. */
function byReturn(ipos: IpoCompany[]): IpoCompany[] | null {
  const held = ipos.filter((ipo) => Number.isFinite(ipo.returnSinceIpoPct ?? Number.NaN) && !isSpacUnit(ipo));
  return held.length > 1 ? held.sort((a, b) => (b.returnSinceIpoPct ?? 0) - (a.returnSinceIpoPct ?? 0)) : null;
}

/** The listings in the order of one figure or of the calendar. */
function inOrder(listings: IpoCompany[], sortKey: SortKey, zone: string): IpoCompany[] {
  const now = new Date();
  const sorted = [...listings].sort((a, b) => {
    if (sortKey === 'ipoDate') return compareIpoDates(a, b, now, zone);
    const av = a[sortKey] ?? Number.NaN;
    const bv = b[sortKey] ?? Number.NaN;
    const aHeld = Number.isFinite(av);
    // Largest first, a listing with no figure last, and equal or missing figures in date order.
    if (aHeld !== Number.isFinite(bv)) return aHeld ? -1 : 1;
    return (aHeld ? bv - av : 0) || compareIpoDates(a, b, now, zone);
  });
  // By date, a filing day or an unconfirmed day is no listing day, so those wait after the listings.
  const ordered = sortKey === 'ipoDate' ? [...sorted.filter((i) => hasListingDay(i.status)), ...sorted.filter((i) => !hasListingDay(i.status))] : sorted;
  // Real companies first, blank-cheque shells after them, each keeping the chosen order.
  return [...ordered.filter((i) => !isSpacUnit(i)), ...ordered.filter((i) => isSpacUnit(i))];
}

/** The listing open beside the list is kept in the address, so a reload or Back opens it again. */
function keepInAddress(symbol: string | null) {
  const query = new URLSearchParams(window.location.search);
  if (symbol) query.set('open', symbol);
  else query.delete('open');
  const words = query.toString();
  window.history.replaceState(null, '', `/ipos${words ? `?${words}` : ''}`);
}

/** "31 Jul", as the render writes a day; the year only when it is not this year. */
const shortDay = (iso: string, thisYear: string) => (iso.slice(0, 4) === thisYear ? writtenDay(iso).replace(/ \d{4}$/, '') : writtenDay(iso));

/** A listing opened beside the list on a laptop: what it has done since it listed, then the calendar's own rows. */
function OpenedListing({ ipo, runs, status, column, onClose }: { ipo: IpoCompany; status: ListingRuns['status']; runs: ListingRuns['runs']; column: RefObject<HTMLElement | null>; onClose: () => void }) {
  const sector = ipo.category === 'uncategorised' ? null : ipoCategoryLabel(ipo.category);
  const rows = listingRows(ipo, { status: ipo.status, figure: false });
  return (
    <section ref={column} tabIndex={-1} aria-label={`${ipo.symbol} opened`} className={`${OPENED_COLUMN} space-y-3`}>
      <PageHeader title={ipo.symbol} sub={[ipo.companyName, sector].filter(Boolean).join(' · ')} onBack={onClose} />
      <ListingPriceCard symbol={ipo.symbol} listed={listingDayWords(ipo, ipo.status)} run={runs[ipo.symbol]} status={status} />
      {rows.length > 0 ? (
        <ListCard title="The listing">
          {rows.map(([name, value]) => <PlainRow key={name} name={name} value={value} />)}
        </ListCard>
      ) : null}
      <Action wide href={listingHref(ipo.symbol)}>Open the listing</Action>
    </section>
  );
}

export function IpoExplorer({ ipos: given, source, updatedAt }: IpoExplorerProps) {
  // The choices here are kept with the page's place in history, so Back from a listing's page finds the list as it
  // was left. Opening a listing beside the list writes the address, which clears the entry: they are put back on the
  // next draw.
  const [phoneAll, setPhoneAll] = useKeptChoice('ipos.all', false, onOrOff);
  // Closes are read for the listings on show: the recent ones, then the rest of the year a read covers once Show all is pressed.
  // Each name is a question to the price source and to the shared store. A sample has none: its figures are made up.
  const listed = useMemo(() => {
    // Two days more than the window, whose start is counted in the reader's own zone.
    const from = new Date(Date.now() - (phoneAll ? 365 : RECENT_DAYS + 2) * DAY_MS).toISOString().slice(0, 10);
    return source === 'sample' ? [] : given.filter((i) => i.status === 'recent' && i.ipoDate >= from);
  }, [given, source, phoneAll]);
  const { status: closesRead, runs, again: readCloses } = useListingRuns(listed);
  // The calendar holds no return, so the change since the first close stands in its place everywhere on the page.
  const all = useMemo(() => given.map((ipo) => ({ ...ipo, returnSinceIpoPct: runs[ipo.symbol]?.move ?? ipo.returnSinceIpoPct })), [given, runs]);
  const beside = useBeside();
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => setOpened(new URLSearchParams(window.location.search).get('open')), []);
  const open = (symbol: string | null) => {
    setOpened(symbol);
    keepInAddress(symbol);
  };
  const [statusFilter, setStatusFilter] = useKeptChoice<IpoStatus | 'all'>('ipos.status', 'all', keptStatus);
  // A kept sector counts only while a listing here is in it: a filter that returns nothing is not a choice.
  const [categoryFilter, setCategoryFilter] = useKeptChoice<IpoCategory | 'all'>('ipos.sector', 'all', (kept) =>
    kept === 'all' ? 'all' : given.find((ipo) => ipo.category === kept)?.category);
  const [chosenSort, setSortKey] = useKeptChoice<SortKey | null>('ipos.sort', null, keptSort);
  // A figure is offered to sort by only when a listing holds one: with none, every row ties and the choice means nothing.
  const sorts = useMemo(() => SORTS.filter(({ value }) => value === 'ipoDate' || all.some((i) => Number.isFinite(i[value] ?? Number.NaN))), [all]);
  const sortable = (key: SortKey) => (sorts.some(({ value }) => value === key) ? key : undefined);
  const chosen = chosenSort ? sortable(chosenSort) : undefined;
  const sortKey = chosen ?? 'ipoDate';
  const { sort: headingSort, toggle: toggleHeadingSort, clear: clearHeadingSort } = useTableSort<SortKey>(null, { as: 'ipos.heading', keys: SORT_KEYS });
  // Phone only: the Recent or Upcoming tab, and the Sort sheet. The desktop table and its filters are as they were.
  const [tab, setTab] = useKeptChoice<'recent' | 'upcoming'>('ipos.tab', 'recent', keptTab);
  // Recent opens on the best first, once there is a change since the first close to order by.
  const phoneSort = chosen ?? (tab === 'recent' && Object.keys(runs).length > 0 ? sortable('returnSinceIpoPct') : undefined) ?? 'ipoDate';
  const [sortOpen, setSortOpen] = useState(false);
  // The server cannot know the reader's zone: the first paint (server and client) is Sydney, the device zone replaces it after mount, so the order never hydrates differently.
  const [zone, setZone] = useState(DEFAULT_DAY_ZONE);
  useEffect(() => setZone(deviceTimezone() ?? DEFAULT_DAY_ZONE), []);

  // The sector applies everywhere. The Status select and the table's own order are for the table; the phone's tabs have theirs.
  const inSector = useMemo(() => all.filter((i) => categoryFilter === 'all' || i.category === categoryFilter), [all, categoryFilter]);
  const sortedAll = useMemo(() => inOrder(inSector, sortKey, zone), [inSector, sortKey, zone]);
  const phoneSorted = useMemo(() => inOrder(inSector, phoneSort, zone), [inSector, phoneSort, zone]);
  // Said as it runs. By date the calendar puts what is still to come first (soonest), then what has traded (newest first);
  // for a figure, largest first from the Sort menu. Missing figures and blank-cheque companies always come last.
  const SORT_NAMES: Record<SortKey, string> = { ipoDate: 'date', valuationUsdM: 'valuation', proceedsUsdM: 'amount raised', returnSinceIpoPct: 'return', revenueGrowthPct: 'revenue growth' };
  const LAST = 'Missing figures and blank-cheque companies come last.';
  const said = (...parts: string[]) => parts.join(' ');
  const tableOrderWords = headingSort
    ? said(
        `Sorted by ${SORT_NAMES[headingSort.key]},`,
        headingSort.key === 'ipoDate'
          ? `${headingSort.direction === 'ascending' ? 'earliest' : 'latest'} first.`
          : `${headingSort.direction === 'ascending' ? 'smallest' : 'largest'} first.`,
        LAST,
      )
    : sortKey === 'ipoDate'
      ? said('Upcoming listings first, soonest first,', 'then those that have traded, newest first.', LAST)
      : said(`Sorted by ${SORT_NAMES[sortKey]}, largest first.`, LAST);
  // On a phone the line sits above the Recent / Upcoming tab, so it names the tab that is open.
  const phoneOrderWords = phoneSort === 'ipoDate'
    ? said(tab === 'upcoming' ? 'Soonest first.' : 'Newest first.', LAST)
    : said(`${tab === 'upcoming' ? 'Upcoming' : 'Recent'} listings by ${SORT_NAMES[phoneSort]}, largest first.`, LAST);
  const rows = useMemo(() => sortedAll.filter((i) => statusFilter === 'all' || i.status === statusFilter), [sortedAll, statusFilter]);
  // Keep blank-cheque shells after companies even when a desktop heading changes the order.
  // The existing selector retains its calendar-aware soonest-first default.
  const displayRows = useMemo(() => {
    if (!headingSort) return rows;
    const value = (ipo: IpoCompany, key: SortKey) => key === 'ipoDate'
      ? /^\d{4}-\d{2}-\d{2}$/.test(ipo.ipoDate) ? ipo.ipoDate : null
      : ipo[key];
    return [
      ...sortedTableRows(rows.filter((ipo) => !isSpacUnit(ipo)), headingSort, value),
      ...sortedTableRows(rows.filter(isSpacUnit), headingSort, value),
    ];
  }, [rows, headingSort]);

  // Listed means trading. A priced deal has its terms set and has not traded, so it waits with Upcoming.
  // A past listing the provider never confirmed is neither Upcoming nor Recent: it waits in its own list, with its words.
  const notConfirmed = useMemo(() => phoneSorted.filter((i) => i.status === 'unconfirmed'), [phoneSorted]);
  // A company that has only filed may list one day, so it waits under Upcoming, in its own list with its filing day.
  const filed = useMemo(() => phoneSorted.filter((i) => i.status === 'filed'), [phoneSorted]);
  // Recent is the last 90 days; older listings sit behind Show all. They are grouped first (last 90 days, then Earlier),
  // and the chosen sort and blank-cheque shells last keep their order inside each group, so Earlier is one block with nothing recent under it.
  const today = useMemo(() => todayHere(new Date(), zone), [zone]);
  const windowStart = useMemo(() => new Date(Date.parse(`${today}T12:00:00Z`) - RECENT_DAYS * DAY_MS).toISOString().slice(0, 10), [today]);
  const phoneRows = useMemo(() => {
    if (tab === 'upcoming') return phoneSorted.filter((i) => i.status === 'upcoming' || i.status === 'priced');
    const traded = phoneSorted.filter((i) => i.status === 'recent');
    return [...traded.filter((i) => i.ipoDate >= windowStart), ...traded.filter((i) => i.ipoDate < windowStart)];
  }, [phoneSorted, tab, windowStart]);
  const phoneHead = tab === 'recent' ? phoneRows.filter((i) => i.ipoDate >= windowStart) : phoneRows;
  // A listing with closes of its own is a small chart. The rest are rows, and so is every listing where none has any.
  const reading = tab === 'recent' && closesRead === 'reading' && Object.keys(runs).length === 0 && phoneHead.length > 0 && listed.length > 0;
  const charted = tab === 'recent' ? phoneHead.filter((i) => runs[i.symbol]) : [];
  const tiles = phoneAll ? charted : charted.slice(0, TILES);
  const phoneShown = reading
    ? []
    : phoneAll
      ? phoneRows.filter((i) => !charted.includes(i))
      : phoneHead.filter((i) => !charted.includes(i)).slice(0, Math.max(0, PHONE_TOP - tiles.length));
  const more = !reading && !phoneAll && phoneRows.length > tiles.length + phoneShown.length;
  const openedIpo = beside ? charted.find((i) => i.symbol === opened) : undefined;
  const { list, column } = useCursorBeside(beside, openedIpo?.symbol, tiles.map((i) => i.symbol));
  const thisYear = localDayIso(new Date(), zone).slice(0, 4);
  // A return ends at this listing's own last finished close. The calendar's read date can be later.
  const endOfReturn = (symbol: string) => {
    if (source === 'sample') return undefined;
    const run = runs[symbol];
    const day = run?.move != null ? run.points.at(-1)?.date : undefined;
    return day && writtenDay(day) !== day ? `To ${shortDay(day, thisYear)}` : 'End date unavailable';
  };
  const tileOf = (ipo: IpoCompany): HoldingTile => {
    const run = runs[ipo.symbol]!;
    const now = rowCloses(run, Date.now())!.price;
    const enough = run.points.length >= LEAST_CLOSES;
    const note = [isSpacUnit(ipo) ? 'SPAC' : null, enough ? null : closesSoFar(run.points.length), run.move === null ? null : endOfReturn(ipo.symbol)].filter(Boolean).join(' · ');
    return {
      symbol: ipo.symbol,
      company: ipo.companyName,
      since: run.move === null ? 'First close' : formatMove(run.move),
      sinceTone: run.move === null ? 'flat' : moveSide(run.move),
      price: now.value,
      day: now.sub,
      dayTone: now.tone,
      values: enough ? percentFromStart(run.points.map((point) => point.value)) : undefined,
      note: note || undefined,
      ...(beside ? { onOpen: () => open(ipo.symbol) } : { href: listingHref(ipo.symbol) }),
    };
  };
  // Each dot is a company's first close, on its day. One with no closes has no dot, and is counted in words.
  const along = (day: string) => (Date.parse(day) - Date.parse(windowStart)) / (RECENT_DAYS * DAY_MS);
  const dots = charted.map((ipo) => {
    const { points, move } = runs[ipo.symbol]!;
    const side = move === null ? 'flat' : moveSide(move);
    return { name: ipo.symbol, day: points[0]!.date, side, at: Math.min(1, Math.max(0, along(points[0]!.date))), slot: side === 'up' ? ('positive' as const) : side === 'down' ? ('negative' as const) : ('rest' as const) };
  });
  const uncharted = phoneHead.length - charted.length;
  // On a wide screen the pictures are about what has listed: the table under them has the rest, and a sample has no closes to draw.
  const pictured = tab === 'recent' && source !== 'sample' && phoneHead.length > 0;
  const sortWords = categoryFilter === 'all' ? 'Sort' : `Sort, ${ipoCategoryLabel(categoryFilter)} only`;
  const noReturnWords = closesRead === 'failed' ? 'The daily closes could not be read just now' : 'No listing here can be measured from its listing day yet';
  // "read 13 Dec", as the render writes it; the year only when it is not this year.
  const readDay = updatedAt ? localDayIso(new Date(updatedAt), zone) : null;
  const readWords = readDay ? `Finnhub IPO calendar, read ${shortDay(readDay, thisYear)}` : 'Finnhub IPO calendar';

  // Only sectors that have a deal in this set (row 637): a filter that returns nothing is not a choice.
  const SECTOR_ORDER: IpoCategory[] = ['mega_cap_platform', 'ai_infrastructure', 'semiconductor', 'software', 'cloud_data', 'cybersecurity', 'consumer_internet', 'fintech_tech', 'uncategorised'];
  const present = new Set(all.map((i) => i.category));
  const categories: (IpoCategory | 'all')[] = ['all', ...SECTOR_ORDER.filter((c) => present.has(c))];
  const statuses: (IpoStatus | 'all')[] = ['all', 'recent', 'priced', 'upcoming', 'filed', 'unconfirmed'];

  // Rotating stat-tile faces - derived once from the full set (3 sides per tile).
  const upcomingIpos = all.filter((i) => i.status === 'upcoming');
  const recentIpos = all.filter((i) => i.status === 'recent');
  const pricedIpos = all.filter((i) => i.status === 'priced');
  // Profit is known only where the filing figures are: Finnhub's calendar carries none, and "not shown" is not "no".
  const profitKnown = all.filter((i) => i.profitable || Number.isFinite(i.netIncomeUsdM ?? Number.NaN));
  const profitableIpos = profitKnown.filter((i) => i.profitable || (i.netIncomeUsdM ?? 0) > 0);
  const sectorCount = new Set(all.map((i) => i.category).filter((c) => c !== 'uncategorised')).size;
  const spacCount = all.filter(isSpacUnit).length;
  const notConfirmedCount = all.filter((i) => i.status === 'unconfirmed').length;
  const filedCount = all.filter((i) => i.status === 'filed').length;
  const trackedDetail = [
    sectorCount === 0 ? 'No sector data yet' : `${sectorCount} ${sectorCount === 1 ? 'sector' : 'sectors'} covered`,
    filedCount > 0 ? `${filedCount} more only filed` : null,
    notConfirmedCount > 0 ? `${notConfirmedCount} more not confirmed` : null,
    spacCount > 0 ? `${spacCount} ${spacCount === 1 ? 'is a SPAC' : 'are SPACs'}` : null,
  ].filter(Boolean).join(' · ');
  // The largest KNOWN valuation; with none known there is no top row, not an arbitrary first one.
  const topIpo = [...all].filter((i) => Number.isFinite(i.valuationUsdM)).sort((a, b) => b.valuationUsdM - a.valuationUsdM)[0];
  const nextUp = [...upcomingIpos].sort((a, b) => a.ipoDate.localeCompare(b.ipoDate))[0];
  const biggestUpcoming = [...upcomingIpos].filter((i) => Number.isFinite(i.valuationUsdM)).sort((a, b) => b.valuationUsdM - a.valuationUsdM)[0];
  const withReturns = all.filter((i) => i.returnSinceIpoPct !== undefined);
  // The example figures are measured from the listing, as they say. Everything real starts at the first close.
  const sinceWhat = source === 'sample' ? 'listing' : 'first close';
  // The same listings the card at the top is about, so the page names one best.
  const ranked = byReturn(source === 'sample' ? all : recentIpos.filter((i) => i.ipoDate >= windowStart));
  const [bestReturn, worstReturn] = ranked ? [ranked[0]!, ranked.at(-1)!] : [];
  // No raise figure held means no largest raise: never crown the first name in the list.
  const largestRaise = [...all].filter((i) => Number.isFinite(i.proceedsUsdM)).sort((a, b) => b.proceedsUsdM - a.proceedsUsdM)[0];
  const totalRaisedM = sumKnown(all.map((i) => i.proceedsUsdM));
  const raisesKnown = all.filter((i) => Number.isFinite(i.proceedsUsdM)).length;
  const fastestGrowth = [...all]
    .filter((i) => i.revenueGrowthPct !== undefined)
    .sort((a, b) => (b.revenueGrowthPct ?? 0) - (a.revenueGrowthPct ?? 0))[0];
  const top5ValM = sumKnown([...all].filter((i) => Number.isFinite(i.valuationUsdM)).sort((a, b) => b.valuationUsdM - a.valuationUsdM).slice(0, 5).map((i) => i.valuationUsdM));
  const knownVals = all.map((i) => i.valuationUsdM).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const medianValM = knownVals.length ? knownVals[Math.floor(knownVals.length / 2)] : Number.NaN;

  // A face with no figure behind it is null, so it is left out.
  const statTiles: { key: string; faces: (IpoFace | null)[] }[] = [
    {
      key: 'tracked',
      faces: [
        { label: 'Tracked IPOs', value: (all.length - notConfirmedCount - filedCount).toString(), detail: trackedDetail, tone: 'text-ink' },
        { label: 'Priced', value: pricedIpos.length.toString(), detail: 'Terms set, not trading', tone: 'text-blue-info' },
        { label: 'Top 5 value', value: billions(top5ValM), detail: 'Five largest combined', tone: 'text-ink-title' },
      ],
    },
    {
      key: 'upcoming',
      faces: [
        { label: 'Upcoming', value: upcomingIpos.length.toString(), detail: 'On the runway', tone: 'text-pending' },
        nextUp
          ? { label: 'Next up', value: nextUp.symbol, detail: `IPO ${writtenDay(nextUp.ipoDate)}`, tone: 'text-pending' }
          : null,
        biggestUpcoming
          ? { label: 'Biggest ahead', value: biggestUpcoming.symbol, detail: `${billions(biggestUpcoming.valuationUsdM)} estimated`, tone: 'text-ink' }
          : null,
      ],
    },
    {
      key: 'recent',
      faces: [
        { label: 'Recent', value: recentIpos.length.toString(), detail: 'Traded their debut', tone: 'text-positive' },
        bestReturn
          ? { label: `Best since ${sinceWhat}`, value: bestReturn.symbol, detail: formatMove(bestReturn.returnSinceIpoPct ?? 0), ending: endOfReturn(bestReturn.symbol), tone: RETURN_TONE[moveSide(bestReturn.returnSinceIpoPct ?? 0)] }
          : null,
        worstReturn
          ? { label: `Worst since ${sinceWhat}`, value: worstReturn.symbol, detail: formatMove(worstReturn.returnSinceIpoPct ?? 0), ending: endOfReturn(worstReturn.symbol), tone: RETURN_TONE[moveSide(worstReturn.returnSinceIpoPct ?? 0)] }
          : null,
      ],
    },
    {
      key: 'valuation',
      faces: [
        { label: 'Top valuation', value: billions(topIpo?.valuationUsdM ?? Number.NaN), detail: topIpo ? topIpo.companyName : '-', tone: 'text-ink' },
        topIpo
          ? { label: 'Who it is', value: topIpo.symbol, detail: ipoCategoryLabel(topIpo.category), tone: 'text-ink-title' }
          : null,
        { label: 'Median size', value: billions(medianValM), detail: 'Middle of the set', tone: 'text-ink-2' },
      ],
    },
    {
      key: 'raised',
      faces: [
        { label: 'Total raised', value: billions(totalRaisedM), detail: 'All tracked deals', tone: 'text-accent' },
        largestRaise
          ? { label: 'Largest raise', value: largestRaise.symbol, detail: billions(largestRaise.proceedsUsdM), tone: 'text-accent' }
          : null,
        { label: 'Average raise', value: billions(raisesKnown ? totalRaisedM / raisesKnown : Number.NaN), detail: 'Per deal', tone: 'text-ink-title' },
      ],
    },
    {
      key: 'profitable',
      faces: [
        profitKnown.length === 0
          ? null
          : { label: 'Profitable', value: profitableIpos.length.toString(), detail: `${Math.round((profitableIpos.length / profitKnown.length) * 100)}% of the ${profitKnown.length} with figures`, tone: 'text-positive' },
        fastestGrowth
          ? { label: 'Top grower', value: fastestGrowth.symbol, detail: `${formatPercent(fastestGrowth.revenueGrowthPct ?? 0)} revenue YoY`, tone: 'text-positive' }
          : null,
        profitKnown.length === 0
          ? null
          : { label: 'Pre-profit', value: (profitKnown.length - profitableIpos.length).toString(), detail: profitKnown.length === all.length ? 'Story stage - mind risk' : `${all.length - profitKnown.length} have no profit figures`, tone: 'text-accent' },
      ],
    },
  ];

  // Only what Lyra holds: a figure it has none of is left out, and so is a box with nothing left in it. A counted zero stays.
  const heldTiles = statTiles.map((tile) => ({ ...tile, faces: tile.faces.filter((face): face is IpoFace => face !== null && face.value !== '-') })).filter((tile) => tile.faces.length > 0);

  return (
    <div className="space-y-3">
      <PageHeader
        title="New listings"
        backHref="/"
        sub={
          <span className="inline-flex flex-wrap items-center gap-x-2">
            Recent and coming listings
            {source === 'sample' && all.length > 0 ? <ExampleChip /> : null}
            {source === 'stale' ? <DataMark kind="stale" /> : null}
          </span>
        }
      />
      {source === 'sample' && (
        <div role="note" className="rounded-panel border border-accent-border/60 bg-accent-tint px-3 py-2.5 text-sm leading-snug text-ink-title">
          <p className="font-semibold">These are example figures, not real listings.</p>
          <p className="mt-0.5 text-[12px] text-ink-2">
            The dates, prices and valuations below are made up to show how this page works. Real company names appear only as examples. Nothing here is a live or confirmed IPO.
          </p>
        </div>
      )}
      {closesRead === 'failed' && Object.keys(runs).length > 0 && (
        <div>
          <p role="status" className="text-sub text-ink-2">Some daily closes could not be read.</p>
          <RetryPrices again={readCloses} />
        </div>
      )}
      {/* The pictures (explore-ipos-v3.html): how many listed and when, then a small chart each, with the one opened beside them on a laptop.
          Recent and Upcoming are the phone's: the table under this is the whole calendar, with its own filters. */}
      <div className={pictured ? undefined : 'md:hidden'}>
        <Beside opened={openedIpo ? <OpenedListing ipo={openedIpo} status={closesRead} column={column} runs={runs} onClose={() => open(null)} /> : null}>
          <div className="md:hidden">
            <Segmented
              label="Listings"
              value={tab}
              onChange={(next) => { setTab(next); setPhoneAll(false); }}
              options={[{ value: 'recent', label: 'Recent' }, { value: 'upcoming', label: 'Upcoming' }]}
            />
          </div>
          {phoneHead.length > 0 ? (
            <section className="terminal-panel space-y-[12px] rounded-panel p-4" aria-label={tab === 'upcoming' ? 'Upcoming listings' : 'Recent listings'}>
              <HeadlineFigure
                label={tab === 'upcoming' ? 'On the calendar' : `Listed in the last ${RECENT_DAYS} days`}
                value={String(phoneHead.length)}
                note={(() => {
                  // A sample set says its figures are examples. While the closes are read the line keeps its room.
                  const best = tab === 'recent' ? byReturn(phoneHead)?.[0] : undefined;
                  if (!best && reading && phoneHead.filter((i) => !isSpacUnit(i)).length > 1) return '\u00a0';
                  if (!best) return undefined;
                  const change = `Best since ${runs[best.symbol] ? 'its first close' : 'listing'}: ${best.symbol}, ${formatMove(best.returnSinceIpoPct ?? 0)}`;
                  const ending = endOfReturn(best.symbol);
                  return ending ? `${change} · ${ending}` : `${change} (example figures)`;
                })()}
              />
              {reading ? <span aria-hidden data-skeleton className={`block h-[74px] ${SKELETON}`} /> : null}
              {dots.length > 0 ? (
                <div>
                  <DatesLine
                    label={`First closes from ${noYear(windowStart)} to ${noYear(today)}: ${dots.map(({ name, day, side }) => `${name} ${noYear(day)}, ${side === 'flat' ? 'no change' : side} since`).join('; ')}`}
                    dots={dots}
                    ticks={[0, 0.5, 1].map((at) => ({ at, text: noYear(new Date(Date.parse(`${windowStart}T12:00:00Z`) + at * RECENT_DAYS * DAY_MS).toISOString().slice(0, 10)) }))}
                  />
                  <ChartKeys
                    label="What the dots mean"
                    keys={[
                      { name: 'Up since its first close', slot: 'positive' as const, side: 'up' },
                      { name: 'Down', slot: 'negative' as const, side: 'down' },
                      { name: 'No change', slot: 'rest' as const, side: 'flat' },
                    ].map(({ name, slot, side }) => ({ name, slot, count: dots.filter((dot) => dot.side === side).length })).filter(({ count }) => count > 0).map(({ name, slot, count }) => ({ name, slot, value: String(count) }))}
                  />
                </div>
              ) : null}
              {dots.length > 0 && uncharted > 0 ? <p className="text-xs text-ink-3">{`${uncharted} cannot be measured from ${uncharted === 1 ? 'its' : 'their'} listing day, so no dot.`}</p> : null}
            </section>
          ) : categoryFilter !== 'all' && phoneRows.length === 0 ? (
            <div className="space-y-3">
              <Notice icon={CalendarX} headline="No listings in this sector" lines={['Pick another sector to see more.']} />
              <Action quiet wide onClick={() => setCategoryFilter('all')}>Show all sectors</Action>
            </div>
          ) : (
            <Notice
              icon={CalendarX}
              headline={tab === 'upcoming' ? 'No listings on the calendar' : `Nothing confirmed as listed in the last ${RECENT_DAYS} days`}
              lines={[tab === 'upcoming' ? 'Nothing is scheduled.' : phoneRows.length > 0 ? 'Older listings are under Show all.' : 'Nothing has listed lately.']}
            />
          )}
          {reading ? (
            <section aria-label="Since each first close" aria-busy className="terminal-panel rounded-panel px-4 pb-4 pt-[12px]">
              <span className="sr-only">Reading the daily closes</span>
              {/* The lines over and under the charts keep their room, so nothing below moves when the closes arrive. */}
              <div aria-hidden data-tiles-outline>
                <p className="text-body">{'\u00a0'}</p>
                <p className="pb-[12px] text-xs">{'\u00a0'}</p>
                <span data-strip className="grid grid-cols-2 gap-[8px]">
                  {Array.from({ length: Math.min(TILES, phoneHead.length) }, (_, at) => <span key={at} data-skeleton className={`block h-[138px] ${SKELETON}`} />)}
                </span>
                <p className="mt-[8px] text-xs">{'\u00a0'}</p>
              </div>
            </section>
          ) : null}
          {tiles.length > 0 ? (
            <section aria-label="Since each first close" className="terminal-panel rounded-panel px-4 pt-[12px]">
              <h2 className="text-body font-[650] text-ink">{TILES_TITLE[phoneSort]}</h2>
              <p className="pb-[12px] text-xs text-ink-3">Since each first close, the dashed line</p>
              <div ref={list} className="pb-4">
                <HoldingTiles label="Recent listings, charted" tiles={tiles.map(tileOf)} />
              </div>
              <ul className="border-t border-line md:hidden">
                <PlainRow name={sortWords} onClick={() => setSortOpen(true)} chevron />
                {more ? <PlainRow name={`Show all ${phoneRows.length}`} onClick={() => setPhoneAll(true)} chevron /> : null}
              </ul>
              {/* Wide, the table under this holds every listing, so only the charts have more to show. */}
              {charted.length > tiles.length ? (
                <ul className="border-t border-line max-md:hidden">
                  <PlainRow name={`Show all ${charted.length} charts`} onClick={() => setPhoneAll(true)} chevron />
                </ul>
              ) : null}
            </section>
          ) : null}
        </Beside>
      </div>

      <section className={`terminal-panel overflow-hidden rounded-panel ${phoneShown.length > 0 || (tab === 'recent' ? notConfirmed : filed).length > 0 ? '' : 'max-md:hidden'}`}>
        {/* The table's head. A phone has no method line over its list, as the render draws it: its order words sit in the Sort sheet. */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-3 max-md:hidden">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {/* The page's own heading and the phone tabs already say what this is: the card heading is for the table. */}
              <h2 className="text-body font-semibold text-ink max-md:hidden">IPO calendar</h2>
              {/* Mark the table heading too: a crop of its columns must not look like confirmed listings. */}
              {source === 'sample' && all.length > 0 ? <span className="max-md:hidden"><ExampleChip /></span> : null}
              {source === 'stale' ? <DataMark kind="stale" /> : null}
            </div>
            <p className="mt-1 font-mono text-xs text-ink-3">
              <span className="max-md:hidden">{tableOrderWords}</span>
              <span className="max-md:hidden"> Tap a row to open the listing.</span> Research only - not advice.{' '}
              <span className={source === 'stale' || source === 'unavailable' ? 'text-accent' : 'text-ink-3'}>
                {source === 'live'
                  ? `Live calendar${updatedAt ? ` · synced ${updatedAt.slice(0, 10)}` : ''}`
                  : source === 'stale'
                    ? updatedAt
                      ? `Not synced since ${updatedAt.slice(0, 10)} - listings and dates may be out of date`
                      : 'No live listings have synced yet'
                    : source === 'unavailable'
                      ? 'IPO calendar unavailable right now - nothing here is a sample'
                      : 'Sample set - not live listings'}
              </span>
            </p>
          </div>
          {/* h-11 on mobile = the 44px touch floor; a mouse (pointer: fine) on sm+ returns to a dense 28px row; touch keeps 44px. */}
          <div className="ml-auto flex w-full flex-nowrap gap-1 font-mono sm:w-auto">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as IpoStatus | 'all')} className="max-md:hidden h-11 min-w-0 flex-1 rounded-cell border border-line-strong bg-panel px-1.5 text-xs text-ink-title outline-none sm:[@media(pointer:fine)]:h-7 sm:flex-none">
              {statuses.map((s) => <option key={s} value={s}>{s === 'all' ? 'All status' : ipoStatusLabel(s)}</option>)}
            </select>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as IpoCategory | 'all')} className="max-md:hidden h-11 min-w-0 flex-1 rounded-cell border border-line-strong bg-panel px-1.5 text-xs text-ink-title outline-none sm:[@media(pointer:fine)]:h-7 sm:flex-none">
              {categories.map((c) => <option key={c} value={c}>{c === 'all' ? 'All sectors' : ipoCategoryLabel(c)}</option>)}
            </select>
            <select value={sortKey} onChange={(e) => { setSortKey(e.target.value as SortKey); clearHeadingSort(); }} className="max-md:hidden h-11 min-w-0 flex-1 rounded-cell border border-line-strong bg-panel px-1.5 text-xs text-ink-title outline-none sm:[@media(pointer:fine)]:h-7 sm:flex-none">
              {/* Live-synced rows can carry no valuation, raise, growth or return: offering a sort when every value is
                  missing produced an arbitrary order dressed as a ranking (2026-08-11 audit). */}
              {sorts.map(({ value, menu }) => <option key={value} value={value}>{menu}</option>)}
            </select>
          </div>
        </div>

        {/* Desktop table. Row 497: it was at least 1040px, so at 768 (a 721px box) Return and everything after it
            sat behind a sideways scroll. Below xl, Revenue, Growth, Profit and Sector are left to each company's
            detail (a row opens it) and the table fits its box; from xl, with room, all eleven show. */}
        <p className="hidden px-3 pb-2 text-xs text-ink-3 md:block xl:hidden">Revenue, growth, profit and sector are in each company&apos;s detail - select a row.</p>

        {/* Said once, so a wall of dashes is not a wall of questions: a dash is "no figure", never zero. */}
        <p data-testid="dash-note" className="border-b border-line px-3 py-2 text-xs text-ink-3 max-md:hidden">
          A dash (-) means Lyra has no figure for it yet. It is not zero.
        </p>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs" data-ipo-table>
            <thead className="bg-chrome font-mono uppercase text-ink-3">
              <tr>
                <TableHeading label="Company" help="Company name; SPACs stay after operating companies." className="px-2 py-2 xl:px-2" />
                <TableHeading label="IPO Date" help="The listing day, or the day the company filed where the row says Filed; missing dates sort last." className="px-2 py-2 xl:px-2" sortKey="ipoDate" sort={headingSort} onSort={(key) => { setSortKey(key); toggleHeadingSort(key); }} />
                <TableHeading label="Status" help="Upcoming, priced, recently traded, filed or not confirmed." className="px-2 py-2 xl:px-2" />
                <TableHeading label="Offer" help="Offer price when known; not a current market price." className="px-2 py-2 xl:px-2" />
                <TableHeading label="Raised" help="Known proceeds in US dollars; missing figures sort last." className="px-2 py-2 xl:px-2" sortKey={sortable('proceedsUsdM')} sort={headingSort} onSort={(key) => { setSortKey(key); toggleHeadingSort(key); }} />
                <TableHeading label="Valuation" help="Known valuation in US dollars; missing figures sort last." className="px-2 py-2 xl:px-2" sortKey={sortable('valuationUsdM')} sort={headingSort} onSort={(key) => { setSortKey(key); toggleHeadingSort(key); }} />
                <TableHeading label="Return" help={source === 'sample' ? 'Since-IPO return when tracked; missing figures sort last.' : 'Change since the first day\'s close, for listings of the last 90 days; missing figures sort last.'} className="px-2 py-2 xl:px-2" sortKey={sortable('returnSinceIpoPct')} sort={headingSort} onSort={(key) => { setSortKey(key); toggleHeadingSort(key); }} />
                <TableHeading label="Revenue" help="Reported revenue, when available." className="hidden px-2 py-2 xl:px-2 xl:table-cell" />
                <TableHeading label="Growth" help="Reported revenue growth, when available; missing values sort last." className="hidden px-2 py-2 xl:px-2 xl:table-cell" sortKey={sortable('revenueGrowthPct')} sort={headingSort} onSort={(key) => { setSortKey(key); toggleHeadingSort(key); }} />
                <TableHeading label="Profit" help="Reported profitability, when known." className="hidden px-2 py-2 xl:px-2 xl:table-cell" />
                <TableHeading label="Sector" help="Reported company sector." className="hidden px-2 py-2 xl:px-2 xl:table-cell" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {displayRows.map((ipo) => (
                <tr
                  key={ipo.symbol}
                  className="cursor-pointer font-mono text-ink-title hover:bg-line/30"
                  // The name is the row's link; a click anywhere else on the row follows it too.
                  onClick={(event) => {
                    if ((event.target as Element).closest('a')) return;
                    event.currentTarget.querySelector('a')?.click();
                  }}
                >
                  <td className="px-2 py-2 xl:px-2">
                    <div className="flex items-center gap-2">
                      <SourceFavicon domain={ipo.domain} sourceName={ipo.companyName} />
                      <div className="min-w-0">
                        <Link href={listingHref(ipo.symbol)} prefetch={false} className="block break-words font-semibold text-ink hover:underline">{ipo.companyName}</Link>
                        <p className="text-xs text-ink-3">{ipo.symbol}</p>
                        {isSpacUnit(ipo) && <SpacChip />}
                        {source === 'sample' && <ExampleChip />}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2 xl:px-2">{hasListingDay(ipo.status) ? writtenDay(ipo.ipoDate) : listingDayWords(ipo, ipo.status)}</td>
                  <td className="px-2 py-2 xl:px-2"><span className={`rounded-full border px-2 py-0.5 text-xs uppercase tracking-[0.1em] ${ipoStatusClass(ipo.status)}`}>{ipoStatusLabel(ipo.status)}</span></td>
                  <td className="px-2 py-2 xl:px-2">{offerPriceLabel(ipo, formatCurrency)}</td>
                  <td className="px-2 py-2 xl:px-2">{billions(ipo.proceedsUsdM)}</td>
                  <td className="px-2 py-2 font-semibold text-ink">{billions(ipo.valuationUsdM)}</td>
                  <td className={`px-2 py-2 xl:px-2 ${toneClass(ipo.returnSinceIpoPct ?? 0)}`}>
                    {ipo.returnSinceIpoPct !== undefined && Number.isFinite(ipo.returnSinceIpoPct) ? (
                      <>
                        {formatSignedPercent(ipo.returnSinceIpoPct)}
                        {source !== 'sample' && <span className="block text-ink-3">{endOfReturn(ipo.symbol)}</span>}
                      </>
                    ) : '-'}
                  </td>
                  <td className="hidden px-2 py-2 xl:px-2 xl:table-cell">{ipo.revenueTtmUsdM ? billions(ipo.revenueTtmUsdM) : '-'}</td>
                  <td className={`hidden px-2 py-2 xl:px-2 xl:table-cell ${toneClass(ipo.revenueGrowthPct ?? 0)}`}>{ipo.revenueGrowthPct !== undefined ? formatPercent(ipo.revenueGrowthPct) : '-'}</td>
                  <td className={`hidden px-2 py-2 xl:px-2 xl:table-cell ${ipo.profitable ? 'text-positive' : 'text-ink-3'}`}>{ipo.profitable ? '●' : Number.isFinite(ipo.netIncomeUsdM ?? Number.NaN) ? '○' : '-'}</td>
                  <td className="hidden px-2 py-2 xl:px-2 text-ink-2 xl:table-cell">{ipoCategoryLabel(ipo.category)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Phone rows, as explore-ipos.html draws one: the ticker over the company and its sector, the move since listing over the day.
            The status, the raise and the value are on the listing's own page, one tap down. */}
        <ul aria-label="Listing rows" className="px-4 md:hidden">
          {phoneShown.map((ipo, at) => {
            // Only a return Lyra holds is a figure; with none the day stands alone, never a dash or a zero.
            const move = Number.isFinite(ipo.returnSinceIpoPct ?? Number.NaN) ? (ipo.returnSinceIpoPct as number) : null;
            const day = shortDay(ipo.ipoDate, thisYear);
            const sector = ipo.category === 'uncategorised' ? null : ipoCategoryLabel(ipo.category);
            const ending = move === null ? undefined : endOfReturn(ipo.symbol);
            const marks = isSpacUnit(ipo) || source === 'sample' || ending;
            return (
              <Fragment key={ipo.symbol}>
                {/* After Show all, the listings older than the 90 days above sit under their own heading, so the count at the top matches what is under it. */}
                {tab === 'recent' && phoneAll && ipo.ipoDate < windowStart && (at === 0 || phoneShown[at - 1]!.ipoDate >= windowStart) && (
                  <li className="pt-3 text-xs font-semibold uppercase tracking-[0.12em] text-ink-3">Earlier</li>
                )}
                <TickerRow
                  symbol={ipo.symbol}
                  company={[ipo.companyName, sector].filter(Boolean).join(' · ')}
                  value={move === null ? undefined : formatSignedPercent(move)}
                  tone={move === null || move === 0 ? 'flat' : move > 0 ? 'up' : 'down'}
                  sub={ipo.status === 'recent' ? `Listed ${day}` : ipo.status === 'priced' ? `Priced, expected ${day}` : `Expected ${day}`}
                  href={listingHref(ipo.symbol)}
                  prefetch={false}
                  note={marks ? (
                    <span className="mt-0.5 flex flex-wrap items-center gap-1">
                      {isSpacUnit(ipo) && <SpacChip />}
                      {source === 'sample' && <ExampleChip />}
                      {ending ? <span className="text-xs text-ink-3">{ending}</span> : null}
                    </span>
                  ) : undefined}
                />
              </Fragment>
            );
          })}
        </ul>
        {/* Past listing days the calendar never confirmed: not in the render's list, so they wait behind one row that opens. */}
        {tab === 'recent' ? (
          <PhoneGroup label="Not confirmed listings" name="Not confirmed" second={`${notConfirmed.length} past ${notConfirmed.length === 1 ? 'listing' : 'listings'} the calendar has not confirmed`} ipos={notConfirmed} />
        ) : (
          <PhoneGroup label="Filed to list" name="Filed" second={`${filed.length} ${filed.length === 1 ? 'company has' : 'companies have'} filed to list, with no listing day on the calendar`} ipos={filed} />
        )}

        {/* Every Return cell is a dash: say why, once (2026-08-11 audit). */}
        {withReturns.length === 0 && rows.length > 0 && !(closesRead === 'reading' && listed.length > 0) && (
          <p className="border-t border-line px-3 py-2 text-xs text-ink-3 max-md:hidden">{noReturnWords}, so the Return column is empty.</p>
        )}
        {readCloses && Object.keys(runs).length === 0 ? (
          <div className={`px-3 py-2 ${rows.length === 0 ? 'md:hidden' : ''}`}>
            {/* A phone has no Return column, so the line above is not on it. */}
            <p className="text-xs text-ink-3 md:hidden">The daily closes could not be read just now.</p>
            <RetryPrices again={readCloses} />
          </div>
        ) : null}
      </section>

      {/* Phone foot: Sort and Show all side by side under the rows. With charts, both are rows of the charts' card. */}
      {tiles.length > 0 || reading ? null : (
        <div data-stack className={more ? 'hidden grid-cols-2 gap-2 max-md:grid' : 'hidden max-md:block'}>
          <Action quiet wide onClick={() => setSortOpen(true)}>
            <ArrowUpDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" />
            {sortWords}
          </Action>
          {more ? (
            <Action quiet wide onClick={() => setPhoneAll(true)}>
              Show all {phoneRows.length}
            </Action>
          ) : null}
        </div>
      )}
      <Sheet open={sortOpen} title="Sort and sector" onClose={() => setSortOpen(false)}>
        <ChoiceList
          label="Sort by"
          mark="check"
          value={phoneSort}
          onChange={(next) => { setSortKey(next as SortKey); clearHeadingSort(); setSortOpen(false); }}
          choices={sorts.map(({ value, label }) => ({ value, label: value === 'ipoDate' && tab === 'upcoming' ? 'Soonest first' : label }))}
        />
        {/* The order the list runs in, naming the open tab: the line that sat over the phone's list, one tap deeper. */}
        <p data-order-words className="pt-2 text-xs text-ink-3">{phoneOrderWords}</p>
        {withReturns.length === 0 && all.length > 0 ? <p className="pt-1 text-xs text-ink-3">{noReturnWords}, so there is no return to sort by.</p> : null}
        {/* The sector filter lives here on a phone, in the same sheet, instead of a second native menu in the list header. */}
        <p className="pb-1 pt-3 text-xs uppercase tracking-[0.1em] text-ink-3">Sector</p>
        <ChoiceList
          label="Sector"
          mark="check"
          value={categoryFilter}
          onChange={(next) => { setCategoryFilter(next as IpoCategory | 'all'); setSortOpen(false); }}
          choices={categories.map((c) => ({ value: c, label: c === 'all' ? 'All sectors' : ipoCategoryLabel(c) }))}
        />
      </Sheet>

      {/* The render keeps one figure card on top and puts the rest behind a Summary row; it sits under the list. */}
      <details className="terminal-panel rounded-panel px-3 open:pb-3">
        <summary className="min-h-12 cursor-pointer py-3 text-body font-semibold text-ink">
          {source === 'sample' ? 'Example figures' : 'Listing summary'} · {all.length} {all.length === 1 ? 'company' : 'companies'}
        </summary>
        {/* Every figure stands still: the render draws no rolling tile, and a phone had no way to hold one. */}
        {/* Two across on a phone, so a figure and its label are never cut. */}
        <section data-stack className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
          {heldTiles.map((tile) => (
            <div className="terminal-panel space-y-[12px] rounded-panel p-2" key={tile.key}>
              {source === 'sample' && <ExampleChip />}
              {tile.faces.map((face) => <IpoFaceBlock key={face.label} face={face} />)}
            </div>
          ))}
        </section>
      </details>

      {/* The render's foot line: the calendar and the day Lyra read it, in the reader's zone. A sample set has none: its notice says what it is. */}
      {source !== 'sample' ? <SourceLine words={Object.keys(runs).length > 0 ? `${readWords} · Daily closes: Yahoo Finance` : readWords} /> : null}

    </div>
  );
}
