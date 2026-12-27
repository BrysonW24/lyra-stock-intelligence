/**
 * The 8:45am message built both ways from the same filing lists: with the app asking SEC as it does today, and from the
 * lists the 8:20am job saved (workers/filing_summaries/morning_lists.py). Every word and button must be the same.
 *
 * The filings are made up. tests/fixtures/saved-filing-lists.json holds one list as SEC sends it and as the job saves it;
 * tests/test_saved_filing_lists.py holds the job to that row.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeSupabase, type Row } from '@/lib/notifications/__tests__/fake-supabase';
import type { SendTelegramOptions } from '@/lib/notifications/telegram';
import { visibleText } from '@/lib/notifications/telegram-templates';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { buildWorldSnapshot, type DailyBars, type InstrumentMove } from '@/lib/world/compute';
import { fakeRedis } from './fake-redis';

type Saved = { checksum: string; symbol: string; payload: Record<string, unknown> };
const { db } = vi.hoisted(() => ({ db: { rows: [] as { checksum: string; symbol: string; payload: Record<string, unknown> }[] } }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabasePublicClient: () => ({
    from: () => {
      let rows = db.rows;
      let columns: string[] = [];
      const query = {
        select: (asked: string) => { columns = asked.split(',').map((column) => column.trim()); return query; },
        in: (_column: string, values: string[]) => { rows = rows.filter((row) => values.includes(row.checksum)); return query; },
        limit: () => query,
        abortSignal: async () => ({ data: rows.map((row) => Object.fromEntries(columns.map((column) => (column === 'symbol' ? ['symbol', row.symbol] : [column.split(':')[0], row.payload[column.split('->')[1]!] ?? null])))), error: null }),
      };
      return query;
    },
  }),
}));
vi.mock('@/lib/cache', () => ({ cacheGet: async () => null, cacheSet: async () => true }));

/** Thursday 24 December 2026 in Sydney. Wall Street closed at 8am. */
const MESSAGE = Date.parse('2026-12-23T21:45:00Z');
const READ_AT = '2026-12-23T21:20:40+00:00';
const APP = 'https://lyra.example.test';
const { sec: LIST, row: ROW } = JSON.parse(readFileSync('tests/fixtures/saved-filing-lists.json', 'utf8')) as { sec: Record<string, unknown>; row: Saved };

/** One company's list both ways, with the same change made to each. */
function company(symbol: string, cik: number, change: (list: string) => string = (list) => list) {
  const changed = <T,>(list: T) => ({ ...(JSON.parse(change(JSON.stringify(list))) as T), cik, tickers: [symbol] });
  return { symbol, cik, sec: changed(LIST), saved: { checksum: `sec-scanned-filings:${symbol}`, symbol, payload: { ...changed(ROW.payload), readAt: READ_AT } } };
}
const [DEAL, RESULTS, QUIET, UNLISTED, ...REST] = SCANNED_NAMES.map(([symbol]) => symbol) as [string, string, string, string, ...string[]];
const COMPANIES = [
  company(DEAL, 11),
  // What it filed that night is its results.
  company(RESULTS, 12, (list) => list.replace('1.01,2.03,9.01', '2.02,9.01')),
  // Nothing filed since the tenth.
  company(QUIET, 13, (list) => list.replaceAll('2026-12-23', '2026-12-10')),
];
const NOT_LISTED = [UNLISTED, ...REST].map((symbol): Saved => ({ checksum: `sec-scanned-filings:${symbol}`, symbol, payload: { state: 'not-listed', readAt: READ_AT } }));

const askSec = vi.fn(async (url: string | URL | Request) => {
  if (String(url).endsWith('company_tickers.json')) return Response.json(Object.fromEntries(COMPANIES.map(({ symbol, cik }) => [cik, { cik_str: cik, ticker: symbol }])));
  return Response.json(COMPANIES.find(({ cik }) => String(url).endsWith(`CIK${String(cik).padStart(10, '0')}.json`))!.sec);
});

const MINE = [DEAL, RESULTS, QUIET, UNLISTED];
const bar = (symbol: string, candle_time: string, close: number): Row => ({ symbol, candle_time, timeframe: '1h', signal_status: 'no_setup', signal_score: 40, raw_payload: { close } });
const tables = (): Record<string, Row[]> => ({
  news_items: [], ticker_news_map: [], notification_events: [], notification_deliveries: [],
  stock_tickers: MINE.map((symbol) => ({ symbol, company_name: symbol, industry: null, is_active: true })),
  stock_signals: MINE.flatMap((symbol, at) => [bar(symbol, '2026-12-23T20:30:00Z', 106 + at), bar(symbol, '2026-12-22T20:30:00Z', 100)]),
});
function world() {
  const times: number[] = [];
  for (let t = Date.parse('2026-12-23T05:00:00Z'); times.length < 70; t -= 86_400_000) if (![0, 6].includes(new Date(t).getUTCDay())) times.unshift(t / 1000);
  const bars = (timezone: string): DailyBars => ({ closes: times.map((_, at) => 100 + (at % 5) * 0.3), times, timezone, period: null });
  const markets: Record<string, string[]> = {
    'America/New_York': ['^GSPC', '^NDX', '^DJI', '^RUT', '^SOX', 'NVDA', 'AMD'],
    'Asia/Tokyo': ['^N225'], 'Asia/Seoul': ['^KS11'], 'Asia/Hong_Kong': ['^HSI'], 'Asia/Shanghai': ['000001.SS'], 'Asia/Taipei': ['^TWII'],
    'Australia/Sydney': ['^AXJO', '^AXIJ'], 'Europe/Zurich': ['^STOXX'], 'Europe/Berlin': ['^GDAXI'], 'Europe/London': ['^FTSE'], 'Europe/Paris': ['^FCHI'],
  };
  return buildWorldSnapshot(new Map(Object.entries(markets).flatMap(([timezone, symbols]) => symbols.map((symbol) => [symbol, bars(timezone)] as const))), MESSAGE);
}

/** One friend's 8:45am message, sent as the route sends it (api/circle/broadcast). */
async function message() {
  // Each is a server that has just started, with nothing in its memory.
  vi.resetModules();
  const [{ sendCircleRead }, { shortReadsIo }, { CircleStore }, { filingListsReadAt, readSecFilings }] = await Promise.all([import('../broadcast'), import('../short-reads'), import('../store'), import('@/lib/sec/filings-live')]);
  const store = new CircleStore(fakeRedis().redis);
  await store.saveMember({ chatId: '1001', name: 'Sam', role: 'member', joinedAt: '2026-11-17T00:00:00.000Z', topics: [], holdings: MINE, reads: { morning: true, evening: true }, paused: false });
  const sent: Array<{ chatId: string; text: string; options?: SendTelegramOptions }> = [];
  const result = await sendCircleRead('morning', MESSAGE, {
    store,
    send: async (chatId, text, _key, options) => { sent.push({ chatId, text, options }); return { status: 'sent' } as never; },
    snapshot: async () => world(),
    headlines: async () => [],
    ipos: async () => [],
    holdings: async (symbols) => symbols.map((symbol) => ({ symbol, label: symbol, change1d: 6, change5d: 3, unit: 'percent' }) as InstrumentMove),
    writer: { ready: () => false, write: async () => { throw new Error('no writer'); } },
    circleOn: true,
    groupChatId: null,
    updatesUrl: `${APP}/updates`,
    short: shortReadsIo({ client: fakeSupabase(tables()) as never, app: APP, filings: async (ms) => (await readSecFilings({ nowMs: ms, budgetMs: 8_000 })).rows, listsReadAt: filingListsReadAt }),
  });
  expect(result).toMatchObject({ status: 'sent', delivered: 1, short: 1 });
  return sent;
}

beforeEach(() => {
  db.rows = [];
  askSec.mockClear();
  vi.stubGlobal('fetch', askSec);
  vi.stubEnv('SHORT_READS_ENABLED', '1');
  vi.stubEnv('ENABLE_SAVED_FILING_LISTS', '');
  vi.useFakeTimers({ now: MESSAGE, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('says the same, word for word, from the saved lists as from asking SEC', async () => {
  const asked = await message();
  expect(askSec).toHaveBeenCalledTimes(1 + COMPANIES.length);

  askSec.mockClear();
  vi.stubEnv('ENABLE_SAVED_FILING_LISTS', 'true');
  db.rows = [...COMPANIES.map(({ saved }) => saved), ...NOT_LISTED];
  const saved = await message();
  expect(askSec).not.toHaveBeenCalled();
  expect(saved).toEqual(asked);

  // And what they both say is what was filed.
  const words = visibleText(saved[0]!.text);
  expect(words).toContain(`New today\n• ${DEAL}: signed a material agreement (SEC filing, 23 Dec 2026)\n• ${RESULTS}: reported results (SEC filing, 23 Dec 2026)\n`);
  expect(words).toContain(`• ${RESULTS} +7.0% on Wednesday: news above`);
  expect(words).toContain(`• ${QUIET} +8.0% on Wednesday: no news found`);
  expect(words).toContain(`• ${UNLISTED} +9.0% on Wednesday: no news found`);
});

it('goes out from the last good lists when the 8:20am read failed, and asks SEC for nothing', async () => {
  vi.stubEnv('ENABLE_SAVED_FILING_LISTS', 'true');
  // The evening's lists: the agreement was already filed, the results were not.
  const evening = (row: Saved): Saved => ({ ...row, payload: { ...row.payload, readAt: '2026-12-23T11:50:00+00:00' } });
  db.rows = [evening(COMPANIES[0]!.saved), evening({ ...COMPANIES[2]!.saved, symbol: RESULTS, checksum: `sec-scanned-filings:${RESULTS}` })];
  const words = visibleText((await message())[0]!.text);
  expect(words).toContain('signed a material agreement (SEC filing');
  expect(words).not.toContain('reported results');
  // Its list was read before Wall Street closed, so the message does not say that nothing was found. It says no more than the move.
  expect(words).toMatch(new RegExp(`• ${RESULTS} \\+7\\.0% on Wednesday$`, 'm'));
  expect(words).not.toContain('no news found');
  expect(askSec).not.toHaveBeenCalled();
});

it('goes out when nothing at all is saved, and still asks SEC for nothing', async () => {
  vi.stubEnv('ENABLE_SAVED_FILING_LISTS', 'true');
  const [sent, ...more] = await message();
  expect(more).toEqual([]);
  expect(visibleText(sent!.text)).not.toContain('no news found');
  expect(askSec).not.toHaveBeenCalled();
});
