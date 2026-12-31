/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FirstNewest, QuarterPair, Side } from '@/lib/sec/first-newest';
import { CompanyMoneyCard } from '../CompanyMoney';
import { FirstNewestList, FirstNewestQuarter } from '../FirstNewest';
import { firstNewestHref } from '../first-newest-href';
import { besideWords, changedWords, differenceWords, growthBoth, markWords, marksFor, pairWords, quarterWords } from '../first-newest-words';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
afterEach(cleanup);

/** A made-up company, Kestrel Launch: eight quarters, two changed or half known. */
const report = (filed: string, form = '10-Q') => ({ form, filed, accession: `0000000011-${filed.slice(2, 4)}-${filed.slice(5, 7)}${filed.slice(8)}00` });
const side = (value: number, filed: string, form?: string): Side => ({ value, filing: report(filed, form) });
const same = (value: number, filed = '2025-05-01'): FirstNewest => ({ first: side(value, filed), newest: side(value, filed) });
const ENDS: Array<[string, string]> = [
  ['2024-10-01', '2024-12-31'], ['2025-01-01', '2025-03-31'], ['2025-04-01', '2025-06-30'], ['2025-07-01', '2025-09-30'],
  ['2025-10-01', '2025-12-31'], ['2026-01-01', '2026-03-31'], ['2026-04-01', '2026-06-30'], ['2026-07-01', '2026-09-30'],
];
const UNKNOWN_NEW: FirstNewest = { first: side(4.0e9, '2025-02-14', '10-K'), newest: null, changedBy: report('2026-02-13', '10-K') };
const UNKNOWN_FIRST: FirstNewest = { first: null, newest: side(4.1e9, '2026-04-24') };
const CHANGED: FirstNewest = { first: side(4.6e9, '2025-10-24'), newest: side(4.5e9, '2026-10-23') };
const SALES = [UNKNOWN_NEW, UNKNOWN_FIRST, same(4.3e9), CHANGED, same(4.7e9), same(4.8e9), same(4.9e9), same(5.1e9)];
const pairs = (sales: Array<FirstNewest | null> = SALES, netIncome: Array<FirstNewest | null> = sales.map(() => same(1e9))): QuarterPair[] =>
  ENDS.map(([periodStart, periodEnd], place) => ({ periodStart, periodEnd, sales: sales[place]!, grossProfit: null, netIncome: netIncome[place]! }));

describe('the words', () => {
  it('names a quarter by its months, with both years across a new year and for one that ends some days over', () => {
    expect(quarterWords({ periodStart: '2025-07-01', periodEnd: '2025-09-30' })).toBe('July to Sept 2025');
    expect(quarterWords({ periodStart: '2024-11-01', periodEnd: '2025-01-31' })).toBe('Nov 2024 to Jan 2025');
    expect(quarterWords({ periodStart: '2025-09-28', periodEnd: '2026-01-03' })).toBe('Oct to Dec 2025');
  });

  it('never prints two figures that differ as the same one', () => {
    expect(besideWords([4.6e9, 4.5e9])).toEqual(['US$4.6bn', 'US$4.5bn']);
    expect(besideWords([4.56e9, 4.58e9])).toEqual(['US$4.56bn', 'US$4.58bn']);
    expect(besideWords([4_560_000_100, 4_560_000_000])).toEqual(['US$4,560,000,100', 'US$4,560,000,000']);
    expect(besideWords([4.6e9, 4.6e9])).toEqual(['US$4.6bn', 'US$4.6bn']);
  });

  it('writes "not known" in full, says a loss, and never a sign', () => {
    expect(pairWords(UNKNOWN_FIRST)).toBe('First not known, newest 4.1bn');
    expect(pairWords(UNKNOWN_NEW)).toBe('First 4.0bn, newest not known');
    expect(pairWords({ first: side(-34e6, '2025-12-03'), newest: side(-27e6, '2026-11-23') })).toBe('First a loss of 34m, newest a loss of 27m');
    expect(pairWords(null)).toBe('Not known');
  });

  it('says which way it moved, and for two losses which is the larger', () => {
    expect(differenceWords(CHANGED)).toBe('US$100m lower than first reported.');
    expect(differenceWords({ first: side(-34e6, '2025-12-03'), newest: side(-27e6, '2026-11-23') })).toBe('The loss is US$7.0m smaller than first reported.');
    expect(differenceWords({ ...same(4e9), between: [side(3e9, '2025-08-01')] })).toBe('It was changed, and later changed back.');
    expect(differenceWords(same(4e9))).toBeNull();
    expect(differenceWords(UNKNOWN_FIRST)).toBeNull();
  });

  it('sets the next year against both, and gives no growth from a loss, a nought or a figure not known', () => {
    expect(growthBoth(CHANGED, same(5.1e9))).toEqual({ first: '+10.9%', newest: '+13.3%' });
    expect(growthBoth(CHANGED, null)).toBeNull();
    expect(growthBoth(UNKNOWN_NEW, same(5.1e9))).toBeNull();
    expect(growthBoth({ first: side(-1, '2025-10-24'), newest: side(1, '2026-10-23') }, same(5))).toBeNull();
    expect(growthBoth(same(4e9), same(5e9))).toBeNull();
  });

  it('says which part of a last quarter was changed', () => {
    expect(changedWords(UNKNOWN_NEW)).toBe('The year was changed, not the quarter.');
    expect(changedWords({ ...UNKNOWN_NEW, changedBy: report('2026-11-23') })).toBe('Its first nine months were changed, not the year.');
    expect(changedWords({ ...UNKNOWN_NEW, part: true })).toBe('A later report gives another amount, which may be only part of its sales.');
  });

  it('marks a scale with round figures that hold every figure between them and its ends', () => {
    for (const [low, high] of [[4e9, 5.1e9], [-110e6, 59e6], [5e9, 5e9], [0, 0], [-3, -2]] as const) {
      const { marks, top, bottom } = marksFor(low, high);
      expect(top).toBeGreaterThan(high);
      expect(bottom).toBeLessThan(low);
      expect(marks.length).toBeGreaterThan(0);
      expect(marks.length).toBeLessThan(7);
      for (const mark of marks) expect(mark <= top && mark >= bottom).toBe(true);
    }
    expect(markWords([5e9, 4.5e9, 4e9])).toEqual(['5bn', '4.5bn', '4bn']);
    expect(markWords([0, -100e6])).toEqual(['0', '-100m']);
  });
});

describe('every quarter', () => {
  it('lists the ones that differ or are not known, newest first, and puts the rest behind one row', () => {
    render(<FirstNewestList symbol="KSTL" quarters={pairs()} measure="sales" />);
    const rows = within(screen.getByRole('region', { name: 'Tap a quarter' })).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual(['2025-09-30', '2025-03-31', '2024-12-31'].map((end) => `/tickers/KSTL/first-and-newest?figure=sales&quarter=${end}`));
    expect(rows[0]!.textContent).toContain('July to Sept 2025');
    expect(rows[0]!.textContent).toContain('First 4.6bn, newest 4.5bn');
    expect(screen.getByText('5 more quarters')).toBeTruthy();
  });

  it('draws a ring and a dot joined for a change, one of them under a "?" when a side is not known, and says it all in words', () => {
    const { container } = render(<FirstNewestList symbol="KSTL" quarters={pairs()} measure="sales" />);
    const marks = (end: string) => container.querySelector(`[data-quarter="${end}"]`)!.children.length;
    expect(marks('2025-09-30')).toBe(3);
    expect(marks('2025-03-31')).toBe(1);
    expect(marks('2025-06-30')).toBe(1);
    expect(container.querySelectorAll('[data-between]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-not-known]')).toHaveLength(2);
    const label = screen.getByRole('img').getAttribute('aria-label')!;
    expect(label).toContain('Oct to Dec 2024: First 4.0bn, newest not known.');
    expect(label).toContain('April to June 2025: US$4.3bn, the same each time.');
  });

  it('offers only the figures the company gives', () => {
    render(<FirstNewestList symbol="KSTL" quarters={pairs()} measure="sales" />);
    const figures = within(screen.getByRole('navigation', { name: 'Figure' })).getAllByRole('link');
    expect(figures.map((link) => link.textContent)).toEqual(['Sales', 'Profit']);
    expect(figures[0]!.getAttribute('aria-current')).toBe('page');
  });

  it('says no changes when there are none, with no chart', () => {
    render(<FirstNewestList symbol="KSTL" quarters={pairs()} measure="netIncome" />);
    expect(screen.getByRole('region', { name: 'Last 8 quarters' }).textContent).toContain('No changesEvery figure is as first reported.');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('gives a quarter with neither side no link, as there is nothing to open', () => {
    render(<FirstNewestList symbol="KSTL" quarters={pairs([null, ...SALES.slice(1)])} measure="sales" />);
    const row = screen.getByText('Oct to Dec 2024').closest('li')!;
    expect(row.textContent).toContain('Not known');
    expect(within(row).queryByRole('link')).toBeNull();
  });
});

describe('one quarter opened', () => {
  const open = (place: number, quarters = pairs()) => render(<FirstNewestQuarter cik={11} quarters={quarters} quarter={quarters[place]!} measure="sales" />);

  it('gives both figures with their days, the steps, both growths and both reports', () => {
    const { container } = open(3);
    expect(container.textContent).toContain('US$4.6bnFiled 24 Oct 2025');
    expect(container.textContent).toContain('US$4.5bnFiled 23 Oct 2026');
    expect(screen.getByText('US$100m lower than first reported.')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('The figure was US$4.6bn from 24 Oct 2025, then US$4.5bn from 23 Oct 2026.');
    expect(screen.getByRole('region', { name: 'It changes the growth' }).textContent).toContain('Against the first+10.9%Against the newest+13.3%');
    const reports = within(screen.getByRole('region', { name: 'Where each came from' }));
    expect(reports.getAllByRole('link')).toHaveLength(2);
    expect(reports.getByText('Lyra does not.', { exact: false })).toBeTruthy();
  });

  it('puts two long figures one under the other, so that neither runs into the next', () => {
    const sidesOf = (first: number, newest: number) => {
      const { container, unmount } = open(3, pairs(SALES.map((pair, place) => (place === 3 ? { first: side(first, '2025-10-24'), newest: side(newest, '2026-10-23') } : pair))));
      const classes = container.querySelector('section > div')!.className;
      unmount();
      return classes;
    };
    expect(sidesOf(4.6e9, 4.5e9)).toContain('grid-cols-2');
    expect(sidesOf(4.6e9, 4.5e9)).not.toContain('border-t');
    expect(sidesOf(102.5e9, 101.5e9)).toContain('max-[359px]:grid-cols-1');
    expect(sidesOf(4_600_000_100, 4_600_000_200)).not.toContain('grid-cols-2');
  });

  it('says there is only a later figure when the first is not known, and never that it was changed', () => {
    const { container } = open(1);
    expect(container.textContent).toContain('Not knownNo first report found');
    expect(container.textContent).toContain('Lyra has only a later figure.');
    expect(container.textContent).not.toContain('may say why it changed');
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('region', { name: 'It changes the growth' })).toBeNull();
  });

  it('says the newest is not known when only the year was changed, and never shows the old figure as the newest', () => {
    const { container } = open(0);
    expect(container.textContent).toContain('Not knownChanged 13 Feb 2026');
    expect(container.textContent).toContain('The year was changed, not the quarter.');
    expect(container.textContent!.match(/US\$4\.0bn/g)).toHaveLength(1);
    expect(screen.getByText('Changed by: yearly report')).toBeTruthy();
  });

  it('names one report, and no change, for a quarter that is the same each time', () => {
    const { container } = open(2);
    expect(within(screen.getByRole('region', { name: 'Where each came from' })).getAllByRole('link')).toHaveLength(1);
    expect(container.textContent).not.toContain('may say why it changed');
    expect(screen.queryByRole('img')).toBeNull();
  });
});

describe('the rows on How it makes money', () => {
  const card = (quarters?: QuarterPair[]) => render(
    <CompanyMoneyCard read={{
      state: 'ok', symbol: 'KSTL', cik: 11, readAt: '2026-12-25T00:00:00Z',
      figures: { periodEnd: '2025-12-31', filed: '2026-02-10', form: '10-K', revenue: 18e9, revenueGrowth: 7, grossMargin: 40, operatingMargin: 10, netIncome: 4e9, freeCashFlow: 2e9, cash: 9e9, longTermDebt: null, sharesGrowth: 0 },
      money: {
        quarter: { periodEnd: '2026-09-30', beforeEnd: '2025-09-30', sales: { now: 5.1e9, before: 4.5e9 }, profit: { now: 1e9, before: 1e9 }, filings: [report('2026-10-23')], nineMonths: [] },
        perShare: null, years: [], ...(quarters ? { pairs: quarters } : {}),
      },
    }} />,
  );

  it('say the year-earlier quarter was changed, and how many quarters there are to see', () => {
    card(pairs());
    const changed = screen.getByText('A year earlier was changed').closest('a')!;
    expect(changed.textContent).toContain('First 4.6bn, now 4.5bn');
    expect(changed.getAttribute('href')).toBe(firstNewestHref('KSTL', 'sales', '2025-09-30'));
    const all = screen.getByText('First and newest figures').closest('a')!;
    expect(all.textContent).toContain('3 of 8 quarters differ or are not known');
    expect(all.getAttribute('href')).toBe('/tickers/KSTL/first-and-newest');
  });

  it('name profit when it is profit that was changed', () => {
    card(pairs(SALES.map(() => same(4.5e9)), SALES.map((_, place) => (place === 3 ? CHANGED : same(1e9)))));
    expect(screen.getByText('Profit first 4.6bn, now 4.5bn')).toBeTruthy();
    expect(screen.getByText('1 of 8 quarters differs or is not known')).toBeTruthy();
  });

  it('are not there when nothing was changed, or when the quarters have not been read', () => {
    card(pairs(SALES.map(() => same(4.5e9))));
    expect(screen.queryByText('First and newest figures')).toBeNull();
    cleanup();
    card();
    expect(screen.queryByText('First and newest figures')).toBeNull();
    expect(screen.queryByText('A year earlier was changed')).toBeNull();
  });
});
