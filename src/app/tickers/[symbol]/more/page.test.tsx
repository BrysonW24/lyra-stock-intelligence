// @vitest-environment jsdom
/**
 * More about a name, drawn to its render (mockups/ticker-more.html, approved by the founder 18 Dec 2026): rows
 * that name what they hold, the render's laptop columns, and no scan
 * coverage line. A closed insider row never waits on SEC EDGAR.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FundamentalsRead } from '@/lib/fundamentals-live';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { ofWords, worthWords } from '@/components/tickers/where-it-sits';
import { figuresAt } from '@/lib/sec/company-value';
import MorePage from './page';

const series = { currency: 'USD', points: Array.from({ length: 60 }, (_, i) => ({ date: new Date(Date.UTC(2026, 9, 13 + i)).toISOString().slice(0, 10), value: 100 + i })) };

const mocks = vi.hoisted(() => ({ figures: vi.fn(), insider: vi.fn(), insiderKept: vi.fn(), quote: vi.fn(), retired: vi.fn(), data: { mode: 'demo' as 'demo' | 'solo' | 'supabase', asked: null as Record<string, unknown> | null, amd: {} as Record<string, unknown>, series: null as unknown } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => '/tickers/AMD/more' }));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  // A signed-in visitor's page is mode 'supabase' with an empty book; the older cases here keep the sample shape.
  const visitor = () => (mocks.data.mode === 'supabase' ? { mode: 'supabase' as const, portfolio: [], watchlist: [] } : {});
  // `mocks.data.amd` shapes AMD's row for one case: a stored scan, a daily read, an example row.
  const signals = () => demoDashboardData.signals.map((signal) => (signal.symbol === 'AMD' ? { ...signal, ...mocks.data.amd } : signal));
  return { getDashboardData: async (history?: { receive?: (read: unknown) => void }) => (mocks.data.series && history?.receive?.(mocks.data.series), { ...demoDashboardData, signals: signals(), ...(mocks.data.asked ? { signals: signals().filter((signal) => signal.symbol !== 'AMD'), asked: { ...demoDashboardData.signals.find((signal) => signal.symbol === 'AMD')!, ...mocks.data.asked } } : {}), ...visitor(), ...(mocks.data.mode === 'solo' ? { mode: 'solo' as const } : {}), latestRun: { ...demoDashboardData.latestRun, coverage: { listed: 62, scored: 9, priceOnly: 0 } } }) };
});
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => ({ events: [], source: 'live', unavailable: false }) }));
vi.mock('@/lib/local-day-server', () => ({ savedZone: async () => null }));
vi.mock('@/lib/retired-symbols', () => ({ isRetired: mocks.retired }));
vi.mock('@/lib/market/quote', () => ({ lookupMarketQuote: mocks.quote }));
const listed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/market/listed-company', () => ({ listedByNameOnly: listed }));
vi.mock('@/lib/fundamentals-live', () => ({ getTickerFundamentals: mocks.figures }));
const values = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sec/company-value', async (load) => ({ ...(await load<typeof import('@/lib/sec/company-value')>()), readCompanyValues: values }));
vi.mock('@/lib/emerging-winner/insider-filings', () => ({ getInsiderFilings: mocks.insider, getInsiderFilingsKept: mocks.insiderKept }));
const rank = vi.hoisted(() => vi.fn());
vi.mock('@/components/tickers/WhereItSits', () => ({ readRank: rank }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/ScanCoverageLine', () => ({ ScanCoverageLine: () => <p>scan coverage line</p> }));
vi.mock('@/components/research/SaveButton', () => ({ SaveButton: () => <button type="button">Save for research</button> }));
vi.mock('@/components/TickerChartView', () => ({ TickerChartView: () => null }));
vi.mock('@/components/tickers/PriceAgainstFiledProfit', () => ({ PriceAgainstFiledProfit: ({ supplier }: { supplier: string | null }) => <p>price against filed profit, beside {supplier}</p> }));
vi.mock('@/components/tickers/PriceAgainstOthers', () => ({ PriceAgainstOthers: () => <p>price against others</p> }));
vi.mock('@/components/tickers/CompanyHealth', () => ({ CompanyHealth: () => <p>company health</p> }));
vi.mock('@/components/tickers/ResearchSummary', () => ({ ResearchSummary: () => null }));
vi.mock('@/components/tickers/OutcomeHistoryPanel', () => ({ OutcomeHistoryPanel: () => null }));
vi.mock('@/components/tickers/TickerMonthPrice', () => ({ TickerMonthPrice: () => null }));

const OK_FIGURES: FundamentalsRead = {
  status: 'ok',
  fundamentals: {
    symbol: 'AMD', snapshotDate: '2026-12-11', revenueGrowthPct: null, grossMarginPct: null, operatingMarginPct: null,
    epsGrowthPct: null, pe: 52.31, forwardPe: null, priceToSales: null, evToEbitda: null, source: null,
  },
};
const TWO_SALES: InsiderFilingsRead = {
  status: 'available',
  predictedAt: '2026-12-12T02:00:00Z',
  origin: 'scan',
  notRead: 0,
  filings: [{ filed: '2026-12-05', url: 'https://www.sec.gov/a', read_at: null, transactions: [
    { date: '2026-12-01', side: 'sell', shares: 100, price_usd: 120, value_usd: 12000 },
    { date: '2026-12-02', side: 'sell', shares: 50, price_usd: 121, value_usd: 6050 },
  ] }],
};

const open = async (searchParams: { open?: string } = {}, symbol = 'amd') =>
  render(await MorePage({ params: Promise.resolve({ symbol }), searchParams: Promise.resolve(searchParams) }));
const row = (id: string) => screen.getByTestId(`more-row-${id}`);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.data.mode = 'demo';
  mocks.data.amd = {};
  mocks.data.asked = null;
  mocks.data.series = null;
  mocks.figures.mockResolvedValue(OK_FIGURES);
  mocks.insiderKept.mockResolvedValue(TWO_SALES);
  mocks.insider.mockResolvedValue(TWO_SALES);
  mocks.quote.mockResolvedValue(null);
  values.mockResolvedValue({});
  rank.mockResolvedValue(null);
  listed.mockResolvedValue(null);
  mocks.retired.mockResolvedValue(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('A name with no new price', () => {
  const late = { late: true as const, sample: undefined, score: 81 };
  const noScore = () => {
    expect(document.querySelector('[data-no-score-for-now]')?.textContent).toMatch(/No score for now\..*The last one used old prices\./);
    for (const id of ['read', 'metrics', 'outcomes']) expect(screen.queryByTestId(`more-row-${id}`)).toBeNull();
    expect(row('figures')).toBeTruthy();
    expect(row('prices')).toBeTruthy();
    expect(document.body.textContent).not.toContain('81');
  };

  it('shows no score from the old prices, and the rest as usual', async () => {
    mocks.data.mode = 'supabase';
    // An old price is what the notice above the score's rows is about, and a kept link still asks for those rows.
    mocks.data.amd = { ...late, lastUpdated: '2026-01-05T21:00:00Z', priceDay: '2026-01-05' };
    await open({ open: 'read,metrics' });
    noScore();
    expect(screen.queryByTestId('more-score-notice')).toBeNull();
  });

  it('keeps what is stored about one whose last scan is over five days old, though it is in no list', async () => {
    mocks.data.mode = 'supabase';
    mocks.data.asked = late;
    await open();
    noScore();
    expect(document.body.textContent).not.toMatch(/does not score|Names Lyra scores now/);
  });
});

describe('More about a name', () => {
  it("puts Lyra's own P/E under the supplier's once the row is open, and never on a made-up row", async () => {
    mocks.data.amd = { sample: false };
    await open({ open: 'figures' });
    expect(within(row('figures')).getByText('price against filed profit, beside a data supplier')).toBeTruthy();
    cleanup();
    await open();
    expect(screen.queryByText(/price against filed profit/)).toBeNull();
    cleanup();
    mocks.data.amd = { sample: true };
    await open({ open: 'figures' });
    expect(screen.queryByText(/price against filed profit/)).toBeNull();
  });

  it('names what each company row holds while it is shut, and never asks SEC for a shut row', async () => {
    await open();
    expect(row('figures').textContent).toContain('P/E 52.3x · stored 11 Dec 2026');
    // A made-up copy has no size of its own, and the supplier's is never shown.
    expect(row('figures').textContent).not.toContain('Market cap');
    expect(row('insider').textContent).toContain('2 sales in the 90 days to 12 Dec 2026');
    expect(mocks.figures).toHaveBeenCalledOnce();
    expect(mocks.insiderKept).toHaveBeenCalledWith('AMD');
    expect(mocks.insider).not.toHaveBeenCalled();
  });

  it('gives one size, the stock page\u2019s own, on the shut row and inside it', async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const filed = { symbol: 'AMD', read_at: yesterday, price_at_read: 100, profit_usd: null, profit_from: null, profit_to: null, no_profit_reason: null, diluted_shares: null, cover_shares: 32e9, cover_on: yesterday, no_value_reason: null };
    mocks.data.mode = 'supabase';
    mocks.data.amd = { sample: undefined, close: 100 };
    values.mockResolvedValue({ AMD: filed });
    await open({ open: 'figures' });
    expect(row('figures').textContent).toContain('Market cap US$3.2tn by its SEC share count · P/E 52.3x · stored 11 Dec 2026');
    expect(within(row('figures')).getByTestId('ticker-fundamentals').textContent).toContain('US$3.2tn');
    expect(ofWords(({ place: 1, of: 6, withoutSize: 0, industry: 'Semiconductors', sharesOn: yesterday, pricesOn: null, usd: figuresAt(100, filed, Date.now()).companyValue.value! }))).toContain('worth US$3.2tn');
  });

  it('gives a company with two listings the size the stock page works out, and says whose price it is', async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const filed = (symbol: string, price: number) => ({ symbol, read_at: yesterday, price_at_read: price, profit_usd: null, profit_from: null, profit_to: null, no_profit_reason: null, diluted_shares: null, cover_shares: 32e9, cover_on: yesterday, no_value_reason: null });
    const { demoDashboardData } = await import('@/lib/demo-data');
    const second = demoDashboardData.signals.find((signal) => signal.symbol !== 'AMD')!;
    mocks.data.mode = 'supabase';
    mocks.data.amd = { sample: undefined, close: second.close * 2 };
    values.mockResolvedValue({ AMD: filed('AMD', second.close * 2), [second.symbol]: filed(second.symbol, second.close) });
    rank.mockResolvedValue({ rank: { sizedBy: second.symbol } });
    await open({ open: 'figures' });
    const worth = worthWords(second.close * 32e9);
    expect(row('figures').textContent).toContain(`Market cap ${worth} by its SEC share count`);
    expect(within(row('figures')).getByTestId('ticker-fundamentals').textContent).toContain(`${second.symbol}'s price`);
  });

  it('reads the trades in full once their row is open, and draws the figures panel from the same one read', async () => {
    await open({ open: 'insider,figures' });
    expect(mocks.insider).toHaveBeenCalledWith('AMD');
    expect(mocks.insiderKept).not.toHaveBeenCalled();
    expect(mocks.figures).toHaveBeenCalledOnce();
    expect(within(row('insider')).getByRole('heading', { name: 'Insider Form 4 trades' })).toBeTruthy();
    expect(within(row('figures')).getByTestId('ticker-fundamentals')).toBeTruthy();
    expect(within(row('figures')).getByText('company health')).toBeTruthy();
    expect(within(row('figures')).getByText('price against others')).toBeTruthy();
  });

  it('says more were not read when the scan cut its insider read short, shut and open', async () => {
    mocks.insiderKept.mockResolvedValue({ ...TWO_SALES, notRead: 3 });
    await open();
    expect(row('insider').textContent).toContain('2 sales found in the 90 days to 12 Dec 2026. Lyra did not check 3 Form 4 filings');
    cleanup();
    mocks.insider.mockResolvedValue({ ...TWO_SALES, notRead: 3 });
    await open({ open: 'insider' });
    expect(row('insider').textContent).toContain('3 Form 4 filings were not checked. Other trades may be missing.');
  });

  it('does not rule out insider trades when the filings checked show none', async () => {
    const partial = { ...TWO_SALES, filings: [], notRead: 1 };
    mocks.insiderKept.mockResolvedValue(partial);
    await open();
    expect(row('insider').textContent).toContain('Incomplete history for the 90 days to 12 Dec 2026. Lyra did not check 1 Form 4 filing');
    expect(row('insider').textContent).not.toContain('No purchases or sales found');
    cleanup();
    mocks.insider.mockResolvedValue(partial);
    await open({ open: 'insider' });
    expect(within(row('insider')).getByText('No purchases or sales in the filings checked.')).toBeTruthy();
    expect(row('insider').textContent).not.toContain('No purchases or sales in 90 days');
  });

  it('draws the head row: the name once, the company under it, and Back to the ticker page', async () => {
    await open();
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['More about AMD']);
    const who = within(screen.getByTestId('more-who'));
    expect(who.getByText('Advanced Micro Devices')).toBeTruthy();
    expect(who.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/AMD');
  });

  it('keeps the plain line when the trades are not known yet', async () => {
    mocks.insiderKept.mockResolvedValue(null);
    await open();
    expect(row('insider').textContent).toContain('Insider purchases and sales in the last 90 days');
  });

  it('says a failed figures read failed, on its row and at the top, without the row being open', async () => {
    mocks.figures.mockResolvedValue({ status: 'unavailable' });
    await open();
    expect(row('figures').textContent).toContain('Did not load');
    expect(screen.getByText('One of these did not load.')).toBeTruthy();
  });

  it('runs in the render\'s phone order and places each piece in its laptop columns, with no scan coverage line', async () => {
    const { container } = await open();
    const html = container.innerHTML;
    const at = (needle: string) => html.indexOf(needle);
    const order = ['more-who', 'ticker-save-share', 'aria-label="Coming up"', 'aria-label="The company"', 'aria-label="The score"', 'aria-label="History"', 'How it works'].map(at);
    expect(order.every((position) => position > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const cls = (testId: string) => screen.getByTestId(testId).className;
    expect(cls('more-screen')).toContain('lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]');
    expect(cls('more-who')).toContain('lg:col-start-1 lg:row-start-1');
    expect(cls('ticker-save-share')).toContain('lg:col-start-2 lg:row-start-1');
    expect(screen.getByRole('region', { name: 'History' }).className).toContain('lg:col-start-2 lg:row-start-2');
    expect(screen.getByRole('region', { name: 'Coming up' }).parentElement!.className).toContain('lg:col-start-1 lg:row-span-2 lg:row-start-2');
    expect(screen.queryByText('scan coverage line')).toBeNull();
    // The score's rows sit in the wide left column, under the company's, so their tables keep their room.
    expect(screen.getByRole('region', { name: 'The score' }).parentElement).toBe(screen.getByRole('region', { name: 'Coming up' }).parentElement);
  });

  // The stock page keeps one small line beside the price (mockups/ticker-v3.html), so its ranges live here.
  it('holds the price chart with its week to a year switch in the Daily prices row, once it is open', async () => {
    mocks.data.mode = 'supabase';
    mocks.data.series = series;
    await open();
    expect(row('prices').textContent).toContain('Daily prices');
    expect(within(row('prices')).queryByRole('radiogroup')).toBeNull();
    cleanup();
    await open({ open: 'prices' });
    const range = within(row('prices')).getByRole('radiogroup', { name: 'Price range' });
    expect(within(range).getAllByRole('radio').map((option) => option.textContent)).toEqual(['1W', '1M', '3M', '1Y']);
  });

  // The stock page's "More detail" block moved here on 24 Dec 2026 (mockups/ticker-v3.html), as two rows of its own.
  it('holds the setup read and the figures behind the score as two shut rows, each a 52px link that names what it holds', async () => {
    mocks.data.mode = 'supabase';
    await open();
    for (const [id, name, line] of [
      ['read', 'The setup read', 'What triggered it, what is missing and the risks'],
      ['metrics', 'The figures behind the score', 'RSI, MACD, moving averages and any score change'],
    ] as const) {
      const link = within(row(id)).getByRole('link');
      expect(link.textContent).toContain(name);
      expect(link.textContent).toContain(line);
      expect(link.getAttribute('href')).toBe(`/tickers/AMD/more?open=${id}`);
      expect(link.getAttribute('aria-expanded')).toBe('false');
      // A finger's 44px and more, at every width: no smaller height takes over on a laptop.
      expect(link.className.split(/\s+/).filter((cls) => /min-h-/.test(cls))).toEqual(['min-h-[52px]']);
    }
    expect(screen.queryByText('Current metrics')).toBeNull();
    expect(screen.queryByText('Triggered because')).toBeNull();
  });

  it('opens each of the two rows on its own, with the words and figures the stock page used to hold', async () => {
    mocks.data.mode = 'supabase';
    const first = await open({ open: 'read' });
    expect(within(row('read')).getByText('Triggered because')).toBeTruthy();
    expect(within(row('read')).getByText('Risk notes')).toBeTruthy();
    expect(row('read').textContent).toMatch(/Score \d+ out of 100|No score yet\./);
    expect(screen.queryByText('Current metrics')).toBeNull();
    first.unmount();

    await open({ open: 'metrics' });
    expect(within(row('metrics')).getByText('Current metrics')).toBeTruthy();
    expect(within(row('metrics')).getByText('Price vs moving averages', { exact: false })).toBeTruthy();
    expect(row('metrics').textContent).toMatch(/Since (last scan|the previous day)/);
    expect(screen.queryByText('Triggered because')).toBeNull();
  });
});

/**
 * The score's rows moved here from the stock page, where they sat under its red notice. The notice comes with
 * them (lyra-reader-2, 24 Dec): an open row never prints a score from prices that failed or are old without
 * saying so. The clock is pinned to one instant, 2pm Sydney on Thu 24 Dec 2026, so these read the same any day.
 */
describe('The score on More about says when its prices failed or are old', () => {
  const NOW = new Date('2026-12-24T03:00:00Z');
  const notice = () => screen.queryByTestId('more-score-notice')?.textContent ?? null;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });

  it('the live read failed and the stored scan is three days old: both rows open under the notice', async () => {
    mocks.data.mode = 'supabase';
    // What Production sends for a stored hourly scan: not a sample, no daily read, no day change.
    mocks.data.amd = { sample: false, scoredOn: undefined, priceDay: undefined, scoredDay: undefined, priceChange1d: Number.NaN, lastUpdated: '2026-12-21T03:00:00Z' };
    const first = await open({ open: 'read' });
    expect(notice()).toContain('Prices did not load just now.');
    expect(notice()).toContain('Last scan 3 days ago');
    expect(row('read').textContent).toMatch(/Score \d+ out of 100/);
    first.unmount();

    await open({ open: 'metrics' });
    expect(notice()).toContain('Prices did not load just now.');
    expect(notice()).toContain('Last scan 3 days ago');
  });

  it('a daily read whose last close is two weeks back: the notice names that close', async () => {
    mocks.data.mode = 'supabase';
    mocks.data.amd = { sample: false, scoredOn: 'daily', priceDay: '2026-12-10', scoredDay: '2026-12-10', priceChange1d: Number.NaN, lastUpdated: '2026-12-10T21:00:00Z' };
    const first = await open({ open: 'read' });
    expect(notice()).toContain('These prices are out of date.');
    expect(notice()).toContain('Last close Thu 10 Dec');
    first.unmount();

    await open({ open: 'metrics' });
    expect(notice()).toContain('Last close Thu 10 Dec');
  });

  it('an example row in a browser with no database: the notice says the prices did not load', async () => {
    mocks.data.mode = 'solo';
    mocks.data.amd = { sample: true };
    await open({ open: 'read' });
    expect(notice()).toContain('Prices did not load just now.');
  });

  it('a daily read from the last session carries no notice, and neither does a shut row', async () => {
    mocks.data.mode = 'supabase';
    mocks.data.amd = { sample: false, scoredOn: 'daily', priceDay: '2026-12-23', scoredDay: '2026-12-23', priceChange1d: Number.NaN, lastUpdated: '2026-12-23T21:00:00Z' };
    const fresh = await open({ open: 'read,metrics' });
    expect(notice()).toBeNull();
    fresh.unmount();

    mocks.data.amd = { sample: false, scoredOn: undefined, priceDay: undefined, scoredDay: undefined, priceChange1d: Number.NaN, lastUpdated: '2026-12-21T03:00:00Z' };
    await open();
    expect(notice()).toBeNull();
    cleanup();
    await open({ open: 'figures' });
    expect(notice()).toBeNull();
  });
});

describe('More about a name Lyra does not score', () => {
  const card = () => within(screen.getByRole('region', { name: 'Names Lyra scores now' }));

  it('names the company, and draws the names Lyra scores now as chips with the full radar below', async () => {
    mocks.quote.mockResolvedValue({ valid: true, symbol: 'CBA.AX', name: 'Commonwealth Bank of Australia', price: 170, currency: 'AUD', source: 'Yahoo Finance' });
    await open({}, 'cba.ax');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('More about CBA.AX');
    expect(screen.getByText('Commonwealth Bank of Australia')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/CBA.AX');
    const chips = within(card().getByRole('list', { name: 'Names Lyra scores now' })).getAllByRole('link');
    expect(chips).toHaveLength(6);
    for (const chip of chips) expect(chip.getAttribute('href')).toBe(`/tickers/${chip.textContent}`);
    const radar = card().getByRole('link', { name: /See the full radar/ });
    expect(radar.getAttribute('href')).toBe('/radar');
    // How many names have a score is said once, by the kit's line, with its scan and when that finished.
    expect(radar.textContent).toBe('See the full radar');
    expect(screen.getByText('scan coverage line')).toBeTruthy();
  });

  it('names a company the weekly list holds by name alone, and says what is not known about it', async () => {
    const unknown = "Lyra does not know this company's size, industry or website.";
    await open({}, 'cba.ax');
    expect(screen.queryByText(unknown)).toBeNull();
    cleanup();
    listed.mockResolvedValue('Quiet Holdings');
    await open({}, 'quiet');
    expect(screen.getByText('Quiet Holdings')).toBeTruthy();
    expect(screen.getByText(unknown)).toBeTruthy();
    cleanup();
    // An ASX close with no company basics back: they may be known, so nothing is said to be unknown.
    mocks.quote.mockResolvedValue({ valid: true, symbol: 'QUIET.AX', name: 'Quiet Holdings', price: 1.2, currency: 'AUD', source: 'EODHD · ASX' });
    await open({}, 'quiet.ax');
    expect(screen.getByText('Quiet Holdings')).toBeTruthy();
    expect(screen.queryByText(unknown)).toBeNull();
  });

  it('with no company name to give, or a name Lyra stopped covering, says why so little is here', async () => {
    await open({}, 'zzzq');
    expect(screen.getByText('Lyra does not score ZZZQ, so little is stored.')).toBeTruthy();
    cleanup();
    mocks.retired.mockResolvedValue(true);
    await open({}, 'zzzq');
    expect(screen.getByText('Lyra no longer covers ZZZQ, so nothing is stored to show.')).toBeTruthy();
    expect(mocks.quote).toHaveBeenCalledOnce();
  });
});
