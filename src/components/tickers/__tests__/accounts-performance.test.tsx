// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AccountsPerformance } from '../AccountsPerformance';
import type { PerformancePeriod } from '@/lib/sec/performance';

afterEach(cleanup);

const statement = (periodEnd: string, filing: PerformancePeriod['filing'], changes: Partial<PerformancePeriod> = {}): PerformancePeriod => ({
  periodEnd, filing, otherFilings: [], sales: 120_000_000, growth: 20, grossMargin: 40, operatingMargin: 15, profit: 15_000_000,
  freeCash: 10_000_000, cashConversion: 66.67, longTermDebt: 40_000_000, deposits: null, netInterestIncome: null, returnOnAssets: null,
  ...changes,
});
const q2 = { accession: '0000000001-26-000002', filed: '2026-08-01', form: '10-Q' };
const year = { accession: '0000000001-26-000001', filed: '2026-03-01', form: '10-K' };

it('shows both period types, preserves a loss, and links evidence and the reports', () => {
  render(<ul><AccountsPerformance
    symbol="TEST" cik={1}
    performance={{
      bank: false, readAt: '2026-12-30T00:00:00Z',
      years: [statement('2025-12-31', year, { operatingMargin: -3, profit: -5_000_000, cashConversion: null })],
      quarters: [statement('2026-06-30', q2, { freeCash: -2_000_000 })],
    }}
  /></ul>);
  fireEvent.click(screen.getByText('Compare reporting periods'));
  expect(within(screen.getByRole('region', { name: 'Annual history' })).getByText('-US$5.0m')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Quarterly history' })).getByText('-US$2.0m')).toBeTruthy();
  expect(screen.getByText('Supports the case')).toBeTruthy();
  expect(screen.getByText('Challenges the case')).toBeTruthy();
  expect(screen.getByRole('link', { name: /10-Q filed/ }).getAttribute('href')).toContain('000000000126000002');
  expect(screen.getByRole('link', { name: /all nine research factors/ }).getAttribute('href')).toBe('/tickers/TEST/evidence');
});
