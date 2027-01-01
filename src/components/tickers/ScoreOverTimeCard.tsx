'use client';

import { useState, type CSSProperties, type MouseEvent } from 'react';
import { CompareTable, HeadlineFigure } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { Sentences } from '@/components/Sentences';
import { formatSessionDay } from '@/lib/format';
import type { BandEdges } from '@/lib/score-bands';
import { namePlace, type NamePlace } from './name-place';
import { daysBeside, dayTitle, signedScore, type ScoreOverTimeRead, type ScoreRow, type ScoreSpan } from './score-over-time';

/**
 * "The score over time" (mockups/company-page-dots-v3.html, frames 5 and 6): the score at each close, the two bands it is
 * read against, and the day that was pressed with the days either side. Every figure arrives worked out. `today` is the
 * score shown above the card: that one can be read in the middle of a day, so when the two differ the card says why.
 */
export function ScoreOverTimeCard({ read, today, edges }: { read: ScoreOverTimeRead; today: number; edges: BandEdges }) {
  const [range, setRange] = useState<ScoreSpan['range']>('3M');
  const [pressed, setPressed] = useState<string | null>(null);
  const span = read.spans.find((one) => one.range === range) ?? read.spans[read.spans.length - 1]!;
  const drawn = read.rows.slice(span.from).filter((row): row is ScoreRow & { score: number } => row.score !== null);
  const at = drawn.findIndex(({ day }) => day === pressed);
  const [first, middle, last] = [drawn[0]!, drawn[Math.floor((drawn.length - 1) / 2)]!, drawn[drawn.length - 1]!];
  const day = at < 0 ? undefined : drawn[at];
  const [top, bottom] = [span.marks[0]!, span.marks[span.marks.length - 1]!];
  // The top figure is left out where it would sit on the strong level's: 16px of words on 176px of plot.
  const crowded = top !== edges.alert && (top - edges.alert) * 11 < top - bottom;
  return (
    <>
      <section aria-label="The score over time" data-testid="score-over-time" className="terminal-panel grid gap-[8px] rounded-panel p-[16px]">
        <h2 className="text-body font-[650] text-ink">The score over time</h2>
        <HeadlineFigure label={span.label} value={span.value} note={span.note} />
        {read.spans.length > 1 ? <Segmented label="How far back" value={span.range} onChange={setRange} options={read.spans.map((one) => ({ value: one.range, label: one.range }))} /> : null}
        <PriceChart
          points={drawn.map(({ score }) => score)}
          marks={span.marks}
          markWords={(mark) => (crowded && mark === top ? '' : String(mark))}
          days={[first, middle, last].map((row) => row.name.replace(/^\S+ /, ''))}
          alerts={[{ side: 'above', price: edges.alert }]}
          label={span.heard}
          slot="own"
          tall={176}
          over={<Days rows={drawn} marks={span.marks} edges={edges} at={at < 0 ? null : at} onDay={(place) => setPressed(drawn[place]!.day)} />}
        />
        {/* The day is said here too: on a phone the table under the card can be below the screen. */}
        <p data-testid="score-said" className={`text-small ${day ? 'font-semibold text-ink' : 'text-ink-3'}`}>{day ? dayTitle(day) : 'Press a day to read its score.'}</p>
        <p className="text-small text-ink-3">
          <Sentences
            plain
            headline="Worked out again today from past closes, with today's rules."
            lines={['Not what Lyra showed on those days.', today !== last.score && `It ends at the close on ${formatSessionDay(read.through)}, so it can differ from the score above.`, `Yahoo Finance daily closes, to ${formatSessionDay(read.through)}.`]}
          />
        </p>
      </section>
      {day ? (
        <section aria-label={dayTitle(day)} data-testid="score-day" className="terminal-panel rounded-panel p-[16px]">
          <h3 className="text-body font-semibold text-ink">{dayTitle(day)}</h3>
          <CompareTable
            tight
            caption={`The score around ${day.name}`}
            names={['Score', 'Change', read.unit]}
            rows={daysBeside(read.rows, read.rows.indexOf(day)).map((row) => ({
              measure: row.name,
              picked: row === day,
              values: [{ text: row.score === null ? 'No close' : String(row.score) }, { text: row.change === null ? '-' : signedScore(row.change) }, { text: row.close ?? '-' }],
            }))}
          />
          <p className="pt-[12px] text-small text-ink-3">
            <Sentences plain headline="A score measures a setup." lines={['It cannot tell you what comes next.']} />
          </p>
        </section>
      ) : null}
    </>
  );
}

const SIDE: Record<NamePlace, string> = { left: 'left-0', middle: 'left-1/2 -translate-x-1/2', right: 'right-0' };

/**
 * The bands' names on their lines, where the score's own line is not behind them, and one control over the whole line:
 * three months of days are 3px apart on a phone, so a press or a drag takes the nearest day and the arrow keys walk
 * along them, as on the candles.
 */
function Days({ rows, marks, edges, at, onDay }: { rows: Array<ScoreRow & { score: number }>; marks: number[]; edges: BandEdges; at: number | null; onDay: (place: number) => void }) {
  const [top, bottom] = [marks[0]!, marks[marks.length - 1]!];
  const down = (score: number) => `${(((top - score) / (top - bottom || 1)) * 100).toFixed(2)}%`;
  const last = rows.length - 1;
  const left = at === null ? null : `${((at / last) * 100).toFixed(2)}%`;
  const nearest = (event: MouseEvent<HTMLInputElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    if (area.width === 0) return;
    const place = Math.min(last, Math.max(0, Math.round(((event.clientX - area.left) / area.width) * last)));
    if (place !== at) onDay(place);
  };
  return (
    <>
      {[{ name: 'Strong setup', edge: edges.alert }, { name: 'Worth watching', edge: edges.watchlist }].map(({ name, edge }) => {
        const place = namePlace(rows.map(({ score }) => score), edge, top, bottom);
        // With the line behind every place, the name keeps its own and has the card's colour behind it, thin enough to see the line.
        return <span key={name} aria-hidden data-name-place={place ?? 'covered'} className={`pointer-events-none absolute -translate-y-full text-small text-ink-2 ${place ? SIDE[place] : 'left-0 bg-panel/75 pr-[4px]'}`} style={{ top: down(edge) }}>{name}</span>;
      })}
      {left === null ? null : (
        <>
          <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-line-strong" style={{ left }} />
          <span aria-hidden data-score-dot className="pointer-events-none absolute h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-blue" style={{ left, top: down(rows[at!]!.score) }} />
        </>
      )}
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={at ?? last}
        onChange={(event) => onDay(Number(event.target.value))}
        // A key press arrives as a click with no place on the screen.
        onClick={(event) => (event.detail === 0 ? undefined : nearest(event))}
        onPointerMove={(event) => (event.buttons === 1 ? nearest(event) : undefined)}
        aria-label="Day to read"
        aria-valuetext={dayTitle(rows[at ?? last]!)}
        style={{ touchAction: 'pan-y' } as CSSProperties}
        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0 [&::-moz-range-thumb]:h-full [&::-moz-range-thumb]:w-px [&::-webkit-slider-runnable-track]:h-full [&::-webkit-slider-thumb]:h-full [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none"
      />
      <span aria-hidden className="pointer-events-none absolute -inset-[4px] rounded-control peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-focus" />
    </>
  );
}
