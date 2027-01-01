import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseLike } from '@/lib/subscribe-store';
import config from '../../../../vercel.json';
import { BAR_GRACE_MS, checkScanIsCurrent, LATE_AFTER_MS, NOTED_ROW, SENDING_ROW, TOLD_ROW } from '../scan-late';

const HOUR = 3_600_000;
const NEXT_START = 10 * 60_000;
const TUESDAY = Date.parse('2026-12-22T17:00:00Z'); // noon in New York, a trading day
const SATURDAY = Date.parse('2026-12-19T17:00:00Z');
const CHRISTMAS = Date.parse('2026-12-25T17:00:00Z'); // a Friday, and the US market is shut

type Row = { claim_hash: string; state: string; claimed_at: string };
type Fault = 'none' | 'runs_refused' | 'runs_never' | 'marks_refused' | 'insert_never_answers' | 'record_never_answers' | 'record_lost';

/** The two tables the check uses: the scan's runs, and read_claims with its primary key. */
function database(finishedAt: number | null) {
  const db = { finishedAt, fault: 'none' as Fault, rows: new Map<string, Row>(), tables: [] as string[] };
  const runs = () => {
    const answer = () => {
      if (db.fault === 'runs_never') return new Promise(() => {});
      if (db.fault === 'runs_refused') return Promise.resolve({ data: null, error: { code: '57014' } });
      return Promise.resolve({ data: db.finishedAt === null ? [] : [{ finished_at: new Date(db.finishedAt).toISOString() }], error: null });
    };
    const chain: Record<string, () => unknown> = { select: () => chain, eq: () => chain, not: () => chain, order: () => chain, limit: answer };
    return chain;
  };
  const claims = () => ({
    select: () => ({
      eq: (_key: string, hash: string) => ({
        limit: async () => ({ data: [...db.rows.values()].filter((row) => row.claim_hash === hash).map(({ state }) => ({ state })), error: null }),
      }),
    }),
    upsert: (row: Row) => {
      if (db.fault === 'record_lost') return Promise.resolve({ error: { code: '57014' } });
      db.rows.set(row.claim_hash, { ...row });
      return db.fault === 'record_never_answers' ? new Promise(() => {}) : Promise.resolve({ error: null });
    },
    insert: (row: Row) => {
      if (db.fault === 'marks_refused') return Promise.resolve({ error: { code: '57014' } });
      if (db.rows.has(row.claim_hash)) return Promise.resolve({ error: { code: '23505' } });
      db.rows.set(row.claim_hash, { ...row });
      return db.fault === 'insert_never_answers' ? new Promise(() => {}) : Promise.resolve({ error: null });
    },
    update: (change: Partial<Row>) => {
      const wanted: Array<(row: Row) => boolean> = [];
      const run = () => {
        if (db.fault === 'marks_refused') return { data: null, error: { code: '57014' } };
        const hit = [...db.rows.values()].filter((row) => wanted.every((fits) => fits(row)));
        hit.forEach((row) => Object.assign(row, change));
        return { data: hit.map((row) => ({ claim_hash: row.claim_hash })), error: null };
      };
      const chain: Record<string, unknown> = {
        eq: (key: keyof Row, value: string) => {
          wanted.push((row) => row[key] === value);
          return chain;
        },
        lt: (key: keyof Row, value: string) => {
          wanted.push((row) => row[key] < value);
          return chain;
        },
        select: () => Promise.resolve(run()),
      };
      return chain;
    },
  });
  const client = {
    from: (table: string) => {
      db.tables.push(table);
      if (table === 'stock_scanner_runs') return runs();
      if (table === 'read_claims') return claims();
      throw new Error(`unexpected table ${table}`);
    },
  } as unknown as SupabaseLike;
  return { db, client };
}

const send = vi.fn();
const messages = () => send.mock.calls.map(([url, init]) => ({ url: String(url), ...(JSON.parse(init.body) as { chat_id: string; text: string; disable_notification?: boolean }) }));

beforeEach(() => {
  vi.stubEnv('OPS_TELEGRAM_BOT_TOKEN', 'ops-token');
  vi.stubEnv('OPS_TELEGRAM_CHAT_ID', '1');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'readers-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', '2');
  send.mockReset();
  send.mockImplementation(async () => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a scan that stops', () => {
  it('tells the owner once, then once more when scans are back, and again for the next outage', async () => {
    const { db, client } = database(TUESDAY - 4 * HOUR);
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('told_late');
    expect(await checkScanIsCurrent(client, TUESDAY + 10 * 60_000)).toBe('already_told');
    expect(await checkScanIsCurrent(client, TUESDAY + 24 * HOUR)).toBe('already_told');
    expect(messages()).toHaveLength(1);
    expect(messages()[0]?.text).toContain('no scan has finished since Wed, 23 Dec, 12:00 am Sydney time');
    expect(messages()[0]?.text).toContain('Sydney time');

    db.finishedAt = TUESDAY + 25 * HOUR;
    expect(await checkScanIsCurrent(client, TUESDAY + 25.5 * HOUR)).toBe('told_back');
    expect(await checkScanIsCurrent(client, TUESDAY + 25.6 * HOUR)).toBe('current');
    expect(messages()).toHaveLength(2);
    expect(messages()[1]?.text).toContain('scans are back');

    expect(await checkScanIsCurrent(client, TUESDAY + 30 * HOUR)).toBe('told_late');
    expect(messages()).toHaveLength(3);
    expect([...db.rows.keys()].sort()).toEqual([SENDING_ROW, TOLD_ROW].sort());
  });

  it('writes to the ops chat with the ops bot, never to the chat or the bot readers use', async () => {
    const { client } = database(TUESDAY - 4 * HOUR);
    await checkScanIsCurrent(client, TUESDAY);
    expect(messages()).toEqual([expect.objectContaining({ url: 'https://api.telegram.org/botops-token/sendMessage', chat_id: '1' })]);
  });

  it('is late only past the limit', async () => {
    const { db, client } = database(TUESDAY - LATE_AFTER_MS);
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('current');
    db.finishedAt = TUESDAY - LATE_AFTER_MS - 1;
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('told_late');
  });

  it('sends one message when two starts ask at the same time', async () => {
    const { client } = database(TUESDAY - 4 * HOUR);
    const both = await Promise.all([checkScanIsCurrent(client, TUESDAY), checkScanIsCurrent(client, TUESDAY + 1)]);
    expect(both.sort()).toEqual(['not_sent', 'told_late']);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('the silent check at night', () => {
  const night = { silent: true };
  const sounds = () => messages().map((message) => !message.disable_notification);

  it('says it once without a sound, and the morning check still sounds', async () => {
    const { db, client } = database(TUESDAY - 4 * HOUR);
    expect(await checkScanIsCurrent(client, TUESDAY, night)).toBe('told_late');
    expect(await checkScanIsCurrent(client, TUESDAY + HOUR / 2, night)).toBe('already_told');
    expect(db.rows.has(TOLD_ROW)).toBe(false);
    expect(await checkScanIsCurrent(client, TUESDAY + 4 * HOUR)).toBe('told_late');
    expect(await checkScanIsCurrent(client, TUESDAY + 4 * HOUR + NEXT_START)).toBe('already_told');
    expect(await checkScanIsCurrent(client, TUESDAY + 24 * HOUR, night)).toBe('already_told');
    expect(sounds()).toEqual([false, true]);

    // One message ends it, and the next outage starts afresh at night.
    db.finishedAt = TUESDAY + 25 * HOUR;
    expect(await checkScanIsCurrent(client, TUESDAY + 25.5 * HOUR)).toBe('told_back');
    expect(await checkScanIsCurrent(client, TUESDAY + 25.6 * HOUR, night)).toBe('current');
    expect(await checkScanIsCurrent(client, TUESDAY + 29 * HOUR, night)).toBe('told_late');
    expect(sounds()).toEqual([false, true, true, false]);
    expect([...db.rows.keys()].sort()).toEqual([NOTED_ROW, SENDING_ROW, TOLD_ROW].sort());
  });

  it('makes no sound in the morning for one that ended in the night', async () => {
    const { db, client } = database(TUESDAY - 4 * HOUR);
    await checkScanIsCurrent(client, TUESDAY, night);
    db.finishedAt = TUESDAY + 1.6 * HOUR; // after the bar that was due at 18:30
    expect(await checkScanIsCurrent(client, TUESDAY + 2 * HOUR)).toBe('told_back');
    expect(await checkScanIsCurrent(client, TUESDAY + 2 * HOUR + NEXT_START)).toBe('current');
    expect(sounds()).toEqual([false, false]);
  });

  it('says nothing at night when it was already told with a sound', async () => {
    const { client } = database(TUESDAY - 4 * HOUR);
    await checkScanIsCurrent(client, TUESDAY);
    expect(await checkScanIsCurrent(client, TUESDAY + NEXT_START, night)).toBe('already_told');
    expect(sounds()).toEqual([true]);
  });
});

describe('a bar that is due', () => {
  const night = { silent: true };
  const at = (time: string) => Date.parse(`2026-12-22T${time}:00Z`); // the US market is open 14:30 to 21:00

  it('is noted once no scan has finished since, well before three hours', async () => {
    const { client } = database(at('15:24')); // the first bar is due at 15:30
    expect(await checkScanIsCurrent(client, at('15:35'), night)).toBe('current');
    expect(await checkScanIsCurrent(client, at('16:05'), night)).toBe('told_late');
    expect(await checkScanIsCurrent(client, at('16:35'), night)).toBe('already_told');
    expect(messages().map((message) => message.disable_notification)).toEqual([true]);
  });

  it('says nothing when a scan finished after it, or by the longest wait seen', async () => {
    expect(await checkScanIsCurrent(database(at('15:31')).client, at('16:05'), night)).toBe('current');
    const { db, client } = database(at('15:29'));
    expect(await checkScanIsCurrent(client, at('15:35'), night)).toBe('current');
    db.finishedAt = at('15:59');
    expect(await checkScanIsCurrent(client, at('16:05'), night)).toBe('current');
    expect(send).not.toHaveBeenCalled();
  });

  it('is called back, without a sound, when one start was skipped and the next one finished', async () => {
    const { db, client } = database(at('15:24'));
    expect(await checkScanIsCurrent(client, at('16:05'), night)).toBe('told_late');
    db.finishedAt = at('16:24');
    expect(await checkScanIsCurrent(client, at('16:35'), night)).toBe('told_back');
    db.finishedAt = at('16:54');
    expect(await checkScanIsCurrent(client, at('17:05'), night)).toBe('current');
    expect(messages().map((message) => message.disable_notification)).toEqual([true, true]);
  });

  it('makes no sound at 8am for one skipped start, and does not call it back early', async () => {
    const { db, client } = database(at('20:24'));
    expect(await checkScanIsCurrent(client, at('21:05'), night)).toBe('told_late');
    expect(await checkScanIsCurrent(client, at('21:10'))).toBe('already_told');
    db.finishedAt = at('21:24');
    expect(await checkScanIsCurrent(client, at('21:35'), night)).toBe('told_back');
    expect(messages().map((message) => message.disable_notification)).toEqual([true, true]);
  });

  it('still sounds the same morning when scans have really stopped', async () => {
    const { client } = database(at('20:24'));
    expect(await checkScanIsCurrent(client, at('21:05'), night)).toBe('told_late');
    expect(await checkScanIsCurrent(client, at('22:00'))).toBe('told_late');
    expect(messages().map((message) => !message.disable_notification)).toEqual([false, true]);
  });

  it('is asked just after the wait is over, and never just before', () => {
    const { schedule } = config.crons.find((cron) => cron.path === '/api/notifications/scan-watch')!;
    const sinceDue = schedule.split(' ')[0].split(',').map((minute) => (Number(minute) + 30) % 60);
    expect(Math.min(...sinceDue.filter((minutes) => minutes * 60_000 >= BAR_GRACE_MS))).toBe(35);
  });

  it('counts the last bar of a full day and of a short one', async () => {
    expect(await checkScanIsCurrent(database(at('21:20')).client, at('22:55'), night)).toBe('told_late');
    const christmasEve = (time: string) => Date.parse(`2026-12-24T${time}:00Z`); // shuts at 18:00
    expect(await checkScanIsCurrent(database(christmasEve('18:20')).client, christmasEve('19:55'), night)).toBe('told_late');
    expect(await checkScanIsCurrent(database(christmasEve('18:40')).client, christmasEve('20:55'), night)).toBe('current');
  });

  it('is not called back by a morning check while the bar is still unread', async () => {
    const { db, client } = database(at('19:05'));
    expect(await checkScanIsCurrent(client, at('20:55'), night)).toBe('told_late');
    expect(await checkScanIsCurrent(client, at('21:00'))).toBe('told_late');
    db.finishedAt = at('21:05');
    expect(await checkScanIsCurrent(client, at('21:10'))).toBe('told_back');
    expect(messages().map((message) => !message.disable_notification)).toEqual([false, true, true]);
  });

  it('leaves a daytime check with nothing noted on three hours', async () => {
    expect(await checkScanIsCurrent(database(at('19:05')).client, at('21:00'))).toBe('current');
  });
});

describe('days the US market is shut', () => {
  it.each([{ day: 'a Saturday', now: SATURDAY }, { day: 'a holiday', now: CHRISTMAS }])('never rings on $day', async ({ now }) => {
    const { db, client } = database(now - 20 * HOUR);
    expect(await checkScanIsCurrent(client, now)).toBe('closed_day');
    expect(send).not.toHaveBeenCalled();
    expect(db.rows.size).toBe(0);
  });

  it('goes by the day in New York: Saturday morning in Sydney is still Friday there', async () => {
    const now = Date.parse('2026-12-18T21:00:00Z');
    expect(await checkScanIsCurrent(database(now - 4 * HOUR).client, now)).toBe('told_late');
  });

  it('rings on the next trading day when scans are still missing', async () => {
    const { client } = database(SATURDAY - 2 * HOUR);
    expect(await checkScanIsCurrent(client, SATURDAY + 24 * HOUR)).toBe('closed_day');
    expect(await checkScanIsCurrent(client, SATURDAY + 48 * HOUR)).toBe('told_late');
  });
});

describe('when something is missing or fails', () => {
  it.each(['OPS_TELEGRAM_BOT_TOKEN', 'OPS_TELEGRAM_CHAT_ID'])('does nothing at all without %s', async (name) => {
    vi.stubEnv(name, ' ');
    const { db, client } = database(TUESDAY - 4 * HOUR);
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('off');
    expect(db.tables).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('tries again at the next start when Telegram did not take the message', async () => {
    const { db, client } = database(TUESDAY - 4 * HOUR);
    send.mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('not_sent');
    expect(db.rows.has(TOLD_ROW)).toBe(false);
    send.mockRejectedValueOnce(new Error('network'));
    expect(await checkScanIsCurrent(client, TUESDAY + NEXT_START)).toBe('not_sent');
    expect(db.rows.has(TOLD_ROW)).toBe(false);
    expect(await checkScanIsCurrent(client, TUESDAY + 2 * NEXT_START)).toBe('told_late');

    db.finishedAt = TUESDAY + HOUR;
    send.mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    expect(await checkScanIsCurrent(client, TUESDAY + HOUR)).toBe('not_sent');
    expect(await checkScanIsCurrent(client, TUESDAY + HOUR + NEXT_START)).toBe('told_back');
  });

  it('stays quiet when the runs cannot be read, or there are none', async () => {
    const { db, client } = database(TUESDAY - 4 * HOUR);
    db.fault = 'runs_refused';
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('unknown');
    expect(await checkScanIsCurrent(database(null).client, TUESDAY)).toBe('unknown');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing it could not mark, so it cannot ring at every start', async () => {
    const { db, client } = database(TUESDAY - 4 * HOUR);
    db.fault = 'marks_refused';
    expect(await checkScanIsCurrent(client, TUESDAY)).toBe('not_sent');
    expect(send).not.toHaveBeenCalled();
  });

  it('gives up on a database that never answers', async () => {
    vi.useFakeTimers();
    const { db, client } = database(TUESDAY - 4 * HOUR);
    db.fault = 'runs_never';
    const check = checkScanIsCurrent(client, TUESDAY);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await check).toBe('unknown');
  });

  it('does not lose the outage when a write lands after the check gave up on it', async () => {
    vi.useFakeTimers();
    const { db, client } = database(TUESDAY - 4 * HOUR);
    db.fault = 'insert_never_answers';
    const check = checkScanIsCurrent(client, TUESDAY);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await check).toBe('unknown');
    expect(send).not.toHaveBeenCalled();
    expect([...db.rows.keys()]).toEqual([SENDING_ROW]);
    db.fault = 'none';
    expect(await checkScanIsCurrent(client, TUESDAY + NEXT_START)).toBe('told_late');
  });

  it('counts a message as sent when its record is slow, and repeats it when the record is lost', async () => {
    vi.useFakeTimers();
    const slow = database(TUESDAY - 4 * HOUR);
    slow.db.fault = 'record_never_answers';
    const check = checkScanIsCurrent(slow.client, TUESDAY);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await check).toBe('told_late');
    expect(await checkScanIsCurrent(slow.client, TUESDAY + NEXT_START)).toBe('already_told');

    const lost = database(TUESDAY - 4 * HOUR);
    lost.db.fault = 'record_lost';
    expect(await checkScanIsCurrent(lost.client, TUESDAY)).toBe('told_late');
    expect(await checkScanIsCurrent(lost.client, TUESDAY + NEXT_START)).toBe('told_late');
  });
});
