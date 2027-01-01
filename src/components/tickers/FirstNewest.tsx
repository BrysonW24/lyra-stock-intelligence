import type { ReactNode } from 'react';
import Link from 'next/link';
import { EmptyState, KeyValueRow, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { OpeningRow } from '@/components/ScreenKitForms';
import { TryAgain } from '@/components/TryAgain';
import { SKELETON } from '@/components/phone/Figure';
import { CompanyCard } from '@/components/tickers/CompanyCard';
import { firstNewestHref } from '@/components/tickers/first-newest-href';
import { besideWords, changedWords, differenceWords, growthBoth, lastMonth, markWords, marksFor, pairWords, PAIRED_NAMES, quarterWords } from '@/components/tickers/first-newest-words';
import { edgarFilingUrl } from '@/lib/investor-filings';
import { writtenDay } from '@/lib/local-day';
import { givenIn, knownFrom, standingOf, type FirstNewest, type Paired, type QuarterPair, type Side } from '@/lib/sec/first-newest';
import type { Filing } from '@/lib/sec/money';
import { days, within, YEAR_DAYS } from '@/lib/sec/quarters';

/**
 * "First and newest" (mockups/figure-first-and-newest-v3.html): a company's last quarters as first reported, beside the
 * newest figure for each. A figure that is not known says so in words, and is never drawn as nought or as the other one.
 */

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The first figure is a ring and the newest a full dot, so the two are told apart by shape as well as colour. */
const RING = 'block h-[12px] w-[12px] rounded-full border-[2.5px] border-series-1 bg-panel';
const DOT = 'block h-[12px] w-[12px] rounded-full bg-series-1';

/** Which figure the page is on. Each is an address, so a screen can be kept or sent. */
function Figures({ symbol, given, on }: { symbol: string; given: Paired[]; on: Paired }) {
  return (
    <nav aria-label="Figure" data-segments className="grid !auto-cols-[minmax(min-content,1fr)] grid-flow-col gap-[4px] rounded-control bg-well p-[4px]">
      {given.map((measure) => (
        <Link key={measure} href={firstNewestHref(symbol, measure)} replace scroll={false} prefetch={false} aria-current={measure === on ? 'page' : undefined}
          className={`grid min-h-11 place-items-center rounded-[7px] px-[6px] py-[4px] text-center text-sub ${measure === on ? 'bg-panel font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.15)]' : 'text-ink-2'}`}>
          {PAIRED_NAMES[measure]}
        </Link>
      ))}
    </nav>
  );
}

const Mark = ({ look, at }: { look: string; at: number }) => (
  <span className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 ${look}`} style={{ top: `${at.toFixed(1)}%` }} />
);

/** One column a quarter: a ring for the first figure where it is not the newest, a dot for the newest, and "?" where a side is not known. */
function QuartersChart({ quarters, measure }: { quarters: QuarterPair[]; measure: Paired }) {
  const values = quarters.flatMap((quarter) => [quarter[measure]?.first, quarter[measure]?.newest].flatMap((side) => (side ? [side.value] : [])));
  const { marks, top, bottom } = marksFor(Math.min(...values), Math.max(...values));
  const at = (value: number) => ((top - value) / (top - bottom)) * 100;
  const words = markWords(marks);
  const columns = { gridTemplateColumns: `repeat(${quarters.length}, minmax(0, 1fr))` };
  const years = quarters.map((quarter) => lastMonth(quarter).getUTCFullYear());
  const heard = quarters.map((quarter) => `${quarterWords(quarter)}: ${standingOf(quarter[measure]) === 'same' ? `${besideWords([quarter[measure]!.newest!.value])[0]}${quarter[measure]!.newest!.value < 0 ? ' loss' : ''}, the same each time` : pairWords(quarter[measure])}`);
  return (
    <div role="img" aria-label={`${PAIRED_NAMES[measure]} by quarter. ${heard.join('. ')}.`} className="pr-[44px]">
      <div className="relative h-[140px]">
        <div className="absolute inset-0 grid" style={columns}>
          {quarters.map((quarter) => {
            const standing = standingOf(quarter[measure]);
            return standing === 'same' || standing === 'changed' ? <span key={quarter.periodEnd} /> : (
              <span key={quarter.periodEnd} data-not-known className="mx-px rounded-control bg-track pt-[4px] text-center text-[16px] font-bold leading-5 text-ink-2">?</span>
            );
          })}
        </div>
        {/* The figures keep clear of the "?" above them. */}
        <div className="absolute inset-x-0 bottom-0 top-[24px]">
          {marks.map((mark, place) => (
            <span key={mark} className="absolute inset-x-0 border-t border-line" style={{ top: `${at(mark).toFixed(1)}%` }}>
              <span className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[8px] text-small tabular-nums text-ink-3">{words[place]}</span>
            </span>
          ))}
          <div className="absolute inset-0 grid" style={columns}>
            {quarters.map((quarter) => {
              const pair = quarter[measure];
              const standing = standingOf(pair);
              const [first, newest] = [pair?.first ? at(pair.first.value) : null, pair?.newest ? at(pair.newest.value) : null];
              return (
                <span key={quarter.periodEnd} data-quarter={quarter.periodEnd} className="relative">
                  {standing === 'changed' ? <span data-between className="absolute left-1/2 w-[2.5px] -translate-x-1/2 bg-series-1" style={{ top: `${Math.min(first!, newest!).toFixed(1)}%`, height: `${Math.abs(first! - newest!).toFixed(1)}%` }} /> : null}
                  {first !== null && standing !== 'same' ? <Mark look={RING} at={first} /> : null}
                  {newest !== null ? <Mark look={DOT} at={newest} /> : null}
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <div className="mt-[6px] grid text-center text-small text-ink-3" style={columns}>
        {quarters.map((quarter) => <span key={quarter.periodEnd}>{MONTH[lastMonth(quarter).getUTCMonth()]}</span>)}
        {[...new Set(years)].map((year) => (
          <span key={year} className="justify-self-center whitespace-nowrap text-ink-2" style={{ gridColumn: `span ${years.filter((other) => other === year).length}` }}>{year}</span>
        ))}
      </div>
    </div>
  );
}

const Key = ({ children, mark }: { children: string; mark: ReactNode }) => <li className="inline-flex min-h-[24px] items-center gap-[6px]">{mark}{children}</li>;

/** Every quarter of one figure, with the ones that differ or are not known as rows to open. */
export function FirstNewestList({ symbol, quarters, measure, opened }: { symbol: string; quarters: QuarterPair[]; measure: Paired; /** The quarter open beside the list on a laptop. */ opened?: string }) {
  const newestFirst = [...quarters].reverse();
  const same = newestFirst.filter((quarter) => standingOf(quarter[measure]) === 'same');
  const others = newestFirst.filter((quarter) => standingOf(quarter[measure]) !== 'same');
  const name = PAIRED_NAMES[measure];
  return (
    <div className="grid min-w-0 content-start gap-[12px]">
      <Figures symbol={symbol} given={givenIn(quarters)} on={measure} />
      {others.length === 0 ? (
        <CompanyCard title={quarters.length === 1 ? 'Last quarter' : `Last ${quarters.length} quarters`}>
          <p className="text-title font-bold text-ink">No changes</p>
          <p className="text-sub text-ink-3">Every figure is as first reported.</p>
        </CompanyCard>
      ) : (
        <CompanyCard title={`${name} by quarter`}>
          <QuartersChart quarters={quarters} measure={measure} />
          <ul aria-label="What the marks show" className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
            <Key mark={<span aria-hidden className={RING} />}>First reported</Key>
            <Key mark={<span aria-hidden className={DOT} />}>Newest</Key>
            <Key mark={<b aria-hidden className="text-ink">?</b>}>Not known</Key>
          </ul>
        </CompanyCard>
      )}
      <ListCard title={others.length ? 'Tap a quarter' : 'Each quarter'}>
        {others.map((quarter) => {
          const known = standingOf(quarter[measure]) !== 'none';
          return <PlainRow key={quarter.periodEnd} tall name={quarterWords(quarter)} second={pairWords(quarter[measure])} picked={known && quarter.periodEnd === opened} {...(known ? { chevron: true, href: firstNewestHref(symbol, measure, quarter.periodEnd) } : {})} />;
        })}
        {same.length ? (
          <OpeningRow name={`${same.length}${others.length ? ' more' : ''} ${same.length === 1 ? 'quarter' : 'quarters'}`} second="The same figure each time">
            <ul>
              {same.map((quarter) => {
                const { value } = quarter[measure]!.newest!;
                return <KeyValueRow key={quarter.periodEnd} label={quarterWords(quarter)} value={`${value < 0 ? 'Loss of ' : ''}${besideWords([value])[0]}`} />;
              })}
            </ul>
          </OpeningRow>
        ) : null}
      </ListCard>
    </div>
  );
}

/**
 * "US$102.5bn" does not fit half a card on the narrowest phones, and a longer figure fits none: the two then stack, so that
 * neither runs into the other.
 */
const BESIDE = 'grid-cols-2 gap-x-[12px] [&>div+div]:border-l [&>div+div]:pl-[16px]';
const STACKED = 'gap-y-[12px] [&>div+div]:border-t [&>div+div]:pt-[12px]';
const STACKED_NARROW = 'max-[359px]:grid-cols-1 max-[359px]:gap-y-[12px] max-[359px]:[&>div+div]:border-l-0 max-[359px]:[&>div+div]:border-t max-[359px]:[&>div+div]:pl-0 max-[359px]:[&>div+div]:pt-[12px]';

function SidePart({ label, look, side, words, note }: { label: string; look: string; side: Side | null; words?: string; note: string }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-[6px] text-sub text-ink-2"><span aria-hidden className={look} />{label}</p>
      <p className={`whitespace-nowrap text-title font-bold tabular-nums ${side ? 'text-ink' : 'text-ink-2'}`}>{words ?? 'Not known'}</p>
      {side && side.value < 0 ? <p className="text-xs text-ink-3">A loss</p> : null}
      <p className="text-xs text-ink-3">{note}</p>
    </div>
  );
}

/** The figure as a line that steps on the day each report was filed. */
function StepsChart({ steps }: { steps: Side[] }) {
  const from = knownFrom(steps[0]!);
  const last = steps.at(-1)!;
  // The newest figure still stands, so its line runs on past the day it was filed.
  const span = Math.max(1, days(from, knownFrom(last))) / 0.8;
  const x = (side: Side) => (days(from, knownFrom(side)) / span) * 100;
  const values = steps.map((side) => side.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const y = (side: Side) => (high === low ? 50 : ((high - side.value) / (high - low)) * 100);
  const path = steps.map((side, place) => (place === 0 ? `M0 ${y(side)}` : `H${x(side).toFixed(1)}V${y(side).toFixed(1)}`)).join('');
  // A smaller loss is drawn higher, so the words beside it say it is a loss.
  const words = besideWords(values).map((text, place) => `${values[place]! < 0 ? 'Loss ' : ''}${text}`);
  const heard = steps.map((side, place) => `${words[place]!.replace('Loss ', 'a loss of ')} from ${writtenDay(knownFrom(side))}`).join(', then ');
  return (
    <div role="img" aria-label={`The figure was ${heard}.`} className="pb-[24px] pt-[24px]">
      <div className="relative h-[40px]">
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d={`${path}H100`} fill="none" className="stroke-series-1" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className={`absolute -translate-y-1/2 ${RING}`} style={{ left: 0, top: `${y(steps[0]!)}%` }} />
        <span className={`absolute -translate-x-1/2 -translate-y-1/2 ${DOT}`} style={{ left: `${x(last).toFixed(1)}%`, top: `${y(last)}%` }} />
        <span className="absolute left-0 -translate-y-full whitespace-nowrap pb-[8px] text-sub font-semibold tabular-nums text-ink" style={{ top: `${y(steps[0]!)}%` }}>{words[0]}</span>
        <span className="absolute -translate-x-full -translate-y-1/2 whitespace-nowrap bg-panel pr-[12px] text-sub font-semibold tabular-nums text-ink" style={{ left: `calc(${x(last).toFixed(1)}% - 2px)`, top: `${y(last)}%`, marginLeft: '-8px' }}>{words.at(-1)}</span>
        <span className="absolute left-0 top-full whitespace-nowrap pt-[12px] text-small text-ink-3">{writtenDay(from)}</span>
        <span className="absolute top-full -translate-x-1/2 whitespace-nowrap pt-[12px] text-small text-ink-3" style={{ left: `${x(last).toFixed(1)}%` }}>{writtenDay(knownFrom(last))}</span>
      </div>
    </div>
  );
}

const KIND = (form: string) => (form.startsWith('10-K') ? 'yearly report' : 'quarterly report');

function ReportRow({ cik, name, filing }: { cik: number | null; name: string; filing: Filing }) {
  const href = edgarFilingUrl(cik === null ? null : String(cik), filing.accession);
  return <PlainRow tall name={name} second={`${filing.form}, ${writtenDay(filing.filed)}`} {...(href ? { href, external: true } : {})} />;
}

function Reports({ cik, pair }: { cik: number | null; pair: FirstNewest }) {
  const of = (label: string, side: Side | null | undefined): Array<{ name: string; filing: Filing }> =>
    side ? [{ name: `${label}: ${KIND(side.filing.form)}`, filing: side.filing }, ...(side.nineMonths ? [{ name: `${label}: its first nine months`, filing: side.nineMonths }] : [])] : [];
  const standing = standingOf(pair);
  const rows = [
    ...of('First', pair.first),
    ...(pair.between ?? []).flatMap((side) => of('In between', side)),
    ...(standing === 'same' ? [] : pair.changedBy ? [{ name: `Changed by: ${KIND(pair.changedBy.form)}`, filing: pair.changedBy }] : of('Newest', pair.newest)),
  ];
  const split = pair.first?.nineMonths ?? pair.newest?.nineMonths;
  const changed = standing === 'changed' || standing === 'no newest';
  return (
    <ListCard title="Where each came from" foot={[...(split ? ['A company does not file its last quarter on its own: it is the year less the first nine months.'] : []), ...(changed ? ['The later report may say why it changed.', 'Lyra does not.'] : [])]}>
      {rows.map((row) => <ReportRow key={`${row.name}|${row.filing.accession}`} cik={cik} {...row} />)}
    </ListCard>
  );
}

/** One quarter opened: both figures, when each was known, what it does to the growth, and the reports. */
export function FirstNewestQuarter({ cik, quarters, quarter, measure }: { cik: number | null; quarters: QuarterPair[]; quarter: QuarterPair; measure: Paired }) {
  const pair = quarter[measure];
  if (!pair) return null;
  const standing = standingOf(pair);
  const words = besideWords([pair.first, pair.newest].flatMap((side) => (side ? [side.value] : [])));
  const longest = Math.max(...words.map((text) => text.length));
  const difference = differenceWords(pair);
  const later = quarters.find((other) => within(days(quarter.periodEnd, other.periodEnd), YEAR_DAYS));
  const growth = growthBoth(pair, later?.[measure] ?? null);
  const filed = (side: Side) => `Filed ${writtenDay(knownFrom(side))}`;
  return (
    <div className="grid min-w-0 content-start gap-[12px]" data-testid="first-newest-quarter">
      <section aria-label={`${PAIRED_NAMES[measure]}, ${quarterWords(quarter)}`} className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
        <div data-stack="lined" className={`grid [&>div+div]:border-line ${longest > 10 ? STACKED : longest > 9 ? `${BESIDE} ${STACKED_NARROW}` : BESIDE}`}>
          <SidePart label="First" look={RING} side={pair.first} words={pair.first ? words[0] : undefined} note={pair.first ? filed(pair.first) : 'No first report found'} />
          <SidePart label="Newest" look={DOT} side={pair.newest} words={pair.newest ? words.at(-1) : undefined} note={pair.newest ? filed(pair.newest) : `Changed ${writtenDay(pair.changedBy!.filed)}`} />
        </div>
        {difference ? <p className="text-sub text-ink-2">{difference}</p> : null}
      </section>
      {standing === 'no first' ? <Notice headline="Lyra has only a later figure." lines={['It cannot tell if this one was ever changed.']} /> : null}
      {standing === 'no newest' ? <Notice headline={changedWords(pair)} lines={["So this quarter's new figure is not known."]} /> : null}
      {standing === 'changed' ? (
        <CompanyCard title="What was known, and when">
          <StepsChart steps={[pair.first!, ...(pair.between ?? []), pair.newest!]} />
        </CompanyCard>
      ) : null}
      {growth && later ? (
        <ListCard title="It changes the growth" sub={`${PAIRED_NAMES[measure]}, quarter to ${writtenDay(later.periodEnd)}`}>
          <PlainRow tall name="Against the first" value={growth.first} />
          <PlainRow tall name="Against the newest" value={growth.newest} />
        </ListCard>
      ) : null}
      <Reports cik={cik} pair={pair} />
    </div>
  );
}

/** The accounts could not be read just now, which is not the same as there being none. */
export const FirstNewestUnread = () => (
  <div className="grid gap-[12px]">
    <Notice kind="trouble" headline="The SEC did not answer." lines={['No figure is shown without its report.']} />
    <TryAgain />
  </div>
);

/** The chart's card while the accounts are read. */
export const FirstNewestLoading = () => (
  <CompanyCard title="By quarter" busy>
    <span role="status" className="sr-only">Reading the accounts</span>
    {['h-[140px]', 'h-[24px] w-3/4', 'h-[52px]', 'h-[52px]'].map((size, place) => <span key={place} aria-hidden data-skeleton className={`block ${SKELETON} ${size}`} />)}
  </CompanyCard>
);

/** A company with no quarters Lyra can read. */
export const NoFirstNewest = () => (
  <EmptyState line="No figures to show" second="Lyra reads US dollar accounts filed with the SEC, and found none by quarter for this company." />
);
