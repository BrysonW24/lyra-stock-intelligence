'use client';

import { FileSearch } from 'lucide-react';
import { Tag, TickerRow, type Reason } from '@/components/ScreenKit';
import { DataMark } from '@/components/phone/DataLabel';
import type { MarkedDay } from '@/components/radar/OpenedPrice';
import { DEFAULT_DAY_ZONE, localDayIso, noYear } from '@/lib/local-day';
import type { RowPrice } from '@/components/radar/useRowCloses';
import { themeMark } from '@/components/themes/theme-icons';
import type { EWTheme } from '@/lib/emerging-winner/types';
import { STATE_WORD, type EvidenceSourceType, type Finding, type FindingState } from '@/lib/findings/types';

export { STATE_WORD };

/** "11 Dec" from an ISO time, in the reader's Sydney day; the text as given when it is not one. */
export function findingDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Sydney' });
}

/** The time in Sydney, "3:53am". */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Australia/Sydney' }).replace(/\s/g, '').toLowerCase();
}

/** Both on one day, so the times say which came first: "from 7:54am on 15 Dec; replaced 8:54am". */
function earlierWords(found: string, replaced: string): string {
  if (findingDay(found) === findingDay(replaced)) return `Earlier finding, from ${clock(found)} on ${findingDay(found)}; replaced ${clock(replaced)}`;
  return `Earlier finding, from ${findingDay(found)}; replaced ${findingDay(replaced)}`;
}

/** Not reviewed is new, so blue; a risk to review is amber; one a reader has already put somewhere is plain grey. */
const stateKind = (state: FindingState) => (state === 'Review risk' ? ('caution' as const) : state === 'Monitor' ? ('info' as const) : undefined);

export function StateTag({ state }: { state: FindingState }) {
  return <Tag kind={stateKind(state) ?? 'plain'}>{STATE_WORD[state]}</Tag>;
}

/**
 * The company and the theme a finding is about: "Example Voice Systems · AI voice infrastructure". The company only when
 * it is more than the ticker again, and the theme only when it reads as words: a bare key such as "space-economy" waits
 * in the opened finding. `known` is the company's name from today's scan, for a finding that carries only its ticker.
 */
export function companyWords(finding: Finding, known?: string): string {
  const named = finding.entities.find((e) => e.type === 'company' && e.id === finding.symbol)?.name;
  const company = named && named !== finding.symbol ? named : known;
  const theme = finding.entities.find((e) => e.type === 'theme')?.name;
  const words = (name: string | undefined) => (name && /[A-Z\s]/.test(name) ? name : undefined);
  return [company, words(theme)].filter(Boolean).join(' · ');
}

/**
 * What was found, as the short words of a tag: the finding's title without the ticker the row already leads with, so
 * "WDAY strong setup" is "Strong setup". A title that does not start with its ticker is given as it is.
 */
export function foundWords(finding: Finding): string {
  const title = finding.title.trim();
  if (!finding.symbol || !title.toUpperCase().startsWith(finding.symbol)) return title;
  const rest = title.slice(finding.symbol.length).replace(/^[\s:,-]+/, '');
  // "NVDAX" starts with NVDA and is another name; a title that is only the ticker has nothing left to say.
  if (!rest || rest.length === title.length - finding.symbol.length) return title;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

const DAY_WORD: Record<EvidenceSourceType, string> = {
  government_contract: 'Contract',
  filing: 'Filing',
  patent: 'Patent',
  news: 'News',
  investor_holding: 'Holding',
  scanner_signal: 'Scan',
  theme_score: 'Theme score',
};

/** The day in Sydney as the chart's own days are written: "14 Jun", where `findingDay` says "14 June". */
const chartDay = (iso: string) => noYear(Number.isNaN(Date.parse(iso)) ? iso : localDayIso(new Date(iso), DEFAULT_DAY_ZONE));

/**
 * The day the opened finding's chart marks: the day its evidence happened, a record before a reading of the market. A
 * reader's own finding stores only the day Lyra wrote it, so its dot says Found. Undefined where no day is known.
 */
export function markedDay(finding: Finding): MarkedDay | undefined {
  const dated = finding.evidence.filter((item) => item.eventDate);
  const own = dated.find((item) => !item.writtenDay && item.sourceType !== 'scanner_signal' && item.sourceType !== 'theme_score') ?? dated[0];
  if (!own) return undefined;
  if (own.writtenDay) return { date: own.eventDate, title: chartDay(finding.createdAt || own.eventDate), detail: 'Found' };
  return { date: own.eventDate, title: chartDay(own.eventDate), detail: DAY_WORD[own.sourceType] };
}

/**
 * One finding in the feed, as explore-findings-v3.html draws it: a stock row with its price, the day's move and a
 * 30-day line, and what was found under it as tags, the status first and then the company's theme. The whole row
 * opens the finding, where the chart, the evidence, the score and what could be wrong sit. A finding about no one company has no price, so it leads
 * with what was found. `spark` is its line, in room the feed keeps for it.
 */
export function FindingCard({ finding, onOpen, sample = false, company, theme, price, spark, picked = false }: { finding: Finding; onOpen: (id: string) => void; sample?: boolean; /** The company's name from today's scan. */ company?: string; /** The Lyra theme the company is in, marked after the status by that theme's icon. */ theme?: EWTheme; price?: RowPrice; spark?: React.ReactNode; /** Open beside the list. */ picked?: boolean }) {
  // Not in the drawing, whose findings are examples: a reader's own finding keeps its day, so an earlier one never reads as current.
  const day = sample || !finding.createdAt ? null : finding.replacedOn ? earlierWords(finding.createdAt, finding.replacedOn) : `Found ${findingDay(finding.createdAt)}`;
  const note =
    day || sample ? (
      <>
        {day ? <span className="mt-0.5 block text-xs text-ink-3">{day}</span> : null}
        {sample ? <DataMark kind="example" /> : null}
      </>
    ) : null;
  if (finding.symbol) {
    const status = STATE_WORD[finding.state];
    const reasons: Reason[] = [{ short: status, long: status, kind: stateKind(finding.state) }, ...(theme ? [themeMark(theme)] : []), foundWords(finding)];
    return (
      <TickerRow
        symbol={finding.symbol}
        company={companyWords(finding, company) || undefined}
        value={price?.value}
        sub={price?.sub}
        subTone={price?.tone ?? 'flat'}
        spark={spark}
        reasons={reasons}
        note={note}
        picked={picked}
        onOpen={() => onOpen(finding.id)}
      />
    );
  }
  const about = companyWords(finding);
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" onClick={() => onOpen(finding.id)} className="flex min-h-[60px] w-full items-center gap-[12px] py-[10px] text-left">
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-well text-ink-3">
          <FileSearch size={18} strokeWidth={1.75} />
        </span>
        {/* The words keep 100px, or their longest word if it is wider: with less room than that the status goes under them. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[12px] gap-y-[6px]">
          <span className="min-w-min flex-[1_1_100px]">
            <span className="block break-words text-body font-semibold leading-[1.25] text-ink">{finding.title}</span>
            {about ? <span className="mt-0.5 block break-words text-xs text-ink-3">{about}</span> : null}
            {note}
          </span>
          <span className="ml-auto flex shrink-0">
            <StateTag state={finding.state} />
          </span>
        </span>
      </button>
    </li>
  );
}
