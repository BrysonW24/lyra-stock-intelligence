import { describe, expect, it } from 'vitest';
import type { EconomyIndicator } from '@/lib/economy/types';
import { visibleText } from '@/lib/notifications/telegram-templates';
import type { InstrumentMove } from '@/lib/world/compute';
import { calendarLine, composeMorning, NOTE_CHARS, type MorningInputs } from '../morning-note';
import { APP, board, eightAm, HOUR, monday, move, quiet } from './read-fixtures';

const DATE = '2026-12-21';
const MON = eightAm(DATE);
const FRI = '2026-12-18';
const note = (input: MorningInputs, ms = MON, date = DATE) => composeMorning(date, ms, input, APP)!;
const words = (input: MorningInputs, ms = MON, date = DATE) => note(input, ms, date).messages.map((html) => visibleText(html)).join('\n\n');
const part = (text: string, head: string) => text.split('\n\n').find((p) => p.includes(head)) ?? '';
const share = (symbol: string, last: number, change1d: number | null, change5d: number | null, more: Partial<InstrumentMove> = {}) => [symbol, move(symbol, symbol, symbol.endsWith('.AX') ? 'australia' : 'us', change1d, change5d, FRI, { kind: 'stock', last, ...more })] as const;
/** Every heading's own emoji, in the order the sections come. */
const markers = (text: string) => text.split('\n\n').flatMap((p) => /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})/u.exec(p)?.[0] ?? []);

describe('the morning read in full', () => {
  it('goes in the drawing’s order, with an emoji on every section', () => {
    const text = words(monday());
    expect(markers(text)).toEqual(['☀', '🧩', '🌎', '🐣', '🏢', '🌍', '🌏', '🇦🇺', '💼', '👀', '🎯', '✋', '🗓', '🆕', '🏛', '📰', '🔗']);
  });

  it('gives an index and a gauge as the figure and its move, a market abroad as its move, and a move from another day with that day', () => {
    const world = board(FRI, { '^GSPC': { last: 6812.4 }, '^N225': { session: '2026-12-17', last: 49210.5 } });
    world.moves.push(
      move('AUDUSD=X', 'AUD/USD', 'macro', -0.3, -0.9, FRI, { kind: 'fx', last: 0.6512 }),
      move('JPY=X', 'USD/JPY', 'macro', 0.2, 0.7, FRI, { kind: 'fx', last: 151.2 }),
      move('GC=F', 'Gold', 'macro', 0.4, 1.9, FRI, { kind: 'commodity', last: 4186.5 }),
      move('CL=F', 'Crude oil', 'macro', -1.2, -3.3, FRI, { kind: 'commodity', last: 61.84 }),
      move('BTC-USD', 'Bitcoin', 'macro', -2.6, 1.2, '2026-12-20', { kind: 'crypto', last: 88420 }),
      move('^TNX', 'US 10-year yield', 'macro', 0.04, 0.09, FRI, { kind: 'rate', unit: 'points', last: 4.31 }),
    );
    const text = words({ ...monday(), world });
    expect(text).toContain('United States - Fri 18 Dec close\nS&P 500 6,812 (+0.6%)');
    expect(text).toContain('🌏 Asia · Fri 18 Dec\n🔴 Nikkei 225, Thu 17 Dec -0.8%\n');
    expect(part(text, 'Macro')).toBe('🧭 Macro - Fri 18 Dec\nAUD/USD 0.6512 (-0.3%) · USD/JPY 151.20 (+0.2%)\nGold 4,187 (+0.4%) · Crude oil 61.84 (-1.2%) · Bitcoin 88,420 (-2.6%, Sun 20 Dec)\nUS 10-year yield 4.31% (+0.04 pts)');
  });

  it('gives every holding its price and move first, in its own currency', () => {
    const prices = new Map([share('KSTL', 52.4, 6.5, 4.8), share('HQB.AX', 38.6, 0.4, 1.2), share('ZLON.L', 412.5, -1.2, 0.3)]);
    const own = part(words({ ...monday(), holdings: ['KSTL', 'HQB.AX', 'ZLON.L', 'NONE'], prices }), 'Your names');
    expect(own).toContain('🟢 Kestrel Micro (KSTL)\nUS$52.40 · +6.5% · 5 sessions +4.8% · score 40, no setup');
    expect(own).toContain('🟢 HQB.AX\nA$38.60 · +0.4% · 5 sessions +1.2% · not scored: Lyra scores US names');
    // Pence are not dollars: a currency Lyra does not know is never given a dollar sign.
    expect(own).toContain('🔴 ZLON.L\n412.50 · -1.2%');
    expect(own).toContain('➖ NONE\nno price read · not in the scan');
  });

  it('says "now" only of a name whose earlier scan was read', () => {
    const base = monday();
    const scans = base.scans.map((s) => (s.symbol === 'KSTL' ? { ...s, signal_status: 'watchlist_setup' } : s));
    expect(part(words({ ...base, scans }), 'Your names')).toContain('now a watch setup');
    const own = part(words({ ...base, scans, prior: [] }), 'Your names');
    expect(own).toContain(', a watch setup');
    expect(own).not.toContain('now a');
  });

  it('says the day of a name priced on another session, and that an open market is not finished', () => {
    const prices = new Map([share('KSTL', 52.4, 6.5, 4.8), share('BWCL', 118.2, -0.8, 2.3), share('HQB.AX', 38.6, 0.4, 1.2, { session: '2026-12-17' })]);
    expect(words({ ...monday(), holdings: ['KSTL', 'BWCL', 'HQB.AX'], prices })).toContain('A$38.60 · +0.4% (Thu 17 Dec)');
    const open = new Map([share('KSTL', 52.4, 6.5, 4.8, { trading: true })]);
    // Before the closing bell in New York the move is still going; once it has rung, it is the close.
    const before = Date.parse('2026-12-18T20:00:00Z');
    expect(words({ ...monday(), holdings: ['KSTL'], prices: open }, before, '2026-12-19')).toContain('+6.5% so far');
    expect(words({ ...monday(), holdings: ['KSTL'], prices: open }, before + 2 * HOUR, '2026-12-19')).not.toContain('so far');
  });

  it('says the day of the price beside a level, and calls it a close only when it is one', () => {
    const near = (more: Partial<MorningInputs>, ms = MON) => part(words({ ...monday(), ...more }, ms), 'Needs you');
    const priced = (more: Partial<InstrumentMove> = {}) => new Map([share('NVRB', 42.23, -2.3, 1, more)]);
    expect(near({ prices: priced() })).toBe('✋ Needs you\n• NVRB is 3.0% from the level you set, at the Fri 18 Dec close.');
    expect(near({ prices: priced({ session: '2026-12-17' }) })).toContain('at the Thu 17 Dec close.');
    // The source still calls it open: the bell has rung, but this may be a price from just before it.
    expect(near({ prices: priced({ trading: true }) })).toBe('✋ Needs you\n• NVRB is 3.0% from the level you set.');
    // With no price of its own the scan's is used: its last hour of the day is the close, the hour before it is not.
    expect(near({})).toContain('NVRB is 2.2% from the level you set, at the Fri 18 Dec close.');
    const early = monday().scans.map((s) => ({ ...s, candle_time: '2026-12-18T19:30:00Z' }));
    expect(near({ scans: early })).toMatch(/NVRB is 2\.2% from the level you set\.$/m);
  });

  it('names the same three markets in Europe and in Asia every day, one a line', () => {
    // The biggest movers are others: a loud day in Milan or Mumbai does not change who is listed.
    const loud = board(FRI, { '^GDAXI': { session: '2026-12-17' } });
    loud.moves.push(move('FTSEMIB.MI', 'FTSE MIB', 'europe', 6.2, 8, FRI), move('^NSEI', 'Nifty 50', 'asia', -5.1, -7, FRI), move('ASML.AS', 'ASML', 'europe', 7, 9, FRI, { kind: 'stock', tech: true }));
    const text = words({ ...monday(), world: loud });
    expect(part(text, '🌍')).toBe('🌍 Europe · Fri 18 Dec\n🟢 STOXX 600 +0.4%\n🟢 FTSE 100 +0.2%\n🟢 DAX, Thu 17 Dec +0.7%');
    expect(part(text, '🌏')).toBe('🌏 Asia · Fri 18 Dec\n🔴 Nikkei 225 -0.8%\n🔴 Hang Seng -0.4%\n🔴 Shanghai -0.2%');
    // Tokyo and Shanghai traded on Christmas Day and the rest of Asia did not: the heading keeps the day most of the region has.
    const holiday = board('2026-12-24', { '^N225': { session: '2026-12-25', change1d: -0.6 }, '000001.SS': { session: '2026-12-25', change1d: -0.7 } });
    expect(part(words({ ...monday(), world: holiday }, eightAm('2026-12-27'), '2026-12-27'), '🌏')).toBe('🌏 Asia · Thu 24 Dec\n🔴 Nikkei 225, Fri 25 Dec -0.6%\n🔴 Hang Seng -0.4%\n🔴 Shanghai, Fri 25 Dec -0.7%');
    // One that was not read is left out: another never stands in for it.
    const short = board(FRI);
    short.moves = short.moves.filter((m) => m.symbol !== '^HSI');
    expect(part(words({ ...monday(), world: short }), '🌏')).toBe('🌏 Asia · Fri 18 Dec\n🔴 Nikkei 225 -0.8%\n🔴 Shanghai -0.2%');
  });

  describe('worth knowing', () => {
    const known = (...notable: InstrumentMove[]) => part(words({ ...monday(), world: { ...board(FRI), notable } }), 'Worth knowing');
    const one = (label: string, flags: InstrumentMove['flags'], more: Partial<InstrumentMove> = {}) => move(label.toUpperCase(), label, 'asia', -6.1, -12.3, FRI, { kind: 'stock', fromHigh: -36.4, flags, ...more });

    it('puts names with the same fact on one line, and tells a name by the newest fact true of it', () => {
      const chips = move('^SOX', 'US semiconductors (SOX)', 'us', -0.9, -4.3, FRI, { fromHigh: -26.3, flags: ['week_selloff', 'bear_market'] });
      expect(known(one('Alder', ['bear_market']), chips, one('Birch', ['bear_market']))).toBe(
        '💡 Worth knowing\nMore than 35% below their three-month highs, Fri 18 Dec: Alder, Birch.\n🔴 US chip shares fell 4.3% over five sessions to Fri 18 Dec.',
      );
      expect(known(one('Alder', ['bear_market']))).toContain('More than 35% below its three-month high, Fri 18 Dec: Alder.');
    });

    it('gives the first and last day of every name a list counts, the others too', () => {
      const low = (label: string, session: string) => one(label, ['bear_market'], { session });
      expect(known(low('Alder', FRI), low('Coin', '2026-12-20'), low('Birch', '2026-12-17'))).toContain('three-month highs, Thu 17 to Sun 20 Dec: Alder, Coin, Birch.');
      expect(known(low('Alder', '2026-11-30'), low('Birch', '2026-12-01'))).toContain('three-month highs, Mon 30 Nov to Tue 1 Dec: Alder, Birch.');
      expect(known(...['Alder', 'Birch', 'Cedar', 'Doum'].map((l) => low(l, FRI)), low('Elm', '2026-12-16'))).toContain('three-month highs, Wed 16 to Fri 18 Dec: Alder, Birch, Cedar, Doum and 1 other.');
    });

    it('says a move is the one so far while the day it is from has not finished', () => {
      const going = { kind: 'crypto' as const, session: '2026-12-20', movingAt: '2026-12-20T20:58:00Z' };
      const coin = (flag: 'sharp_drop' | 'week_selloff', more: Partial<InstrumentMove> = {}) => one('Coin', [flag], { ...going, ...more });
      expect(known(coin('sharp_drop'))).toBe('💡 Worth knowing\n🔴 Coin fell 6.1% so far on Sun 20 Dec.');
      expect(known(coin('week_selloff'))).toBe('💡 Worth knowing\n🔴 Coin fell 12.3% over five sessions to Sun 20 Dec, so far.');
      expect(known(coin('sharp_drop', { priorSession: '2026-12-18' }))).toBe('💡 Worth knowing\n🔴 Coin fell 6.1% so far from Fri 18 to Sun 20 Dec.');
      expect(known(coin('sharp_drop', { movingAt: undefined }))).toBe('💡 Worth knowing\n🔴 Coin fell 6.1% on Sun 20 Dec.');
      // A day still going and the same day done are not one fact.
      expect(known(coin('sharp_drop'), one('Alder', ['sharp_drop'], { session: '2026-12-20' }))).toBe('💡 Worth knowing\n🔴 Coin fell 6.1% so far on Sun 20 Dec.\n🔴 Alder fell 6.1% on Sun 20 Dec.');
    });

    it('never puts two names on one line when their moves are from different days', () => {
      const day = (label: string, flag: 'sharp_drop' | 'week_selloff', session: string) => one(label, [flag], { session });
      expect(known(day('Coin', 'sharp_drop', '2026-12-20'), day('Alder', 'sharp_drop', FRI), day('Birch', 'sharp_drop', FRI))).toBe('💡 Worth knowing\n🔴 Coin fell 6.1% on Sun 20 Dec.\n🔴 Alder fell 6.1%, Birch 6.1% on Fri 18 Dec.');
      expect(known(day('Alder', 'week_selloff', FRI), day('Birch', 'week_selloff', '2026-12-17'))).toBe('💡 Worth knowing\n🔴 Alder fell 12.3% over five sessions to Fri 18 Dec.\n🔴 Birch fell 12.3% over five sessions to Thu 17 Dec.');
    });

    it('says which way each move went, and over which days', () => {
      expect(known(one('Alder', ['week_selloff']), one('Birch', ['week_selloff'], { change5d: -10 }))).toContain('🔴 Alder fell 12.3%, Birch 10.0% over five sessions to Fri 18 Dec.');
      expect(known(one('Alder', ['week_rally'], { change5d: 14 }))).toContain('🟢 Alder rose 14.0% over five sessions to Fri 18 Dec.');
      expect(known(one('Alder', ['sharp_drop']))).toContain('🔴 Alder fell 6.1% on Fri 18 Dec.');
      // A coin with no bar for Saturday: its fall covers two days, so it is not the day's.
      const coin = one('Coin', ['sharp_drop'], { kind: 'crypto', session: '2026-12-20', priorSession: '2026-12-18' });
      expect(known(one('Alder', ['sharp_drop']), coin)).toContain('🔴 Alder fell 6.1% on Fri 18 Dec.\n🔴 Coin fell 6.1% from Fri 18 to Sun 20 Dec.');
      expect(known(one('VIX', ['stress'], { kind: 'volatility', last: 27.3 }))).toContain('Volatility at a stressed level: VIX 27.30, Fri 18 Dec.');
    });

    it('gives three facts at most, and four names to a fact', () => {
      const text = known(...['Alder', 'Birch', 'Cedar', 'Doum', 'Elm', 'Fir'].map((l) => one(l, ['bear_market'])), one('Gorse', ['week_selloff']), one('Hazel', ['sharp_drop']), one('Iris', ['correction']));
      expect(text.split('\n')).toHaveLength(4);
      expect(text).toContain('Alder, Birch, Cedar, Doum and 2 others.');
      expect(text).not.toContain('Iris');
    });

    it('is left out when there is nothing to know', () => {
      expect(known(one('Alder', ['three_month_high']))).toBe('');
    });
  });

  describe('setups turning up', () => {
    type Row = [symbol: string, name: string, was: string, before: number, is: string, now: number, close?: number];
    const setups = (rows: Row[], prior = true) => {
      const at = (symbol: string, candle_time: string, signal_status: string, signal_score: number, close: number) => ({ symbol, candle_time, signal_status, signal_score, raw_payload: { close } });
      const input = {
        ...monday(),
        holdings: [],
        watched: [],
        scans: rows.map(([symbol, , , , is, now, close = 103]) => at(symbol, '2026-12-18T20:30:00Z', is, now, close)),
        prior: prior ? rows.map(([symbol, , was, before]) => at(symbol, '2026-12-17T20:30:00Z', was, before, 100)) : [],
        companies: rows.map(([symbol, company_name]) => ({ symbol, company_name, industry: 'Software' })),
      };
      const told = note(input);
      const index = told.messages.findIndex((html) => html.includes('Setups turning up'));
      return { html: told.messages.join('\n\n'), text: part(words(input), 'Setups'), buttons: told.buttons[index]!, keys: told.keys[index]! };
    };
    const ROWS: Row[] = [
      ['AAA', 'Alder', 'watchlist_setup', 40, 'watchlist_setup', 65],
      ['BBB', 'Birch', 'watchlist_setup', 58, 'strong_setup', 66, 99],
      ['CCC', 'Cedar', 'no_setup', 38, 'strong_setup', 70],
      ['DDD', 'Doum', 'no_setup', 45, 'watchlist_setup', 60],
      ['EEE', 'Elm Networks Inc.', 'strong_setup', 70, 'watchlist_setup', 52],
      ['FFF', 'Fir Holdings', 'strong_setup', 68, 'watchlist_setup', 54],
      ['GGG', 'Gorse Corp', 'watchlist_setup', 60, 'no_setup', 50],
      ['HHH', 'Hazel', 'watchlist_setup', 55, 'watchlist_setup', 48],
      ['III', 'Iris', 'watchlist_setup', 51, 'no_setup', 49],
    ];

    it('gives the three largest rises, new strong ones first, and one line for what is losing strength', () => {
      expect(setups(ROWS).text).toBe(
        [
          '🎯 Setups turning up · Fri 18 Dec',
          '🟢 Cedar US$103.00 +3.0%',
          '   Score 38 to 70',
          '🔴 Birch US$99.00 -1.0%',
          '   Score 58 to 66',
          '🟢 Alder US$103.00 +3.0%',
          '   Score 40 to 65',
          'Losing strength: Elm, Fir, Gorse and 2 others',
          'See every name',
        ].join('\n'),
      );
    });

    it('opens the list that has every name, and ends by saying what a setup is and which prices the scores are from', () => {
      const { html } = setups(ROWS);
      expect(html).toContain(`<a href="${APP}/radar">See every name</a>`);
      expect(visibleText(html)).toMatch(/\n\nA setup is a beaten-down share starting to turn up\.\nIt is not a forecast\.\n\nScores here are from hourly prices\./);
    });

    it('counts a company with two classes of share once', () => {
      const two: Row[] = [['AAA', 'Alder Class A', 'no_setup', 40, 'strong_setup', 70], ['AAB', 'Alder Class C', 'no_setup', 40, 'strong_setup', 69], ...ROWS.slice(1, 4)];
      expect(setups(two).text.match(/Alder/g)).toHaveLength(1);
      expect(setups(two).text.match(/Score/g)).toHaveLength(3);
    });

    it('says so when none rose, and never says it of a scan with nothing to compare', () => {
      const still = ROWS.map(([symbol, name]): Row => [symbol, name, 'watchlist_setup', 55, 'watchlist_setup', 56]);
      expect(setups(still).text).toContain('No setup rose by 5 points or more.');
      expect(setups(still).text).not.toContain('Losing strength');
      expect(setups(still, false).text).toContain('No earlier scan to compare with.');
      expect(setups(still, false).text).not.toContain('No setup rose');
    });

    it('opens the first share, a try with pretend money, every name and Home, and links each name to its page', () => {
      const { html, buttons } = setups(ROWS);
      expect(buttons).toEqual([
        [{ text: "See Cedar's evidence", url: `${APP}/tickers/CCC` }, { text: 'Try with pretend money', url: `${APP}/test-an-idea?symbol=CCC` }],
        [{ text: 'See every name', url: `${APP}/radar` }, { text: 'Open Lyra', url: `${APP}/` }],
      ]);
      expect(html).toContain(`<b><a href="${APP}/tickers/BBB">Birch</a></b>`);
      expect(html).toContain(`Losing strength: <a href="${APP}/tickers/EEE">Elm</a>`);
    });

    it('has no button about one share when none is turning up, and names a long one by its ticker', () => {
      const still = ROWS.map(([symbol, name]): Row => [symbol, name, 'watchlist_setup', 55, 'watchlist_setup', 56]);
      expect(setups(still).buttons).toEqual([[{ text: 'See every name', url: `${APP}/radar` }, { text: 'Open Lyra', url: `${APP}/` }]]);
      const long = ROWS.map((row): Row => (row[0] === 'CCC' ? ['CCC', 'Cedarwood Semiconductor', ...row.slice(2)] as Row : row));
      expect(setups(long).buttons[0]![0]!.text).toBe("See CCC's evidence");
    });

    it('records the setups it named, so a later read can say how they did', () => {
      expect(setups(ROWS).keys).toEqual(expect.arrayContaining(['setup/CCC', 'setup/BBB', 'setup/AAA']));
      expect(setups(ROWS).keys).not.toContain('setup/EEE');
    });
  });

  it('tells how the last three did under the setups, the falls too, with the day they were shown', () => {
    const shown = '2026-12-17';
    const lastThree = { shares: [{ symbol: 'KSTL', change: 2.14, shown }, { symbol: 'NVRB', change: -1.4, shown }, { symbol: 'ORDV', change: 0.01, shown }], market: 0.62, key: 'did/2026-12-18' };
    const did = (more: object = {}) => part(words({ ...monday(), lastThree: { ...lastThree, ...more } }), '🔁');
    expect(did()).toBe('🔁 How the last three did · shown Thu 17 Dec\n🟢 Kestrel Micro +2.1%\n🔴 Norvale Robotics -1.4%\n➖ Orrin Devices 0.0%\nFrom the first close after you saw them.\nS&P 500 +0.6%.');
    // From two mornings, each row has its day, and the market only when they cover the same ones.
    const two = [lastThree.shares[0], { ...lastThree.shares[1], shown: '2026-12-16' }];
    expect(did({ shares: two, market: null })).toBe('🔁 How the last two did\n🟢 Kestrel Micro +2.1%, shown Thu 17 Dec\n🔴 Norvale Robotics -1.4%, shown Wed 16 Dec\nFrom the first close after you saw them.');
    expect(did({ shares: lastThree.shares.slice(0, 1) })).toBe('🔁 How the last one did · shown Thu 17 Dec\n🟢 Kestrel Micro +2.1%\nFrom the first close after you saw it.\nS&P 500 +0.6%.');
    // One that cannot be measured keeps its row. With none measured, the three are still named and the market is not.
    const unread = lastThree.shares.map((s, i) => (i === 2 ? { ...s, change: null } : s));
    expect(did({ shares: unread })).toBe('🔁 How the last three did · shown Thu 17 Dec\n🟢 Kestrel Micro +2.1%\n🔴 Norvale Robotics -1.4%\n➖ Orrin Devices, no price read\nFrom the first close after you saw them.\nS&P 500 +0.6%.');
    expect(did({ shares: lastThree.shares.map((s) => ({ ...s, change: null })), market: null })).toBe('🔁 How the last three did · shown Thu 17 Dec\n➖ Kestrel Micro, no price read\n➖ Norvale Robotics, no price read\n➖ Orrin Devices, no price read\nFrom the first close after you saw them.');
    expect(did({ shares: [{ ...two[0]!, change: null }, two[1]!], market: null })).toContain('➖ Kestrel Micro, no price read, shown Thu 17 Dec');
    const told = note({ ...monday(), lastThree });
    const order = markers(visibleText(told.messages.join('\n\n')));
    expect(order.indexOf('🔁')).toBe(order.indexOf('🎯') + 1);
    expect(told.keys.flat()).toContain('did/2026-12-18');
    expect(words(monday())).not.toContain('🔁');
  });

  describe('IPOs', () => {
    const ipo = (name: string, date: string, more: object = {}) => ({ symbol: 'QRYL', name, date, offerPrice: 0, ...more });
    const last = ipo('Football Manager SPAC Corp.', '2026-12-04', { symbol: 'FBLLU', offerPrice: 10 });
    const told = (listings: MorningInputs['listings']) => note({ ...monday(), listings }).messages.join('\n\n').split('\n\n').find((p) => p.startsWith('🆕'))!;

    it('says that none has a date, and names the last one that listed', () => {
      expect(visibleText(told({ due: [], last }))).toBe("🆕 IPOs\nNo US listing on Lyra's calendar has a date yet.\nSome appear only the day before.\nLast one: Football Manager SPAC, Fri 4 Dec\nSee all IPOs");
      expect(told({ due: [], last })).toContain(`<a href="${APP}/ipos/FBLLU">Football Manager SPAC</a>`);
      expect(told({ due: [], last })).toContain(`<a href="${APP}/ipos">See all IPOs</a>`);
      expect(visibleText(told({ due: [], last: null }))).not.toContain('Last one');
    });

    it('names the next three with their day, and their price when it is known', () => {
      const due = [ipo('Quarry Labs, Inc.', '2026-12-22', { offerPrice: 18 }), ipo('Harrow Grid', '2026-12-23', { offerPrice: 14, offerPriceHigh: 16 }), ipo('Tallow Systems', '2027-01-08'), ipo('Orrin Devices', '2027-01-09')];
      expect(visibleText(told({ due, last }))).toBe('🆕 IPOs\n• Quarry Labs, Tue 22 Dec, US$18.00\n• Harrow Grid, Wed 23 Dec, US$14.00 - US$16.00\n• Tallow Systems, Fri 8 Jan\nSee all IPOs');
    });

    it.each([[{ due: null, last }], [undefined]])('never says that none is due when the calendar could not be read', (listings) => {
      expect(visibleText(told(listings))).toBe("🆕 IPOs\nLyra's IPO calendar could not be read.\nSee all IPOs");
    });
  });

  it('marks a rise green and a fall red, and keeps no triangle', () => {
    const text = words(monday());
    expect(text).toContain('🟢 Pennyworth Labs (PNNY) +14.2%');
    expect(text).toContain('🔴 Tallow Systems (TLWS) -11.6%');
    expect(text).not.toMatch(/[🔺🔻]/u);
  });

  it('says once, in each message that prints a score, which prices the scores are from', () => {
    const line = "Scores here are from hourly prices.\nThe app's score uses daily prices, so the two can differ.";
    const base = monday();
    const [seed] = base.scans;
    const symbols = Array.from({ length: 140 }, (_, i) => `H${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    const { messages } = note({ ...base, holdings: symbols, scans: [...base.scans, ...symbols.map((symbol) => ({ ...seed!, symbol }))] });
    expect(messages.length).toBeGreaterThan(2);
    const texts = messages.map((html) => visibleText(html));
    for (const text of texts) {
      expect(text.split(line)).toHaveLength(/ · score \d|^ +Score \d/m.test(text) ? 2 : 1);
      expect(text.length).toBeLessThanOrEqual(NOTE_CHARS);
    }
    expect(texts.filter((text) => text.includes(line)).length).toBeGreaterThan(1);
  });

  it('never cuts a holding: a long list runs on into another message, each within Telegram’s limit', () => {
    const symbols = Array.from({ length: 50 }, (_, i) => `H${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    const input = { ...monday(), holdings: symbols, prices: new Map(symbols.map((s, i) => share(s, 10 + i, i % 3, 1))), companies: symbols.map((symbol) => ({ symbol, company_name: `${symbol} Company With A Long Name`, industry: 'Semiconductor Equipment' })) };
    const { messages, keys } = note(input);
    expect(messages.length).toBeGreaterThan(2);
    expect(keys).toHaveLength(messages.length);
    for (const html of messages) expect(visibleText(html).length).toBeLessThanOrEqual(NOTE_CHARS);
    const text = messages.join('\n');
    for (const s of symbols) expect(text.split(`(${s})`)).toHaveLength(2);
    expect(visibleText(messages[1]!).split('\n')[0]).toBe(`☀️ Lyra morning read · Mon 21 Dec · 2 of ${messages.length}`);
    expect(visibleText(messages[1]!)).toContain('💼 Your names');
    // The way to the full read and the footer come once, at the end.
    expect(text.match(/Open the full read/g)).toHaveLength(1);
    expect(messages.at(-1)).toContain('Open the full read');
  });

  it('is one message on a quiet day, and says that nothing is new and nothing is due', () => {
    const { messages } = note(quiet(board(FRI)));
    expect(messages).toHaveLength(1);
    expect(visibleText(messages[0]!)).toContain('In the news\nNothing new since yesterday.');
    expect(visibleText(messages[0]!)).toContain('• Today: nothing on the calendars Lyra reads');
  });

  it('puts what is due today first, and says whose results they are', () => {
    const input = { ...monday(), earnings: [{ symbol: 'BWCL', date: DATE, source: null }, { symbol: 'ORDV', date: DATE, source: null }] };
    expect(part(words(input), 'Coming up')).toContain('🗓️ Coming up\n• Today: Brightwater Cloud results, yours\n• Today: 1 other company Lyra follows reports\n');
  });

  describe('with the rows workers/stock_scanner/macro_calendar.py stores', () => {
    const RBA = 'RBA board meeting schedule';
    const row = (event_date: string, title: string, importance: string, source_name = RBA) => ({ event_date, title, importance, source_name });
    const calendar = [
      row('2027-01-27', 'FOMC rate decision (2:00pm ET)', 'high', 'Federal Reserve FOMC calendar'),
      row('2027-02-09', 'RBA Monetary Policy Decision (2:30pm Sydney)', 'high'),
      row('2027-02-10', 'RBA Chart Pack release (11:30am Sydney)', 'medium'),
      row('2027-02-23', 'RBA Board Minutes (11:30am Sydney)', 'medium'),
    ];
    const due = (date: string) => part(words({ ...quiet(board(FRI)), calendar }, eightAm(date), date), 'Coming up');

    it('tells the RBA decision once, on the way to it and on its day', () => {
      for (const date of ['2027-01-26', '2027-02-08']) expect(due(date).match(/RBA .*decision[^·]*(?= ·)/g)).toEqual(['RBA cash rate decision, 2:30pm']);
      expect(due('2027-02-09')).toContain('• Today: RBA cash rate decision, 2:30pm · RBA');
      expect(due('2027-02-09').match(/decision/g)).toHaveLength(1);
    });

    it('tells the minutes and the chart pack, and never calls their day empty', () => {
      expect(due('2027-02-10')).toContain('• Today: RBA Chart Pack release, 11:30am · RBA');
      expect(due('2027-02-23')).toContain('• Today: RBA Board Minutes, 11:30am · RBA');
      for (const date of ['2027-02-10', '2027-02-23']) expect(due(date)).not.toContain('nothing on the calendars');
    });

    it('gives the Fed’s decision its day and time in Sydney, and drops it once it is past', () => {
      expect(due('2027-01-27')).toContain('• Thu 28 Jan: US Fed rate decision, 6am · Federal Reserve');
      expect(due('2027-01-28')).not.toContain('Fed');
      // New York on summer time, Sydney on standard time: the same rule, another gap.
      expect(calendarLine(row('2027-06-16', 'FOMC rate decision (2:00pm ET)', 'high', 'Federal Reserve FOMC calendar'))).toMatchObject({ on: '2027-06-17', text: 'US Fed rate decision, 4am · Federal Reserve' });
    });

    it('never calls the day empty when a calendar could not be read', () => {
      for (const unread of [{ calendarUnread: true }, { earningsUnread: true }]) {
        const text = part(words({ ...quiet(board(FRI)), ...unread }), 'Coming up');
        expect(text).toContain('A calendar could not be read, so something may be missing here');
        expect(text).not.toContain('nothing on the calendars');
      }
    });
  });

  it('tells a story once, and not again on a later morning', () => {
    const base = monday();
    const url = 'https://news.example.test/orrin';
    const largeCaps = [{ ...base.largeCaps![0]!, news: { text: 'Orrin Devices to buy a sensor business for US$420M', source: 'Example Wire', url, at: new Date(MON - 12 * HOUR).toISOString() } }];
    const first = note({ ...base, largeCaps });
    expect(first.messages.join('').split(url)).toHaveLength(2);
    const later = words({ ...base, largeCaps, previous: new Set(first.keys.flat()) });
    expect(later).not.toMatch(/sensor business|five-year supply deal|Quarry Labs|Harrow Grid/);
    // The figures are told every morning.
    expect(later).toContain('US$52.40');
  });

  it('gives the Australian figures with their month, and leaves out one that was not read', () => {
    const figure = (id: string, value: number, period: string, provenance = 'live') => ({ id, value, period, provenance }) as unknown as EconomyIndicator;
    const economy = [figure('cashRate', 3.6, '2026-11'), figure('cpi', NaN, '', 'unavailable'), figure('unemployment', 4.3, '2026-11'), figure('wages', 3.4, '2026-Q3')];
    expect(part(words({ ...monday(), economy }), 'Australian economy')).toBe('📈 Australian economy, latest figures\nCash rate 3.60% (Nov)\nUnemployment 4.3% (Nov) · wages 3.4% a year (Sep quarter)');
  });

  it('leaves out what the reader muted', () => {
    const text = words({ ...monday(), mutedSymbols: ['KSTL', 'PNNY'] });
    expect(text).not.toMatch(/Kestrel|KSTL|Pennyworth/);
    expect(text).toContain('Brightwater Cloud');
  });

  it('says when the world markets could not be read, and still gives the reader’s own names', () => {
    const text = words({ ...monday(), world: null });
    expect(text).toContain('World markets could not be read, so their sections are missing.');
    expect(text).toContain('US$52.40');
    expect(composeMorning(DATE, MON, quiet(null), APP)).toBeNull();
  });

  it('never prints a gap in the data, a long dash or advice', () => {
    for (const input of [monday(), quiet(board(FRI)), { ...monday(), world: null }, { ...monday(), scans: [], prior: [] }]) {
      const text = words(input);
      expect(text).not.toMatch(/undefined|NaN|null|n\/a|[\u2013\u2014]/);
      expect(text.replace(/In the news[\s\S]*/, '')).not.toMatch(/\b(buy|sell|should|must|opportunity|recommend\w*)\b/i);
    }
  });
});
