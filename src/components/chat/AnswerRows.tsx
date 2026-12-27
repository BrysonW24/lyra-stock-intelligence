'use client';

/**
 * Two parts of an answer in Ask, as ask-v3.html draws them. `AnswerRows` is the names under an answer (frame 4): each
 * led by its price and the day's move, with a small line of its last 30 days and the scan's own facts under its name.
 * The score is the first of those tags, because the answer's words leave each name's score to its row. `AnswerOutline`
 * is the grey shape of an answer while Lyra reads (frame 3). Every figure and word is the server's, worked out by
 * code. The closes are public ones, read by ticker alone, once for the names of one answer.
 */
import { useEffect, useState } from 'react';
import { TickerRow, type Reason } from '@/components/ScreenKit';
import { Spark, lineRangeWords, oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import type { PriceWords } from '@/lib/ai/price-words';
import { pointsWithin } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';

/** The drawing's span: "Lines show 30 days". */
const DAYS = 30;

/** One name under an answer, as the chat route gives it. */
export interface PricedRow {
  symbol: string;
  company?: string;
  score: number;
  /** The day of the close the score is from. */
  scoredDay?: string;
  /** Its price and the day's move, from the scan. A name the scan holds no row for has none. */
  price?: PriceWords;
  /** The scan's own facts on the name, short for the tag and long for a screen reader. */
  reasons?: { short: string; long: string }[];
}

/**
 * Each name's last 30 days as percent changes from the first of them, by ticker, so the lines of one answer can share
 * a scale. 'none': no line could be read, so none is drawn.
 */
type Lines = Record<string, Array<number | null>> | 'reading' | 'none';

/** One request for the names of one answer that have a price to stand beside. */
function useRowLines(symbols: string[]): Lines {
  const key = [...symbols].sort().join(',');
  const [lines, setLines] = useState<Lines>(key ? 'reading' : 'none');
  useEffect(() => {
    if (!key) return;
    let here = true;
    void requestHoldingCloses(key, '1y').then((closes) => {
      if (!here) return;
      const read: Record<string, Array<number | null>> = {};
      for (const symbol of key.split(',')) {
        const series = closes?.[symbol];
        const points = pointsWithin((series?.dates ?? [])
          .map((date, place) => ({ date, value: series!.closes[place]! }))
          .filter(({ value }) => Number.isFinite(value)), DAYS);
        if (points.length >= 2) read[symbol] = percentFromStart(points.map(({ value }) => value));
      }
      setLines(Object.keys(read).length ? read : 'none');
    });
    return () => { here = false; };
  }, [key]);
  return lines;
}

/**
 * The rows of an `AnswerCard`, so it is list items. `dayOf` says a score's day in words where the rows are not all
 * from one close; where they are, the line under the rows says the day once.
 */
export function AnswerRows({ rows, dayOf }: { rows: readonly PricedRow[]; dayOf?: (day: string | null | undefined) => string }) {
  const lines = useRowLines(rows.flatMap(({ symbol, price }) => (price ? [symbol] : [])));
  // One scale for the lines of one answer, so a name that went ten times as far is drawn ten times as tall. The two
  // ends are said once, over the rows.
  const range = typeof lines === 'string' ? null : oneScale(rows.map(({ symbol }) => lines[symbol]));
  return (
    <>
      {/* For the eye only: the lines it names are pictures, and a screen reader is given neither. Under 360px wide the
          lines are dropped (`Spark`), so these words go with them. Its room is kept when no line could be read, so
          nothing under the rows moves, a confirm card least of all. */}
      <li aria-hidden data-lines-caption className="min-h-[28px] pb-[8px] text-sub text-ink-2 max-[359px]:hidden">
        {lines === 'none' ? null : 'Lines show 30 days'}
        {range ? <span data-lines-range>{`, ${lineRangeWords(range)}`}</span> : null}
      </li>
      {rows.map(({ symbol, company, score, scoredDay, price, reasons }) => {
        const day = dayOf?.(scoredDay);
        const scored: Reason = day ? `Score ${Math.round(score)}, ${day}` : `Score ${Math.round(score)}`;
        const closes = typeof lines === 'string' ? undefined : lines[symbol];
        // Grey while the closes are read, in the line's own box, so the price beside it does not move when it arrives.
        const line = !price || lines === 'none'
          ? undefined
          : lines === 'reading'
            ? <span aria-hidden data-outline className="block h-[24px] w-[44px] shrink-0 rounded-[4px] bg-line max-[359px]:hidden" />
            : closes && <Spark values={closes} range={range} />;
        return (
          <TickerRow
            key={symbol}
            symbol={symbol}
            company={company}
            value={price?.price}
            sub={price?.move.text}
            subTone={price?.move.tone}
            spark={line}
            reasons={[scored, ...(reasons ?? [])]}
          />
        );
      })}
    </>
  );
}

const BAR = 'block rounded-cell bg-well';

/**
 * An answer's shape in grey while Lyra reads: a line of words and a shorter one, three name rows each with a logo, two
 * lines and a figure, then where it came from. A picture of waiting, so it is hidden from a screen reader, which is
 * told what is being read by the words beside it.
 */
export function AnswerOutline() {
  return (
    <div aria-hidden data-answer-outline className="terminal-panel rounded-card motion-safe:animate-pulse">
      <div className="grid gap-[12px] p-[16px]">
        <span className={`${BAR} h-[16px] w-[70%]`} />
        <span className={`${BAR} h-[12px] w-[30%]`} />
      </div>
      <ul>
        {[0, 1, 2].map((row) => (
          <li key={row} data-outline-row className="flex min-h-[52px] items-center gap-[12px] border-t border-line px-[16px] first:border-t-0">
            <span className={`${BAR} h-[36px] w-[36px] shrink-0`} />
            <span className="min-w-0 flex-1">
              <span className={`${BAR} h-[12px] w-[60%]`} />
              <span className={`${BAR} mt-[6px] h-[12px] w-[40%]`} />
            </span>
            <span className={`${BAR} h-[20px] w-[64px] shrink-0`} />
          </li>
        ))}
      </ul>
      <div className="p-[16px]">
        <span className={`${BAR} h-[12px] w-[60%]`} />
      </div>
    </div>
  );
}
