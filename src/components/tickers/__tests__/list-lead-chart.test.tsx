// @vitest-environment jsdom
/** A name opened from Saved or the watchlist prints the stock page's own change over a year. Made-up figures. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RowOpener } from '@/components/ScreenKitOpen';
import { ListLeadChart } from '../ListLeadChart';

const ask = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: ask }));

const long = { dates: ['2025-12-30', '2025-12-31', '2026-01-02', '2026-06-30', '2026-12-31'], closes: [118, 120, 125, 110, 90], lastDayFinished: true };
const points = long.dates.slice(2).map((date, at) => ({ date, value: long.closes[at + 2]! }));
const chart = (from = points) => render(<ListLeadChart symbol="AAA" series={{ currency: 'USD', points: from }} opensOn="1Y" />);
afterEach(() => { cleanup(); ask.mockReset(); });

it('asks for the closes before its own, in the body of one request, and measures the year from them', async () => {
  ask.mockResolvedValue({ AAA: long });
  chart();
  expect(await screen.findByText(/1Y closes [\u2212-]25\.0+%/)).toBeTruthy();
  expect(ask.mock.calls).toEqual([['AAA', '5y']]);
});

it('keeps the chart the list can draw when they do not come back', async () => {
  ask.mockResolvedValue(null);
  chart();
  expect(await screen.findByText(/1Y closes [\u2212-]28\.0+%/)).toBeTruthy();
});

it('asks for nothing from a shut row, and once when the row is opened', async () => {
  ask.mockResolvedValue({ AAA: long });
  render(<RowOpener label="AAA details"><ListLeadChart symbol="AAA" series={{ currency: 'USD', points }} opensOn="1Y" /></RowOpener>);
  expect(ask).not.toHaveBeenCalled();
  const row = screen.getByRole('button', { name: 'AAA details' });
  fireEvent.click(row);
  expect(await screen.findByText(/1Y closes [\u2212-]25\.0+%/)).toBeTruthy();
  fireEvent.click(row);
  expect(ask).toHaveBeenCalledOnce();
});

it('asks for nothing when its closes already reach back a year', () => {
  chart([{ date: '2025-12-31', value: 120 }, ...points]);
  expect(ask).not.toHaveBeenCalled();
});
