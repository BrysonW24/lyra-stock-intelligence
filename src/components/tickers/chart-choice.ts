'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

const RANGE_KEY = 'lyra.chartRange.v1:';

/**
 * How far back one stock's chart goes, kept while the tab is open, so going to a source and Back shows the range the
 * reader had chosen. `chart` names the chart and its stock ("doing:NVDA"); null keeps nothing. It is `opens` on the
 * server, and on the first paint of a page loaded from it. A range the chart no longer offers is ignored.
 */
export function useKeptRange<T extends string>(chart: string | null, opens: T, offered: readonly T[]): [T, (next: T) => void] {
  const [range, setRange] = useState<T>(opens);
  const names = offered.join(' ');
  // Before the browser paints, so on Back the chart is drawn once, on the kept range.
  useLayoutEffect(() => {
    if (chart === null) return;
    try {
      const kept = window.sessionStorage.getItem(RANGE_KEY + chart);
      if (kept && names.split(' ').includes(kept)) setRange(kept as T);
    } catch {
      // Storage can be blocked: the chart then opens on its usual range.
    }
  }, [chart, names]);
  const choose = useCallback((next: T) => {
    setRange(next);
    if (chart === null) return;
    try {
      window.sessionStorage.setItem(RANGE_KEY + chart, next);
    } catch {
      // Not kept, still applied.
    }
  }, [chart]);
  return [range, choose];
}

export type ChartLook = 'line' | 'candles';
export const CHART_LOOK_KEY = 'lyra.stockChart.v1';

/**
 * Line or candles, remembered on this device for every stock. It is the line on the server, on the first paint and
 * for a new reader; a saved choice of candles is read straight after.
 */
export function useChartLook(): [ChartLook, (next: ChartLook) => void] {
  const [look, setLook] = useState<ChartLook>('line');
  useEffect(() => {
    try {
      if (window.localStorage.getItem(CHART_LOOK_KEY) === 'candles') setLook('candles');
    } catch {
      // Storage can be blocked: the choice then lasts for this visit only.
    }
  }, []);
  const choose = useCallback((next: ChartLook) => {
    setLook(next);
    try {
      if (next === 'candles') window.localStorage.setItem(CHART_LOOK_KEY, 'candles');
      else window.localStorage.removeItem(CHART_LOOK_KEY);
    } catch {
      // Not remembered, still applied.
    }
  }, []);
  return [look, choose];
}
