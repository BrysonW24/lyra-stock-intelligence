// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on the three lists that write the opened row into the address: Smart Money,
 * Well-known investors and Filings. Writing the address there clears the page's entry in the browser's history, so
 * these tests open a row after choosing and check the choices are still on the entry once the page has drawn. "Back"
 * is the page mounted again on the same entry, and "a link" is a new entry, as in back-keeps-choice.test.tsx.
 */
import type { ReactElement, ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a> }));
// No price is read here.
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

import { SmartMoneyCard } from '@/components/SmartMoneyCard';
import { FilingsView } from '@/components/filings/FilingsView';
import { InvestorRadar } from '@/components/investors/InvestorRadar';
import { SMART_MONEY, isExampleRow } from '@/lib/smart-money';
import { getInvestors, type Investor } from '@/lib/world-radar';

const startAt = (address: string) => window.history.replaceState(null, '', address);
beforeEach(() => startAt('/'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // What is open is kept in the address, so the next test starts with nothing open.
  startAt('/');
});

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
/** A link to the page: a new entry, with only what Next puts there. */
const followALink = (address: string) => window.history.pushState({ __NA: true }, '', address);
/** Leaves the page and comes Back to the same entry, with its address. */
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
/** The chip that is on, read from the page itself: an opened row's sheet is not asked for its name. */
const chipOn = (group: string) => document.querySelector(`[role="group"][aria-label="${group}"] [aria-pressed="true"]`)?.textContent;
const chip = (group: string, name: string) => [...document.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`)].find((button) => button.textContent === name)!;

describe('Smart Money, on Back', () => {
  const base = SMART_MONEY.filter(isExampleRow)[0]!;
  // Example events: twelve from a government, twelve from big tech.
  const items = Array.from({ length: 24 }, (_, i) => ({ ...base, backer: i % 2 ? 'big-tech' as const : 'government' as const, ticker: `T${i}`, company: `Example ${i}`, catalyst: `Deal ${i}` }));
  const page = <SmartMoneyCard items={items} live />;
  const rows = () => document.querySelectorAll('ul[aria-label="Backing events"] > li').length;

  it('keeps the backer chosen and how far the list was opened, through a row opened in place', () => {
    startAt('/smart-money');
    render(page);
    expect(rows()).toBe(10);
    fireEvent.click(chip('Backing', 'Big tech'));
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    expect(rows()).toBe(12);
    expect(kept()).toEqual({ 'smart.choice': 'big-tech', 'smart.limit': 20 });

    // Opening an event writes it into the address, which clears the entry. The choices are back once the page has drawn.
    fireEvent.click(within(document.querySelector('ul[aria-label="Backing events"]') as HTMLElement).getByText('Deal 1'));
    expect(window.location.search).toContain('event=');
    expect(kept()).toEqual({ 'smart.choice': 'big-tech', 'smart.limit': 20 });

    leaveAndComeBack(page);
    expect(chipOn('Backing')).toBe('Big tech');
    expect(rows()).toBe(12);
  });

  it('opens on All and ten events when a link is followed to it', () => {
    startAt('/smart-money');
    render(page);
    fireEvent.click(chip('Backing', 'Government'));
    cleanup();
    followALink('/smart-money');
    render(page);
    expect(chipOn('Backing')).toBe('All');
    expect(rows()).toBe(10);
  });

  it('ignores a kept backer the list does not have, and a count below where it opens', () => {
    window.history.replaceState({ lyraKept: { 'smart.choice': 'toString', 'smart.limit': 3 } }, '', '/smart-money');
    render(page);
    expect(chipOn('Backing')).toBe('All');
    expect(rows()).toBe(10);
  });
});

describe('Well-known investors, on Back', () => {
  const manager = (id: string): Investor => ({
    ...getInvestors()[0]!, id, name: `Manager ${id}`, themes: [], source: 'sec', periodEnd: '2026-09-30',
    moves: [{ symbol: 'AAA', name: 'Example A', action: 'new' }, { symbol: 'BBB', name: 'Example B', action: 'hold' }],
  });
  const page = <InvestorRadar investors={Array.from({ length: 8 }, (_, i) => manager(`m${i}`))} themesBySlug={{}} smallCapSymbols={[]} />;
  const checked = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';

  it('keeps every manager listed and an opened manager on Top holdings, through the manager opened in place', () => {
    startAt('/investors');
    render(page);
    expect(screen.queryByText('Manager m6')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 8' }));
    expect(kept()).toEqual({ 'investors.all': true });

    // Opening a manager writes it into the address, which clears the entry.
    fireEvent.click(screen.getByRole('button', { name: /Manager m6/ }));
    expect(window.location.search).toBe('?manager=m6');
    expect(kept()).toEqual({ 'investors.all': true });
    expect(checked('Moves')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Top holdings' }));
    expect(kept()).toEqual({ 'investors.all': true, 'investors.show.m6': 'holdings' });

    leaveAndComeBack(page);
    expect(checked('Top holdings')).toBe(true);
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('keeps Held by several, and opens on Managers when a link is followed to the page', () => {
    startAt('/investors');
    render(page);
    expect(checked('Managers')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Held by several' }));
    leaveAndComeBack(page);
    expect(checked('Held by several')).toBe(true);

    cleanup();
    followALink('/investors');
    render(page);
    expect(checked('Managers')).toBe(true);
  });
});

describe('Filings, on Back', () => {
  // Example filings for one example company: twenty results.
  const rows = Array.from({ length: 20 }, (_, i) => ({
    symbol: 'TSTA', name: 'Example A', form: '8-K', filed: '2026-12-11', covers: 'Current report: results of operations',
    url: `https://www.sec.gov/Archives/edgar/data/2488/many-${i}.htm`, readAt: '2026-12-12T01:00:00Z',
  }));
  const page = <FilingsView live={{ rows, read: 1, pending: 0, unavailable: false }} />;
  const listed = () => document.querySelectorAll('a[href^="https://www.sec.gov/"]').length;

  it('keeps the kind chosen and how far the list was opened', () => {
    startAt('/filings');
    render(page);
    fireEvent.click(chip('Show filings', 'Results'));
    expect(listed()).toBe(15);
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    expect(listed()).toBe(20);
    expect(kept()).toEqual({ 'filings.kind': 'results', 'filings.shown': 30 });

    leaveAndComeBack(page);
    expect(chipOn('Show filings')).toBe('Results');
    expect(listed()).toBe(20);

    cleanup();
    followALink('/filings');
    render(page);
    expect(chipOn('Show filings')).toBe('All');
    expect(listed()).toBe(15);
  });

  it('puts the choices on the entry a filing opened beside the list starts, on a laptop', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('1280'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    startAt('/filings');
    render(page);
    fireEvent.click(chip('Show filings', 'Results'));
    const before = window.history.length;
    fireEvent.click(document.querySelector<HTMLButtonElement>('li > button')!);
    // The opened filing is an entry of its own, named in the address.
    expect(window.history.length).toBe(before + 1);
    expect(window.location.search).toContain('row=');
    expect(kept()).toMatchObject({ 'filings.kind': 'results' });
    expect((window.history.state as { storedRow?: string }).storedRow).toBeTruthy();
  });
});
