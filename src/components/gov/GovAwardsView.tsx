'use client';

import { useEffect, useRef, useState } from 'react';
import { LocalTime } from '@/components/LocalTime';
import { NewThisWeekCard } from '@/components/NewThisWeekCard';
import { Action, Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { useRowCloses } from '@/components/radar/useRowCloses';
import { oneOf, onOrOff, useKeptChoice } from '@/components/use-kept-choice';
import { nameCase } from '@/components/simple/award-text';
import { distinctAwards } from '@/lib/award-identity';
import type { GovAward } from '@/lib/gov-awards';
import type { GovAwardsProvenance, SearchCounts } from '@/lib/ingestion/usaspending';
import { dayLabel } from '@/lib/local-day';
import type { WeekContract, WeekContracts } from '@/lib/new-this-week';
import { dollars, isLiveAward, winnersOf, type YearSales } from './award-figures';
import { AWARDS_SUB, awardTitle, type AwardNames } from './awards-words';
import { EveryContract, heardFor, OnRecordCard, WinnersCard, type ContractOrder } from './ContractCards';
import { AwardChangesPage, changesSaid } from './AwardChanges';
import { AwardDetail, AwardsFoot, CompanyDetail, contractAmount, contractTitle, HOW_IT_WORKS, NewContractDetail } from './OpenedContract';
import { useAwardChanges } from './useAwardChanges';

/** The row leaves "Department of" to the opened contract, which has the agency's name whole. */
const shortAgency = (agency: string) => agency.replace(/^Department of (the )?/i, '');

/** One record is one address on USAspending. The front page, given where a record has none, is not a match. */
const recordOf = (url: string) => (/\/award\/./.test(url) ? url : null);

/** The chips' short names, as explore-awards.html draws them. A theme not listed keeps its own name. */
const CHIP_NAME: Record<string, string> = { 'Defence & Drones': 'Defence', 'Space Economy': 'Space' };

type ReadStatus = 'complete' | 'partial' | 'failed';

/** What is not the list keeps one column's width on a laptop. */
const NARROW = 'mx-auto w-full max-w-3xl';
const OPENED = `${NARROW} outline-none`;

/** What is open, kept on its history entry so the device's own Back returns to where it was opened from. */
function awardIn(state: unknown): string | null {
  const id = (state as { lyraAward?: unknown } | null)?.lyraAward;
  return typeof id === 'string' ? id : null;
}

/** A company is opened by its ticker, beside contracts opened by their own ids. */
const COMPANY = 'company:';

/** An opened contract's changes, and one of them by its place in that list. The contract's own id follows. */
const CHANGES = 'changes:';
const CHANGE = /^change:(\d+):/;

/** The contract an id is about, whether it is the contract, its changes or one of them. */
const contractIn = (id: string) => (id.startsWith(CHANGES) ? id.slice(CHANGES.length) : id.replace(CHANGE, ''));

/** The row that opened something: a contract's by its id, a company's or a change's by its place in the card. */
function rowOf(id: string, winners: readonly { symbol: string }[]): HTMLElement | undefined {
  if (id.startsWith(CHANGES)) return document.querySelector<HTMLElement>('[data-how-it-got-here] button') ?? undefined;
  const change = CHANGE.exec(id);
  if (change) return document.querySelectorAll<HTMLElement>('[data-changes] li > button')[Number(change[1])];
  if (id.startsWith(COMPANY)) return document.querySelectorAll<HTMLElement>('[data-winners] li > button')[winners.findIndex(({ symbol }) => symbol === id.slice(COMPANY.length))];
  return [...document.querySelectorAll<HTMLElement>('button[data-award]')].find((row) => row.dataset.award === id);
}

const keptOrder = oneOf<ContractOrder>(['largest', 'newest']);

/** A test DOM without scrolling skips it. */
const scrollPage = (top: number) => document.documentElement.scrollTo?.({ top, behavior: 'instant' });

export function GovAwardsView({
  title = 'Government contracts', awards, companies = {}, industries = {}, themes = {}, fetchedAt = '', lastReadAt, missingRecipients, truncatedRecipients, foundCounts = {}, emptyCounts = {}, searchCounts = {}, readStatus, recipientsSucceeded = 0, recipientsQueried = 0, sourceSilent = false, stillReading = false, week, stockPages = [], sales = {}, watchThemes = [], searched = [], noWeekHere = false,
}: {
  /** The name the menu opens the page by. The view draws the header, since an opened award takes its place. */
  title?: string;
  awards?: GovAward[];
  companies?: Record<string, string>;
  /** Industry by ticker, from the scan list, for the row's third part. */
  industries?: Record<string, string>;
  themes?: Record<string, string>;
  source?: GovAwardsProvenance;
  fetchedAt?: string;
  lastReadAt?: string;
  missingRecipients?: string[];
  truncatedRecipients?: string[];
  /** By ticker, how many contracts a finished search found where only the largest are listed. */
  foundCounts?: Record<string, number>;
  /** By ticker, how many more have nothing committed on their record. */
  emptyCounts?: Record<string, number>;
  searchCounts?: Record<string, SearchCounts>;
  liveAwardCount?: number;
  readStatus?: ReadStatus;
  recipientsSucceeded?: number;
  recipientsQueried?: number;
  /** USAspending did not answer the last try, so these are the last good answers. */
  sourceSilent?: boolean;
  /** Companies are still being read behind this page. */
  stillReading?: boolean;
  /** This week's new contracts, the ones Home counts. Null when they could not be read; left out, there is no card. */
  week?: WeekContracts | null;
  /** The companies with a stock page that opens. */
  stockPages?: string[];
  /** Each company's sales for its last full year, where Lyra holds its filed accounts. */
  sales?: Record<string, YearSales>;
  /** The themes of every company searched for, so one with no contracts can say so. */
  watchThemes?: string[];
  /** Every company searched for by name, so the page can say who is, and who is not. */
  searched?: { symbol: string; name: string }[];
  /** This copy of Lyra has no database to keep the week's contracts in, so there is no card for them. */
  noWeekHere?: boolean;
}) {
  // Kept with the page's place in history, so Back from a company's page finds the lists as they were left. An opened
  // contract is an entry of its own: the choices are put on it on the next draw, beside what it names.
  const [order, setOrder] = useKeptChoice<ContractOrder>('awards.order', 'largest', keptOrder);
  // A kept theme counts only while a contract or a company searched for here is in it.
  const [filter, setFilter] = useKeptChoice<string>('awards.theme', '', (kept) =>
    kept === '' ? '' : [...(awards ?? []).map((award) => award.theme), ...watchThemes].find((theme) => theme === kept));
  const [all, setAll] = useKeptChoice('awards.all', false, onOrOff);
  const [allNew, setAllNew] = useKeptChoice('awards.new', false, onOrOff);
  const [allCompanies, setAllCompanies] = useKeptChoice('awards.companies', false, onOrOff);
  const [openId, setOpenId] = useState<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  /** Each row pressed to get here: what was on screen, the row, and how far the page was scrolled, to put it all back. */
  const from = useRef<{ at: string | null; id: string; top: number }[]>([]);
  const wholeTheme = (theme: string) => themes[theme] ?? nameCase(theme.replaceAll('-', ' '));
  const names: AwardNames = { companies, industries, wholeTheme, themeName: (theme) => CHIP_NAME[wholeTheme(theme)] ?? wholeTheme(theme) };
  const live = readStatus === 'failed' ? [] : distinctAwards((awards ?? []).filter(isLiveAward));
  const winners = winnersOf(live).map((winner) => ({ ...winner, found: foundCounts[winner.symbol], empty: emptyCounts[winner.symbol] }));
  // Public closes asked for by ticker once the page is up. Every company here is on a public record.
  const prices = useRowCloses(winners.map(({ symbol }) => symbol));
  const opened = openId ? live.find((award) => award.id === contractIn(openId)) : undefined;
  // Read once as the contract opens, and held here so its row, its list and each change share one answer.
  const changes = useAwardChanges(opened?.source.url ?? '');
  const openedNew = openId ? week?.contracts.find((contract) => contract.id === openId) : undefined;
  const company = openId?.startsWith(COMPANY) ? winners.find(({ symbol }) => symbol === openId.slice(COMPANY.length)) : undefined;
  /** What is really on screen: an id that names nothing here opens nothing. */
  const showing = opened || openedNew || company ? openId : null;
  const winnersNow = useRef(winners);
  winnersNow.current = winners;
  // The device's own Back and Forward move between the list and what is open, and a reload keeps what was
  // open: the screen always shows what its history entry names.
  useEffect(() => {
    setOpenId(awardIn(window.history.state));
    const moved = (event: PopStateEvent) => setOpenId(awardIn(event.state));
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);
  useEffect(() => {
    const step = from.current.map(({ at }) => at).lastIndexOf(showing);
    if (step >= 0) {
      // Back where a row was pressed, one step or several: the page and the cursor are put back on it.
      const place = from.current[step]!;
      from.current.length = step;
      scrollPage(place.top);
      rowOf(place.id, winnersNow.current)?.focus({ preventScroll: true });
      return;
    }
    if (!showing) return;
    scrollPage(0);
    view.current?.focus({ preventScroll: true });
  }, [showing]);
  const open = (id: string) => {
    from.current.push({ at: showing, id, top: document.documentElement.scrollTop });
    window.history.pushState({ lyraAward: id }, '');
    setOpenId(id);
  };
  const close = () => {
    // The entry before this one says what to show: the list, or the company this contract was opened from.
    if (awardIn(window.history.state)) window.history.back();
    setOpenId(from.current.at(-1)?.at ?? null);
  };
  // Every search can answer and one still hold more than a single read brings back. That gap has names, given beside it.
  const allAnswered = recipientsSucceeded === recipientsQueried && Boolean(truncatedRecipients?.length);
  const coverage = `${recipientsSucceeded} of ${recipientsQueried} company searches succeeded`;
  const part = readStatus === 'partial';
  const soFar = `${recipientsSucceeded} of ${recipientsQueried} companies read so far`;
  const limited = truncatedRecipients?.length ? (
    <p className="text-small text-ink-2">Some contracts for {truncatedRecipients.join(', ')} may be missing from these results.</p>
  ) : null;
  const gaps = part && missingRecipients?.length ? (
    <details className="text-small text-ink-2">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">{missingRecipients.length} {missingRecipients.length === 1 ? 'ticker' : 'tickers'} without a result</summary>
      <p className="pb-2">{missingRecipients.join(', ')}</p>
    </details>
  ) : null;
  const readTimes = fetchedAt && (
    <span className="block text-small text-ink-2">
      {lastReadAt && lastReadAt !== fetchedAt ? <>Oldest result <LocalTime iso={fetchedAt} /> · Newest <LocalTime iso={lastReadAt} /></> : <>Read <LocalTime iso={fetchedAt} /></>}
    </span>
  );
  const companyFor = (contract: WeekContract) => companies[contract.tickers[0]!] ?? nameCase(contract.recipient);
  if (openedNew) {
    const name = companyFor(openedNew);
    return (
      <div key={openedNew.id} ref={view} tabIndex={-1} role="group" aria-label={contractTitle(openedNew, name)} className={OPENED}>
        <NewContractDetail contract={openedNew} name={name} hasStockPage={stockPages.includes(openedNew.tickers[0]!)} close={close} />
      </div>
    );
  }
  // The day each of the week's contracts was signed, by its record: the same contract may be in the older list too.
  const signed = new Map((week?.contracts ?? []).flatMap((contract) => { const record = recordOf(contract.sourceUrl); return record ? [[record, contract.awardedOn] as const] : []; }));
  const thisWeek = week === undefined ? null : (
    <NewThisWeekCard
      since={week?.since ?? ''}
      to={week?.to ?? ''}
      items={week && week.contracts.map((contract) => {
        const name = companyFor(contract);
        return { id: contract.id, symbol: contract.tickers[0]!, companyName: name, day: contract.awardedOn, title: contractTitle(contract, name), second: `${contract.tickers[0]} · ${shortAgency(contract.agency)}`, value: contractAmount(contract), heard: heardFor(contract.awardedOn) };
      })}
      line={week ? `${week.contracts.length} signed since ${dayLabel(week.since)}` : ''}
      none="None of the largest new US contracts went to a company Lyra follows."
      failed="This week's contracts did not load"
      all={allNew}
      onAll={setAllNew}
      onOpen={open}
      foot={week ? (
        <>
          {week.contracts.length ? <>The week&apos;s largest only.<br /></> : null}
          Defence shows about 90 days late.<br />
          USAspending, read <LocalTime iso={week.readAt} />
        </>
      ) : null}
    />
  );
  // Who is looked for, and who is not: a company left out of the searches is never taken for one with no contracts.
  const searchOutcome = (symbol: string) => {
    if (readStatus === 'failed' || missingRecipients?.includes(symbol)) return 'No result available';
    if (truncatedRecipients?.includes(symbol)) return 'Search incomplete';
    const counts = searchCounts[symbol];
    if (!counts) return '';
    const { matched, excluded, unpriced } = counts;
    if (!matched && !excluded) return 'No records returned';
    return [
      matched > unpriced ? `${matched - unpriced} matching ${matched - unpriced === 1 ? 'row' : 'rows'} with an amount` : '',
      unpriced ? `${unpriced} ${unpriced === 1 ? 'match' : 'matches'} without an amount` : '',
      excluded ? `${excluded} other recipient ${excluded === 1 ? 'record' : 'records'} excluded` : '',
    ].filter(Boolean).join(' · ');
  };
  const whoIsSearched = (
    <>
      {searched.length ? (
        <details className="text-small text-ink-2">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">The {searched.length} companies this page looks for</summary>
          <p className="pb-2">
            <Sentences
              plain
              headline="This page looks for these small companies by name."
              lines={[
                'It excludes known namesakes and contracts under a subsidiary’s own name.',
                'The counts below include repeat records and amounts of zero.',
                'It does not look for the larger companies Lyra scores.',
                'The list shows up to three of each company’s largest contracts, including money committed before the last two years.',
                'The ranking counts money added over two years, less money taken back, and can include subsidiaries.',
                ...(week === undefined ? [] : ["New this week can name one of those, but only from the week's largest contracts."]),
              ]}
            />
          </p>
          <ul className="grid gap-x-[16px] gap-y-[4px] pb-2 sm:grid-cols-2 xl:grid-cols-3">
            {[...searched].sort((a, b) => a.symbol.localeCompare(b.symbol)).map(({ symbol, name }) => <li key={symbol}>{symbol} · {name}<span className="block text-xs text-ink-3">{searchOutcome(symbol)}</span></li>)}
          </ul>
        </details>
      ) : null}
      {noWeekHere ? <p className="text-small text-ink-2">This copy of Lyra does not keep a list of each week&apos;s new contracts.</p> : null}
    </>
  );
  if (readStatus === 'failed') {
    // explore-awards.html "Could not load": one red notice, Try again, and nothing stale.
    return (
      <div data-testid="awards-empty" className={`${NARROW} grid gap-[12px]`}>
        {/* This week's contracts are Lyra's own stored read, so they stand when USAspending does not answer. */}
        <PageHeader title={title} sub={week ? AWARDS_SUB : 'Could not load'} backHref="/" />
        {week ? thisWeek : null}
        <Notice kind="trouble" headline={week ? 'Small company contract search did not load.' : 'This page did not load.'} lines={['USAspending did not answer.']} />
        <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>
        {whoIsSearched}
        <p className="text-xs leading-relaxed text-ink-3">USAspending could not be read{fetchedAt && <>, last tried <LocalTime iso={fetchedAt} /></>} ·{' '}
          {HOW_IT_WORKS}
        </p>
      </div>
    );
  }
  // A finished search can have matches but no rows eligible for the amounts list.
  // Keep separate ticker counts because the same contract can match multiple searches.
  const listed = new Set(winners.map(({ symbol }) => symbol));
  const unlisted = Object.entries(emptyCounts)
    .filter(([symbol, n]) => !listed.has(symbol) && Number.isSafeInteger(n) && n > 0)
    .map(([symbol, n]) => `${symbol}: ${n} ${n === 1 ? 'contract has' : 'contracts have'} no positive committed amount on record.`);
  if (!live.length) {
    const unpriced = Object.values(searchCounts).some((counts) => counts.unpriced > 0);
    const outcome = limited ? []
      : unlisted.length || unpriced ? (part ? [stillReading ? `${soFar}.` : `${coverage}. The rest did not answer.`] : [])
      : readStatus === 'complete' ? []
      : !part ? ['No award records are available.']
      : stillReading ? [`${soFar}.`, 'None of those has a matching award.'] : [`${coverage}, with no matches in those results.`, 'The rest did not answer.'];
    // A part of the answer never says there are none.
    const headline = limited ? 'Small company search incomplete'
      : unpriced && !part ? 'Matching records are missing amounts.'
      : unlisted.length && !part ? 'Matching contracts have no positive committed amount on record.'
      : readStatus === 'complete' ? 'No matching contracts for the small companies Lyra tracks.' : !part ? 'No live awards yet' : stillReading ? 'Still reading small company search' : 'Small company search incomplete';
    return (
      <div data-testid="awards-empty" className={`${NARROW} grid gap-[12px]`}>
        <PageHeader title={title} sub={AWARDS_SUB} backHref="/" />
        {thisWeek}
        <Notice headline={headline} lines={[...outcome, ...unlisted]} />
        {limited}
        {gaps}
        {whoIsSearched}
        <p className="text-sub text-ink-2">US contracts come from USAspending.gov.<br />AusTender and GrantConnect are not connected yet.</p>
        {part ? readTimes : fetchedAt && <p className="text-xs text-ink-3">{readStatus === 'complete' ? 'Last checked' : 'Last attempted'} <LocalTime iso={fetchedAt} /></p>}
        {readStatus !== 'complete' && <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>}
      </div>
    );
  }
  if (company) {
    return (
      <div key={company.symbol} ref={view} tabIndex={-1} role="group" aria-label={`${company.symbol}'s contracts, opened`} className={OPENED}>
        <CompanyDetail winner={company} names={names} prices={prices} readAt={fetchedAt} hasStockPage={stockPages.includes(company.symbol)} close={close} onOpen={(award) => open(award.id)} />
      </div>
    );
  }
  if (opened && openId && openId !== opened.id && changes.status !== 'none') {
    const place = CHANGE.exec(openId)?.[1];
    return (
      // One key for the list and each change, so Back from a change finds the list as it was left.
      <div key={CHANGES + opened.id} ref={view} tabIndex={-1} role="group" aria-label={place ? 'One change, opened' : 'How it got here'} className="mx-auto w-full max-w-3xl outline-none xl:max-w-none">
        <AwardChangesPage award={opened} names={names} read={changes} amountReadAt={opened.readAt ?? fetchedAt} close={close} opened={place === undefined ? undefined : Number(place)} onOpen={(at) => open(`change:${at}:${opened.id}`)} />
      </div>
    );
  }
  if (opened) {
    const winner = winners.find(({ symbol }) => symbol === opened.tickers[0]);
    return (
      <div key={opened.id} ref={view} tabIndex={-1} role="group" aria-label={awardTitle(opened, names)} className={OPENED}>
        <AwardDetail award={opened} winner={winner} sales={winner && sales[winner.symbol]} names={names} prices={prices} readAt={opened.readAt ?? fetchedAt} hasStockPage={Boolean(winner && stockPages.includes(winner.symbol))} close={close} changes={changes.status === 'none' ? undefined : { says: changesSaid(changes), onOpen: () => open(`${CHANGES}${opened.id}`) }} />
      </div>
    );
  }
  // The themes that have contracts, then the others searched for.
  const groups = [...new Set([...live.map((award) => award.theme), ...watchThemes])];
  const ordered = live.filter((award) => !filter || award.theme === filter).sort((a, b) =>
    (order === 'largest' ? dollars(b) - dollars(a) : 0) || b.date.localeCompare(a.date));
  return (
    <section className="mx-auto grid w-full min-w-0 max-w-3xl grid-cols-1 gap-[12px] xl:max-w-none">
      <PageHeader title={title} sub={AWARDS_SUB} backHref="/" />
      {sourceSilent && (
        <p role="status" className="rounded-card bg-accent-tint px-[16px] py-[12px] text-sub text-ink">
          USAspending did not answer just now.<br />
          These awards were read <LocalTime iso={fetchedAt} />.
        </p>
      )}
      {live.some((award) => award.amountIssue) && (
        <p role="status" className="rounded-card bg-accent-tint px-[16px] py-[12px] text-sub text-ink">
          Totals exclude conflicting amounts and records without a clear contract ID.
        </p>
      )}
      {part && (
        <div className="rounded-card bg-accent-tint px-[16px] py-[12px] text-sub text-ink">
          <p role="status">{stillReading ? `${soFar}, so more awards may follow.` : allAnswered ? `All ${recipientsQueried} company searches answered.` : `${coverage}, so some awards may be missing.`}</p>
          {readTimes}
          {limited}
          {gaps}
        </div>
      )}
      {unlisted.length > 0 && <Notice headline="Other matching contracts" lines={unlisted} />}
      <div className="grid min-w-0 grid-cols-1 gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-[16px]">
        <OnRecordCard awards={live} readAt={fetchedAt} className="xl:col-start-1 xl:row-start-1" />
        <div className="grid min-w-0 grid-cols-1 gap-[12px] xl:col-start-2 xl:row-span-2 xl:row-start-1">
          {thisWeek}
          {winners.length ? <WinnersCard winners={winners} names={names} prices={prices} all={allCompanies} onAll={setAllCompanies} onOpen={(symbol) => open(`${COMPANY}${symbol}`)} /> : null}
        </div>
        <EveryContract className="xl:col-start-1 xl:row-start-2" awards={ordered} count={live.length} names={names} signed={signed} soFar={part} hasUnlisted={unlisted.length > 0}
          order={order} onOrder={(next) => { setOrder(next); setAll(false); }}
          theme={filter} themes={groups} onTheme={(next) => { setFilter(next); setAll(false); }}
          all={all} onAll={setAll} onOpen={(award) => open(award.id)} />
      </div>
      {whoIsSearched}
      <AwardsFoot>Contracts: USAspending{fetchedAt && <>, read <LocalTime iso={fetchedAt} /></>}{Object.keys(prices.rows).length ? ' · Prices: Yahoo Finance' : ''}</AwardsFoot>
    </section>
  );
}
