/**
 * Made-up inputs for /visual-library/telegram-messages, where a browser pictures the Telegram messages. Never read by
 * the code that sends one. The companies are samples and so is every figure; market indices and gauges keep their real
 * names. The words are not written here: the page gives these to the same code that writes a real message.
 */
import { PROD_ORIGIN } from '@/lib/community-contract';
import { buildTelegramTextForEvent } from '@/lib/notifications/telegram-templates';
import type { NotificationEvent } from '@/lib/notifications/types';
import { techPulse, type InstrumentMove, type WorldSnapshot } from '@/lib/world/compute';
import type { WorldRegion } from '@/lib/world/instruments';
import type { Scan, Story } from './briefing-edition';
import { composeDay } from './day-note';
import { composeMorning, type MorningInputs } from './morning-note';

/** Monday 21 December 2026 in Sydney, which is 11 hours ahead of UTC that day. */
const EXAMPLE_DATE = '2026-12-21';
const HOUR = 3_600_000;
const at = (hour: number) => Date.parse(`${EXAMPLE_DATE}T00:00:00Z`) + (hour - 11) * HOUR;
const EXAMPLE_TIMES = { morning: at(8), noon: at(12), evening: at(18) } as const;

const FRI = '2026-12-18';
const THU = '2026-12-17';

function move(symbol: string, label: string, region: WorldRegion, change1d: number, change5d: number, more: Partial<InstrumentMove> = {}): InstrumentMove {
  return { symbol, label, region, market: region, kind: 'index', tech: false, smallCap: false, last: 100, session: FRI, priorSession: THU, trading: false, unit: 'percent', change1d, change5d, change20d: null, fromHigh: null, flags: [], ...more };
}
const share = (symbol: string, label: string, region: WorldRegion, day: number, week: number, more: Partial<InstrumentMove> = {}) => move(symbol, label, region, day, week, { kind: 'stock', tech: true, ...more });

/** The board at Friday's closes, with what has traded since on top of it. */
function board(since: Record<string, Partial<InstrumentMove>> = {}): WorldSnapshot {
  const moves = [
    move('^GSPC', 'S&P 500', 'us', 0.6, 1.4, { last: 6812.4 }),
    move('^NDX', 'Nasdaq 100', 'us', 0.9, 2.1, { last: 25140.2 }),
    move('^DJI', 'Dow Jones', 'us', 0.2, 0.7, { last: 47821.3 }),
    move('^RUT', 'Russell 2000', 'us', 1.3, 2.6, { last: 2514.1, smallCap: true }),
    move('^SOX', 'US semiconductors (SOX)', 'us', 1.8, 3.9, { last: 7120.5, tech: true }),
    move('ES=F', 'S&P 500 futures', 'us', 0.2, 1, { kind: 'future', last: 6826 }),
    move('NQ=F', 'Nasdaq 100 futures', 'us', 0.3, 1.2, { kind: 'future', last: 25215 }),
    move('^STOXX', 'STOXX Europe 600', 'europe', 0.4, 0.9, { last: 584.1 }),
    move('^FTSE', 'FTSE 100', 'europe', 0.2, 0.3, { last: 9743.2 }),
    move('^GDAXI', 'DAX', 'europe', 0.7, 1.2, { last: 24311.4 }),
    move('^FCHI', 'CAC 40', 'europe', 0.1, -0.4, { last: 8105.6 }),
    share('VLDT.AS', 'Veldt Lithography', 'europe', 2.4, 4.1),
    share('NRDH.DE', 'Nordheim Software', 'europe', -1.1, -0.8),
    move('^N225', 'Nikkei 225', 'asia', -0.8, -1.5, { last: 49210.5 }),
    move('^HSI', 'Hang Seng', 'asia', -0.4, 0.6, { last: 25680.3 }),
    move('^KS11', 'KOSPI', 'asia', -0.5, -0.9, { last: 4013.2 }),
    move('^TWII', 'Taiex', 'asia', 0.3, 1.1, { last: 27640.8 }),
    move('000001.SS', 'Shanghai Composite', 'asia', -0.2, 0.2, { last: 3894.1 }),
    share('KAIT.T', 'Kaito Precision', 'asia', -1.4, -6.4, { fromHigh: -22.1, flags: ['correction'] }),
    share('HNSO.KS', 'Hanseo Electronics', 'asia', -2.2, -4),
    share('PELL.TW', 'Pell Foundry', 'asia', 1, 2.9),
    move('^AXJO', 'ASX 200', 'australia', -0.3, 0.8, { last: 8743.4 }),
    move('^AXIJ', 'ASX 200 tech', 'australia', -1.1, 1.9, { last: 2689.2, tech: true }),
    move('AUDUSD=X', 'AUD/USD', 'macro', -0.3, -0.9, { kind: 'fx', last: 0.6512 }),
    move('JPY=X', 'USD/JPY', 'macro', 0.2, 0.7, { kind: 'fx', last: 151.2 }),
    move('EURUSD=X', 'EUR/USD', 'macro', 0.1, 0.4, { kind: 'fx', last: 1.1624 }),
    move('GC=F', 'Gold', 'macro', 0.4, 1.9, { kind: 'commodity', last: 4186.5 }),
    move('CL=F', 'Crude oil', 'macro', -1.2, -6.3, { kind: 'commodity', last: 61.84, flags: ['week_selloff'] }),
    move('BTC-USD', 'Bitcoin', 'macro', -2.6, 1.2, { kind: 'crypto', last: 88420, session: '2026-12-20', priorSession: '2026-12-19' }),
    move('^VIX', 'VIX', 'macro', -6.1, -9, { kind: 'volatility', last: 15.2 }),
    move('^TNX', 'US 10-year yield', 'macro', 0.04, 0.09, { kind: 'rate', unit: 'points', last: 4.31 }),
  ].map((one) => ({ ...one, ...since[one.symbol] }));
  return { asOf: `${FRI}T21:00:00Z`, moves, missing: [], regions: [], techPulse: techPulse(moves), notable: moves.filter((one) => one.flags.length), themes: [] };
}

const MON = { session: EXAMPLE_DATE, priorSession: FRI };
/** Futures, currencies, gold and oil trade on from Sunday night in New York, which is Monday morning in Sydney. */
const overnight = (session: string, more: number) => ({
  'ES=F': { session, priorSession: FRI, change1d: 0.2 + more, last: 6826 },
  'NQ=F': { session, priorSession: FRI, change1d: 0.3 + more, last: 25215 },
  'AUDUSD=X': { session, priorSession: FRI, change1d: 0.1 + more, last: 0.6519 },
  'JPY=X': { session, priorSession: FRI, change1d: -0.1, last: 151.05 },
  'EURUSD=X': { session, priorSession: FRI, change1d: 0.1, last: 1.1636 },
  'GC=F': { session, priorSession: FRI, change1d: 0.2 + more, last: 4194.9 },
  'CL=F': { session, priorSession: FRI, change1d: 0.4, last: 62.09 },
});
/** Midday: Sydney, Tokyo and Seoul are open. */
const AT_NOON = board({
  ...overnight('2026-12-20', 0),
  '^AXJO': { ...MON, trading: true, change1d: 0.5, last: 8787.1 },
  '^AXIJ': { ...MON, trading: true, change1d: 1.2, last: 2721.5 },
  '^N225': { ...MON, trading: true, change1d: 0.9, last: 49653.4 },
  '^KS11': { ...MON, trading: true, change1d: 0.4, last: 4029.3 },
  'HNSO.KS': { ...MON, trading: true, change1d: -1.8 },
  'KAIT.T': { ...MON, trading: true, change1d: 0.7 },
});
/** 6pm: Sydney, Tokyo, Seoul, Taipei and Shanghai have shut, and Hong Kong is in its last hour. */
const AT_SIX = board({
  ...overnight(EXAMPLE_DATE, 0.1),
  'BTC-USD': { session: EXAMPLE_DATE, priorSession: '2026-12-20', change1d: 0.9, last: 89216 },
  '^AXJO': { ...MON, change1d: 0.7, last: 8804.6 },
  '^AXIJ': { ...MON, change1d: 1.5, last: 2729.5 },
  '^N225': { ...MON, change1d: 1.1, last: 49751.8 },
  '^KS11': { ...MON, change1d: 0.6, last: 4037.3 },
  '^TWII': { ...MON, change1d: 0.8, last: 27861.9 },
  '000001.SS': { ...MON, change1d: -0.1, last: 3890.2 },
  '^HSI': { ...MON, trading: true, change1d: -0.6, last: 25526.2 },
  'HNSO.KS': { ...MON, change1d: -1.2 },
  'KAIT.T': { ...MON, change1d: 1.3 },
  'PELL.TW': { ...MON, change1d: 0.9 },
});

const COMPANIES: Array<[symbol: string, name: string, industry: string]> = [
  ['KSTL', 'Kestrel Micro', 'Semiconductors'],
  ['BWCL', 'Brightwater Cloud', 'Software'],
  ['HQB.AX', 'Harbourline Bank', 'Banking'],
  ['NVRB', 'Norvale Robotics', 'Robotics'],
  ['ORDV', 'Orrin Devices', 'Chip equipment'],
  ['LMNA', 'Lumen Arc', 'Software'],
  ['TLWS', 'Tallow Systems', 'Cybersecurity'],
];
/** Each scanned share at Thursday's close and at Friday's: its price, its score and what the score made it. */
const SCANNED: Array<[symbol: string, was: [number, number, string], is: [number, number, string], low: number, volume: number]> = [
  ['KSTL', [49.2, 62, 'no_setup'], [52.4, 71, 'watchlist_setup'], 2.8, 2.1],
  ['BWCL', [119.15, 44, 'no_setup'], [118.2, 41, 'no_setup'], 9, 0.8],
  ['NVRB', [44.22, 52, 'no_setup'], [42.72, 50, 'no_setup'], 6.1, 1.1],
  ['ORDV', [83.5, 70, 'watchlist_setup'], [88.6, 84, 'strong_setup'], 1.2, 2.4],
  ['LMNA', [31.4, 66, 'watchlist_setup'], [30.02, 51, 'no_setup'], 12, 1.3],
  ['TLWS', [32.07, 58, 'watchlist_setup'], [33.1, 66, 'watchlist_setup'], 3.9, 1.6],
];
const scan = (day: string, pick: 1 | 2): Scan[] =>
  SCANNED.map((row) => ({
    symbol: row[0],
    candle_time: `${day}T20:30:00Z`,
    signal_status: row[pick][2],
    signal_score: row[pick][1],
    raw_payload: { close: row[pick][0], distance_from_60_period_low: row[3], volume_ratio: row[4] },
  }));

const own = (symbol: string, last: number, day: number, week: number, more: Partial<InstrumentMove> = {}): [string, InstrumentMove] => [symbol, share(symbol, symbol, symbol.endsWith('.AX') ? 'australia' : 'us', day, week, { last, ...more })];
const prices = (bank: Partial<InstrumentMove> = {}, bankDay = 0.4, bankLast = 38.6) => new Map([own('KSTL', 52.4, 6.5, 4.8), own('BWCL', 118.2, -0.8, 2.3), own('NVRB', 42.72, -3.4, 1), own('HQB.AX', bankLast, bankDay, 1.2, bank)]);

const story = (ms: number, hoursAgo: number, headline: string, path: string, symbols: string[] = []): Story => ({ headline, source: 'Example Wire', url: `https://news.example.test/${path}`, at: new Date(ms - hoursAgo * HOUR).toISOString(), symbols });

/** What does not change through the day: whose names they are, the scan at Friday's close and what is due. */
const READER = {
  scans: scan(FRI, 2),
  prior: scan(THU, 1),
  holdings: ['KSTL', 'BWCL', 'HQB.AX'],
  watched: [{ symbol: 'NVRB', target_price: 41 }],
  companies: COMPANIES.map(([symbol, company_name, industry]) => ({ symbol, company_name, industry })),
  earnings: [{ symbol: 'BWCL', date: '2026-12-23', source: null }],
  events: [],
  calendar: [],
  reports: [],
  previous: new Set<string>(),
};

const EXAMPLE_MORNING: MorningInputs = {
  ...READER,
  world: board(),
  prices: prices(),
  headlines: [
    story(EXAMPLE_TIMES.morning, 3, 'Kestrel Micro signs a five-year supply deal with a European carmaker', 'kestrel', ['KSTL']),
    story(EXAMPLE_TIMES.morning, 9, 'Chip equipment makers win relief from new export rules', 'chips'),
    story(EXAMPLE_TIMES.morning, 20, 'Data centre builders turn to small gas turbines as grid waits grow', 'power'),
  ],
  smallCaps: [
    { symbol: 'PNNY', name: 'Pennyworth Labs', changePct: 14.2, session: FRI, news: { text: 'Pennyworth Labs wins approval for its home blood test', source: 'Example Wire', url: 'https://news.example.test/penny', at: '2026-12-20T14:00:00Z' } },
    { symbol: 'FHRB', name: 'Fernhill Robotics', changePct: -9.3, session: FRI, news: null },
  ],
  largeCaps: [
    { symbol: 'ORDV', name: 'Orrin Devices', changePct: 6.1, session: FRI, news: { text: 'Orrin Devices to buy a sensor business for US$420M', source: 'Example Wire', url: 'https://news.example.test/orrin', at: '2026-12-20T09:00:00Z' } },
    { symbol: 'LMNA', name: 'Lumen Arc', changePct: -4.4, session: FRI, news: null },
  ],
  themeRanks: [
    { id: 'robotics', label: 'Robotics', avg5d: 5.2, count: 5, down5d: 1, rank: 1, rankWeekAgo: 8 },
    { id: 'chips', label: 'Semiconductors', avg5d: 3.9, count: 6, down5d: 1, rank: 2, rankWeekAgo: 1 },
    { id: 'cybersecurity', label: 'Cybersecurity', avg5d: 2.6, count: 6, down5d: 2, rank: 3, rankWeekAgo: 4 },
    { id: 'uranium', label: 'Uranium', avg5d: 2.2, count: 6, down5d: 1, rank: 4, rankWeekAgo: 3 },
    { id: 'quantum', label: 'Quantum', avg5d: -0.6, count: 5, down5d: 3, rank: 5, rankWeekAgo: 5 },
    { id: 'software', label: 'Software', avg5d: -1.7, count: 8, down5d: 6, rank: 6, rankWeekAgo: 2 },
  ],
  ipos: [{ symbol: 'QRYL', company_name: 'Quarry Labs', ipo_date: FRI, exchange: 'NYSE', status: 'priced', offer_price: '18' }],
  govContracts: {
    covers: 'Defense is left out: its contracts appear about 90 days late.',
    items: [{ id: 'example-1', date: THU, agency: 'Department of Energy', recipient: 'Harrow Grid Services', symbol: null, amountUsd: 148_000_000, purpose: 'Grid control software', url: 'https://contracts.example.test/one' }],
  },
};

const EXAMPLE_NOON: MorningInputs = {
  ...READER,
  world: AT_NOON,
  prices: prices({ ...MON, trading: true }, 0.3, 38.72),
  headlines: [
    story(EXAMPLE_TIMES.noon, 1, 'Kestrel Micro says its new plant starts in March', 'plant', ['KSTL']),
    story(EXAMPLE_TIMES.noon, 2, 'Chip shares in Japan rise for a second day', 'japan'),
  ],
};

const EXAMPLE_EVENING: MorningInputs = {
  ...READER,
  world: AT_SIX,
  prices: prices(MON, 0.6, 38.83),
  headlines: [story(EXAMPLE_TIMES.evening, 1, 'Australian shares end higher before the holidays', 'close')],
};

/** An alert that gives a score: a share the scan newly reads as a strong setup, at Friday's close. */
const EXAMPLE_ALERT: NotificationEvent = {
  id: 'example-setup',
  userId: 'example',
  type: 'signal_alert',
  severity: 'high',
  title: 'ORDV strong setup',
  body: 'Score 84/100 (+14)',
  triggerReason: 'New strong setup.',
  evidenceRefs: [],
  relatedEntityType: 'symbol',
  relatedEntityId: 'ORDV',
  url: '/tickers/ORDV',
  relevanceScore: 84,
  dedupeKey: `signal_alert:ORDV:strong_setup:${FRI}`,
  idempotencyKey: 'example',
  createdAt: `${FRI}T21:10:00.000Z`,
  payload: { signal_score: 84, score_delta: 14, close: 88.6, day_change_pct: 6.1, session_closed: true, candle_time: `${FRI}T20:30:00+00:00`, ticker_name: 'Orrin Devices', ticker_what: 'chip equipment' },
};

/** Each message as the code that sends it writes it. A long read is more than one message. */
export function exampleMessages(): Array<{ id: string; name: string; messages: string[] }> {
  return [
    { id: 'morning', name: 'Morning read, 8am', messages: composeMorning(EXAMPLE_DATE, EXAMPLE_TIMES.morning, EXAMPLE_MORNING, PROD_ORIGIN)?.messages ?? [] },
    { id: 'midday', name: 'Midday read, 12pm', messages: composeDay('noon', EXAMPLE_DATE, EXAMPLE_TIMES.noon, EXAMPLE_NOON, PROD_ORIGIN)?.messages ?? [] },
    { id: 'evening', name: 'Evening read, 6pm', messages: composeDay('evening', EXAMPLE_DATE, EXAMPLE_TIMES.evening, EXAMPLE_EVENING, PROD_ORIGIN)?.messages ?? [] },
    { id: 'alert', name: 'Alert with a score', messages: [buildTelegramTextForEvent(EXAMPLE_ALERT)] },
  ];
}
