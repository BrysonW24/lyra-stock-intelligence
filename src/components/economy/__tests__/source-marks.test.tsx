// @vitest-environment jsdom
/** What an agency says about its own figure: a forecast is not a reading, and a preliminary or revised one says so. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

import { EconomyFigure } from '@/components/economy/EconomyReport';
import { resetCacheForTests } from '@/lib/cache';
import { parseAbsSeries } from '@/lib/economy/abs';
import { JUNE_2026, withChanges } from '@/lib/economy/__tests__/fixtures';
import { readEconomy } from '@/lib/economy/read';
import { economySeriesById, seriesKeyLabel } from '@/lib/economy/series';
import { asHeldAt, datesOf, type DatedSeries } from '@/lib/economy/vintages';

beforeEach(resetCacheForTests);
afterEach(cleanup);

const MARKS = [{ id: 'a', name: 'Preliminary' }, { id: 'r', name: 'Revised' }, { id: 'x', name: 'Forecast' }, { id: 'q', name: 'Series break' }];
/** The mark is the second attribute here, so its place has to be looked up. */
const message = (rows: [period: string, value: number | null, mark: number | null][], marks: unknown[] = MARKS) => ({ data: {
  structures: [{
    dimensions: { observation: [{ id: 'TIME_PERIOD', values: rows.map(([id]) => ({ id })) }] },
    attributes: { observation: [{ id: 'UNIT_MEASURE', values: [{ id: 'PC', name: 'Forecast' }] }, { id: 'OBS_STATUS', values: marks }] },
  }],
  dataSets: [{ observations: Object.fromEntries(rows.map(([, value, mark], index) => [index, [value, 0, mark]])) }],
} });

it('keeps a forecast out, and keeps the mark on a preliminary or revised figure', () => {
  expect(parseAbsSeries(message([['2026-Q1', 3.1, null], ['2026-Q2', 3.2, 1], ['2026-Q3', 3.5, 0], ['2026-Q4', 3.9, 2]]))).toEqual([
    { period: '2026-Q1', value: 3.1 },
    { period: '2026-Q2', value: 3.2, status: 'revised' },
    { period: '2026-Q3', value: 3.5, status: 'preliminary' },
  ]);
  expect(parseAbsSeries(message([['2026-Q3', 3.5, 3]]))).toEqual([{ period: '2026-Q3', value: 3.5 }]);
});

it('reads the two standard codes when a mark has no name', () => {
  expect(parseAbsSeries(message([['2026-Q3', 3.5, 1], ['2026-Q4', 3.9, 0]], [{ id: 'F' }, { id: 'P' }]))).toEqual([
    { period: '2026-Q3', value: 3.5, status: 'preliminary' },
  ]);
});

it('says the mark and the day of the RBA table where the figure is explained, and nothing when there is none', () => {
  const read = readEconomy(withChanges(JUNE_2026, { cpi: { status: 'preliminary' }, cashRate: { published: '2026-11-02' } }));
  const lines = (id: string) => {
    render(<EconomyFigure read={read} id={id} today="2026-12-18" />);
    const said = within(screen.getByRole('region', { name: 'About this figure' })).getByText('What this measures').closest('details')!.textContent ?? '';
    cleanup();
    return [said.includes('The ABS marks this figure preliminary.'), said.includes('The RBA dated this table 2 Nov 2026.')];
  };
  expect(lines('cpi')).toEqual([true, false]);
  expect(lines('cashRate')).toEqual([false, true]);
  expect(lines('unemployment')).toEqual([false, false]);
});

it('opens inflation at the release its monthly figures are published in', () => {
  const cpi = economySeriesById('cpi')!;
  expect(seriesKeyLabel(cpi)).toContain('CPI');
  expect(cpi.sourceUrl).toBe('https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia/latest-release');
});

it('rebuilds each of several revisions, a dropped period and a changed mark', () => {
  const reading = (day: number, observations: DatedSeries['observations']): DatedSeries => ({ readAt: `2026-12-0${day}T01:00:00Z`, observations });
  const readings = [
    reading(1, [{ period: '2026-09', value: 4, status: 'preliminary' }]),
    reading(2, [{ period: '2026-09', value: 4 }]),
    reading(3, [{ period: '2026-09', value: 4.1 }, { period: '2026-10', value: 5 }]),
    reading(4, [{ period: '2026-10', value: 5 }]),
  ];
  const stored = readings.reduce<DatedSeries | null>((before, next) => ({ ...next, ...datesOf(before, next) }), null)!;
  for (const { readAt, observations } of readings) {
    const then = asHeldAt(stored, Date.parse(readAt));
    expect(then?.readAt).toBe(readAt);
    expect(then?.observations).toEqual(observations);
  }
  expect(asHeldAt(stored, Date.parse('2026-11-30T01:00:00Z'))).toBeNull();
  expect(asHeldAt(stored, Number.NaN)).toBeNull();
});
