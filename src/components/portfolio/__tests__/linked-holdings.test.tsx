// @vitest-environment jsdom
/** Which holdings a checked record links, and what each state of the page says. Made-up amounts. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkedHoldingsRow, LinkedHoldingsView, LinkedRecordView, shareHeld } from '@/components/portfolio/LinkedHoldingsView';
import { linkRecords } from '@/lib/findings/holding-links';
import { supplyRecords } from '@/lib/findings/supply-records';
import type { DashboardData, PortfolioHolding } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: () => {}, push: () => {}, refresh: () => {} }) }));
vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => ({}) }));

beforeEach(() => {
  installMemoryStorage();
});
afterEach(cleanup);

const all = supplyRecords('2026-12-31');
const records = linkRecords(all);
const held = (symbol: string, marketValue = 1000, over: Partial<PortfolioHolding> = {}): PortfolioHolding =>
  ({ symbol, currency: 'USD', quantity: 10, averagePrice: 50, currentPrice: marketValue / 10, marketValue, portfolioWeight: 0, ...over }) as PortfolioHolding;
const account = (portfolio: PortfolioHolding[], over: Partial<DashboardData> = {}) => ({ mode: 'supabase', generatedFrom: 'supabase', portfolio, signals: [], ...over }) as unknown as DashboardData;
const show = (data: DashboardData) => render(<LinkedHoldingsView data={data} records={records} checked={61} />);

describe('the page', () => {
  it('names the shared customer, how many holdings lead to it and their share, each opening its record', () => {
    show(account([held('TSM', 2000), held('AMKR', 500), held('MP', 500), held('CBA.AX', 7000)]));
    const card = screen.getByRole('region', { name: 'Same customer: Apple' });
    expect(card.textContent).toContain('3 of your 4 holdings, 30% of your portfolio');
    const rows = within(card).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href')).sort()).toEqual(['/portfolio/linked/amkor-to-apple', '/portfolio/linked/mp-materials-to-apple', '/portfolio/linked/tsmc-to-apple']);
    expect(rows.find((row) => row.textContent!.includes('MP'))!.textContent).toContain('Agreed');
    expect(screen.queryByText('One of your holdings supplies another')).toBeNull();
    expect(screen.getByText('Checked your 4 holdings against 61 records')).toBeTruthy();
  });

  it('draws a holding that supplies another', () => {
    show(account([held('AMD'), held('ORCL')]));
    const row = within(screen.getByRole('region', { name: 'One of your holdings supplies another' })).getByRole('link');
    expect(row.textContent).toMatch(/AMD.*to.*ORCL/);
    expect(screen.queryByText('Same customer')).toBeNull();
  });

  it('says none were found without saying there are none', () => {
    show(account([held('CBA.AX'), held('CSL.AX')]));
    expect(screen.getByText('No links found in the records')).toBeTruthy();
    expect(screen.getByText(/which does not prove there are none/)).toBeTruthy();
  });

  it('asks for a second holding, and shows no link when the holdings did not load', () => {
    show(account([held('TSM')]));
    expect(screen.getByRole('link', { name: 'Add holding' }).getAttribute('href')).toBe('/portfolio#add-holding');
    cleanup();
    show(account([held('TSM'), held('AMKR')], { unavailable: true } as Partial<DashboardData>));
    expect(screen.getByRole('alert').textContent).toMatch(/Your holdings did not load/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('Same customer')).toBeNull();
  });
});

describe('their share of the portfolio', () => {
  it('is left out while any holding has no price, or two currencies have no rate', () => {
    expect(shareHeld([held('TSM'), held('MP', 1000), held('NVDA', 2000)], ['TSM', 'MP'], null)).toBeCloseTo(50);
    expect(shareHeld([held('TSM'), held('NVDA', Number.NaN, { currentPrice: Number.NaN })], ['TSM'], null)).toBeNull();
    expect(shareHeld([held('TSM'), held('CBA.AX', 1000, { currency: 'AUD' })], ['TSM'], null)).toBeNull();
  });
});

describe('the record behind a link', () => {
  const of = (supplier: string, customer: string) => all.find((record) => record.supplier === supplier && record.customer === customer)!;

  it('says what a shared customer means only to a reader who holds two of its suppliers', () => {
    render(<LinkedRecordView data={account([held('TSM'), held('AMKR')])} record={of('TSMC', 'Apple')} records={records} old={false} />);
    expect(screen.getByRole('status').textContent).toMatch(/If Apple orders less, more than one of your holdings may feel it/);
    cleanup();
    render(<LinkedRecordView data={account([held('TSM')])} record={of('TSMC', 'Apple')} records={records} old={false} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says a deal is not a delivery, and that an old record is old', () => {
    render(<LinkedRecordView data={account([])} record={of('MP Materials', 'Apple')} records={records} old />);
    expect(screen.getByText('Agreed, delivery not shown')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/over three years old/);
  });
});

describe('the way in, on Portfolio', () => {
  it('counts the links, and is left out under two holdings', () => {
    render(<ul><LinkedHoldingsRow holdings={[held('TSM'), held('AMKR'), held('MP')]} records={records} /></ul>);
    const row = screen.getByRole('link', { name: /Holdings that are linked/ });
    expect(row.getAttribute('href')).toBe('/portfolio/linked');
    expect(row.textContent).toContain('3 lead to Apple');
    cleanup();
    render(<ul><LinkedHoldingsRow holdings={[held('TSM'), held('TSM')]} records={records} /></ul>);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
