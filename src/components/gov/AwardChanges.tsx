'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight, File } from 'lucide-react';
import { LoadingBar } from '@/components/LoadingBars';
import { LocalTime } from '@/components/LocalTime';
import { Beside, OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { Action, EmptyState, GroupLabel, HeadlineFigure, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { FootDays, PinKeys, PinShape, scaleFor, type PinKind } from '@/components/ScreenKitCharts';
import { PageHeader } from '@/components/ScreenKitForms';
import { sentenceCase } from '@/components/simple/award-text';
import { safeSourceUrl } from '@/components/SourceLink';
import { changeName, isSigning, readChanges, type ChangesRead, type ChangeStep } from '@/lib/award-changes';
import type { GovAward } from '@/lib/gov-awards';
import { monthWords } from '@/lib/goal-chart';
import { noYear, writtenDay } from '@/lib/local-day';
import { amountWithCode, countOf, usd } from './award-figures';
import { awardTitle, type AwardNames } from './awards-words';
import { AwardsFoot, Facts, OpenRecord, VIEW } from './OpenedContract';
import type { AwardChangesRead } from './useAwardChanges';

/** Rows shown before "Show all". Past this many changes the picture leaves out the marks for no money moved. */
const ROWS = 20;

const signed = (amount: number) => `${amount > 0 ? '+' : ''}${usd(amount)}`;

/** A change's money as its row prints it. A signing is where the contract starts, so it has no sign. */
function rowMoney(step: ChangeStep): string {
  if (step.usd === null) return 'Not given';
  if (isSigning(step)) return usd(step.usd);
  return step.usd === 0 ? 'No money' : signed(step.usd);
}

/** The same, in words, on its own page. */
function moneyMoved(step: ChangeStep): string {
  if (step.usd === null) return 'Not given';
  if (step.usd === 0) return 'None';
  if (isSigning(step)) return `${usd(step.usd)} committed`;
  return step.usd > 0 ? `${usd(step.usd)} added` : `${usd(-step.usd)} taken back`;
}

/** The second line of the row that opens this page. */
export function changesSaid(read: AwardChangesRead): string {
  if (read.status === 'failed') return 'Its changes did not load';
  if (read.status !== 'read') return 'Reading its changes';
  const { signed: start, since } = readChanges(read.list);
  if (!start || start.usd === null) return `${countOf(since, 'change')} on record`;
  return `Signed at ${usd(start.usd)}, ${since ? countOf(since, 'change') : 'no changes'} since`;
}

/** Two amounts that differ but print alike are given to the dollar. */
function bothWays(one: number, other: number): [string, string] {
  const short: [string, string] = [usd(one), usd(other)];
  const whole = (amount: number) => `${amount < 0 ? '-' : ''}US$${Math.abs(Math.round(amount)).toLocaleString('en-AU')}`;
  if (short[0] !== short[1]) return short;
  if (whole(one) !== whole(other)) return [whole(one), whole(other)];
  const exact = (amount: number) => `${amount < 0 ? '-' : ''}US$${Math.abs(amount).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return [exact(one), exact(other)];
}

const PIN_WORDS: Partial<Record<PinKind, string>> = { results: 'Signed', buy: 'Money added', sell: 'Taken back', insider: 'No money moved' };
const pinOf = (step: ChangeStep): PinKind => (isSigning(step) ? 'results' : !step.usd ? 'insider' : step.usd > 0 ? 'buy' : 'sell');

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** What was committed from its first day to the day it was read, held level between changes, with a mark on each. */
function ChangesLine({ steps, readAt }: { steps: ChangeStep[]; readAt: string }) {
  const first = steps[0]!;
  const last = steps.at(-1)!;
  const from = at(first.day);
  const to = Math.max(at(readAt.slice(0, 10)), at(last.day));
  if (to <= from) return null;
  const amounts = steps.map(({ after }) => after);
  const most = Math.max(...amounts.map(Math.abs));
  const [unit, letter]: [number, string] = most >= 1e9 ? [1e9, 'B'] : most >= 1e6 ? [1e6, 'M'] : most >= 1e3 ? [1e3, 'K'] : [1, ''];
  const { marks, top, bottom } = scaleFor(Math.min(...amounts) / unit, Math.max(...amounts) / unit);
  const x = (day: string) => ((at(day) - from) / (to - from)) * 100;
  const y = (amount: number) => ((top - amount / unit) / (top - bottom || 1)) * 100;
  const path = `M0 ${y(first.after).toFixed(1)} ${steps.slice(1).map((step) => `H${x(step.day).toFixed(1)} V${y(step.after).toFixed(1)}`).join(' ')} H100`;
  const few = steps.length <= ROWS;
  const pins = few ? steps : steps.filter((step) => pinOf(step) !== 'insider');
  const kinds = (['results', 'buy', 'sell', 'insider'] as const).filter((kind) => pins.some((step) => pinOf(step) === kind));
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  // Under four months the ends are days: two months side by side would say the same word twice.
  const long = to - from > 120 * DAY_MS;
  const ends = [iso(from), iso(to)].map(long ? monthWords : noYear);
  const said = few
    ? `Money committed: ${steps.map((step) => (isSigning(step) || step.usd ? `${usd(step.after)} on ${writtenDay(step.day)}` : `no change on ${writtenDay(step.day)}`)).join(', ')}`
    : `Money committed: from ${usd(first.after)} on ${writtenDay(first.day)} to ${usd(last.after)} on ${writtenDay(last.day)}, over ${steps.length} entries, each in the list below`;
  return (
    <>
      <p className="text-sub text-ink-2">Money committed, by the day of each change</p>
      <div className="mt-[12px] pb-[24px] pr-[48px]">
        <div className="relative h-[176px]">
          <svg role="img" aria-label={said} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {marks.map((mark) => (
              <line key={mark} x1="0" x2="100" y1={y(mark * unit).toFixed(1)} y2={y(mark * unit).toFixed(1)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            <path data-line="committed" d={path} fill="none" className="stroke-series-1" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {pins.map((step, place) => (
            <span key={`${step.number}-${place}`} aria-hidden data-pin={pinOf(step)} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(step.day).toFixed(1)}%`, top: `${y(step.after).toFixed(1)}%` }}>
              <PinShape kind={pinOf(step)} />
            </span>
          ))}
          {marks.map((mark) => (
            <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark * unit).toFixed(1)}%` }}>
              {mark === 0 ? '0' : `${mark < 0 ? '-' : ''}$${Math.abs(mark)}${letter}`}
            </span>
          ))}
          {/* The middle day is left out on the narrowest phones, where the three would meet. */}
          <span className={long ? 'hidden max-[359px]:contents' : 'contents'}><FootDays days={ends} /></span>
          {long ? <span className="contents max-[359px]:hidden"><FootDays days={[ends[0]!, monthWords(iso((from + to) / 2)), ends[1]!]} /></span> : null}
        </div>
      </div>
      <PinKeys kinds={kinds} words={PIN_WORDS} label="Marks on the line" />
    </>
  );
}

/** One change: what was committed on either side of it, then what its record says. */
function OneChange({ step, addsUp, names, url, readAt }: { step: ChangeStep; addsUp: boolean; names: string[]; url: string; readAt: string }) {
  return (
    <>
      {addsUp && !isSigning(step) ? (
        <dl className="terminal-panel flex flex-wrap items-center justify-between gap-[12px] rounded-card p-[16px]">
          {([['Before', step.before], ['After', step.after]] as const).map(([name, amount], place) => (
            <div key={name} className="contents">
              {place ? <ArrowRight aria-hidden size={24} strokeWidth={1.75} className="shrink-0 text-ink-3" /> : null}
              <div className="min-w-0">
                <dt className="text-small text-ink-3">{name}</dt>
                <dd className="font-mono text-title font-bold tabular-nums text-ink">{usd(amount)}</dd>
              </div>
            </div>
          ))}
        </dl>
      ) : null}
      <section aria-label="What the record says" className="terminal-panel rounded-card">
        <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">What the record says</h2>
        <Facts className="" rows={[['Money moved', moneyMoved(step)], ['Kind of change', step.kind && sentenceCase(step.kind)], ['Change number', step.number], ['Described as', step.words && sentenceCase(step.words, names)]]} />
      </section>
      <OpenRecord url={url} source="USAspending" readAt={readAt} />
    </>
  );
}

interface ChangesProps {
  award: GovAward;
  names: AwardNames;
  read: AwardChangesRead;
  /** When the contract's own amount was read (ISO), or ''. */
  amountReadAt: string;
  close: () => void;
  /** The change that is open, newest first. */
  opened?: number;
  onOpen: (place: number) => void;
}

const tickerOf = (award: GovAward) => award.tickers[0] ?? '';

/** How a contract reached its amount, as award-changes-v3.html draws it: the line, then each change, newest first. */
export function AwardChangesPage(props: ChangesProps) {
  const { award, names, read, amountReadAt, close } = props;
  const head = <PageHeader title="How it got here" sub={[awardTitle(award, names), tickerOf(award)].filter(Boolean).join(' · ')} onBack={close} />;
  if (read.status === 'read') return <Listed {...props} head={head} list={read.list} />;
  if (read.status === 'failed') {
    return (
      <div className={VIEW}>
        {head}
        {award.amountIssue ? null : (
          <div className="terminal-panel rounded-card p-[16px]">
            <HeadlineFigure label="Committed" value={amountWithCode(award)} note={amountReadAt ? <>From the contract, read <LocalTime iso={amountReadAt} /></> : 'From the contract'} />
          </div>
        )}
        <Notice kind="trouble" headline="Its changes did not load" lines={award.amountIssue ? [] : ['The amount above is still right.']} />
        <Action quiet wide onClick={read.again}>Try again</Action>
      </div>
    );
  }
  return (
    <div className={VIEW} aria-busy>
      {head}
      <p role="status" className="sr-only">Reading its changes</p>
      <div className="terminal-panel grid gap-[12px] rounded-card p-[16px]"><LoadingBar className="h-[16px] w-2/5" /><LoadingBar className="h-[38px] w-3/5" /><LoadingBar className="h-[176px] w-full" /></div>
      <div className="terminal-panel grid gap-[12px] rounded-card p-[16px]">{[0, 1, 2, 3].map((row) => <LoadingBar key={row} className="h-[44px] w-full" />)}</div>
    </div>
  );
}

function Listed({ award, names, close, opened, onOpen, head, list }: ChangesProps & { head: ReactNode; list: Extract<AwardChangesRead, { status: 'read' }>['list'] }) {
  const beside = useBeside();
  const [all, setAll] = useState(false);
  /** On a laptop a change opens beside the list, the newest first, so nothing is added to the page's history. */
  const [picked, setPicked] = useState<number>();
  const read: ChangesRead = readChanges(list);
  const { steps, signed: start, since, total, addsUp } = read;
  const newest = [...steps].reverse();
  const shown = all ? newest : newest.slice(0, ROWS);
  const { list: rows, column } = useCursorBeside(beside, beside && picked !== undefined ? String(picked) : undefined, shown.map((_, place) => String(place)));
  const url = safeSourceUrl(award.source.url) ?? '';
  const company = [award.recipient, ...award.tickers.map((ticker) => names.companies[ticker] ?? '')].filter(Boolean);
  const symbol = tickerOf(award);
  const foot = (after = '') => <AwardsFoot>{after ? '' : 'Changes: '}USAspending, read <LocalTime iso={list.readAt} />{after}</AwardsFoot>;
  const one = (step: ChangeStep) => <OneChange step={step} addsUp={addsUp} names={company} url={url} readAt={list.readAt} />;
  const alone = !beside && opened !== undefined ? newest[opened] : undefined;
  if (alone) {
    return (
      <div className={VIEW}>
        <PageHeader title={changeName(alone)} sub={[writtenDay(alone.day), symbol].filter(Boolean).join(' · ')} onBack={close} />
        {one(alone)}
        {foot(isSigning(alone) ? '' : ' · The record gives no reason')}
      </div>
    );
  }
  const signedOn = start && start.usd !== null ? start : null;
  const unchanged = addsUp && Boolean(start) && since === 0;
  const [comesTo, says] = bothWays(total, list.committedUsd);
  const showing = unchanged ? undefined : newest[picked ?? opened ?? 0];
  return (
    <div className={VIEW}>
      {head}
      <Beside opened={beside && showing ? (
        <section ref={column} tabIndex={-1} aria-label={`${changeName(showing)}, ${writtenDay(showing.day)}`} className={`${OPENED_COLUMN} grid gap-[12px]`}>
          <GroupLabel>{`${changeName(showing)}, ${writtenDay(showing.day)}`}</GroupLabel>
          {one(showing)}
        </section>
      ) : undefined}>
        {addsUp ? (
          <div className="terminal-panel grid gap-[12px] rounded-card p-[16px]">
            <HeadlineFigure
              label={unchanged ? 'Committed' : `Committed after ${countOf(since, 'change')}`}
              value={usd(list.committedUsd)}
              note={signedOn ? (unchanged ? `Signed on ${writtenDay(signedOn.day)}` : `Signed at ${usd(signedOn.usd!)} on ${writtenDay(signedOn.day)}`) : undefined}
            />
            {unchanged ? null : <div><ChangesLine steps={steps} readAt={list.readAt} /></div>}
          </div>
        ) : (
          steps.some((step) => step.usd === null) ? (
            <Notice kind="caution" headline="A change has no amount" lines={[`The contract says ${usd(list.committedUsd)} committed.`, 'The running total cannot be checked.']} />
          ) : <Notice kind="caution" headline="The contract totals differ" lines={[`The changes come to ${comesTo}.`, `The contract says ${says}.`]} facts={['One may be missing from the list USAspending gave, so no line is drawn.']} />
        )}
        {unchanged ? (
          <div className="terminal-panel rounded-card"><EmptyState icon={File} group="research" line="No changes on record" second="It stands as it was signed." /></div>
        ) : (
          <div ref={rows} data-changes>
            <ListCard title="Every change, newest first" actions={newest.length > shown.length ? <Action quiet wide onClick={() => setAll(true)}>{`Show all ${newest.length}`}</Action> : undefined}>
              {shown.map((step, place) => (
                <PlainRow key={`${step.number}-${place}`} tall chevron name={changeName(step)} second={writtenDay(step.day)} value={rowMoney(step)} picked={beside && showing === step} onClick={() => (beside ? setPicked(place) : onOpen(place))} />
              ))}
            </ListCard>
          </div>
        )}
        {addsUp || beside ? null : <OpenRecord url={url} source="USAspending" readAt={list.readAt} />}
        {foot()}
      </Beside>
    </div>
  );
}
