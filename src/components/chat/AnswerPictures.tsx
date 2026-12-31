'use client';

/**
 * The parts of an answer in Ask that code draws, as ask-v3.html draws them: the pulse line that opens it (frames 4, 5
 * and 5b), what moved the reader's portfolio (frame 5), a company's five checks (frame 5b), and the sources under it
 * with the list one tap down (frame 6). Every word and figure arrives worked out by the server (`lib/ai/answer-pictures`)
 * except the 30-day fall, which is worked out here from public closes asked for by ticker alone.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, BarChart3, BookOpen, Briefcase, CalendarDays, FileText, Gauge, Globe, NotebookPen, Radar, Search, type LucideIcon } from 'lucide-react';
import { HeadlineRow, PlainRow, type TileGroup } from '@/components/ScreenKit';
import { MoveBars, seriesSlots } from '@/components/ScreenKitCharts';
import { Sheet } from '@/components/ScreenKitForms';
import { RangeBar } from '@/components/ScreenKitPlan';
import type { AccountsPicture, AskSource, BookPicture, SourceKind } from '@/lib/ai/answer-pictures';
import { monthFall, type MonthFall } from '@/lib/ai/month-fall';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';

/** The one line an answer opens with. */
export function PulseLine({ text }: { text: string }) {
  return <p data-pulse className="font-semibold leading-relaxed text-ink [overflow-wrap:anywhere]">{text}</p>;
}

/** A 10px mark before a row's name: filled for what is so, a ring for a check that is not met, so it differs by shape. */
function Mark({ kind }: { kind: 'fall' | 'pass' | 'fail' | 'unknown' }) {
  const look = { fall: 'bg-negative', pass: 'bg-positive', fail: 'border-2 border-ink', unknown: 'border-2 border-line-strong' }[kind];
  return <span aria-hidden data-mark={kind} className={`block h-[10px] w-[10px] rounded-full ${look}`} />;
}

/** The holding that fell most over 30 days. Undefined while its closes are read. */
function useMonthFall(names: string[]): MonthFall | undefined {
  const key = [...names].sort().join(',');
  const [fall, setFall] = useState<MonthFall>();
  useEffect(() => {
    let here = true;
    void Promise.all([requestHoldingCloses(key, '1y'), requestPortfolioFrame()]).then(([closes, frame]) => {
      if (here) setFall(monthFall(key.split(','), closes, frame?.indices));
    });
    return () => { here = false; };
  }, [key]);
  return fall;
}

/** What each holding added or took, then the one that fell most over 30 days. For an `AnswerCard`'s `rows`, so it is list items. */
export function BookRows({ book }: { book: BookPicture }) {
  const slots = seriesSlots(book.names);
  const fall = useMonthFall(book.names);
  return (
    <>
      <li data-book-bars className="border-b border-line pb-[12px]">
        <MoveBars
          label="What each holding added or took, in money"
          rows={book.bars.map(({ name, money, text, rest, plain }) => ({ name, value: money, text, slot: rest ? 'other' as const : slots.get(name), plain }))}
        />
        {book.notes.length ? <div className="mt-[8px] text-small text-ink-3">{book.notes.map((note) => <p key={note}>{note}</p>)}</div> : null}
      </li>
      {fall ? (
        <PlainRow
          tall
          lead={<Mark kind={fall.symbol ? 'fall' : 'unknown'} />}
          name={fall.line}
          second={fall.index}
          {...(fall.symbol && book.pages.includes(fall.symbol) ? { href: `/tickers/${fall.symbol}`, chevron: true } : {})}
        />
      ) : (
        // The row's own height while the closes are read (two lines of its name on a small phone), so what is under it stays.
        <li data-month-outline className="flex min-h-[54px] items-center gap-3 py-1.5 max-[359px]:min-h-[78px]">
          <span aria-hidden className="block h-[12px] w-[60%] rounded-cell bg-well motion-safe:animate-pulse" />
          <span className="sr-only">Reading 30 days of prices</span>
        </li>
      )}
    </>
  );
}

const counted = (count: number) => `${count} ${count === 1 ? 'check' : 'checks'}`;
const sentences = (names: string[]) => `${names.join('. ')}.`;

/** A company's five checks, the ones that fail first and each with why. For an `AnswerCard`'s `rows`, so it is list items. */
export function AccountsRows({ accounts }: { accounts: AccountsPicture }) {
  const { symbol, fails, passes, missing, debt } = accounts;
  // The longer of the two ends 86% of the way along, as drawn, so the mark never sits on the track's end.
  const full = debt ? Math.max(debt.owed, debt.line) / 0.86 : 1;
  return (
    <>
      {fails.map(({ name, why }) => (
        <PlainRow key={name} tall lead={<Mark kind="fail" />} name={`Fails: ${name.charAt(0).toLowerCase()}${name.slice(1)}`} second={why} />
      ))}
      {debt ? (
        <li data-debt className="border-b border-line pb-[8px] pt-[12px]">
          <RangeBar
            fills={[{ name: 'Long-term debt', share: debt.owed / full, tone: 'accent', figure: debt.owedWords }]}
            mark={{ at: debt.line / full, name: 'The most that passes', figure: debt.lineWords }}
            label={`Long-term debt ${debt.owedWords}, against ${debt.lineWords}, the most that passes`}
          />
        </li>
      ) : null}
      {passes.length ? <PlainRow tall lead={<Mark kind="pass" />} name={`Passes: ${counted(passes.length)}`} second={sentences(passes)} href={`/tickers/${symbol}`} chevron /> : null}
      {missing.length ? <PlainRow tall lead={<Mark kind="unknown" />} name={`Not in the filing: ${counted(missing.length)}`} second={sentences(missing)} /> : null}
    </>
  );
}

/** What stands for each kind of source in the list, coloured by the group its page belongs to. */
const SOURCE_TILE: Record<SourceKind, { icon: LucideIcon; group: TileGroup }> = {
  scan: { icon: Radar, group: 'discover' },
  prices: { icon: BarChart3, group: 'desk' },
  holdings: { icon: Briefcase, group: 'desk' },
  accounts: { icon: FileText, group: 'research' },
  score: { icon: Gauge, group: 'practice' },
  guides: { icon: BookOpen, group: 'learn' },
  calendar: { icon: CalendarDays, group: 'discover' },
  market: { icon: Activity, group: 'discover' },
  economy: { icon: Globe, group: 'research' },
  record: { icon: NotebookPen, group: 'desk' },
  notes: { icon: Search, group: 'research' },
};

/** The most sources the line names. The list holds them all. */
const NAMED = 3;
/** Let each line reserve the full tap height. Negative margins overlap two sources when they wrap. */
const LINK = 'inline-block min-h-[44px] min-w-[44px] max-w-full align-middle text-left text-blue-info underline underline-offset-2 hover:text-ink [overflow-wrap:anywhere]';

/** Where an answer came from, by name and time, under everything else in its card. Each opens the whole list. */
export function SourcesUnder({ sources }: { sources: AskSource[] }) {
  const [open, setOpen] = useState(false);
  const named = sources.filter(({ kind }) => kind !== 'score').slice(0, NAMED);
  if (!named.length) return null;
  return (
    <>
      <p data-sources className="text-small leading-[1.6] text-ink-3">
        {'Sources: '}
        {named.map(({ name, said }, place) => (
          <span key={name}>
            {place > 0 ? <span aria-hidden> · </span> : null}
            <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={LINK}>{said ?? name}</button>
          </span>
        ))}
      </p>
      {/* Drawn over the page and not inside Ask's panel, whose blur would hold a cover to its own box. */}
      {open ? createPortal(
        <Sheet open title="Where this came from" onClose={() => setOpen(false)}>
          <ul data-source-list>
            {sources.map(({ kind, name, detail, href }) => {
              const tile = SOURCE_TILE[kind];
              return href?.startsWith('https://')
                ? <HeadlineRow key={name} title={name} meta={detail ?? ''} metaWraps href={href} external icon={tile.icon} group={tile.group} />
                : <PlainRow key={name} name={name} second={detail} icon={tile.icon} group={tile.group} href={href} chevron={Boolean(href)} />;
            })}
          </ul>
          <p className="mt-[12px] text-small leading-[1.6] text-ink-3">Code fills in or checks every figure.</p>
        </Sheet>,
        document.body,
      ) : null}
    </>
  );
}
