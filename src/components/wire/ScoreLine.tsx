'use client';

import { useEffect, useState } from 'react';
import { SKELETON } from '@/components/phone/Figure';
import { footDay } from '@/components/radar/OpenedPrice';
import { Notice } from '@/components/ScreenKit';
import { ChartKeys } from '@/components/ScreenKitCharts';
import { Segmented } from '@/components/ScreenKitForms';
import { PriceChart } from '@/components/ScreenKitPrice';
import { markWords, priceMarks } from '@/components/tickers/candles';
import { requestScoreHistory } from '@/components/wire/score-history';
import type { ScoreDay } from '@/lib/live-signals';
import { withWeekday } from '@/lib/local-day';
import { PRICE_RANGES, pointsWithin, type PriceRange } from '@/lib/price-range';

const RANGES = PRICE_RANGES.filter(({ value }) => value === '1M' || value === '3M');
/** The least the scale spans, in points, so a score that hardly moved is not drawn as a climb. */
const LEAST_SPAN = 12;

function Line({ symbol, days, range }: { symbol: string; days: ScoreDay[]; range: PriceRange }) {
  const chosen = RANGES.find(({ value }) => value === range) ?? RANGES[0]!;
  const points = pointsWithin(days.map(({ day, score }) => ({ date: day, value: score })), chosen.days);
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last || points.length < 2) return <p className="text-sub text-ink-2">Too few closes to draw a line.</p>;
  const values = points.map(({ value }) => value);
  const [lowest, highest] = [Math.min(...values), Math.max(...values)];
  const low = Math.max(0, Math.min(lowest, highest - LEAST_SPAN));
  const marks = priceMarks(low, Math.max(highest, low + LEAST_SPAN));
  const middle = points[Math.floor((points.length - 1) / 2)]!;
  return (
    <>
      <PriceChart
        points={values}
        marks={marks}
        markWords={(mark) => markWords(mark, marks)}
        days={[first, middle, last].map(({ date }) => footDay(date, last.date))}
        label={`${symbol} score at each close over ${chosen.words}, from ${first.value} to ${last.value}`}
      />
      <ChartKeys label="What the line shows" keys={[{ name: 'Score', value: 'out of 100', slot: last.value >= first.value ? 'positive' : 'negative' }]} />
      <p data-score-source className="text-small text-ink-3">Scored from daily closes: Yahoo Finance, to {withWeekday(last.date)}</p>
    </>
  );
}

/**
 * The score at each close up to the change that was opened, over a month or three (explore-wire-v3.html, frame 1b). It is
 * read when the change is opened and never before. `day` is the close the change belongs to: the line never runs past it,
 * so its last figure is the one in the words above it.
 */
export function ScoreLine({ symbol, day }: { symbol: string; day: string }) {
  const [days, setDays] = useState<ScoreDay[] | 'reading' | 'failed'>('reading');
  const [range, setRange] = useState<PriceRange>('1M');
  useEffect(() => {
    let here = true;
    setDays('reading');
    void requestScoreHistory(symbol).then((answer) => {
      if (here) setDays(answer ? answer.filter((one) => one.day <= day) : 'failed');
    });
    return () => {
      here = false;
    };
  }, [symbol, day]);
  if (days === 'failed') return <Notice kind="trouble" headline="Data unavailable" lines={['The score on the days before could not be read just now.']} />;
  return (
    <>
      <Segmented label="Score range" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
      {days === 'reading' ? (
        <div aria-busy data-score-reading>
          <span className="sr-only">Reading the scores</span>
          <span aria-hidden data-skeleton className={`block h-[200px] ${SKELETON}`} />
        </div>
      ) : (
        <Line symbol={symbol} days={days} range={range} />
      )}
    </>
  );
}
