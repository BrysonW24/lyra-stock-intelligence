// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ScanHealth } from '@/app/api/health/scanner';
import { ScanHealthPanel } from '../ScanHealthPanel';

afterEach(cleanup);

const unknown: ScanHealth = {
  scope: 'US_1h', checkedAt: '2026-12-22T02:50:00Z', status: 'missing',
  completedAt: null, expectedBarAt: null, barAt: null, enabled: null, verifiedScores: null,
};

describe('Stored data US scanner panel', () => {
  it('separates job and bar times while limiting the coverage claim to US scores', () => {
    render(<ScanHealthPanel scan={{ ...unknown, status: 'current', completedAt: '2026-12-22T02:27:58Z',
      barAt: '2026-12-21T20:30:00Z', enabled: 99, verifiedScores: 99 }} />);
    expect(screen.getByRole('heading', { name: 'US hourly scan · Current' })).toBeTruthy();
    expect(screen.getByText('99 scores checked')).toBeTruthy();
    expect(screen.getByText(/Price bar opened/).querySelector('time')?.dateTime).toBe('2026-12-21T20:30:00Z');
    expect(screen.getByText(/Run finished/).querySelector('time')?.dateTime).toBe('2026-12-22T02:27:58Z');
    expect(screen.getByText(/excludes Australian quotes and annual reports/)).toBeTruthy();
  });

  it('says one score checked for a single name', () => {
    render(<ScanHealthPanel scan={{ ...unknown, status: 'current', completedAt: '2026-12-22T02:27:58Z',
      barAt: '2026-12-21T20:30:00Z', enabled: 1, verifiedScores: 1 }} />);
    expect(screen.getByText('1 score checked')).toBeTruthy();
    cleanup();
  });

  it('says how many names are too new to score, without calling the scan incomplete', () => {
    render(<ScanHealthPanel scan={{ ...unknown, status: 'current', completedAt: '2026-12-22T02:27:58Z',
      barAt: '2026-12-21T20:30:00Z', enabled: 99, verifiedScores: 95, tooNew: 4 }} />);
    expect(screen.getByRole('heading', { name: 'US hourly scan · Current' })).toBeTruthy();
    expect(screen.getByText('95 scores checked')).toBeTruthy();
    expect(screen.queryByText(/ of 95 /)).toBeNull();
    expect(screen.getByText('4 names are priced but too new to score yet.')).toBeTruthy();
    expect(screen.queryByText(/Every enabled US name/)).toBeNull();
    cleanup();
    render(<ScanHealthPanel scan={{ ...unknown, status: 'current', enabled: 99, verifiedScores: 98, tooNew: 1 }} />);
    expect(screen.getByText('1 name is priced but too new to score yet.')).toBeTruthy();
  });

  it.each([
    ['failed', 'Failed'], ['missing', 'Missing'], ['partial', 'Partial'], ['sample', 'Sample'],
    ['stale', 'Stale'], ['delayed', 'Delayed'], ['invalid', 'Unverified'],
  ] as const)('shows %s with no false count or current claim', (status, label) => {
    render(<ScanHealthPanel scan={{ ...unknown, status }} />);
    expect(screen.getByRole('heading', { name: 'US hourly scan · ' + label })).toBeTruthy();
    expect(screen.queryByText(/current|scores checked|0 of 0/i)).toBeNull();
  });
});

it('labels the last shared bar separately from the failed run', () => {
  render(<ScanHealthPanel scan={{ ...unknown, status: 'partial', savedBarAt: '2026-12-21T19:30:00Z' }} />);
  const saved = screen.getByText(/Last shared saved bar opened/);
  expect(saved.querySelector('time')?.dateTime).toBe('2026-12-21T19:30:00Z');
  expect(screen.queryByText(/current|scores checked/i)).toBeNull();
});

it('says how many names are not up to date, and only on a partial scan', () => {
  render(<ScanHealthPanel scan={{ ...unknown, status: 'partial', enabled: 99, notUpToDate: 1 }} />);
  expect(screen.getByText('In the last scan, 1 of 99 names had no new price.')).toBeTruthy();
  cleanup();
  render(<ScanHealthPanel scan={{ ...unknown, status: 'partial', enabled: 99, notUpToDate: 3 }} />);
  expect(screen.getByText('In the last scan, 3 of 99 names had no new price.')).toBeTruthy();
  cleanup();
  render(<ScanHealthPanel scan={{ ...unknown, status: 'partial', enabled: 99 }} />);
  expect(screen.queryByText(/had no new price/)).toBeNull();
});

describe('a new bar has closed and the scan that scores it has not finished', () => {
  // 1 January 2027, 4:31am in Sydney: the 11:30 bar closed at 12:30 in New York, and the last scan finished at 12:24.
  const waiting: ScanHealth = {
    ...unknown, status: 'delayed', completedAt: '2026-12-31T17:24:36Z', checkedAt: '2026-12-31T17:31:00Z',
    barAt: '2026-12-31T15:30:00.000Z', expectedBarAt: '2026-12-31T16:30:00.000Z', enabled: 98, verifiedScores: 98,
  };
  const heading = (scan: ScanHealth) => {
    cleanup();
    render(<ScanHealthPanel scan={scan} />);
    return screen.getByRole('heading').textContent;
  };

  it('says the next scan is due, and never that it is late or current', () => {
    expect(heading(waiting)).toBe('US hourly scan · Next scan due');
    expect(screen.getByText('A new hourly bar has closed. The next scan will score it, usually within half an hour.')).toBeTruthy();
    expect(screen.queryByText(/behind|delayed|current/i)).toBeNull();
    expect(screen.getByText(/Price bar opened/).querySelector('time')?.dateTime).toBe(waiting.barAt);
  });

  it('says delayed once half an hour has gone by', () => {
    expect(heading({ ...waiting, checkedAt: '2026-12-31T17:59:59Z' })).toBe('US hourly scan · Next scan due');
    expect(heading({ ...waiting, checkedAt: '2026-12-31T18:00:00Z' })).toBe('US hourly scan · Delayed');
    expect(screen.getByText('The scan is running behind the hourly schedule.')).toBeTruthy();
  });

  it('says delayed when a scan has finished since and brought no new bar, and when it is the scan that is old', () => {
    expect(heading({ ...waiting, completedAt: '2026-12-31T17:30:30Z', checkedAt: '2026-12-31T17:31:00Z' })).toBe('US hourly scan · Delayed');
    expect(heading({ ...waiting, barAt: waiting.expectedBarAt })).toBe('US hourly scan · Delayed');
  });

  it('leaves every other state alone', () => {
    expect(heading({ ...waiting, status: 'stale' })).toBe('US hourly scan · Stale');
    expect(heading({ ...waiting, status: 'partial' })).toBe('US hourly scan · Partial');
    expect(heading({ ...waiting, status: 'failed' })).toBe('US hourly scan · Failed');
  });
});
