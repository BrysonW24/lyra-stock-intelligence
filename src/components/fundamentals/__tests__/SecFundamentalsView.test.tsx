// @vitest-environment jsdom
/** Company figures as explore-fundamentals-v3.html draws them: a list that is its own bar chart, and a company opened. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCANNED_NAMES } from '@/lib/sec/names';
import type { FundamentalsRow } from '@/lib/sec/read';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/fundamentals',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { SecFundamentalsView } from '../SecFundamentalsView';
import { filingMargins, quality, usd, yearBefore } from '../company-figures';

type Ok = Extract<FundamentalsRow, { state: 'ok' }>;
const NVDA: Ok = {
  symbol: 'NVDA',
  name: 'Nvidia',
  state: 'ok',
  readAt: '2026-12-07T00:00:00Z',
  figures: { periodEnd: '2026-01-25', filed: '2026-02-25', form: '10-K', revenue: 130_500_000_000, revenueGrowth: 65.5, grossMargin: 71.1, operatingMargin: null, netIncome: -420_000_000, freeCashFlow: null, cash: null, longTermDebt: null },
};
const ROWS: FundamentalsRow[] = [NVDA, { symbol: 'TSM', name: 'Taiwan Semiconductor', state: 'none' }, { symbol: 'ZS', name: 'Zscaler', state: 'failed' }];
/** The drawing's own company: every figure is there. */
const AAPL: Ok = {
  symbol: 'AAPL', name: 'Apple', state: 'ok', readAt: '2026-12-23T00:06:00Z', cik: 320193,
  figures: { form: '10-K', filed: '2026-11-03', periodEnd: '2026-09-26', revenue: 479e9, revenueGrowth: 15.1, grossMargin: 48.8, operatingMargin: 33, marginFiling: { accession: '0000320193-26-000001', filed: '2026-11-03', periodEnd: '2026-09-26', gross: 48.8, operating: 33 }, netIncome: 132e9, freeCashFlow: 136e9, cash: 36.3e9, longTermDebt: 78.1e9 },
};
const company = (symbol: string, figures: Partial<Ok['figures']>, name = `${symbol} Inc`): Ok => ({ ...AAPL, symbol, name, cik: undefined, figures: {
    ...AAPL.figures,
    marginFiling: {
      ...AAPL.figures.marginFiling!,
      gross: figures.grossMargin === undefined ? 48.8 : figures.grossMargin ?? undefined,
      operating: figures.operatingMargin === undefined ? 33 : figures.operatingMargin ?? undefined,
    },
    ...figures,
  } });

/** Sixty finished days ending on `last`, as /api/holdings/closes sends them. The newest close is 159, the one before 158. */
function closesTo(last: string, extra: { closes?: number[] } = {}) {
  const end = Date.parse(`${last}T00:00:00Z`);
  const dates = Array.from({ length: 60 }, (_, at) => new Date(end - (59 - at) * 86_400_000).toISOString().slice(0, 10));
  const closes = dates.map((_, at) => 100 + at);
  if (extra.closes) closes.splice(-extra.closes.length, extra.closes.length, ...extra.closes);
  return { dates, closes, lastDayFinished: true };
}
const laptop = (on: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: on, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const said = (node: Element | null = document.body) => (node?.textContent ?? '').replace(/\u00a0/g, ' ');

const list = () => document.querySelector<HTMLElement>('section[aria-label="Largest by revenue"], section[aria-label="Fastest growing"], section[aria-label="Highest gross margin"], section[aria-label="Highest quality score"]')!;
const companyRows = () => [...list().querySelectorAll('li')];
const width = (row: Element) => (row.querySelector('[data-range-fill]') as HTMLElement | null)?.style.width;
const tone = (row: Element) => row.querySelector('[data-range-fill]')?.className ?? '';
const rankBy = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Rank companies by' })).getByRole('button', { name }));
const openRow = (at: number) => fireEvent.click(companyRows()[at]!.querySelector('button')!);
const opened = () => document.querySelector<HTMLElement>('[data-company-figures]')!;
const card = (name: string) => within(opened()).getByRole('region', { name });

beforeEach(() => {
  laptop(false);
  window.history.replaceState(null, '', '/fundamentals');
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
afterEach(cleanup);

describe('SecFundamentalsView', () => {
  it('names the source, when it was read, and what is unavailable', () => {
    render(<SecFundamentalsView rows={ROWS} />);
    expect(said()).toContain('SEC EDGAR');
    expect(said()).toContain('read 7 Dec 2026');
    expect(said()).toContain('$131B');
    // One tap deeper, in its own row.
    expect(said()).toContain('No recent US-dollar annual figures at SEC for: TSM');
    expect(said()).toContain('SEC did not answer for: ZS');
    expect(said()).not.toMatch(/sample|nightly|P\/E/i);
  });

  it('writes money plainly and a missing figure as a dash', () => {
    expect(usd(-420_000_000)).toBe('-$420M');
    expect(usd(1_500_000_000)).toBe('$1.5B');
    expect(usd(null)).toBe('-');
  });

  it('says the oldest read day when the companies were read on different days, and each company its own', () => {
    render(<SecFundamentalsView rows={[NVDA, { ...NVDA, symbol: 'AMD', readAt: '2026-12-09T00:00:00Z' }]} />);
    expect(said()).toContain('read 7 Dec 2026 or later');
    openRow(1);
    expect(said(opened())).toContain('AMD');
    expect(said(opened())).toContain('read 9 Dec 2026');
  });
});

describe('the list is its own bar chart', () => {
  const THREE = [company('MID', { revenue: 240e9, revenueGrowth: -3.2, grossMargin: 80 }), AAPL, company('LOW', { revenue: 120e9, revenueGrowth: 60.4, grossMargin: 20 })];

  it('ranks by revenue first, says what the bars show, and draws each against the largest', () => {
    render(<SecFundamentalsView rows={THREE} />);
    expect(said(list())).toContain('Largest by revenue');
    expect(said(list())).toContain('Bars show revenue for the latest full year');
    expect(companyRows().map((row) => said(row.querySelector('button')))).toEqual(['AAPL$479B · up 15.1%', 'MID$240B · down 3.2%', 'LOW$120B · up 60.4%']);
    expect(companyRows().map(width)).toEqual(['100%', '50.1%', '25.1%']);
    expect(tone(companyRows()[0]!)).toContain('bg-series-1');
  });

  it('follows the chip: the order, the words and the bars, green for a rise and red for a fall', () => {
    render(<SecFundamentalsView rows={THREE} />);
    rankBy('Growth');
    expect(said(list())).toContain('Bars show the change in revenue on the year before');
    expect(companyRows().map((row) => said(row.querySelector('button')))).toEqual(['LOWUp 60.4% · revenue $120B', 'AAPLUp 15.1% · revenue $479B', 'MIDDown 3.2% · revenue $240B']);
    expect(companyRows().map(width)).toEqual(['100%', '25%', '5.3%']);
    expect(tone(companyRows()[0]!)).toContain('bg-positive');
    expect(tone(companyRows()[2]!)).toContain('bg-negative');
    rankBy('Margin');
    expect(companyRows().map((row) => said(row.querySelector('button')))).toEqual(['MID80.0% · revenue $240B', 'AAPL48.8% · revenue $479B', 'LOW20.0% · revenue $120B']);
    expect(tone(companyRows()[0]!)).toContain('bg-series-1');
    // A margin is drawn against 100%, as it is when the company is opened, and quality against its top of 80.
    expect(companyRows().map(width)).toEqual(['80%', '48.8%', '20%']);
    rankBy('Quality');
    expect(companyRows().map((row) => said(row.querySelector('button')))).toEqual(['LOW56 of 80 · revenue $120B', 'MID40 of 80 · revenue $240B', 'AAPL29 of 80 · revenue $479B']);
    expect(companyRows().map(width)).toEqual(['70%', '49.6%', '36.5%']);
  });

  it('puts a company that does not report the figure last, says so, and gives it no bar', () => {
    render(<SecFundamentalsView rows={[company('LUNR', { revenue: null, revenueGrowth: null, grossMargin: null }), AAPL]} />);
    const last = () => companyRows()[1]!;
    expect(said(last())).toBe('LUNRNo revenue reported');
    expect(last().querySelector('[data-range-bar]')).toBeNull();
    rankBy('Growth');
    expect(said(last())).toBe('LUNRNo growth to show');
    rankBy('Margin');
    expect(said(last())).toBe('LUNRNo gross margin reported');
    rankBy('Quality');
    expect(said(last())).toBe('LUNRNo quality score');
    expect(last().querySelector('[data-range-bar]')).toBeNull();
  });

  it('opens on four, and Show more adds the rest without changing a bar above them', () => {
    const many = Array.from({ length: 12 }, (_, n) => company(`T${n}`, { revenue: (n + 1) * 1e9, revenueGrowth: n === 0 ? -90 : n }));
    render(<SecFundamentalsView rows={many} />);
    rankBy('Growth');
    expect(companyRows()).toHaveLength(4);
    const first = companyRows().map(width);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(companyRows()).toHaveLength(12);
    // The largest change of all is a fall at the foot of the list, so no bar was ever drawn against a smaller one.
    expect(width(companyRows()[11]!)).toBe('100%');
    expect(companyRows().slice(0, 4).map(width)).toEqual(first);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('leads each row with its price and the day\'s move once they are read, asked for by ticker for the rows on screen', async () => {
    closesRead.mockResolvedValue({ AAPL: closesTo('2020-01-08'), MID: closesTo('2020-01-08', { closes: [80, 60] }) });
    render(<SecFundamentalsView rows={[...THREE, ...['A', 'B', 'C'].map((symbol) => company(symbol, { revenue: 1e9 }))]} />);
    await settle();
    expect(closesRead.mock.calls.map(([key]) => key)).toEqual(['A,AAPL,LOW,MID']);
    const [apple, mid, low] = companyRows();
    expect(said(apple!)).toContain('US$159.00');
    expect(said(apple!)).toContain('+0.6% 8 Jan');
    expect(said(mid!)).toContain('-25.0% 8 Jan');
    expect(said(low!)).not.toContain('US$');
    expect(said()).toContain('Prices: Yahoo Finance, 8 Jan close');
  });

  it('says so once when the prices cannot be read, and keeps every figure', async () => {
    render(<SecFundamentalsView rows={THREE} />);
    await settle();
    expect(screen.getAllByText('Prices could not be read just now.')).toHaveLength(1);
    expect(companyRows()).toHaveLength(3);
    expect(said()).not.toContain('Prices: Yahoo Finance');
  });

  it('reads the prices again when asked, and keeps the reader on the page', async () => {
    render(<SecFundamentalsView rows={THREE} />);
    await settle();
    closesRead.mockResolvedValue({ AAPL: closesTo('2020-01-08') });
    fireEvent.click(screen.getByRole('button', { name: 'Try again to read the prices' }));
    await settle();
    expect(said()).toContain('US$159.00');
    expect(screen.queryByText('Prices could not be read just now.')).toBeNull();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('a company opened', () => {
  it('takes the list\'s place on a phone, with every figure the filing gives', async () => {
    closesRead.mockResolvedValue({ AAPL: closesTo('2026-12-23') });
    render(<SecFundamentalsView rows={[AAPL, NVDA]} industries={{ AAPL: 'Consumer electronics' }} />);
    openRow(0);
    await settle();
    expect(list()).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AAPL');
    expect(screen.getByText('Apple · Consumer electronics')).toBeTruthy();
    const price = said(card('Price'));
    expect(price).toContain('US$159.00');
    expect(price).toContain('+US$1.00 (+0.6%) on the day');
    expect(price).toContain('At the close, Wed 23 Dec');
    const revenue = card('Revenue up 15.1% on the year');
    expect(said(revenue)).toContain('Year to 26 Sep 2026 $479B');
    expect(said(revenue)).toContain('The year before $416B');
    expect([...revenue.querySelectorAll<HTMLElement>('[data-range-fill]')].map((bar) => bar.style.width)).toEqual(['100%', '86.9%']);
    expect(revenue.querySelectorAll('[data-range-fill]')[1]!.className).toContain('bg-ink-3');
    const kept = said(card('What it keeps of each dollar'));
    for (const words of ['Gross margin 48.8%', 'Operating margin 33.0%']) expect(kept).toContain(words);
    const free = said(card('US$1.03 of free cash for each dollar of profit'));
    for (const words of ['Profit US$132bn', 'Free cash US$136bn', 'One year can be lifted by customers paying early.']) expect(free).toContain(words);
    const held = said(card('Cash and long-term debt'));
    for (const words of ['Cash$36.3B', 'Long-term debt$78.1B', 'Quality29 of 80']) expect(held).toContain(words);
    expect(said(opened())).toContain('10-K filed 3 Nov 2026 · SEC EDGAR, read 23 Dec 2026 · figures in US dollars');
    const report = within(opened()).getByRole('link', { name: 'Open the 10-K' });
    expect(report.getAttribute('href')).toContain('sec.gov/cgi-bin/browse-edgar');
    expect(report.getAttribute('href')).toContain('CIK=320193');
    expect(report.getAttribute('target')).toBe('_blank');
    // The checks on its accounts are kept, one tap down.
    expect(held).toContain('Company health');
    expect(held).toMatch(/Passes \d of \d checks/);
  });

  it('says how quality is worked out from the company\'s own score', () => {
    render(<SecFundamentalsView rows={[AAPL]} />);
    openRow(0);
    fireEvent.click(within(opened()).getByRole('button', { name: /^Quality/ }));
    const sheet = screen.getByRole('dialog', { name: 'How quality is worked out' });
    expect(said(sheet)).toContain('from 0 to 80');
    // Drawn by the page and not inside the opened company, whose column would hold it under the app's bar.
    expect(opened().contains(sheet)).toBe(false);
  });

  it('withholds margins and the score when the numbers come from different filings', () => {
    const row = company('MIX', { marginFiling: { ...AAPL.figures.marginFiling!, filed: '2026-11-04' } });
    expect(filingMargins(row)).toEqual({ gross: null, operating: null });
    expect(quality(row)).toBeNull();
    render(<SecFundamentalsView rows={[row]} />);
    openRow(0);
    const detail = said(card('What it keeps of each dollar'));
    expect(detail).toContain('Gross margin Not verified');
    expect(detail).toContain('Operating margin Not verified');
    expect(detail).not.toContain('48.8%');
    expect(filingMargins(company('DIFF', { grossMargin: 80, marginFiling: AAPL.figures.marginFiling })).gross).toBeNull();
    expect(filingMargins(company('ZERO', { grossMargin: 0 })).gross).toBe(0);
  });

  it('draws a fall against the larger year, and a loss on a dollar in red', () => {
    render(<SecFundamentalsView rows={[company('DOWN', { revenue: 80e9, revenueGrowth: -20, operatingMargin: -12.5 })]} />);
    openRow(0);
    const revenue = card('Revenue down 20.0% on the year');
    expect(said(revenue)).toContain('The year before $100B');
    expect([...revenue.querySelectorAll<HTMLElement>('[data-range-fill]')].map((bar) => bar.style.width)).toEqual(['80%', '100%']);
    const operating = card('What it keeps of each dollar').querySelector<HTMLElement>('[data-range-fill="Operating margin"]')!;
    expect(operating.className).toContain('bg-negative');
    expect(operating.style.width).toBe('12.5%');
    expect(said(card('What it keeps of each dollar'))).toContain('Operating margin -12.5%');
  });

  it('says a bank\'s free cash flow is not worked out, not that its filing leaves it out', () => {
    render(<SecFundamentalsView rows={[company('BANK', { bank: true, freeCashFlow: null, sharesGrowth: -0.5 })]} />);
    openRow(0);
    const free = said(card('Free cash is not worked out for a bank'));
    expect(free).toContain('Free cash Not worked out');
    expect(free).not.toMatch(/Not known|Not in the filing/);
  });

  it('says what a filing leaves out, and never works out a year it cannot', () => {
    render(<SecFundamentalsView rows={[NVDA]} />);
    openRow(0);
    expect(said(card('What it keeps of each dollar'))).toContain('Operating margin Not in the filing');
    // A dash alone under a debt could be read as no debt.
    expect(said(card('Cash and long-term debt'))).toContain('Long-term debt-Not in the filing');
    // A loss is a figure, so it is said and never called missing.
    expect(said(card('Free cash is not known'))).toContain('Profit minus US$420m');
    expect(said(card('Cash and long-term debt'))).toContain('QualityNo score');
    cleanup();
    window.history.replaceState(null, '', '/fundamentals?row=LUNR');
    render(<SecFundamentalsView rows={[NVDA, company('LUNR', { revenue: null, revenueGrowth: null })]} />);
    expect(said(card('No revenue reported'))).toContain('Year to 26 Sep 2026');
    expect(said(opened())).not.toContain('on the year');
    cleanup();
    window.history.replaceState(null, '', '/fundamentals?row=NEW');
    render(<SecFundamentalsView rows={[company('NEW', { revenue: 5e9, revenueGrowth: null })]} />);
    expect(said(card('Revenue for the latest full year'))).toContain('The year before Not known');
    expect(card('Revenue for the latest full year').querySelectorAll('[data-range-fill]')).toHaveLength(1);
    expect(yearBefore(company('GONE', { revenue: 0, revenueGrowth: -100 }))).toBeNull();
  });

  it('says the price could not be read, and keeps the figures', async () => {
    render(<SecFundamentalsView rows={[AAPL]} />);
    openRow(0);
    await settle();
    expect(within(opened()).getByRole('alert').textContent).toContain('Data unavailable');
    expect(card('Revenue up 15.1% on the year')).toBeTruthy();
  });

  it('comes back to the same row on Back, and is there again from its address', async () => {
    const { unmount } = render(<SecFundamentalsView rows={[AAPL, NVDA]} />);
    openRow(1);
    expect(window.location.search).toBe('?row=NVDA');
    act(() => {
      window.history.replaceState(null, '', '/fundamentals');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(document.activeElement).toBe(companyRows()[1]!.querySelector('button'));
    unmount();
    window.history.replaceState(null, '', '/fundamentals?row=NVDA');
    render(<SecFundamentalsView rows={[AAPL, NVDA]} />);
    expect(said(opened())).toContain('Nvidia');
    // Nothing is behind an address, so its Back shows the list.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(companyRows()).toHaveLength(2);
    expect(window.location.search).toBe('');
  });

  it('sits beside the list on a laptop with its row picked, on the list even when it is ranked past the first four', () => {
    laptop(true);
    const many = Array.from({ length: 6 }, (_, n) => company(`T${n}`, { revenue: (6 - n) * 1e9, revenueGrowth: n }));
    render(<SecFundamentalsView rows={many} />);
    openRow(0);
    expect(companyRows()).toHaveLength(4);
    expect(companyRows()[0]!.hasAttribute('data-picked')).toBe(true);
    expect(said(opened())).toContain('T0 Inc');
    // By growth it is the last of the six.
    rankBy('Growth');
    expect(companyRows()).toHaveLength(6);
    expect(companyRows()[5]!.hasAttribute('data-picked')).toBe(true);
  });
});

it('keeps the filing attached to the right company as the ranking changes', () => {
  const amd: Ok = { ...NVDA, symbol: 'AMD', name: 'Advanced Micro Devices', figures: { ...NVDA.figures, revenue: 1000, revenueGrowth: 80, filed: '2026-03-12' } };
  render(<SecFundamentalsView rows={[NVDA, amd]} />);
  expect(said(companyRows()[0]!)).toContain('NVDA');
  rankBy('Growth');
  expect(said(companyRows()[0]!)).toContain('AMD');
  openRow(0);
  expect(said(opened())).toContain('10-K filed 12 Mar 2026');
  expect(within(opened()).getByRole('link', { name: 'Open the 10-K' }).getAttribute('href')).toContain('CIK=AMD');
});

describe('the names', () => {
  const named = (symbol: string): FundamentalsRow => ({ ...NVDA, symbol, name: SCANNED_NAMES.find(([s]) => s === symbol)![1] });

  it('gives Alphabet one row, and names both tickers, no share class and whose price it is when it is opened', async () => {
    closesRead.mockResolvedValue({ GOOGL: closesTo('2026-12-23') });
    const { container } = render(<SecFundamentalsView rows={[named('GOOGL'), named('GOOG')]} />);
    expect(companyRows()).toHaveLength(1);
    openRow(0);
    await settle();
    expect(said(card('GOOGL price'))).toContain('GOOGL priceUS$159.00');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('GOOGL, GOOG');
    expect(container.textContent).not.toContain('Class');
  });

  it("opens ARM's own filing list: SEC's company number and the form it files", () => {
    render(<SecFundamentalsView rows={[{ ...NVDA, symbol: 'ARM', name: 'Arm Holdings', cik: 1973239, figures: { ...NVDA.figures, form: '20-F/A' } }]} />);
    openRow(0);
    const href = within(opened()).getByRole('link', { name: 'Open the 20-F/A' }).getAttribute('href')!;
    expect(href).toContain('CIK=1973239');
    expect(href).toContain('type=20-F&');
  });

  it('shows the industry only when one is stored', () => {
    render(<SecFundamentalsView rows={[NVDA, { ...NVDA, symbol: 'AMD', name: 'AMD Inc' }]} industries={{ NVDA: 'Semiconductors' }} />);
    openRow(0);
    expect(screen.getByText('Nvidia · Semiconductors')).toBeTruthy();
    cleanup();
    window.history.replaceState(null, '', '/fundamentals?row=AMD');
    render(<SecFundamentalsView rows={[{ ...NVDA, symbol: 'AMD', name: 'AMD Inc' }]} industries={{ NVDA: 'Semiconductors' }} />);
    expect(screen.getByText('AMD Inc')).toBeTruthy();
  });
});

describe('the frames with nothing to rank', () => {
  it('says no company has filed a full year, under the four chips', () => {
    render(<SecFundamentalsView rows={[{ symbol: 'TSM', name: 'Taiwan Semiconductor', state: 'none' }]} />);
    expect(screen.getByText('No company has filed a full year yet')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Rank companies by' })).getAllByRole('button').map((chip) => chip.textContent)).toEqual(['Revenue', 'Growth', 'Margin', 'Quality']);
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('never says that of companies still to be read', () => {
    render(<SecFundamentalsView rows={[{ symbol: 'AAPL', name: 'Apple', state: 'pending' }]} />);
    expect(screen.queryByText('No company has filed a full year yet')).toBeNull();
    expect(said()).toContain('Not read yet: AAPL.');
    expect(said()).toContain('Reload in a minute.');
  });

  it('has the way back on its head', () => {
    render(<SecFundamentalsView rows={ROWS} />);
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
  });
});
