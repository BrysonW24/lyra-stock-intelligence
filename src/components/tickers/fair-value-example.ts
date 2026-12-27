import type { Line, PeerRow } from '@/lib/fair-value/estimate';
import type { FairValueView } from '@/lib/fair-value/stored';

/**
 * The made-up company of mockups/stock-fair-value-marks-v3.html, figure for figure, for the visual library and the tests.
 * No page of a real company uses it.
 */
const between = (low: number, high: number): Line => ({ state: 'range', low, high, place: 'inside' });
const peer = (symbol: string, name: string, sales: number, profit: number): PeerRow => ({
  symbol, name, periodEnd: '2026-09-30', sales: 6e9, priceTo: { sales, profit, freeCash: null }, salesGrowth: null, grossMargin: null,
});
const year = (periodEnd: string, close: number) => ({ periodEnd, close, sales: 2.9, profit: 20.3, freeCash: 18.8 });

export const EXAMPLE_VIEW: FairValueView = {
  name: 'Example Co',
  today: '2026-12-24',
  value: {
    symbol: 'EXMPL',
    price: 183,
    priceDate: '2026-12-23',
    periodEnd: '2026-09-30',
    filed: '2026-10-30',
    peers: {
      own: peer('EXMPL', 'Example Co', 2.9, 20.3),
      named: [
        peer('EXA', 'Company A', 3.6, 26.2), peer('EXB', 'Company B', 2.8, 21.5), peer('EXC', 'Company C', 2.2, 17),
        peer('EXD', 'Company D', 3.7, 27.1), peer('EXE', 'Company E', 2.5, 17.4),
      ],
      found: 8,
      middle: { sales: { value: 2.8, peers: 8 }, profit: { value: 21.5, peers: 7 }, freeCash: null },
    },
    state: 'shown',
    ownPast: { sales: between(160, 205), profit: between(150, 210), freeCash: between(145, 200) },
    pastRatios: [year('2022-09-30', 92), year('2023-09-30', 97), year('2024-09-30', 155), year('2025-09-30', 189), year('2026-09-30', 179)],
    similar: { sales: between(140, 230), profit: between(155, 240), freeCash: { state: 'none', reason: 'few_peers' } },
    cashFlow: between(120, 260),
    cashFlowInputs: { startingCash: 841e6, salesGrowth: 0.15, lowGrowth: 0.075, highGrowth: 0.15, cash: 700e6, debt: 1.07e9, shares: 100e6 },
    count: { below: 0, inside: 6, above: 0 },
  },
  newest: { periodEnd: '2026-09-30', sales: 6.4e9, grossProfit: null, netIncome: 900e6, freeCash: 973e6, stockPay: 132e6, dilutedShares: 100e6, sharesFiled: '2026-10-30' },
  pastKept: true,
  accountsRead: true,
  industryRead: true,
  peersUnread: 0,
  quarterShares: false,
  closed: true,
  peerPrices: { from: '2026-12-23', to: '2026-12-23', closed: true },
};

/** The same company at US$148: below three of the ranges and inside three. */
export const EXAMPLE_MIXED: FairValueView = {
  ...EXAMPLE_VIEW,
  value: {
    ...EXAMPLE_VIEW.value,
    price: 148,
    ownPast: { sales: { ...between(160, 205), place: 'below' } as Line, profit: { ...between(150, 210), place: 'below' } as Line, freeCash: between(145, 200) },
    similar: { sales: between(140, 230), profit: { ...between(155, 240), place: 'below' } as Line, freeCash: { state: 'none', reason: 'few_peers' } },
    count: { below: 3, inside: 3, above: 0 },
  } as FairValueView['value'],
};

const CASH: Record<string, number | null> = { EXMPL: 18.8, EXA: 24.1, EXB: 19.6, EXC: 15.2, EXD: null, EXE: 118.8 };
const withCash = (row: PeerRow): PeerRow => ({ ...row, priceTo: { ...row.priceTo, freeCash: CASH[row.symbol] ?? null } });

/**
 * The same company from the one year Lyra keeps today: only the similar companies give a range, all three of them here. The
 * last one beside it has a long name and long figures, the tightest row its table has to hold on a small phone.
 */
export const EXAMPLE_STORED: FairValueView = {
  ...EXAMPLE_VIEW,
  pastKept: false,
  quarterShares: true,
  value: {
    ...EXAMPLE_VIEW.value,
    peers: {
      ...EXAMPLE_VIEW.value.peers,
      own: withCash(EXAMPLE_VIEW.value.peers.own!),
      named: [...EXAMPLE_VIEW.value.peers.named.slice(0, 4), peer('EXE', 'Example Semiconductors', 2.5, 120.3)].map(withCash),
      middle: { ...EXAMPLE_VIEW.value.peers.middle, freeCash: { value: 19.6, peers: 6 } },
    },
    ownPast: { sales: { state: 'none', reason: 'little_history' }, profit: { state: 'none', reason: 'little_history' }, freeCash: { state: 'none', reason: 'little_history' } },
    pastRatios: [year('2026-09-30', 179)],
    similar: { sales: between(140, 230), profit: between(155, 240), freeCash: between(145, 235) },
    cashFlow: { state: 'none', reason: 'little_history' },
    cashFlowInputs: null,
    count: { below: 0, inside: 3, above: 0 },
  } as FairValueView['value'],
};

const under = (low: number, high: number): Line => ({ state: 'range', low, high, place: 'below' });
/** The same again beside 24 companies at US$100, the lowest thing on its scale: today's line then stands right beside the names. */
export const EXAMPLE_MANY: FairValueView = {
  ...EXAMPLE_STORED,
  value: {
    ...EXAMPLE_STORED.value,
    price: 100,
    peers: { ...EXAMPLE_STORED.value.peers, found: 24 },
    similar: { sales: under(140, 230), profit: under(155, 240), freeCash: under(145, 235) },
    count: { below: 3, inside: 0, above: 0 },
  } as FairValueView['value'],
};

/** The same company in a year it lost money: no range, and the companies beside it as a table. */
export const EXAMPLE_LOSS: FairValueView = {
  ...EXAMPLE_VIEW,
  value: {
    symbol: 'EXMPL', price: 183, priceDate: '2026-12-23', periodEnd: '2026-09-30', filed: '2026-10-30', state: 'none', reason: 'loss',
    peers: { ...EXAMPLE_VIEW.value.peers, own: { ...EXAMPLE_VIEW.value.peers.own!, priceTo: { sales: 2.9, profit: null, freeCash: null } } },
  },
};
