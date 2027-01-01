// @vitest-environment jsdom
/** The screen of theme-company-figures-v3.html. Made-up companies and figures. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRow, NoFigures, ThemeAccounts } from '@/lib/theme-accounts';

let accounts: ThemeAccounts | null = null;
const refresh = vi.fn();
vi.mock('@/lib/theme-accounts', () => ({ readThemeAccounts: async () => accounts }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

import { AccountMeasures, wholePercent } from '@/components/themes/AccountMeasures';
import { AccountsRead, NoFiguresList } from '@/components/themes/ThemeAccounts';

const row = (symbol: string, growth: number | null, profit: number | null): AccountRow => ({ symbol, name: `${symbol} Works`, yearTo: '2026-03-31', growth, profit });
const ROWS = [row('AAA', 5, 30), row('BBB', 50, -25), row('CCC', -50, 10)];
const missing: NoFigures[] = [
  { symbol: 'FAR.T', name: 'Far Works', kind: 'elsewhere', why: 'Listed in Tokyo, not read from SEC' },
  { symbol: 'NEW', name: 'New Works', kind: 'thin', why: 'No recent full year in US dollars' },
  { symbol: 'LATE', name: 'Late Works', kind: 'unread', why: 'No accounts read in the last seven days' },
];
const given = (over: Partial<ThemeAccounts> = {}): ThemeAccounts => ({ total: 6, rows: ROWS, missing, read: { from: '2026-12-26', to: '2026-12-30' }, ...over });
const page = async () => render(await AccountsRead({ slug: 'power-grid', companies: [], themeHref: '/themes/power-grid' }));
const symbolsIn = (list: HTMLElement) => within(list).getAllByRole('listitem').map((item) => item.querySelector('b')!.textContent);
/** jsdom has no screen width, so the phone's card and the laptop's second card are both in the page. */
const phoneCard = () => screen.getByRole('region', { name: 'By measure' });

beforeEach(() => { accounts = given(); refresh.mockClear(); });
afterEach(cleanup);

describe('a theme by its companies\' own accounts', () => {
  it('says how many were read, opens the ones that were not, and where the figures are from', async () => {
    const { container } = await page();
    expect(screen.getByText('3 of 6')).toBeTruthy();
    expect(screen.getByRole('link', { name: /3 with no figures here/ }).getAttribute('href')).toBe('/themes/power-grid/accounts/none');
    expect(container.textContent).toContain('SEC company accounts, read 26 Dec to 30 Dec 2026');
    expect(container.textContent).toContain('Years end on different days');
  });

  it('ranks by sales growth, then by profit when the switch is pressed, and keeps the switch in place', async () => {
    await page();
    expect(symbolsIn(within(phoneCard()).getByRole('list', { name: 'Sales growth, highest first' }))).toEqual(['BBB', 'AAA', 'CCC']);
    const choice = within(phoneCard()).getByRole('radio', { name: 'Profit kept' });
    fireEvent.click(choice);
    expect(symbolsIn(within(phoneCard()).getByRole('list', { name: 'Profit kept, highest first' }))).toEqual(['AAA', 'CCC', 'BBB']);
    expect(within(phoneCard()).getByRole('radio', { name: 'Profit kept' })).toBe(choice);
    expect(choice.getAttribute('aria-checked')).toBe('true');
  });

  it('draws a fall to the left of nought and a rise to the right, on one scale', async () => {
    await page();
    const [best, , worst] = within(within(phoneCard()).getByRole('list')).getAllByRole('listitem');
    const style = (item: HTMLElement, part: string) => item.querySelector<HTMLElement>(part)!.style;
    expect(style(best!, '[data-nought]').left).toBe('50%');
    expect([style(best!, '[data-bar="above"]').left, style(best!, '[data-bar="above"]').width]).toEqual(['50%', '50%']);
    expect([style(worst!, '[data-bar="below"]').right, style(worst!, '[data-bar="below"]').width]).toEqual(['50%', '50%']);
  });

  it('stops a bar at 100% and says so, with the true figure still in words', () => {
    render(<AccountMeasures rows={[row('BIG', 3_000, null), row('AAA', 50, 5)]} total={2} missing={0} noneHref="/none" />);
    const [big, small] = within(within(phoneCard()).getByRole('list')).getAllByRole('listitem');
    expect(big!.textContent).toContain('+3,000%');
    expect(big!.querySelector<HTMLElement>('[data-bar]')!.style.width).toBe('100%');
    expect(small!.querySelector<HTMLElement>('[data-bar]')!.style.width).toBe('50%');
    expect(within(phoneCard()).getByText('Bars stop at 100%')).toBeTruthy();
  });

  it('names a company whose filing gives only one of the two', () => {
    render(<AccountMeasures rows={[row('AAA', 5, null), row('BBB', null, 9)]} total={2} missing={0} noneHref="/none" />);
    expect(within(phoneCard()).getByText('No sales growth given: BBB')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Profit kept' }));
    expect(within(phoneCard()).getByText('No such profit figure given: AAA')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /no figures here/ })).toBeNull();
  });

  it('shows six, then all', () => {
    const many = Array.from({ length: 8 }, (_, at) => row(`N${at}`, 80 - at, null));
    render(<AccountMeasures rows={many} total={8} missing={0} noneHref="/none" />);
    const list = within(phoneCard()).getByRole('list', { name: 'Sales growth, highest first' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 8' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });

  it('prints nought without a sign, and a plus only on growth', () => {
    expect([wholePercent(-0.4, 'growth'), wholePercent(0.4, 'growth'), wholePercent(53.2, 'growth'), wholePercent(15, 'profit'), wholePercent(-3, 'profit')]).toEqual(['0%', '0%', '+53%', '15%', '-3%']);
  });

  it('tells a theme with nothing at SEC from one not read yet', async () => {
    accounts = given({ rows: [], read: null, missing: [missing[0]!] });
    await page();
    expect(screen.getByText('No company here files with SEC')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See its companies' }).getAttribute('href')).toBe('/themes/power-grid');
    cleanup();
    accounts = given({ rows: [], read: null });
    await page();
    expect(screen.queryByText('No company here files with SEC')).toBeNull();
    expect(screen.getByRole('link', { name: 'See why' }).getAttribute('href')).toBe('/themes/power-grid/accounts/none');
  });

  it('says when it did not load, and reads again on Try again', async () => {
    accounts = null;
    await page();
    expect(screen.getByRole('alert').textContent).toContain('These figures did not load');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('the companies with no figures', () => {
  it('names each with its reason, and links only the ones with a page to open', () => {
    render(<NoFiguresList accounts={given()} opens={new Set(['LATE'])} accountsHref="/themes/power-grid/accounts" />);
    expect(within(screen.getByRole('region', { name: 'Reports somewhere else' })).getByText('Listed in Tokyo, not read from SEC')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Not enough to compare' })).queryByRole('link')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Not read lately' })).getByRole('link').getAttribute('href')).toBe('/tickers/LATE');
  });

  it('never says every company has figures when the read failed', () => {
    render(<NoFiguresList accounts={null} opens={new Set()} accountsHref="/x" />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Every company here has figures')).toBeNull();
  });
});
