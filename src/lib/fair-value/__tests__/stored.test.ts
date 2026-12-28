/** A fair-value estimate from the rows Lyra keeps: one year of accounts, a share count, an industry and a price. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ kept: vi.fn(), values: vi.fn() }));
vi.mock('@/lib/sec/read', () => ({ keptYearly: mocks.kept }));
vi.mock('@/lib/sec/company-value', async (load) => ({ ...(await load<typeof import('@/lib/sec/company-value')>()), readCompanyValues: mocks.values }));

import type { FactsDb } from '@/lib/ingestion/company-facts';
import type { CompanyValueRow } from '@/lib/sec/company-value';
import { SCANNED_NAMES } from '@/lib/sec/names';
import type { AnnualFigures } from '@/lib/sec/parse';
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
    const result = view({
      kept: { own: all[OWN]!, all: { ...all, [extra]: reading(7, { revenue: 5000 }) } },
      industries: [...stored.industries, industry(extra, 7)],
      values: { ...stored.values, [extra]: counted(extra) },
    }, [...signals, { symbol: extra, close: 40, priceDay: '2026-12-23', priceFinal: false }]);
    expect(result.value.peers.found).toBe(6);
    expect(result.value.peers.named.map((peer) => peer.symbol)).not.toContain(extra);
    expect(result.peerPrices).toEqual({ from: '2026-12-23', to: '2026-12-24', closed: false });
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
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it('works it out from what is stored, and asks no other site', async () => {
    const db = answer(stored.industries);
    expect(await readFairValue(db, OWN.toLowerCase(), 'Example Co', signals, NOW)).toEqual(view());
    expect(db.from).toHaveBeenCalledExactlyOnceWith('company_facts');
    expect(refused).not.toHaveBeenCalled();
  });

  it('answers for an ASX share with no read at all', async () => {
    const db = answer(stored.industries);
    expect(await readFairValue(db, 'BHP.AX', 'BHP Group', signals, NOW)).toMatchObject({ value: { state: 'none', reason: 'australian' } });
    expect(await readFairValue(null, 'BHP.AX', 'BHP Group', signals, NOW)).toMatchObject({ value: { state: 'none', reason: 'australian' } });
    for (const read of [db.from, mocks.kept, mocks.values]) expect(read).not.toHaveBeenCalled();
  });

  it('is not read, rather than empty, when any part did not come back', async () => {
    const good = () => answer(stored.industries);
    expect(await readFairValue(null, OWN, 'Example Co', signals, NOW)).toBe('unread');
    expect(await readFairValue(answer(null, { message: 'timed out' }), OWN, 'Example Co', signals, NOW)).toBe('unread');
    mocks.values.mockResolvedValueOnce({});
    expect(await readFairValue(good(), OWN, 'Example Co', signals, NOW)).toBe('unread');
    mocks.kept.mockRejectedValueOnce(new Error('the store is down'));
    expect(await readFairValue(good(), OWN, 'Example Co', signals, NOW)).toBe('unread');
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
