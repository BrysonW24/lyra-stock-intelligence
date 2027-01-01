/** A fair-value estimate from the rows Lyra keeps: one year of accounts, a share count, an industry and a price. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ kept: vi.fn(), values: vi.fn(), history: vi.fn(), actions: vi.fn(), closes: vi.fn() }));
vi.mock('@/lib/sec/read', () => ({ keptYearly: mocks.kept, keptValuation: mocks.history }));
vi.mock('@/lib/market/corporate-actions', () => ({ keptActions: mocks.actions }));
vi.mock('@/lib/market/daily-closes', () => ({ keptDailyCloses: mocks.closes }));
vi.mock('@/lib/sec/company-value', async (load) => ({ ...(await load<typeof import('@/lib/sec/company-value')>()), readCompanyValues: mocks.values }));

import type { FactsDb } from '@/lib/ingestion/company-facts';
import type { CompanyValueRow } from '@/lib/sec/company-value';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { parseCompanyFacts, type AnnualFigures } from '@/lib/sec/parse';
import { fairValueOn } from '../on';
import { readFairValue, viewOf, type Priced, type StoredFigures } from '../stored';

const NOW = new Date('2026-12-27T10:00:00Z');
const NAMES = SCANNED_NAMES.slice(0, 6).map(([symbol]) => symbol);
const [OWN] = NAMES as [string];
const OTHERS = NAMES.slice(1);

/** Made-up accounts: US$1,000 of sales, US$200 of profit and US$150 of free cash over 100 shares. */
const figures = (more: Partial<AnnualFigures> = {}): AnnualFigures => ({
  periodEnd: '2026-06-30', filed: '2026-08-01', form: '10-K', revenue: 1000, revenueGrowth: 5, grossMargin: 60, operatingMargin: 20,
  netIncome: 200, freeCashFlow: 150, cash: 100, longTermDebt: 60, ...more,
});
const reading = (cik: number, more: Partial<AnnualFigures> = {}) => ({ readAt: '2026-12-26T00:00:00Z', cik, figures: figures(more) });
const counted = (symbol: string, more: Partial<CompanyValueRow> = {}): CompanyValueRow => ({
  symbol, read_at: '2026-12-26T00:00:00Z', price_at_read: '40', profit_usd: null, profit_from: null, profit_to: null, no_profit_reason: 'quarter_missing',
  diluted_shares: '100', cover_shares: '98', cover_on: '2026-10-30', no_value_reason: null, ...more,
});
const industry = (symbol: string, cik: number, sic = '7372', readAt = '2026-12-25T00:00:00Z') => ({ symbol, value: { cik, sic, industry: 'Software' }, read_at: readAt });
/** US$40, US$41 and so on, at the last close. */
const signals: Priced[] = NAMES.map((symbol, at) => ({ symbol, close: 40 + at, priceDay: '2026-12-24', priceFinal: true }));

const all = Object.fromEntries(NAMES.map((symbol, at) => [symbol, reading(at + 1)]));
const stored: StoredFigures = {
  kept: { own: all[OWN]!, all },
  industries: NAMES.map((symbol, at) => industry(symbol, at + 1)),
  values: Object.fromEntries(NAMES.map((symbol) => [symbol, counted(symbol)])),
};
const view = (change: Partial<StoredFigures> = {}, prices: readonly Priced[] = signals, symbol = OWN) => viewOf(symbol, 'Example Co', { ...stored, ...change }, prices, NOW);
const own = (more: Partial<AnnualFigures>) => ({ kept: { own: reading(1, more), all } });

describe('from one year of accounts', () => {
  it('sets the price beside similar companies, and gives its own past and its cash flow no range', () => {
    const { value, ...rest } = view();
    expect(value).toMatchObject({ state: 'shown', symbol: OWN, price: 40, priceDate: '2026-12-24', filed: '2026-08-01', cashFlowInputs: null, cashFlow: { state: 'none', reason: 'little_history' } });
    if (value.state !== 'shown') throw new Error('no estimate');
    // Five others at US$41 to US$45 on the same figures: the middle half is US$42 to US$44.
    for (const line of Object.values(value.similar)) {
      expect(line).toMatchObject({ state: 'range', place: 'below' });
      expect(line.state === 'range' && [line.low, line.high].map((end) => Math.round(end * 100) / 100)).toEqual([42, 44]);
    }
    for (const line of Object.values(value.ownPast)) expect(line).toEqual({ state: 'none', reason: 'little_history' });
    expect(value.count).toEqual({ below: 3, inside: 0, above: 0 });
    expect(rest).toMatchObject({ name: 'Example Co', today: '2026-12-27', pastKept: false, accountsRead: true, industryRead: true, quarterShares: true, closed: true, peerPrices: { from: '2026-12-24', to: '2026-12-24', closed: true } });
  });

  it('uses the day in Sydney, where Lyra works it out', () => {
    expect(viewOf(OWN, 'Example Co', stored, signals, new Date('2026-12-27T14:00:00Z')).today).toBe('2026-12-28');
  });

  it('dates only the peers actually compared, excluding another share class and a stale price', () => {
    const industries = NAMES.map((symbol, i) => industry(symbol, i === 3 ? 3 : i + 1));
    const prices = signals.map((signal, i) => {
      if (i === 3) return { ...signal, priceDay: '2026-12-22', priceFinal: false };
      if (i === 4) return { ...signal, priceDay: '2026-12-01', priceFinal: false };
      return signal;
    });
    const result = view({ industries }, prices);
    expect(result.value.peers.found).toBe(3);
    expect(result.peerPrices).toEqual({ from: '2026-12-24', to: '2026-12-24', closed: true });
  });

  it('keeps a sixth eligible price even when only five peers are named', () => {
    const [extra] = SCANNED_NAMES[6]!;
    const withExtra = (close: number) => view({
      kept: { own: all[OWN]!, all: { ...all, [extra]: reading(7, { revenue: 5000 }) } },
      industries: [...stored.industries, industry(extra, 7)],
      values: { ...stored.values, [extra]: counted(extra) },
    }, [...signals, { symbol: extra, close, priceDay: '2026-12-23', priceFinal: false }]);
    const result = withExtra(40);
    expect(result.value.peers.found).toBe(6);
    expect(result.value.peers.named.map((peer) => peer.symbol)).not.toContain(extra);
    expect(result.peerPrices).toEqual({ from: '2026-12-23', to: '2026-12-24', closed: false });
    // A sixth peer can change without changing the displayed names or the price-day span.
    const changed = withExtra(41);
    expect(changed.value.peers.named).toEqual(result.value.peers.named);
    expect(changed.basis).not.toEqual(result.basis);
  });

  it('identifies changes to a quote, day, filing or denominator but ignores polling time and row order', () => {
    const { basis } = view();
    expect(basis).toMatch(/^[a-f0-9]{24}$/);
    const same = [...signals].reverse().map((row) => ({ ...row, lastUpdated: '2026-12-27T09:58:00Z' }));
    expect(view({ industries: [...stored.industries].reverse() }, same).basis).toBe(basis);
    for (const change of [{ close: 41 }, { priceDay: '2026-12-23' }, { priceFinal: false }]) {
      expect(view({}, [{ ...signals[0]!, ...change }, ...signals.slice(1)]).basis).not.toBe(basis);
    }
    expect(view(own({ filed: '2026-08-02' })).basis).not.toBe(basis);
    expect(view({ values: { ...stored.values, [OWN]: counted(OWN, { diluted_shares: 110 }) } }).basis).not.toBe(basis);
    expect(view({ kept: { own: null, all } }).basis).not.toBe(basis);
  });

  it('reproduces a loss of ranges when a second price read trips the possible split guard', () => {
    const before = view();
    const after = view({}, signals.map((row, i) => i > 2 ? { ...row, close: 60 } : row));
    expect(before.value).toMatchObject({ peers: { found: 5 }, count: { below: 3 } });
    expect(after.value).toMatchObject({ peers: { found: 2 }, count: { below: 0, inside: 0, above: 0 } });
    expect(after.basis).not.toBe(before.basis);
  });

  it('never attaches one issuer’s statements to a different issuer’s industry by ticker', () => {
    expect(view({ kept: { own: reading(42), all } }).value).toMatchObject({ state: 'none', reason: 'no_accounts' });
    const peer = OTHERS[0]!;
    const result = view({ kept: { own: all[OWN]!, all: { ...all, [peer]: reading(42) } } });
    expect(result.value.peers.found).toBe(4);
    expect(result.value.peers.named.map((row) => row.symbol)).not.toContain(peer);
  });

  it.each([0, -1, 'Infinity', 'n/a'])('does not use an invalid share count of %s', (diluted_shares) => {
    const result = view({ values: { ...stored.values, [OWN]: counted(OWN, { diluted_shares }) } });
    expect(result.value).toMatchObject({ state: 'none', reason: 'share_count' });
  });

  it('is never set beside a company a reader added, whatever is kept of it', () => {
    const added = ['ZZAA', 'ZZAB', 'ZZAC'];
    const more = view(
      {
        kept: { own: all[OWN]!, all: { ...all, ...Object.fromEntries(added.map((symbol, at) => [symbol, reading(100 + at)])) } },
        industries: [...stored.industries, ...added.map((symbol, at) => industry(symbol, 100 + at))],
        values: { ...stored.values, ...Object.fromEntries(added.map((symbol) => [symbol, counted(symbol)])) },
      },
      [...signals, ...added.map((symbol) => ({ symbol, close: 90, priceDay: '2026-12-24', priceFinal: true }))],
    );
    expect(more).toEqual(view());
  });

  it('still answers for a company a reader added, from its own figures', () => {
    const added = view(
      { kept: { own: reading(100), all }, industries: [...stored.industries, industry('ZZAA', 100)], values: { ...stored.values, ZZAA: counted('ZZAA') } },
      [...signals, { symbol: 'ZZAA', close: 43, priceDay: '2026-12-24', priceFinal: true }],
      'ZZAA',
    );
    expect(added.value).toMatchObject({ state: 'shown', symbol: 'ZZAA', peers: { found: 6 } });
  });

  it('compares nothing while its line of business has not been read, or was read too long ago', () => {
    for (const industries of [stored.industries.slice(1), [industry(OWN, 1, '7372', '2026-11-01T00:00:00Z'), ...stored.industries.slice(1)]]) {
      const without = view({ industries });
      expect(without).toMatchObject({ industryRead: false, peerPrices: null, value: { state: 'shown', count: { below: 0, inside: 0, above: 0 }, similar: { sales: { state: 'none', reason: 'no_industry' } } } });
    }
  });

  describe('the companies it has not read', () => {
    /** Every built-in company's line of business is read, and only the first six are in the same one. */
    const industries = SCANNED_NAMES.map(([symbol], at) => industry(symbol, at + 1, at < NAMES.length ? '7372' : '1311'));

    it('are none once every one that may be similar has been read', () => {
      expect(view({ industries })).toMatchObject({ peersUnread: 0, value: { peers: { found: 5 } } });
    });

    it('are all of its line of business when the list of accounts is empty, so there is no telling there are too few', () => {
      const empty = view({ industries, kept: { own: all[OWN]!, all: {} } });
      expect(empty).toMatchObject({ peersUnread: 5, value: { state: 'shown', peers: { found: 0 }, similar: { sales: { state: 'none', reason: 'few_peers' } } } });
    });

    it('count one with no accounts or no share count kept, and one whose line of business is not read or is too old', () => {
      const { [OTHERS[0]!]: _accounts, ...fewer } = all;
      const { [OTHERS[1]!]: _count, ...values } = stored.values;
      expect(view({ industries, kept: { own: all[OWN]!, all: fewer }, values })).toMatchObject({ peersUnread: 2, value: { peers: { found: 3 } } });
      const old = industries.map((row, at) => (at === 10 ? { ...row, read_at: '2026-11-01T00:00:00Z' } : row)).filter((_row, at) => at !== 11);
      expect(view({ industries: old }).peersUnread).toBe(2);
    });

    it('leave out one that was read and cannot be compared', () => {
      const split = { ...stored.values, [OTHERS[0]!]: counted(OTHERS[0]!, { no_value_reason: 'share_counts_differ' }) };
      expect(view({ industries, values: split })).toMatchObject({ peersUnread: 0, value: { peers: { found: 4 } } });
    });
  });

  it('leaves out a company with no share count it can trust, no price, or only a sample price', () => {
    const split = { ...stored.values, [OTHERS[0]!]: counted(OTHERS[0]!, { no_value_reason: 'share_counts_differ' }) };
    expect(view({ values: split }).value.peers.found).toBe(4);
    expect(view({}, signals.filter(({ symbol }) => symbol !== OTHERS[0])).value.peers.found).toBe(4);
    expect(view({}, signals.map((signal) => (signal.symbol === OTHERS[0] ? { ...signal, sample: true } : signal))).value.peers.found).toBe(4);
  });

  it('says when a price beside it is from a session still open, and the days they are from', () => {
    const open = signals.map((signal, at) => (at === 2 ? { ...signal, priceFinal: false } : at === 3 ? { ...signal, priceDay: '2026-12-23' } : signal));
    expect(view({}, open).peerPrices).toEqual({ from: '2026-12-23', to: '2026-12-24', closed: false });
  });

  it.each([
    ['a loss', own({ netIncome: -5 }), 'loss'],
    ['a year with no cash left over', own({ freeCashFlow: -5 }), 'no_free_cash'],
    ['accounts more than 18 months old', own({ periodEnd: '2025-05-31' }), 'stale'],
    ['a yearly report for a foreign company', own({ form: '20-F' }), 'foreign_report'],
    ['a bank', { industries: [industry(OWN, 1, '6021')] }, 'financial'],
    ['no accounts kept', { kept: { own: null, all } }, 'no_accounts'],
    ['share counts that differ', { values: { ...stored.values, [OWN]: counted(OWN, { no_value_reason: 'share_counts_differ' }) } }, 'share_count'],
    ['a price moved so far it may have split', { values: { ...stored.values, [OWN]: counted(OWN, { price_at_read: '80' }) } }, 'share_count'],
  ])('gives no estimate for %s', (_name, change, reason) => {
    expect(view(change).value).toMatchObject({ state: 'none', reason });
  });

  it('keeps the similar companies of one that lost money', () => {
    const lost = view(own({ netIncome: -5 }));
    expect(lost).toMatchObject({ value: { state: 'none', reason: 'loss', peers: { found: 5 } }, peerPrices: { to: '2026-12-24' } });
    expect(lost.value.peers.named).toHaveLength(5);
  });
});

// Thirty synthetic issuer-years, not historical observations. The six scanner tickers exercise the
// actual peer allowlist. All dollars, company numbers and filings below are invented.
describe('annual US-dollar statement to peer ratio', () => {
  const names = ['AMD', 'ADI', 'AVGO', 'INTC', 'NVDA', 'TXN'];
  const closes = ['2022-03-15', '2023-03-15', '2024-03-15', '2025-03-17', '2026-03-16'];
  it.each(closes)('matches all six companies at the %s close and keeps filing and price dates separate', (priceDay) => {
    const year = Number(priceDay.slice(0, 4)) - 1;
    const end = `${year}-12-31`;
    const filed = `${year + 1}-02-10`;
    const now = new Date(`${priceDay}T22:00:00Z`);
    const readAt = `${priceDay}T21:30:00Z`;
    const reports = names.map((symbol, i) => {
      const diluted = 100 + i * 10 + year - 2021;
      const close = 40 + i;
      const flow = (val: number) => {
        const row = { start: `${year}-01-01`, end, filed, form: '10-K', fp: 'FY', val };
        return { units: { USD: [row], EUR: [{ ...row, val: 900000 }] } };
      };
      // Sales, earnings, and free cash per diluted share are independently fixed at $10, $2 and $1.
      const figures = parseCompanyFacts({ facts: { 'us-gaap': {
        Revenues: flow(10 * diluted), NetIncomeLoss: flow(2 * diluted),
        NetCashProvidedByUsedInOperatingActivities: flow(3 * diluted), PaymentsToAcquirePropertyPlantAndEquipment: flow(2 * diluted),
      } } }, now.getTime());
      return {
        symbol, cik: 100 + i, close, diluted, figures,
        shares: counted(symbol, { read_at: readAt, price_at_read: close, diluted_shares: String(diluted), cover_shares: diluted - 3 }),
      };
    });
    const annual = Object.fromEntries(reports.map((r) => [r.symbol, { cik: r.cik, readAt, figures: r.figures }]));
    const result = viewOf('AMD', 'Test company', {
      kept: { own: annual.AMD!, all: annual },
      industries: reports.map((r) => industry(r.symbol, r.cik, '3674', readAt)),
      values: Object.fromEntries(reports.map((r) => [r.symbol, r.shares])),
    }, reports.map(({ symbol, close }) => ({ symbol, close, priceDay, priceFinal: true, lastUpdated: readAt })), now);
    expect(result.value).toMatchObject({ state: 'shown', periodEnd: end, filed, priceDate: priceDay, peers: { found: 5 } });
    expect(result.peerYears).toEqual({ from: end, to: end });
    expect(result.peerPrices).toEqual({ from: priceDay, to: priceDay, closed: true });
    const rows = [result.value.peers.own, ...result.value.peers.named];
    for (const { symbol, close } of reports) {
      expect(rows.find((row) => row?.symbol === symbol)).toMatchObject({
        periodEnd: end, priceTo: { sales: close / 10, profit: close / 2, freeCash: close },
      });
    }
  });
});

describe('reading it', () => {
  const rows = vi.fn();
  const answer = (data: unknown, error: unknown = null) => {
    rows.mockResolvedValue({ data, error });
    const query: Record<string, unknown> = {};
    for (const step of ['select', 'eq']) query[step] = () => query;
    query.limit = rows;
    return { from: vi.fn(() => query) } as unknown as FactsDb & { from: ReturnType<typeof vi.fn> };
  };
  const refused = vi.fn(() => Promise.reject(new Error('this page asks no other site')));
  beforeEach(() => {
    vi.stubGlobal('fetch', refused);
    mocks.kept.mockResolvedValue(stored.kept);
    mocks.values.mockResolvedValue(stored.values);
    mocks.history.mockResolvedValue(null);
    mocks.actions.mockResolvedValue(null);
    mocks.closes.mockResolvedValue(null);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it('works it out from what is stored, and asks no other site', async () => {
    const db = answer(stored.industries);
    expect(await readFairValue(db, OWN.toLowerCase(), 'Example Co', signals, NOW)).toEqual(view());
    expect(db.from).toHaveBeenCalledExactlyOnceWith('company_facts');
    expect(refused).not.toHaveBeenCalled();
  });

  it('reads the held history without a provider request and rejects a split check from before the quote session', async () => {
    const years = Array.from({ length: 5 }, (_, i) => ({
      periodEnd: `${2022 + i}-06-30`, sales: 1_000, netIncome: 200, grossProfit: 600, freeCash: 150,
      stockPay: 20, dilutedShares: 100, sharesFiled: `${2022 + i}-08-01`,
    }));
    mocks.history.mockResolvedValue({ years, filed: '2026-08-01', form: '10-K', cash: 100, debt: 60 });
    mocks.closes.mockResolvedValue({ dates: years.map(({ periodEnd }) => periodEnd), closes: [25, 30, 35, 40, 45] });
    mocks.actions.mockResolvedValueOnce({ readAt: '2026-12-24T14:00:00Z', splits: [] });
    expect(await readFairValue(answer(stored.industries), OWN, 'Example Co', signals, NOW)).toMatchObject({
      pastKept: false, splitHistoryRead: false,
    });
    mocks.actions.mockResolvedValueOnce({ readAt: '2026-12-24T19:00:00Z', splits: [] });
    expect(await readFairValue(answer(stored.industries), OWN, 'Example Co', signals, NOW)).toMatchObject({
      pastKept: true, value: { cashFlow: { state: 'range' }, ownPast: { sales: { low: 30, high: 40 } } },
    });
    expect(mocks.history).toHaveBeenCalledWith(OWN, 1);
    expect(refused).not.toHaveBeenCalled();
  });

  it('answers for an ASX share with no read at all', async () => {
    const db = answer(stored.industries);
    expect(await readFairValue(db, 'BHP.AX', 'BHP Group', signals, NOW)).toMatchObject({ value: { state: 'none', reason: 'australian' } });
    expect(await readFairValue(null, 'BHP.AX', 'BHP Group', signals, NOW)).toMatchObject({ value: { state: 'none', reason: 'australian' } });
    for (const read of [db.from, mocks.kept, mocks.values]) expect(read).not.toHaveBeenCalled();
  });

  it.each(['accounts', 'industries', 'shares'])('retries only a cold %s read and recovers without changing the basis', async (source) => {
    const db = answer(stored.industries);
    if (source === 'accounts') mocks.kept.mockRejectedValueOnce(new Error('timeout'));
    if (source === 'industries') rows.mockResolvedValueOnce({ data: null, error: { status: 503 } });
    if (source === 'shares') mocks.values.mockResolvedValueOnce({});
    expect(await readFairValue(db, OWN, 'Example Co', signals, NOW)).toEqual(view());
    expect(mocks.kept).toHaveBeenCalledTimes(source === 'accounts' ? 2 : 1);
    expect(rows).toHaveBeenCalledTimes(source === 'industries' ? 2 : 1);
    expect(mocks.values).toHaveBeenCalledTimes(source === 'shares' ? 2 : 1);
    expect(refused).not.toHaveBeenCalled();
  });

  it('does not retry when a company simply has no yearly figures', async () => {
    mocks.kept.mockResolvedValueOnce({ own: null, all });
    expect(await readFairValue(answer(stored.industries), OWN, 'Example Co', signals, NOW)).toMatchObject({
      accountsRead: false, value: { state: 'none', reason: 'no_accounts' },
    });
    expect(mocks.kept).toHaveBeenCalledTimes(1);
  });

  it('identifies a persistent failure after two attempts and never reuses a previous success', async () => {
    const good = () => answer(stored.industries);
    expect(await readFairValue(null, OWN, 'Example Co', signals, NOW)).toBe('unread');
    expect(await readFairValue(good(), OWN, 'Example Co', signals, NOW)).toEqual(view());
    expect(await readFairValue(answer(null, { message: 'timed out' }), OWN, 'Example Co', signals, NOW)).toBe('industries_unread');
    expect(rows).toHaveBeenCalledTimes(3);
    mocks.values.mockResolvedValueOnce({}).mockResolvedValueOnce({});
    expect(await readFairValue(good(), OWN, 'Example Co', signals, NOW)).toBe('shares_unread');
    mocks.kept.mockRejectedValueOnce(new Error('the store is down')).mockRejectedValueOnce(new Error('still down'));
    expect(await readFairValue(good(), OWN, 'Example Co', signals, NOW)).toBe('accounts_unread');
    expect(await readFairValue(good(), OWN, 'Example Co', signals, NOW)).toEqual(view());
  });
});

describe('its switch', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('is on only when it is exactly 1', () => {
    for (const [value, on] of [['1', true], [' 1 ', true], ['', false], ['0', false], ['true', false], ['on', false]] as const) {
      vi.stubEnv('FAIR_VALUE_ENABLED', value);
      expect(fairValueOn(), value).toBe(on);
    }
    vi.unstubAllEnvs();
    expect(fairValueOn()).toBe(false);
  });
});

it('uses annual history for the own-company ranges and compares on the same share basis after a split', () => {
  const financials = Array.from({ length: 5 }, (_, index) => ({
    periodEnd: `${2022 + index}-06-30`, sales: 1_000, grossProfit: 600, netIncome: 200, freeCash: 150, stockPay: 20,
    dilutedShares: index === 4 ? 100 : 50, sharesFiled: `${2022 + index}-08-01`,
  }));
  const history = {
    accounts: { years: financials, filed: '2026-08-01', form: '10-K', cash: 100, debt: 60 },
    splits: [{ date: '2026-06-29', factor: 2 }],
    prices: { dates: financials.map((year) => year.periodEnd), closes: [25, 30, 35, 40, 45] },
  };
  const result = view({ history });
  expect(result).toMatchObject({ pastKept: true, quarterShares: false, pastPricesRead: true });
  expect(result.value).toMatchObject({
    state: 'shown', ownPast: { sales: { state: 'range', low: 30, high: 40 } },
    cashFlowInputs: { startingCash: 130, salesGrowth: 0, cash: 100, debt: 60, shares: 100 },
  });
  if (result.value.state !== 'shown' || result.value.cashFlow.state !== 'range') throw new Error('No cash-flow estimate');
  // An independent calculation discounts the ten individual cash flows plus the terminal value.
  expect(result.value.cashFlow.low).toBeCloseTo(14.5777, 4);
  expect(result.value.cashFlow.high).toBeCloseTo(22.1616, 4);
  expect(view({ history: { ...history, splits: null } }).pastKept).toBe(false);
  expect(view({ history: { ...history, accounts: { ...history.accounts, filed: '2026-08-02' } } }).pastKept).toBe(false);
  expect(view({ history: { ...history, prices: { ...history.prices, closes: [25, 31, 35, 40, 45] } } }).basis).not.toBe(result.basis);
});
