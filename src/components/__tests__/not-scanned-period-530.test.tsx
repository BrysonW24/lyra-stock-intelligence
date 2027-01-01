// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NotScannedPrice } from '@/components/NotScannedPrice';
import { TickerNotScanned } from '@/components/TickerNotScanned';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(cleanup);

it('shows the dated close without a score or invented read time', () => {
  render(<NotScannedPrice symbol="BHP.AX" initial={{
    valid: true, name: 'BHP Group', price: 45.2, currency: 'AUD',
    sessionDate: '2026-12-10', source: 'Yahoo Finance',
  }} />);
  const text = screen.getByTestId('not-scanned-price').textContent ?? '';
  expect(text).toContain('BHP Group (BHP.AX) is A$45.20');
  expect(text).toContain('Exchange close');
  expect(text).toContain('10 Dec');
  expect(text).toContain('no score, RSI or chart');
  expect(text).not.toContain('read 11 Dec');
});

it('reports a missing price without a figure or period', () => {
  render(<NotScannedPrice symbol="BHP.AX" initial={{ valid: false }} />);
  const text = screen.getByTestId('not-scanned-price').textContent ?? '';
  expect(text).toContain('price could not be read just now');
  expect(text).not.toContain('Exchange close');
  expect(text).not.toContain('Source:');
});

it('names the priced company without a contradictory unsupported heading', () => {
  render(<TickerNotScanned symbol="BHP.AX" examples={[]} priceRead={{
    valid: true, name: 'BHP Group', price: 45.2, currency: 'AUD',
    sessionDate: '2026-12-10', source: 'Yahoo Finance',
  }} />);
  // The who row, as on a scored name: the symbol is the heading and the company is under it.
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('BHP.AX');
  expect(screen.getByRole('heading', { level: 1 }).parentElement!.textContent).toBe('BHP.AXBHP Group');
  expect(screen.getByText(/Price only for BHP.AX/)).toBeTruthy();
  expect(screen.queryByText(/We don't cover BHP.AX yet|No market listing found/)).toBeNull();
});

it('says when an undated quote is from in plain words, on both price cards', () => {
  const quote = { valid: true, name: 'BHP Group', price: 45.2, currency: 'AUD', asOf: '2026-12-24T03:10:00Z', source: 'Yahoo Finance' };
  const card = render(<NotScannedPrice symbol="BHP.AX" initial={quote} />).container.textContent ?? '';
  cleanup();
  render(<TickerNotScanned symbol="BHP.AX" examples={[]} priceRead={quote} />);
  const page = screen.getByTestId('ticker-price').textContent ?? '';
  for (const text of [card, page]) {
    expect(text).toMatch(/Market price at 24 Dec/);
    expect(text).not.toMatch(/timestamp/i);
  }
});

it('says how far the price moved from the close before, on both price cards, and says nothing where the source gave no move', () => {
  const quote = { valid: true, name: 'NOVONIX', price: 0.62, currency: 'USD', changePercent: -31.24, asOf: '2026-12-30T21:00:00Z', source: 'Yahoo Finance' };
  const both = (read: typeof quote | (Omit<typeof quote, 'asOf' | 'changePercent'> & { asOf?: string | null; changePercent?: number | null; sessionDate?: string })) => {
    const card = render(<NotScannedPrice symbol="NVX" initial={read} />).container.textContent ?? '';
    cleanup();
    render(<TickerNotScanned symbol="NVX" examples={[]} priceRead={read} />);
    const page = screen.getByTestId('ticker-price').textContent ?? '';
    cleanup();
    return [card, page];
  };
  for (const text of both(quote)) expect(text).toContain('-31.2% from the close before');
  // A read that missed the move is not a flat day, and a dated close comes with no move.
  for (const text of [...both({ ...quote, changePercent: null }), ...both({ ...quote, asOf: null, sessionDate: '2026-12-30' })]) {
    expect(text).not.toContain('from the close before');
    expect(text).not.toContain('%');
  }
});

it('takes only a component from the browser file, as the page draws its card on the server', () => {
  // These tests draw both files in one place, so a server call into a 'use client' file passes here and fails on the site.
  const source = (file: string) => readFileSync(`src/components/${file}.tsx`, 'utf8');
  expect(source('TickerNotScanned')).not.toContain("'use client'");
  expect(source('NotScannedPrice')).toMatch(/^'use client';/);
  expect(source('TickerNotScanned')).toContain("import { NotScannedPrice, type Lookup } from '@/components/NotScannedPrice';");
});
