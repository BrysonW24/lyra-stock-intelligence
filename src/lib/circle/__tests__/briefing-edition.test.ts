import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildWorldSnapshot, type DailyBars, type InstrumentMove, type WorldSnapshot } from '@/lib/world/compute';
import { WORLD_INSTRUMENTS } from '@/lib/world/instruments';
import { fakeSupabase, type Row } from '@/lib/notifications/__tests__/fake-supabase';
import { fakeTelegram } from '@/lib/notifications/__tests__/fake-telegram';
import { sendTelegramMessage } from '@/lib/notifications/telegram';
import { disconnectChat } from '@/lib/notifications/telegram-pairing';
import { visibleText } from '@/lib/notifications/telegram-templates';
import { destinationSlots } from '../destination-slot';
import { currentEdition, type Inputs, type Scan } from '../briefing-edition';
import { NOTE_CHARS } from '../morning-note';
import { firstPairingCheck, pairingMark } from '../first-pairing';
import { possiblyShown, readWait, sendEdition, sydneyReadForChat } from '../send-edition';
import { loadAccountReaders } from '../account-reads';
import owed from '../../../../tests/fixtures/scheduled_read_owed.json';

// Absolute instants only. Wed 16 Dec 2026 in Sydney: 8:00, 12:00 and 18:00 (AEDT, UTC+11).
const morning = Date.parse('2026-12-15T21:00:00Z');
const noon = morning + 4 * 3600_000;
const night = noon + 6 * 3600_000;
const app = 'https://example.test';

// A world board: every instrument but the robotics shares, which three hand-made moves stand in for.
const DAYS = Array.from({ length: 70 }, (_, i) => Date.parse('2026-10-07T12:00:00Z') / 1000 + i * 86_400);
function bars(symbol: string): DailyBars {
  const seed = [...symbol].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const drift = ((seed % 13) - 6) / 100;
  const jump = ((seed % 9) - 4) * 0.6;
  const closes = DAYS.map((_, i) => 100 * (1 + (drift * i) / 70));
  closes[closes.length - 1] = closes[closes.length - 2]! * (1 + jump / 100);
  return { closes, times: DAYS, timezone: 'UTC', period: null };
}
const BOARD = WORLD_INSTRUMENTS.filter((i) => !(i.kind === 'stock' && (i.themes ?? []).includes('robotics')));
const crafted = [-1, -2, 12].map(
  (change5d, i) =>
    ({
      change5d,
      session: '2026-12-15',
      label: ['One', 'Two', 'Three'][i],
      symbol: ['AAA', 'BBB', 'CCC'][i],
      kind: 'stock',
      themes: ['robotics'],
      region: 'us',
      market: 'US',
      tech: true,
      smallCap: false,
      last: 11,
      trading: false,
      unit: 'percent',
      change1d: null,
      change20d: null,
      fromHigh: null,
      flags: [],
    }) as InstrumentMove,
);
// Built once: it is the slowest thing in this file, and nothing changes it.
const snapshot = buildWorldSnapshot(new Map(BOARD.map((i) => [i.symbol, bars(i.symbol)])), morning, BOARD);
const world = (): WorldSnapshot => ({ ...snapshot, moves: [...snapshot.moves, ...crafted] });

const LATEST = '2026-12-15T20:30:00Z';
const BEFORE = '2026-12-14T20:30:00Z';
const bar = (candle_time: string, symbol: string, signal_status: string, signal_score: number, close: number, low = 20, volume = 1): Scan => ({
  symbol,
  candle_time,
  signal_status,
  signal_score,
  raw_payload: { close, distance_from_60_period_low: low, volume_ratio: volume },
});
const scans = [
  bar(LATEST, 'KSTL', 'watchlist_setup', 71, 48.2, 2.8, 2.1),
  bar(LATEST, 'BWCL', 'no_setup', 41, 120),
  bar(LATEST, 'ORDV', 'strong_setup', 84, 30, 1.2, 2.4),
  bar(LATEST, 'LMNA', 'watchlist_setup', 58, 20, 4.1, 1),
  bar(LATEST, 'TLWS', 'watchlist_setup', 66, 33),
  bar(LATEST, 'NVRB', 'no_setup', 50, 42.72),
  bar(LATEST, 'QLMM', 'no_setup', 30, 15),
  bar(LATEST, 'PNNY', 'no_setup', 20, 3.1),
  bar(LATEST, 'FARR', 'strong_setup', 60, 50, 5.01, 3),
];
const prior = [
  bar(BEFORE, 'KSTL', 'watchlist_setup', 62, 49.23),
  bar(BEFORE, 'BWCL', 'no_setup', 44, 119),
  bar(BEFORE, 'ORDV', 'watchlist_setup', 70, 29),
  bar(BEFORE, 'LMNA', 'strong_setup', 70, 21),
  bar(BEFORE, 'TLWS', 'watchlist_setup', 58, 32),
  bar(BEFORE, 'NVRB', 'no_setup', 50, 44.2),
  bar(BEFORE, 'QLMM', 'no_setup', 30, 16.6),
  bar(BEFORE, 'PNNY', 'no_setup', 20, 3),
  bar(BEFORE, 'FARR', 'strong_setup', 60, 50),
];
const companies = [
  ['KSTL', 'Kestrel Micro', 'Semiconductors'],
  ['BWCL', 'Brightwater Cloud', 'Software'],
  ['ORDV', 'Orrin Devices', 'Semiconductor Equipment'],
  ['LMNA', 'Lumen Arc', 'Software'],
  ['TLWS', 'Tallow Systems', 'Cybersecurity'],
  ['NVRB', 'Norvale Robotics', 'Robotics'],
  ['QLMM', 'Quillon Memory', 'Semiconductors'],
  ['PNNY', 'Pennyworth Labs', 'Software'],
  ['FARR', 'Farrow Data', 'Software'],
  ...['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE'].map((s) => [s, `${s} Inc`, 'Software']),
].map(([symbol, company_name, industry]) => ({ symbol: symbol!, company_name: company_name!, industry: industry! }));
const headline = {
  headline: 'Robotics & AI partners build a factory',
  source: 'Wire',
  url: 'https://example.test/article?one=1&two=2',
  at: new Date(morning - 3600000).toISOString(),
};

const data = (): Inputs => ({
  world: world(),
  headlines: [headline, { ...headline, headline: 'Kestrel Micro signs a supply deal', source: 'Daily', url: 'https://example.test/kestrel' }],
  previous: new Set(),
  scans,
  prior,
  holdings: ['KSTL', 'BWCL', 'HQB.AX'],
  watched: [
    { symbol: 'NVRB', target_price: 41 },
    { symbol: 'TLWS', target_price: null },
  ],
  companies,
  events: [
    { id: 'e1', kind: 'name_move', subject: 'QLMM', session_date: '2026-12-15', direction: 'down', move_pct: '-9.8', thread_day: 1 },
    { id: 'e2', kind: 'theme_move', subject: 'theme:semiconductors:us', session_date: '2026-12-15', direction: 'down', move_pct: -5.3, thread_day: 3 },
    { id: 'e3', kind: 'scheduled', subject: 'FOMC', session_date: '2026-12-15', direction: null, move_pct: null, thread_day: null },
  ],
  earnings: [
    { symbol: 'BWCL', date: '2026-12-21', source: 'Finnhub earnings and economic calendar' },
    ...['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE'].map((symbol) => ({ symbol, date: '2026-12-28', source: 'Finnhub earnings and economic calendar' })),
    { symbol: 'ZZZZ', date: '2026-12-28', source: null },
  ],
  calendar: [{ event_date: '2026-12-22', title: 'RBA board minutes', importance: 'high', source_name: 'RBA' }],
  ipos: [
    { symbol: 'FHRB', company_name: 'Fernhill Robotics', ipo_date: '2026-12-22', exchange: 'NASDAQ', status: 'unconfirmed', offer_price: null },
    { symbol: 'QRYL', company_name: 'Quarry Labs', ipo_date: '2026-12-11', exchange: 'NYSE', status: 'recent', offer_price: '18' },
  ],
  reports: [
    {
      form: '8-K',
      filed: '2026-12-14',
      readAt: '2026-12-15',
      symbol: 'ABC',
      name: 'Acme',
      url: 'https://www.sec.gov/Archives/edgar/data/1/doc.htm',
      covers: 'Current report: material agreement',
    },
  ],
});

describe('three Sydney reads: when', () => {
  it.each([
    ['2026-12-15', 21, true],
    ['2026-06-20', 22, false],
    ['2026-10-03', 21, false],
    ['2026-04-03', 21, false],
    ['2026-04-05', 22, true],
    ['2026-10-04', 21, true],
  ] as const)('three local slots on and across clock changes %s, the midday one on weekdays only', (date, utc, weekday) => {
    const start = Date.parse(date + 'T00:00Z') + utc * 3600000;
    const day = currentEdition(start)!.date;
    expect([0, 4, 10].map((h) => currentEdition(start + h * 3600000))).toEqual([
      { date: day, slot: 'morning' },
      weekday ? { date: day, slot: 'noon' } : null,
      { date: day, slot: 'evening' },
    ]);
    expect(currentEdition(start + 10 * 60000)?.slot).toBe('morning');
    expect(currentEdition(start + 15 * 60000)).toBeNull();
    expect(currentEdition(start - 60000)).toBeNull();
  });

});

/** Holdings with nothing on file. They make the morning read long enough for a second message, which the delivery rules below are about. */
const LONG_BOOK = Array.from({ length: 48 }, (_, i) => `Q${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}Z`);

function setup() {
  const pref = {
    user_id: 'only',
    frequency: 'briefings_only',
    timezone: 'Australia/Sydney',
    mute_all: false,
    telegram_enabled: true,
    quiet_hours_enabled: true,
    quiet_start: '23:00:00',
    quiet_end: '06:00:00',
    alert_mode: 'custom',
  };
  const fixtures = data();
  const tables: Record<string, Row[]> = {
    notification_channels: ['only', 'ordinary'].map((user_id, i) => ({
      user_id,
      channel_type: 'telegram',
      is_active: true,
      is_verified: true,
      destination: String(41 + i),
    })),
    telegram_chat_proofs: [
      { user_id: 'only', chat_id: '41', proven_at: '2026-11-01T00:00:00Z' },
      { user_id: 'ordinary', chat_id: '42', proven_at: '2026-11-01T00:00:00Z' },
    ],
    user_alert_preferences: [pref, { ...pref, user_id: 'ordinary', frequency: 'hourly' }],
    stock_signals: [...scans, ...prior].map((s) => ({ ...s, timeframe: '1h' })),
    portfolio_positions: [
      ...[...fixtures.holdings!, ...LONG_BOOK].map((symbol) => ({ user_id: 'only', symbol, is_active: true })),
      { user_id: 'ordinary', symbol: 'SECRET', is_active: true },
    ],
    watchlist_items: fixtures.watched!.map((w) => ({ user_id: 'only', is_active: true, ...w })),
    stock_tickers: companies.map((c) => ({ ...c, is_active: true })),
    company_events: fixtures.earnings!.map((e) => ({ ticker: e.symbol, symbol: null, event_type: 'earnings', event_date: e.date, source_name: e.source })),
  };
  const io = {
    destinationSlots: { reserve: vi.fn().mockResolvedValue('owned'), release: vi.fn().mockResolvedValue(undefined) },
    client: fakeSupabase(tables),
    now: () => noon,
    app,
    send: vi.fn().mockResolvedValue({ status: 'sent' }),
    filings: vi.fn().mockResolvedValue([]),
    world: vi.fn().mockResolvedValue(world()),
    headlines: vi.fn().mockResolvedValue([headline]),
  };
  return { tables, io, pref };
}

/** Everything the reader was sent, in order: the morning read is two messages here. */
const everyWord = (io: { send: { mock: { calls: unknown[][] } } }) => io.send.mock.calls.map((args) => String(args[1])).join('\n\n');

describe('through the real sender', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('keeps nine distinct slots over three consecutive Sydney days on one build', async () => {
    const { tables, io } = setup();
    const telegram = fakeTelegram();
    const reserved = new Map<string, string>();
    const rpc = async (name: string, params: Record<string, unknown>) => {
      expect(name).toBe('reserve_circle_destination_slot');
      const key = [params.p_destination_hash, params.p_day, params.p_slot].join('/');
      if (reserved.has(key)) return { data: null, error: null };
      const token = String(params.p_token);
      reserved.set(key, token);
      return { data: token, error: null };
    };
    const client = { ...io.client, rpc };
    vi.stubGlobal('fetch', telegram.fetch);
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '123456:test-token-never-real');
    vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fictional-private-key-for-slot-replay');
    vi.stubEnv('DELIVERY_RECOVERY', 'off');
    const expected = [];
    for (let day = 0; day < 3; day += 1) {
      for (const base of [morning, noon, night]) {
        const at = base + day * 86_400_000;
        const edition = currentEdition(at)!;
        expected.push(`sydney-read/${edition.date}/${edition.slot}`);
        const firing = { ...io, client, now: () => at, send: sendTelegramMessage, destinationSlots: destinationSlots(client) };
        expect((await Promise.all([sendEdition(firing), sendEdition(firing)])).sort()).toEqual(['already_claimed', 'sent']);
        const seen = telegram.delivered.length;
        expect(await sendEdition({ ...firing, now: () => at + 600_000 })).toBe('already_claimed');
        expect(telegram.delivered).toHaveLength(seen);
      }
    }
    expect(reserved.size).toBe(9);
    expect(tables.notification_events!.map((row) => row.dedupe_key)).toEqual(expected);
    const receipts = tables.notification_deliveries!;
    expect(receipts).toHaveLength(telegram.delivered.length);
    expect(receipts.map((row) => row.provider_message_id)).toEqual(telegram.delivered.map((_, index) => String(index + 1)));
    expect(new Set(receipts.map((row) => row.event_id)).size).toBe(9);
    expect(telegram.bodies).toHaveLength(telegram.delivered.length);
  });

  it.each([
    ['morning', morning, 2],
    ['midday', noon, 1],
    ['evening', night, 1],
  ])('delivers the %s read whole and formatted, with its two buttons under the last message', async (slot, at, parts) => {
    const { tables, io } = setup();
    const telegram = fakeTelegram();
    vi.stubGlobal('fetch', telegram.fetch);
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '123456:test-token-never-real');
    expect(await sendEdition({ ...io, now: () => at, send: sendTelegramMessage })).toBe('sent');
    expect(telegram.bodies).toHaveLength(parts);
    const transcript = telegram.delivered.map((body) => visibleText(body.text)).join('\n');
    const heading = visibleText(telegram.delivered[0]!.text).split('\n');
    expect(heading[1]).toBe('Wed 16 Dec');
    if (parts > 1) expect(visibleText(telegram.delivered[1]!.text).split('\n')[0]).toBe('☀️ Lyra morning read · 2 of 2');
    expect(transcript).toContain('15 Dec');
    expect(transcript).toContain('Scores here are from hourly prices.');
    expect(tables.notification_events).toMatchObject([{ user_id: 'only', dedupe_key: `sydney-read/2026-12-16/${slot === 'midday' ? 'noon' : slot}` }]);
    for (const early of telegram.delivered.slice(0, -1)) expect(early).not.toHaveProperty('reply_markup');
    expect(telegram.delivered.slice(-1)).toMatchObject([
      { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: 'Full read', url: `${app}/updates/read` }, { text: 'Explore themes', url: `${app}/themes` }]] } },
    ]);
    expect(tables.notification_deliveries).toMatchObject(Array(parts).fill({ status: 'sent', error_message: null }));
  });
});

describe('private delivery', () => {
  // A setting one test turns on is never left on for the next.
  afterEach(() => vi.unstubAllEnvs());

  it('holds the slot claim after Telegram accepts but the receipt insert fails', async () => {
    const { io, tables } = setup();
    io.now = () => morning;
    const original = io.client;
    io.client = new Proxy(original, {
      get(target, property) {
        if (property !== 'from') return Reflect.get(target, property);
        return (table: string) => {
          const query = target.from(table);
          if (table !== 'notification_deliveries') return query;
          return new Proxy(query, {
            get(q, operation) {
              if (operation === 'insert') return async () => ({ data: null, error: { message: 'synthetic receipt write failure' } });
              return Reflect.get(q, operation);
            },
          });
        };
      },
    });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    expect(io.send).toHaveBeenCalledOnce();
    expect(tables.notification_events).toHaveLength(1);
    io.now = () => morning + 10 * 60_000;
    expect(await sendEdition(io)).toBe('already_claimed');
    expect(io.send).toHaveBeenCalledOnce();
  });

  it.each(['on', 'off'])('sends nothing twice when the app restarts while Telegram has the message, recovery %s', async (mode) => {
    const { io, tables } = setup();
    vi.stubEnv('DELIVERY_RECOVERY', mode);
    try {
      // The first run hands the message over and is stopped before any answer: it never finishes.
      const cut = vi.fn(() => new Promise<never>(() => {}));
      void sendEdition({ ...io, now: () => morning, send: cut }).catch(() => undefined);
      await vi.waitFor(() => expect(cut).toHaveBeenCalledOnce());
      // A new run knows only what the database holds.
      for (const minutes of [5, 10, 14]) {
        expect(await sendEdition({ ...io, client: fakeSupabase(tables), now: () => morning + minutes * 60_000 }).catch(() => 'held')).not.toBe('sent');
      }
      expect(io.send).not.toHaveBeenCalled();
      expect(tables.notification_events).toHaveLength(1);
    } finally { vi.unstubAllEnvs(); }
  });

  it('a missing morning receipt never reissues morning while noon keeps a separate claim', async () => {
    const { tables, io } = setup();
    io.now = () => morning;
    expect(await sendEdition(io)).toBe('sent');
    const firstCalls = io.send.mock.calls.length;
    const morningKey = String(tables.notification_events![0]!.dedupe_key);
    tables.notification_deliveries = [];
    io.now = () => morning + 10 * 60_000;
    expect(await sendEdition(io)).toBe('already_claimed');
    expect(io.send).toHaveBeenCalledTimes(firstCalls);
    io.now = () => noon;
    expect(await sendEdition(io)).toBe('sent');
    expect(tables.notification_events).toHaveLength(2);
    expect(tables.notification_events![0]!.dedupe_key).toBe(morningKey);
    expect(tables.notification_events![1]!.dedupe_key).not.toBe(morningKey);
  });

  it.each(['on', 'off'])('records a missing reason and holds the morning claim, recovery %s', async (mode) => {
    vi.stubEnv('DELIVERY_RECOVERY', mode);
    try {
      for (const failure of ['blank', 'interrupted']) {
        const { io, tables } = setup();
        io.now = () => morning;
        if (failure === 'blank') io.send.mockResolvedValueOnce({ status: 'failed', errorMessage: '  ' });
        else io.send.mockRejectedValueOnce(new Error('sensitive failure detail'));
        await expect(sendEdition(io)).rejects.toThrow('check_delivery');
        expect(tables.notification_deliveries).toMatchObject([{ status: 'failed', error_message: expect.stringMatching(/acceptance unknown/i), delivered_at: null }]);
        expect(tables.notification_deliveries![0]!.error_message).not.toContain('sensitive');
        io.now = () => morning + 10 * 60_000;
        expect(await sendEdition(io)).toBe('already_claimed');
        expect(io.send).toHaveBeenCalledOnce();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('claims each window atomically across concurrent invocations and the later retry', async () => {
    const { tables, io } = setup();
    for (const slot of [morning, noon, night]) {
      io.now = () => slot;
      expect((await Promise.all([sendEdition(io), sendEdition(io)])).sort()).toEqual(['already_claimed', 'sent']);
      io.now = () => slot + 600000;
      expect(await sendEdition(io)).toBe('already_claimed');
    }
    expect(new Set(io.send.mock.calls.map((args) => args[0]))).toEqual(new Set(['41']));
    // One row for each message: two in the morning, one at midday and one in the evening.
    expect(tables.notification_events).toHaveLength(3);
    expect(tables.notification_deliveries).toHaveLength(4);
    expect((await loadAccountReaders(io.client, noon, 'morning')).some((r) => r.userId === 'only')).toBe(false);
  });

  it('names only its own reader’s companies, and keeps the body it sent within the limit', async () => {
    const { tables, io } = setup();
    io.now = () => morning;
    expect(await sendEdition(io)).toBe('sent');
    expect(io.send).toHaveBeenCalledTimes(2);
    const sent = everyWord(io);
    expect(sent).toContain('Brightwater Cloud');
    expect(sent).not.toContain('SECRET');
    const body = String(tables.notification_events![0]!.body);
    expect(body).toContain('Your names');
    for (const [, html] of io.send.mock.calls) expect(visibleText(String(html)).length).toBeLessThanOrEqual(NOTE_CHARS);
  });

  it('never reads this week’s whole-of-government contracts into the message', async () => {
    const { io, tables } = setup();
    tables.gov_awards = [{ kind: 'new_contract', agency: 'NASA', recipient: 'Mozzarella Makers', tickers: [], award_date: '2026-12-31', amount_text: '$42M', source_url: 'https://www.usaspending.gov/award/ONE' }];
    io.now = () => morning;
    expect(await sendEdition(io)).toBe('sent');
    expect(io.send.mock.calls.map((args) => String(args[1])).join('\n')).not.toContain('Mozzarella');
  });

  it('asks for company moves and contracts in the morning only, and goes without them when they fail', async () => {
    const { io } = setup();
    const pulse = vi.fn().mockRejectedValue(new Error('not read'));
    for (const at of [morning, noon, night]) expect(await sendEdition({ ...io, now: () => at, pulse })).toBe('sent');
    expect(pulse).toHaveBeenCalledOnce();
  });

  it('shows a tagged story with the company it names, once', async () => {
    const { tables, io } = setup();
    const story = { headline: 'Brightwater Cloud wins a government contract', source: 'Wire', url: 'https://example.test/bwcl', published_at: new Date(morning - 3600_000).toISOString() };
    tables.news_tag_snapshot = [{ articles: [{ ...story, tickers: ['BWCL', 'NVDA'] }] }];
    tables.news_items = [{ title: story.headline, source: story.source, url: story.url, published_at: story.published_at, created_at: story.published_at }];
    tables.ticker_news_map = [{ ticker: 'NVDA', headline: story.headline, source: story.source, published_at: story.published_at }];
    io.now = () => morning;
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io).match(/example\.test\/bwcl/g)).toHaveLength(1);
  });

  it('records why a read failed, and keeps the claim', async () => {
    const { tables, io } = setup();
    io.now = () => morning;
    io.send.mockResolvedValueOnce({ status: 'failed', errorMessage: 'telegram sendMessage 429: Too Many Requests' });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    expect(tables.notification_deliveries).toMatchObject([{ status: 'failed', error_message: '[unknown] telegram sendMessage 429: Too Many Requests', delivered_at: null }]);
    expect(await sendEdition(io)).toBe('already_claimed');
    expect(io.send).toHaveBeenCalledOnce();
  });

  describe('with delivery recovery on', () => {
    const refused = { status: 'failed', failureKind: 'refused_retry', errorMessage: 'telegram sendMessage 429: Too Many Requests' };
    const timedOut = { status: 'failed', failureKind: 'unknown', errorMessage: 'telegram sendMessage timed out after 20000ms' };
    const tenPast = morning + 10 * 60_000;
    const start = () => {
      vi.stubEnv('DELIVERY_RECOVERY', 'on');
      const rig = setup();
      rig.io.now = () => morning;
      // Independent synthetic approval for this fixture only. Never infer it from the current channel.
      const matchesFirstPairing = async (eventId: string, user: string, chat: string) =>
        eventId === rig.tables.notification_events?.[0]?.id && user === 'only' && chat === '41';
      return { ...rig, io: { ...rig.io, matchesFirstPairing } };
    };
    afterEach(() => vi.unstubAllEnvs());

    it.each(['replacement', 're-paired', 'missing binding', 'unreadable binding', 'missing attempt'])(
      'holds the original event without claiming a retry for %s', async (scenario) => {
        const { io, tables } = start();
        io.send.mockResolvedValueOnce(refused);
        await expect(sendEdition(io)).rejects.toThrow('check_delivery');
        io.now = () => tenPast;
        if (scenario === 'replacement') {
          tables.notification_channels![0]!.destination = '43';
          tables.telegram_chat_proofs![0]!.chat_id = '43';
        }
        if (scenario === 'missing attempt') tables.notification_deliveries![0]!.attempt = null;
        if (scenario === 're-paired') io.matchesFirstPairing = async () => false;
        if (scenario === 'unreadable binding') io.matchesFirstPairing = async () => { throw new Error('unavailable'); };
        const { matchesFirstPairing, ...withoutBinding } = io;
        const next = scenario === 'missing binding' ? withoutBinding : { ...withoutBinding, matchesFirstPairing };
        expect(await sendEdition(next)).toBe('already_claimed');
        expect(io.send.mock.calls.map(([chat]) => chat)).toEqual(['41']);
        expect(tables.notification_events).toHaveLength(1);
        expect(tables.notification_deliveries).toHaveLength(1);
      },
    );

    it('sends a refused read once more at ten past, and never a third time', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce(refused).mockResolvedValueOnce({ status: 'sent', providerMessageId: '88' });
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('sent');
      expect(tables.notification_events).toHaveLength(1);
      expect(tables.notification_deliveries).toMatchObject([
        { status: 'failed', error_message: '[refused_retry] telegram sendMessage 429: Too Many Requests', attempt: 1 },
        { status: 'sent', error_message: null, provider_message_id: '88', attempt: 2 },
        // The second message goes out for the first time, once the first has arrived.
        { status: 'sent', error_message: null, attempt: 1 },
      ]);
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledTimes(3);
    });

    it('does not follow a reader who sent STOP before ten past', async () => {
      const { io } = start();
      io.send.mockResolvedValueOnce(refused);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      expect(await disconnectChat(io.client, '41', new Date(morning + 60_000))).toBe('only');
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('paused');
      expect(io.send).toHaveBeenCalledOnce();
    });

    it('gives up after the second refusal', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValue(refused);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledTimes(2);
      expect(tables.notification_deliveries.map((row) => row.status)).toEqual(['failed', 'failed']);
    });

    it.each([refused, timedOut])('holds a multipart read when only the second receipt remains ($failureKind)', async (later) => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValueOnce(later);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      const event = tables.notification_events![0]!;
      const reads = [{ id: String(event.id), dedupe_key: String(event.dedupe_key) }];
      const second = tables.notification_deliveries![1]!;
      expect(second.idempotency_key).toBe(`sydney-read/${event.id}:telegram:part2`);
      // Simulate an incomplete receipt history after the first part was accepted.
      tables.notification_deliveries = [second];
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledTimes(2);
      expect(await sydneyReadForChat(io.client, '41', 'morning', currentEdition(morning)!.date)).toBe('uncertain');
      expect(await possiblyShown(io.client, reads)).toEqual(reads);
    });

    it.each([
      { issue: 'missing key', patch: { idempotency_key: null } },
      { issue: 'different event', patch: { idempotency_key: 'sydney-read/other:telegram' } },
      { issue: 'second attempt', patch: { attempt: 2 } },
      { issue: 'provider acknowledgement', patch: { provider_message_id: '77' } },
      { issue: 'delivery timestamp', patch: { delivered_at: new Date(morning).toISOString() } },
    ])('does not reopen a contradictory first refusal ($issue)', async ({ patch }) => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce(refused);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      Object.assign(tables.notification_deliveries![0]!, patch);
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledOnce();
      expect(await sydneyReadForChat(io.client, '41', 'morning', currentEdition(morning)!.date)).toBe('uncertain');
    });

    it('recognises two complete refusals in either order but holds a retry receipt on its own', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValue(refused);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      const [first, retry] = tables.notification_deliveries!;
      const slot = () => sydneyReadForChat(io.client, '41', 'morning', currentEdition(morning)!.date);
      tables.notification_deliveries = [retry!, first!];
      expect(await slot()).toBe('clear');
      tables.notification_deliveries = [retry!];
      expect(await slot()).toBe('uncertain');
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledTimes(2);
    });

    it('never sends again a read that timed out, because it may have arrived', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce(timedOut);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledOnce();
      expect(tables.notification_deliveries).toMatchObject([{ status: 'failed', error_message: '[unknown] telegram sendMessage timed out after 20000ms' }]);
    });

    it('treats a failure that does not say its kind as unknown', async () => {
      const { io } = start();
      io.send.mockResolvedValueOnce({ status: 'failed', errorMessage: 'telegram sendMessage 429: Too Many Requests' });
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('already_claimed');
    });

    it('lets one of two firings at ten past send the second try', async () => {
      const { io } = start();
      io.send.mockResolvedValueOnce(refused).mockResolvedValue({ status: 'sent', providerMessageId: '90' });
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      expect((await Promise.all([sendEdition(io), sendEdition(io)])).sort()).toEqual(['already_claimed', 'sent']);
      // The refused message, then the read's two messages from one of the firings.
      expect(io.send).toHaveBeenCalledTimes(3);
    });

    it('records an interrupted second try as unknown and never tries a third time', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce(refused).mockRejectedValueOnce(new Error('the function was stopped'));
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      io.now = () => tenPast;
      await expect(sendEdition(io)).rejects.toThrow();
      expect(tables.notification_deliveries[1]).toMatchObject({ status: 'failed', error_message: '[unknown] Telegram acceptance unknown after an interrupted send.' });
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledTimes(2);
    });

    it('keeps the proof of delivery', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValueOnce({ status: 'sent', providerMessageId: '78' });
      expect(await sendEdition(io)).toBe('sent');
      expect(tables.notification_deliveries).toMatchObject([
        { status: 'sent', provider_message_id: '77', attempt: 1 },
        { status: 'sent', provider_message_id: '78', attempt: 1 },
      ]);
    });

    it('says so when the second message is refused, sends neither again, and keeps what it held for the next read', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValueOnce(refused);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      expect(tables.notification_deliveries).toMatchObject([{ status: 'sent' }, { status: 'failed', error_message: '[refused_retry] telegram sendMessage 429: Too Many Requests' }]);
      expect(everyWord(io)).toContain('Robotics &amp; AI partners build a factory');
      const kept = (tables.notification_events![0]!.payload as { editionKeys: string[] }).editionKeys;
      expect(kept.join()).not.toContain('example.test/article');
      io.now = () => tenPast;
      expect(await sendEdition(io)).toBe('already_claimed');
      expect(io.send).toHaveBeenCalledTimes(2);
    });

    describe('a morning of three messages', () => {
      // The news and the new listing are in the last message, so what it held is easy to tell.
      const long = () => {
        const rig = start();
        rig.tables.ipos = [{ symbol: 'QRYL', company_name: 'Quarry Labs', ipo_date: '2026-12-15', exchange: 'NYSE', status: 'priced', offer_price: '18' }];
        rig.tables.portfolio_positions = Array.from({ length: 190 }, (_, i) => ({ user_id: 'only', is_active: true, symbol: `QZH${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}` }));
        return rig;
      };
      const shown = (rig: ReturnType<typeof long>) => (rig.tables.notification_events![0]!.payload as { editionKeys: string[] }).editionKeys.join();

      it.each(['on', 'off'])('honours STOP during the first send with recovery %s', async (mode) => {
        const rig = long();
        vi.stubEnv('DELIVERY_RECOVERY', mode);
        rig.io.send.mockImplementationOnce(async () => {
          await disconnectChat(rig.io.client, '41', new Date(morning + 1_000));
          return { status: 'sent', providerMessageId: '77' };
        });
        expect(await sendEdition(rig.io)).toBe('paused');
        expect(rig.io.send).toHaveBeenCalledOnce();
        expect(rig.tables.notification_deliveries).toMatchObject([{ status: 'sent' }]);
        expect(shown(rig)).not.toContain('ipo/QRYL');
        rig.io.now = () => tenPast;
        expect(await sendEdition(rig.io)).toBe('paused');
        expect(rig.io.send).toHaveBeenCalledOnce();
      });

      it.each(['chat', 'account', 'pairing'])('pauses if the proven %s changes before the third part', async (changed) => {
        const rig = long();
        rig.io.send.mockResolvedValueOnce({ status: 'sent' }).mockImplementationOnce(async () => {
          if (changed === 'chat') {
            rig.tables.notification_channels![0]!.destination = '43';
            rig.tables.telegram_chat_proofs![0]!.chat_id = '43';
          } else if (changed === 'pairing') {
            rig.tables.telegram_chat_proofs![0]!.proven_at = new Date(morning + 1_000).toISOString();
          } else {
            rig.pref.user_id = 'replacement';
            rig.tables.notification_channels![0]!.user_id = 'replacement';
            rig.tables.telegram_chat_proofs![0]!.user_id = 'replacement';
          }
          return { status: 'sent' };
        });
        expect(await sendEdition(rig.io)).toBe('paused');
        expect(rig.io.send).toHaveBeenCalledTimes(2);
        expect(shown(rig)).not.toContain('ipo/QRYL');
        expect(rig.tables.notification_deliveries).toHaveLength(2);
      });

      it('honours a mute during the recovered first part without reopening its claim', async () => {
        const rig = long();
        rig.io.send.mockResolvedValueOnce(refused).mockImplementationOnce(async () => {
          rig.pref.mute_all = true;
          return { status: 'sent', providerMessageId: '88' };
        });
        await expect(sendEdition(rig.io)).rejects.toThrow('check_delivery');
        rig.io.now = () => tenPast;
        expect(await sendEdition(rig.io)).toBe('paused');
        expect(rig.tables.notification_deliveries).toMatchObject([{ status: 'failed' }, { status: 'sent', attempt: 2 }]);
        expect(shown(rig)).not.toContain('ipo/QRYL');
        rig.pref.mute_all = false;
        expect(await sendEdition(rig.io)).toBe('already_claimed');
        expect(rig.io.send).toHaveBeenCalledTimes(2);
      });

      it('keeps the timeout alarm when STOP prevents the last part', async () => {
        const rig = long();
        rig.io.send.mockResolvedValueOnce({ status: 'sent' }).mockImplementationOnce(async () => {
          await disconnectChat(rig.io.client, '41', new Date(morning + 2_000));
          return timedOut;
        });
        await expect(sendEdition(rig.io)).rejects.toThrow('check_delivery');
        expect(rig.io.send).toHaveBeenCalledTimes(2);
        expect(rig.tables.notification_deliveries).toMatchObject([{ status: 'sent' }, { status: 'failed', error_message: expect.stringContaining('[unknown]') }]);
        expect(shown(rig)).not.toContain('ipo/QRYL');
      });

      it('records what all three held when all three arrive', async () => {
        const rig = long();
        expect(await sendEdition(rig.io)).toBe('sent');
        expect(rig.io.send).toHaveBeenCalledTimes(3);
        for (const { symbol } of rig.tables.portfolio_positions as Array<{ symbol: string }>) expect(everyWord(rig.io)).toContain(`<b>${symbol}</b>`);
        expect(String(rig.io.send.mock.calls[2]![1])).toContain('Quarry Labs');
        expect(shown(rig)).toContain('ipo/QRYL');
      });

      it('still sends the third when the second times out, and says that one is unsure', async () => {
        const rig = long();
        rig.io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValueOnce(timedOut);
        await expect(sendEdition(rig.io)).rejects.toThrow('check_delivery');
        expect(rig.io.send).toHaveBeenCalledTimes(3);
        expect(rig.tables.notification_deliveries.map((row) => row.status)).toEqual(['sent', 'failed', 'sent']);
        expect(shown(rig)).toContain('ipo/QRYL');
      });

      it('stops when the second is refused, and leaves what the third held for the next read', async () => {
        const rig = long();
        rig.io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValueOnce(refused);
        await expect(sendEdition(rig.io)).rejects.toThrow('check_delivery');
        expect(rig.io.send).toHaveBeenCalledTimes(2);
        expect(shown(rig)).not.toContain('ipo/QRYL');
      });

      it('ends inside the 60-second job however slowly Telegram answers', async () => {
        const rig = long();
        let clock = morning;
        rig.io.now = () => clock;
        rig.io.world.mockImplementation(async () => {
          clock += 14_000;
          return world();
        });
        // Every answer takes both tries and all the time it was given.
        rig.io.send.mockImplementation(async (...args: unknown[]) => {
          clock += 2 * (args[3] as { timeoutMs: number }).timeoutMs;
          return { status: 'sent' };
        });
        await sendEdition(rig.io).catch(() => null);
        expect(clock - morning).toBeLessThanOrEqual(55_000);
      });

      it('sends all three after one slow yes', async () => {
        const rig = long();
        let clock = morning + 14_000;
        rig.io.now = () => clock;
        rig.io.send.mockImplementationOnce(async () => {
          clock += 20_000;
          return { status: 'sent' };
        });
        expect(await sendEdition(rig.io)).toBe('sent');
        expect(rig.io.send).toHaveBeenCalledTimes(3);
      });

      it('does not start a message it has no time for, and says so', async () => {
        const rig = long();
        let clock = morning;
        rig.io.now = () => clock;
        rig.io.send.mockImplementation(async () => {
          clock += 53_000;
          return { status: 'sent' };
        });
        await expect(sendEdition(rig.io)).rejects.toThrow('check_delivery');
        expect(rig.io.send).toHaveBeenCalledOnce();
        expect(rig.tables.notification_deliveries).toMatchObject([{ status: 'sent' }, { status: 'failed', error_message: '[refused_retry] not sent: the read ran out of time' }]);
        expect(shown(rig)).not.toContain('ipo/QRYL');
      });
    });

    it('counts a second message that may have arrived as shown', async () => {
      const { tables, io } = start();
      io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValueOnce(timedOut);
      await expect(sendEdition(io)).rejects.toThrow('check_delivery');
      expect((tables.notification_events![0]!.payload as { editionKeys: string[] }).editionKeys.join()).toContain('example.test/article');
    });
  });

  it('gives Telegram 20 seconds to answer, less when the read was slow to write', async () => {
    const { io } = setup();
    io.now = () => morning;
    expect(await sendEdition(io)).toBe('sent');
    expect(io.send.mock.calls[0]![3]).toMatchObject({ timeoutMs: 20_000 });

    const slow = setup();
    let asked = 0;
    slow.io.now = () => morning + (asked++ ? 30_000 : 0);
    expect(await sendEdition(slow.io)).toBe('sent');
    expect(slow.io.send.mock.calls[0]![3]).toMatchObject({ timeoutMs: 12_500 });
  });

  it('ends inside the 60-second job even when both tries time out', () => {
    // 14 seconds is a usual morning; 39 is the slowest that still leaves the usual 8 seconds twice.
    for (const elapsed of [0, 7_000, 14_000, 25_000, 39_000, 50_000, 55_000]) expect(elapsed + 2 * readWait(elapsed)).toBeLessThanOrEqual(55_000);
    expect(readWait(14_000)).toBe(20_000);
    expect(readWait(50_000)).toBe(2_500);
  });

  it('will not start the first message when source reads leave no time for a reply', async () => {
    const { tables, io } = setup();
    let clock = morning;
    io.now = () => clock;
    io.world.mockImplementation(async () => {
      clock += 53_000;
      return world();
    });
    expect(await sendEdition(io)).toBe('unavailable');
    expect(io.send).not.toHaveBeenCalled();
    expect(tables.notification_events).toHaveLength(0);
    io.world.mockResolvedValue(world());
    clock = morning + 600_000;
    expect(await sendEdition(io)).toBe('sent');
  });

  it('honours STOP while recording the first claim and records why nothing went out', async () => {
    const { io, tables, pref } = setup();
    const from = io.client.from;
    io.client.from = (table) => {
      const query = from(table);
      if (table === 'notification_events') {
        const single = query.single.bind(query);
        query.single = async () => {
          const result = await single();
          pref.telegram_enabled = false;
          return result;
        };
      }
      return query;
    };
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    expect(io.send).not.toHaveBeenCalled();
    expect(tables.notification_deliveries).toMatchObject([{ status: 'failed', error_message: '[refused_final] not sent: the reader or schedule changed' }]);
    pref.telegram_enabled = true;
    expect(await sendEdition(io)).toBe('already_claimed');
    expect(io.send).not.toHaveBeenCalled();
  });

  it('stops the remaining parts when the slot has ended', async () => {
    const { io } = setup();
    let clock = morning + 15 * 60_000 - 500;
    io.now = () => clock;
    io.send.mockImplementationOnce(async () => {
      clock += 1000;
      return { status: 'sent' };
    });
    expect(await sendEdition(io)).toBe('paused');
    expect(io.send).toHaveBeenCalledOnce();
  });

  it.each(['timeout', 'no receipt', 'retry pending'])('does not repeat the first part’s listing after %s', async (reason) => {
    const { tables, io } = setup();
    tables.portfolio_positions = [];
    tables.watchlist_items = [];
    tables.ipos = [{ symbol: 'QRYL', company_name: 'Quarry Labs', ipo_date: '2026-12-15', exchange: 'NYSE', status: 'priced', offer_price: '18' }];
    io.now = () => morning;
    io.send.mockResolvedValueOnce({ status: 'failed', failureKind: 'unknown', errorMessage: 'timed out' });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    expect(everyWord(io)).toContain('Quarry Labs');
    if (reason === 'no receipt') tables.notification_deliveries = [];
    if (reason === 'retry pending') {
      const first = tables.notification_deliveries![0]!;
      first.error_message = '[refused_retry] temporary refusal';
      tables.notification_deliveries!.push({ event_id: first.event_id, channel: 'telegram', status: 'retrying' });
    }
    io.send.mockClear();
    io.now = () => morning + 86_400_000;
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io)).not.toContain('Quarry Labs');
  });

  it.each(['2026-12-15T19:30:00Z', '2026-12-14T20:30:00Z'])('does not present %s as the latest closing scan', async (at) => {
    const { io, tables } = setup();
    tables.stock_signals = scans.map((scan) => ({ ...scan, candle_time: at, timeframe: '1h' }));
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io)).not.toMatch(/US\$48\.20|Setups near their lows/);
  });

  it('keeps the current close but drops a change spanning a missing trading day', async () => {
    const { io, tables } = setup();
    tables.stock_signals = [...scans, ...prior.map((scan) => ({ ...scan, candle_time: '2026-12-11T20:30:00Z' }))].map((scan) => ({ ...scan, timeframe: '1h' }));
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io)).toContain('US$48.20');
    expect(everyWord(io)).not.toContain('US$48.20 · -2.1%');
  });

  it("keeps Telegram's message number with recovery off too", async () => {
    const { tables, io } = setup();
    io.now = () => morning;
    io.send.mockResolvedValueOnce({ status: 'sent', providerMessageId: '77' }).mockResolvedValue({ status: 'sent', providerMessageId: '78' });
    expect(await sendEdition(io)).toBe('sent');
    expect(tables.notification_deliveries!.map((row) => row.provider_message_id)).toEqual(['77', '78']);
  });

  it('sends at the next firing when the slot could not be reserved, to the same pairing only', async () => {
    vi.stubEnv('DELIVERY_RECOVERY', 'on');
    vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fictional-key-for-edition-tests-0123456789');
    const { tables, io } = setup();
    const live = { ...io, pairingMark, matchesFirstPairing: firstPairingCheck(io.client as never) };
    live.now = () => morning;
    io.destinationSlots.reserve.mockImplementationOnce(async (...args: unknown[]) => { (args[3] as () => void)(); return null; });
    await expect(sendEdition(live)).rejects.toThrow('check_delivery');
    expect(io.send).not.toHaveBeenCalled();
    expect(tables.notification_deliveries![0]!.error_message).toContain('[refused_retry]');
    live.now = () => morning + 10 * 60_000;
    expect(await sendEdition(live)).toBe('sent');
    expect(io.send).toHaveBeenCalledTimes(2);
  });

  it('with recovery off, a refusal keeps its classification but enables no Sydney retry', async () => {
    const { tables, io } = setup();
    io.now = () => morning;
    io.send.mockResolvedValueOnce({ status: 'failed', failureKind: 'refused_retry', errorMessage: 'telegram sendMessage 429: Too Many Requests' });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    io.now = () => morning + 10 * 60_000;
    expect(await sendEdition(io)).toBe('already_claimed');
    expect(Object.keys(tables.notification_deliveries[0]!)).not.toContain('provider_message_id');
    expect(tables.notification_deliveries[0]).toMatchObject({ error_message: '[refused_retry] telegram sendMessage 429: Too Many Requests' });
  });

  it('shows a listing again after a proven refusal, but never after acceptance', async () => {
    const { tables, io } = setup();
    tables.ipos = [{ symbol: 'QRYL', company_name: 'Quarry Labs', ipo_date: '2026-12-15', exchange: 'NYSE', status: 'priced', offer_price: '18' }];
    tables.portfolio_positions = [];
    tables.watchlist_items = [];
    const day = 24 * 3600_000;
    io.now = () => morning;
    io.send.mockResolvedValueOnce({ status: 'failed', failureKind: 'refused_retry', errorMessage: 'telegram sendMessage 429: Too Many Requests' });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    expect(everyWord(io)).toContain('Quarry Labs');
    expect(io.send).toHaveBeenCalledOnce();
    // The reader never got it, so the next morning still has the listing to show.
    io.send.mockClear();
    io.now = () => morning + day;
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io)).toContain('Quarry Labs');
    // That one arrived, so the morning after does not repeat it.
    io.send.mockClear();
    io.now = () => morning + 2 * day;
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io)).not.toContain('Quarry Labs');
  });

  it('prices each of the reader’s names in every read, and goes on without prices or the economy when they fail', async () => {
    const { io } = setup();
    const prices = vi.fn().mockRejectedValue(new Error('not read'));
    const economy = vi.fn().mockRejectedValue(new Error('not read'));
    for (const at of [morning, noon, night]) expect(await sendEdition({ ...io, now: () => at, prices, economy })).toBe('sent');
    expect(prices.mock.calls).toEqual(Array(3).fill([['KSTL', 'BWCL', 'HQB.AX', ...LONG_BOOK, 'NVRB', 'TLWS']]));
    expect(economy).toHaveBeenCalledOnce();
    // The scan's own close stands in, and a name it does not cover says that no price was read.
    expect(everyWord(io)).toContain('US$48.20 · -2.1%');
    expect(everyWord(io)).toContain('<b>HQB.AX</b>\nno price read');
    expect(everyWord(io)).not.toContain('Australian economy');
  });

  it('counts every earlier read as shown when the deliveries cannot be read', async () => {
    const { tables, io } = setup();
    tables.ipos = [{ symbol: 'QRYL', company_name: 'Quarry Labs', ipo_date: '2026-12-15', exchange: 'NYSE', status: 'priced', offer_price: '18' }];
    io.now = () => morning;
    expect(await sendEdition(io)).toBe('sent');
    const from = io.client.from;
    io.client.from = (table: string) => {
      const query = from(table);
      // Reading which reads were delivered fails; writing the next delivery still works.
      if (table === 'notification_deliveries') query.in = () => { throw new Error('unreadable'); };
      return query;
    };
    expect(everyWord(io)).toContain('Quarry Labs');
    io.send.mockClear();
    io.now = () => morning + 24 * 3600_000;
    expect(await sendEdition(io)).toBe('sent');
    expect(everyWord(io)).not.toContain('Quarry Labs');
  });

  it.each([
    { mute_all: true },
    { alert_mode: 'muted' },
    { telegram_enabled: false },
    { muted_until: '2027-01-01' },
    { quiet_end: '13:00:00' },
    { frequency: 'hourly' },
  ])('honours %j before any source call', async (patch) => {
    const { pref, io } = setup();
    Object.assign(pref, patch);
    expect(await sendEdition(io)).toBe('paused');
    expect(io.world).not.toHaveBeenCalled();
    expect(io.send).not.toHaveBeenCalled();
  });

  const mark = (why: string) => createHash('sha256').update(`sydney-read/2026-12-16/noon/not-sent/${why}`).digest('hex');
  const marks = (tables: Record<string, Row[]>) => (tables.read_claims ?? []).map((row) => row.claim_hash);

  it.each([
    [{ frequency: 'hourly' }, 'off'],
    [{ mute_all: true }, 'muted'],
    [{ alert_mode: 'muted' }, 'muted'],
    [{ muted_until: '2027-01-01' }, 'muted'],
    [{ telegram_enabled: false }, 'telegram_off'],
    [{ quiet_end: '13:00:00' }, 'quiet_hours'],
  ])('keeps why a due read was held for %j, as a hash and nothing else', async (patch, why) => {
    const { pref, io, tables } = setup();
    Object.assign(pref, patch);
    await sendEdition(io);
    expect(tables.read_claims).toEqual([expect.objectContaining({ claim_hash: mark(why), state: 'held' })]);
    expect(JSON.stringify(tables.read_claims)).not.toMatch(/only|muted|noon/);
    expect(tables.notification_events ?? []).toHaveLength(0);
  });

  it('writes the mark the nightly watch looks for', () => {
    // The same hash is held in tests/test_schedule_watch.py.
    expect(mark('muted')).toBe('05fcdd035c2142172c8ebd5d66d7b419e3c6cb64328c747b9518586f57102a28');
  });

  it('keeps no mark for a read that was sent, and still sends in a slot that was held at first', async () => {
    const { pref, io, tables } = setup();
    pref.mute_all = true;
    expect(await sendEdition(io)).toBe('paused');
    pref.mute_all = false;
    io.now = () => noon + 10 * 60_000;
    expect(await sendEdition(io)).toBe('sent');
    expect(marks(tables)).toEqual([mark('muted')]);
  });

  it('tells a lost chat, a new pairing and a read that was not ready apart', async () => {
    const lost = setup();
    lost.tables.telegram_chat_proofs = [];
    await sendEdition(lost.io);
    expect(marks(lost.tables)).toEqual([mark('no_chat')]);

    const paired = setup();
    paired.io.world.mockImplementation(async () => {
      paired.tables.telegram_chat_proofs![0]!.proven_at = new Date(noon).toISOString();
      return world();
    });
    await sendEdition(paired.io);
    expect(marks(paired.tables)).toEqual([mark('changed')]);

    const slow = setup();
    let clock = noon;
    slow.io.now = () => clock;
    slow.io.world.mockImplementation(async () => ((clock = noon + 54_000), world()));
    expect(await sendEdition(slow.io)).toBe('unavailable');
    expect(marks(slow.tables)).toEqual([mark('not_ready')]);
  });

  it('keeps a failed read of the chat proof apart from a reader with no chat', async () => {
    const { io, tables } = setup();
    const from = io.client.from.bind(io.client);
    io.client.from = ((table: string) => {
      if (table !== 'telegram_chat_proofs') return from(table);
      const away = { select: () => away, eq: () => away, then: (done: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'away' } }).then(done) };
      return away;
    }) as unknown as typeof io.client.from;
    expect(await sendEdition(io)).toBe('paused');
    expect(marks(tables)).toEqual([mark('proof_unread')]);
    expect(io.send).not.toHaveBeenCalled();
  });

  it('gives the same answer when the mark cannot be kept', async () => {
    const { pref, io } = setup();
    pref.mute_all = true;
    const from = io.client.from.bind(io.client);
    io.client.from = ((table: string) => {
      if (table === 'read_claims') throw new Error('away');
      return from(table);
    }) as typeof io.client.from;
    expect(await sendEdition(io)).toBe('paused');
  });

  it('holds a fresh pairing of the same chat during composition before claiming', async () => {
    const { tables, io } = setup();
    io.world.mockImplementation(async () => {
      tables.telegram_chat_proofs![0]!.proven_at = new Date(noon).toISOString();
      return world();
    });
    expect(await sendEdition(io)).toBe('paused');
    expect(tables.notification_events ?? []).toHaveLength(0);
    expect(io.send).not.toHaveBeenCalled();
  });

  it('rechecks proof after collecting data', async () => {
    const { tables, io } = setup();
    io.world.mockImplementation(async () => {
      tables.telegram_chat_proofs = [];
      return world();
    });
    expect(await sendEdition(io)).toBe('paused');
    expect(io.send).not.toHaveBeenCalled();
  });

  it('keeps the claim even if delivery is ambiguous', async () => {
    const { io } = setup();
    io.send.mockResolvedValue({ status: 'failed' });
    await expect(sendEdition(io)).rejects.toThrow();
    expect(await sendEdition(io)).toBe('already_claimed');
    expect(io.send).toHaveBeenCalledOnce();
  });
});

// The hourly watch pages when a read slot has no claim, but only where a read was owed. Its test for
// "owed" (reads_wanted in workers/stock_scanner/delivery_watch.py) must be this file's sender's own.
// The same made-up readers go through both: here, and in tests/test_delivery_watch.py.
describe('a read is owed: one rule for the app and for the watch', () => {
  it.each(owed.cases)('$name', async (shared) => {
    const { tables, io } = setup();
    tables.user_alert_preferences = shared.readers.map((patch, i) => ({ ...owed.base, ...patch, user_id: i === 0 ? 'only' : 'ordinary' }));
    io.now = () => Date.parse(owed.slots[shared.slot as keyof typeof owed.slots]);
    // The app refuses two readers by throwing: nobody is sent a read, which is "not owed" to the watch.
    const outcome = await sendEdition(io).catch(() => 'refused');
    expect(outcome).toBe(shared.owed ? 'sent' : shared.readers.length > 1 ? 'refused' : 'paused');
    expect(io.send).toHaveBeenCalledTimes(!shared.owed ? 0 : shared.slot === 'morning' ? 2 : 1);
  });
});

describe('destination protection across senders', () => {
  it.each(['unavailable', 'error', 'stop', 'relink'])('withholds the first part on %s', async (scenario) => {
    const { io, pref, tables } = setup();
    io.destinationSlots.reserve.mockImplementation(async () => {
      if (scenario === 'error') throw new Error('unavailable');
      if (scenario === 'unavailable') return null;
      if (scenario === 'stop') pref.telegram_enabled = false;
      if (scenario === 'relink') tables.telegram_chat_proofs![0]!.proven_at = '2026-12-15T00:00:00Z';
      return 'owned';
    });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    expect(io.destinationSlots.reserve).toHaveBeenCalledWith('41', '2026-12-16', 'noon');
    expect(io.send).not.toHaveBeenCalled();
    expect(io.destinationSlots.release).not.toHaveBeenCalled();
  });
  it.each(['unknown', 'refused_final', 'refused_retry'])('only releases on proven retryable refusal (%s)', async (failureKind) => {
    const { io } = setup();
    io.send.mockResolvedValue({ status: 'failed', failureKind });
    await expect(sendEdition(io)).rejects.toThrow('check_delivery');
    if (failureKind === 'refused_retry') expect(io.destinationSlots.release).toHaveBeenCalledWith('owned');
    else expect(io.destinationSlots.release).not.toHaveBeenCalled();
  });
  it('retains one reservation when the second part is refused', async () => {
    const { io } = setup();
    io.send.mockResolvedValueOnce({ status: 'sent' }).mockResolvedValueOnce({ status: 'failed', failureKind: 'refused_retry' });
    await expect(sendEdition({ ...io, now: () => morning })).rejects.toThrow('check_delivery');
    expect(io.send).toHaveBeenCalledTimes(2);
    expect(io.destinationSlots.reserve).toHaveBeenCalledTimes(1);
    expect(io.destinationSlots.release).not.toHaveBeenCalled();
  });
});
