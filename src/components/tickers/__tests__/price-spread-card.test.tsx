// @vitest-environment jsdom
/** The price among the others (mockups/free-cash-and-price-spread-v3.html): the card, its states, and who is counted. TSTA is made up, and so is every figure. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PriceRow } from '@/lib/price-context';
import type { SpreadAnswer } from '@/lib/price-context-live';
import { priceSpread } from '@/lib/price-spread';
import { CountedView, PriceSpreadLoading, PriceSpreadView } from '../PriceSpreadCard';

vi.mock('@/lib/price-context-live', () => ({ getPriceSpread: async () => ({ state: 'failed' }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }), usePathname: () => '/tickers/TSTA' }));
afterEach(cleanup);

const day = { asOf: '2026-12-30', source: 'Finnhub company profile and metrics' };
const answerFor = (count: number, own = 30, lost = 2): SpreadAnswer => {
  const rows: PriceRow[] = [
    { symbol: 'TSTA', pe: own, priceToSales: 2, ...day },
    ...Array.from({ length: count }, (_, index) => ({ symbol: `P${index}`, pe: 10 + index, priceToSales: 1, ...day })),
    ...Array.from({ length: lost }, (_, index) => ({ symbol: `L${index}`, pe: -1, priceToSales: 1, ...day })),
  ];
  return { state: 'ready', spread: priceSpread('TSTA', rows, { OLD: 'old' }, [...rows.map(({ symbol }) => symbol), 'OLD', 'NEVER'])! };
};

describe('the card on the stock page', () => {
  it('draws a dot for every company compared, and opens who is left out', () => {
    const { container } = render(<PriceSpreadView symbol="TSTA" answer={answerFor(41)} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('30.0 years of profit, near the middle');
    expect(container.querySelectorAll('[data-spread-dot]')).toHaveLength(41);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('41 other companies by price in years of profit. Half sit between 20 and 40. TSTA is at 30.0.');
    expect(screen.getByText('30.0 years')).toBeTruthy();
    const row = screen.getByRole('link', { name: /41 others compared/ });
    expect(row.getAttribute('href')).toBe('/tickers/TSTA/counted');
    expect(row.textContent).toContain('4 left out, and why');
    expect(container.textContent).toContain('Finnhub, stored Wed 30 Dec');
    expect(container.textContent).toContain('It does not mean the price is wrong.');
  });

  it('keeps a crowded column inside the picture', () => {
    const rows: PriceRow[] = [{ symbol: 'TSTA', pe: 12, priceToSales: 2 }, ...Array.from({ length: 90 }, (_, index) => ({ symbol: `P${index}`, pe: 12, priceToSales: 1 }))];
    const { container } = render(<PriceSpreadView symbol="TSTA" answer={{ state: 'ready', spread: priceSpread('TSTA', rows, {}, rows.map(({ symbol }) => symbol))! }} />);
    const heights = [...container.querySelectorAll<HTMLElement>('[data-spread-dot]')].map((dot) => parseFloat(dot.style.bottom));
    expect(heights).toHaveLength(90);
    expect(Math.max(...heights) + 8).toBeLessThanOrEqual(108.1);
    expect(screen.getByText('None left out')).toBeTruthy();
  });

  it('names no middle when too few can be compared', () => {
    const { container } = render(<PriceSpreadView symbol="TSTA" answer={answerFor(14)} />);
    expect(screen.getByText('14 others have a usable figure.')).toBeTruthy();
    expect(screen.getByText('Lyra needs 20 before it names a middle.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /4 left out, and why/ })).toBeTruthy();
    expect(container.querySelector('[data-spread-picture]')).toBeNull();
  });

  it('says it did not load, says it has no figure, and holds its place while it reads', () => {
    render(<PriceSpreadView symbol="TSTA" answer={{ state: 'failed' }} />);
    expect(screen.getByText('The other companies did not load.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy();
    cleanup();
    render(<PriceSpreadView symbol="TSTA" answer={{ state: 'no-figure' }} />);
    expect(screen.getByText(/Lyra has no figure for TSTA/)).toBeTruthy();
    cleanup();
    render(<PriceSpreadLoading />);
    expect(screen.getByRole('region', { name: 'Price against profit' }).getAttribute('aria-busy')).toBe('true');
  });
});

describe('who is counted', () => {
  it('lists each reason with its count, and none that nobody has', () => {
    const { container } = render(<CountedView answer={answerFor(41)} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('41 of 45 others compared');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Compared 41, Made no profit 2, No figure stored 1, Stored over a week ago 1');
    expect(container.textContent).not.toContain('Two figures disagree');
    expect(container.textContent).toContain('Left out is never counted as nought.');
  });

  it('does not link the picture to the page it is on', () => {
    render(<PriceSpreadView symbol="TSTA" answer={answerFor(41)} linked={false} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
