/** A friends' read that stops says which step it stopped at, in fixed words, and nothing about who or what. */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ read: null as null | ((io: { step?: (step: string) => void }) => Promise<unknown>) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null, createSupabaseServiceClient: () => null }));
// The goal message's picture is drawn with a package these tests have no use for.
vi.mock('@/lib/circle/goal-picture', () => ({ drawGoalPicture: async () => null }));
vi.mock('@/lib/circle/broadcast', async (actual) => {
  const real = await actual<typeof import('../broadcast')>();
  return {
    ...real,
    sendCircleRead: (...args: Parameters<typeof real.sendCircleRead>) => (app.read ? app.read(args[2] as never) : real.sendCircleRead(...args)),
  };
});

import { POST } from '@/app/api/circle/broadcast/route';
import { SIGNATURE_HEADER, signatureHeader } from '@/lib/updates/publish-auth';
import { buildWorldSnapshot, type DailyBars } from '@/lib/world/compute';
import { sendCircleRead, type BroadcastIo, type ReadStep } from '../broadcast';
import { CircleStoreUnreachable, type CircleMember } from '../store';

const SECRET = 'a-made-up-secret-of-over-32-characters';
/** 9am on a Wednesday in Sydney: after the morning read's time. */
const NOW_MS = Date.parse('2026-11-17T22:00:00Z');

beforeEach(() => {
  app.read = null;
  for (const key of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) vi.stubEnv(key, '');
  vi.stubEnv('UPDATES_PUBLISH_SECRET', SECRET);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'made-up');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://store.lyra.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'made-up');
  vi.stubGlobal('fetch', async () => { throw new Error('nothing here may reach the network'); });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the step a friends read stops at', () => {
  const member = { chatId: '1001', name: 'Sam', role: 'member', joinedAt: '2026-11-01T00:00:00Z', topics: [], holdings: [], reads: { morning: true, evening: true }, paused: false } as CircleMember;
  const start = Date.parse('2026-07-01T01:00:00Z') / 1000;
  const closes = Array.from({ length: 80 }, (_, day) => 100 + (day % 5));
  const bars: DailyBars = { closes, times: closes.map((_, day) => start + day * 86_400), timezone: 'Asia/Tokyo', period: null };
  const symbols = ['^N225', '^KS11', '^HSI', '000001.SS', '^TWII', '2330.TW', '005930.KS', '000660.KS', '8035.T', '6857.T', '0700.HK', '^STOXX', '^GDAXI', '^FTSE', 'ASML.AS', 'SAP.DE', '^GSPC', '^NDX', '^SOX', 'XLK', '^AXJO', '^VIX'];
  const board = buildWorldSnapshot(new Map(symbols.map((symbol) => [symbol, bars])), NOW_MS);

  /** Runs one read with one thing broken, and gives back every step it told. */
  async function stopsAt(broken: string): Promise<{ steps: ReadStep[]; sent: number }> {
    const steps: ReadStep[] = [];
    let sent = 0;
    const answers: Record<string, unknown> = { isClaimed: false, members: [member], getMember: member, ownerIds: [], lastRead: null, claimOnce: true };
    const store = new Proxy({}, {
      get: (_, name: string) => async (key?: string) => {
        if (name === broken || (name === 'claimOnce' && key?.startsWith(broken))) throw new CircleStoreUnreachable();
        return answers[name];
      },
    });
    const io = {
      store, step: (step: ReadStep) => void steps.push(step),
      destinationSlots: { reserve: async () => 'ticket', release: async () => {} },
      send: async () => { sent += 1; if (broken === 'send') throw new Error('broken'); return { status: 'sent' }; },
      snapshot: async () => { if (broken === 'snapshot') throw new Error('broken'); return board; },
      headlines: async () => [], ipos: async () => [], holdings: async () => [], writer: { ready: () => false, write: async () => null },
      circleOn: true, groupChatId: null, updatesUrl: null,
    } as unknown as BroadcastIo;
    await expect(sendCircleRead('morning', NOW_MS, io)).rejects.toThrow();
    return { steps, sent };
  }

  it.each([
    ['isClaimed', 'check_if_sent', 0],
    ['members', 'list_members', 0],
    ['ownerIds', 'list_owners', 0],
    ['snapshot', 'read_markets', 0],
    ['saveLastRead', 'keep_read', 0],
    ['read:', 'claim_copy', 0],
    ['send', 'send_copy', 1],
    ['read-done:', 'mark_read_sent', 1],
  ])('with %s broken is %s', async (broken, step, copies) => {
    const { steps, sent } = await stopsAt(broken);
    expect(steps.at(-1)).toBe(step);
    if (broken === 'members') expect(steps).not.toContain('claim_copy');
    expect(sent).toBe(copies);
  });
});

function signedRead(options: { audience?: 'accounts' | 'goal'; rehearsal?: boolean } = {}) {
  const body = JSON.stringify({ kind: 'morning', ...options });
  return POST(new NextRequest('http://lyra.test/api/circle/broadcast', { method: 'POST', body, headers: { [SIGNATURE_HEADER]: signatureHeader(SECRET, Math.floor(Date.now() / 1000), body) } }));
}

describe('what the route says about a read that stopped', () => {
  const post = () => signedRead({ rehearsal: true });
  it('does not treat unavailable account credentials as a standalone circle', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://accounts.example.test');
    vi.stubEnv('CIRCLE_INVITE_CODE', 'offline-test-circle');
    const read = vi.fn();
    app.read = read;
    const result = await post();
    expect(result.status).toBe(503);
    expect(await result.json()).toEqual({ ok: false, reason: 'account_store_unavailable' });
    expect(read).not.toHaveBeenCalled();
  });

  const stops = (error: Error) => async (io: { step?: (step: string) => void }) => {
    io.step?.('list_members');
    throw error;
  };

  it('names the step and the kind of error, never its words', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    app.read = stops(new TypeError('chat 1001 holds NVDA, key abc'));
    const answer = await post();
    expect(answer.status).toBe(500);
    expect(await answer.json()).toEqual({ ok: false, reason: 'error', step: 'list_members' });
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([{ at: 'circle.broadcast', event: 'error', step: 'list_members', error: 'TypeError' }]);
  });

  it('names the step when the shared store does not answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    app.read = stops(new CircleStoreUnreachable());
    const answer = await post();
    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({ ok: false, reason: 'store_unreachable', page: true, step: 'list_members' });
    expect(JSON.parse(String(warn.mock.calls.at(-1)?.[0]))).toEqual({ at: 'circle.broadcast', event: 'store_unreachable', step: 'list_members', page: true });
  });
});

describe('what the scheduled run prints', () => {
  const fire = async (status: number, result: object, ...flags: string[]) => {
    const outputDir = mkdtempSync(join(tmpdir(), 'lyra-read-status-'));
    const outputFile = join(outputDir, 'output');
    writeFileSync(outputFile, '');
    const server = createServer((_, res) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(result)));
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    try {
      return await new Promise<{ code: unknown; out: string; output: string }>((done) => {
        const env: NodeJS.ProcessEnv = { GITHUB_OUTPUT: outputFile, NODE_ENV: 'test', UPDATES_PUBLISH_SECRET: SECRET, LYRA_CIRCLE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
        execFile(process.execPath, [join(process.cwd(), 'scripts/circle-read.mjs'), 'morning', ...flags], { env }, (error, out) => done({ code: error?.code ?? 0, out, output: readFileSync(outputFile, 'utf8') }));
      });
    } finally {
      await new Promise((closed) => server.close(closed));
      rmSync(outputDir, { recursive: true, force: true });
    }
  };

  const senders = [
    { audience: undefined, flag: [], setting: 'SUPABASE_URL' },
    { audience: 'accounts', flag: ['--accounts'], setting: 'NEXT_PUBLIC_SUPABASE_URL' },
    { audience: 'goal', flag: ['--goal'], setting: 'SUPABASE_SERVICE_ROLE_KEY' },
  ] as const;

  it.each(senders)('fails the scheduled run when only $setting is present', async ({ audience, flag, setting }) => {
    vi.stubEnv('CIRCLE_INVITE_CODE', 'offline-test-circle');
    vi.stubEnv('ACCOUNT_READS_ENABLED', '1');
    vi.stubEnv('GOAL_MESSAGE_ENABLED', '1');
    vi.stubEnv(setting, 'placeholder-never-printed');
    const read = vi.fn();
    app.read = read;
    const response = await signedRead({ audience });
    const run = await fire(response.status, await response.json(), ...flag);
    expect(response.status).toBe(503);
    expect(read).not.toHaveBeenCalled();
    expect(run.code).toBe(1);
    expect(run.out).toContain('"reason":"account_store_unavailable"');
    expect(run.out).toContain('::error::circle-read:');
    expect(run.out).not.toContain('placeholder-never-printed');
  });

  it.each(['not_configured', 'no_bot'])('keeps the quiet exit for %s', async (reason) => {
    const run = await fire(503, { ok: false, reason });
    expect(run.code).toBe(0);
    expect(run.out).toContain('::warning::');
  });

  it.each(senders)('does not page the switched-off sender over unused account settings ($setting)', async ({ audience, flag }) => {
    vi.stubEnv('SUPABASE_URL', 'https://accounts.example.test');
    vi.stubEnv('CIRCLE_INVITE_CODE', '');
    vi.stubEnv('GOAL_MESSAGE_ENABLED', '');
    vi.stubEnv('ACCOUNT_READS_ENABLED', '');
    const response = await signedRead({ audience });
    const run = await fire(response.status, await response.json(), ...flag);
    expect(run.code).toBe(0);
    expect(run.out).toContain('::warning::');
  });

  it('keeps failed claim checks and the first store outage loud, while repeated outage pages stay quiet', async () => {
    const claim = await fire(503, { ok: false, reason: 'claim_unanswered' }, '--goal');
    const outage = await fire(503, { ok: false, reason: 'store_unreachable', page: true });
    const repeated = await fire(503, { ok: false, reason: 'store_unreachable', page: false, step: 'check_if_sent' });
    expect([claim.code, outage.code, repeated.code]).toEqual([1, 1, 0]);
    expect(repeated.out).toContain('::warning::');
    expect(repeated.out).toContain('No copies went out on this attempt');
    expect(repeated.out).not.toContain('Some copies may have gone out');
    expect(outage.out).toContain('Some copies may have gone out');
    expect(repeated.output).toBe('repeated_outage=true\n');
    expect(outage.output).toBe('');
    const delivered = await fire(200, { status: 'sent', delivered: 1, failed: 0, recipients: 1 });
    expect(delivered.output).toBe('');
  });

  it('preserves delivery uncertainty after sending starts and only marks repeated circle outages', async () => {
    const failure = { ok: false, reason: 'store_unreachable', page: false, step: 'record_copy' };
    const later = await fire(503, failure);
    expect(later.out).toContain('Some copies may have gone out');
    expect(later.output).toBe('repeated_outage=true\n');
    for (const audience of ['--accounts', '--goal']) {
      const other = await fire(503, { ...failure, step: 'check_if_sent' }, audience);
      expect(other.output).toBe('');
      expect(other.out).not.toContain('No copies went out on this attempt');
    }
  });

  const goal = (fields: object) => fire(200, { status: 'sent', day: '2026-12-28', delivered: 0, failed: 0, skipped: 0, ...fields }, '--goal');

  it('does not pass an incomplete goal on a blind skip or invent a source', async () => {
    const problem = { ideasUnread: true, missingSources: [] };
    const accepted = await goal({ ...problem, delivered: 1, recipients: 1 });
    const skipped = await goal({ ...problem, skipped: 1 });
    const proven = await goal({ ...problem, skipped: 1, acceptedEarlier: 1 });
    expect([accepted.code, skipped.code, proven.code]).toEqual([1, 1, 0]);
    expect(accepted.out).toContain('"sourceDiagnosis":"unknown"');
    expect(skipped.out).not.toContain('accepted_earlier');
    expect(proven.out).toContain('accepted_earlier');
  });

  it('separates a deferral, one acceptance without company data and a later skip', async () => {
    const missing = { ideasUnread: true, missingSources: ['insiders', 'sales', 'private details'], why: 'private details' };
    const early = await goal({ ...missing, status: 'ideas_unreadable' });
    const accepted = await goal({ ...missing, delivered: 1, recipients: 1 });
    const later = await goal({ ...missing, skipped: 1, acceptedEarlier: 1 });
    expect([early.code, accepted.code, later.code]).toEqual([0, 1, 0]);
    expect(early.out).toContain('Deferred');
    expect(accepted.out).toContain('"status":"accepted"');
    expect(accepted.out).toContain('::error title=Goal company data::Check insiders, sales');
    expect(later.out).toContain('"status":"accepted_earlier"');
    expect(later.out).toContain('::warning title=Goal company data::');
    expect(later.out).not.toContain('::error');
    for (const run of [early, accepted, later]) expect(run.out).not.toContain('private details');
  });

  it('warns only for a sales quota gap with a company in every accepted message', async () => {
    const limited = { delivered: 2, recipients: 2, ideas: 2, ideasUnread: true, salesLimited: true, missingSources: ['sales'] };
    const covered = await goal(limited);
    expect(covered.code).toBe(0);
    expect(covered.out).toContain('::warning title=Goal company data::Sales cache over limit');
    expect(covered.out).toContain('"salesLimited":true');
    expect(covered.out).not.toContain('without a company');
    expect(covered.out).not.toContain('::error');
    for (const blocker of [
      { ideas: 1 }, { ideas: 0 }, { unrecorded: 1 }, { failed: 1 }, { uncertain: 1 },
      { claimHeld: 1 }, { salesLimited: false }, { missingSources: ['sales', 'insiders'] },
      { missingSources: ['sales', 'private details'] }, { page: true }, { recipients: 3 },
    ]) {
      const run = await goal({ ...limited, ...blocker });
      expect(run.code, JSON.stringify(blocker)).toBe(1);
      expect(run.out).not.toContain('private details');
      expect(run.out).not.toContain('Sales cache over limit');
    }
  }, 15_000);

  it('keeps a timeout separate from an accepted message, a disabled preference and a missing ledger entry', async () => {
    const timeout = await goal({ failed: 1, uncertain: 1 });
    expect(timeout.code).toBe(1);
    expect(timeout.out).toContain('Do not resend');
    const held = await goal({ skipped: 1, claimHeld: 1 });
    expect(held.out).toContain('"status":"claim_held"');
    expect(held.out).not.toContain('accepted_earlier');
    const excluded = await goal({ status: 'rule_stands', why: 'muted' });
    expect(excluded.out).toContain('"status":"nobody_due"');
    expect(excluded.out).not.toContain('muted');
    const lost = await goal({ delivered: 1, unrecorded: 1 });
    expect(lost.code).toBe(1);
    expect(lost.out).toContain('history is incomplete');
    expect((await fire(200, {}, '--goal')).code).toBe(1);
  });

  it.each(['sydneyUnreadable', 'sydneyUncertain'])('raises the overlap alarm for %s without asking for replay', async (field) => {
    const run = await fire(200, { status: 'sent', delivered: 1, held: 1, [field]: 1 });
    expect(run.code).toBe(1);
    expect(run.out).toContain('::error::circle-read: held overlapping copies');
    expect(run.out).toContain(field);
  });

  it('reports a read that came too late as skipped, not sent, and fails', async () => {
    const run = await fire(200, { status: 'too_late', recipients: 0, delivered: 0, failed: 0, lateBy: 635 });
    expect(run.code).toBe(1);
    expect(run.out).toContain('::error::circle-read: skipped, not sent: this firing came 635 minutes after');
  });

  it.each(['', '--accounts'])('reports a slot that could not be reserved as skipped, not sent, and fails %s', async (flag) => {
    const run = await fire(200, { status: 'not_sent', recipients: 2, delivered: 0, failed: 0, skipped: 2, unreserved: 2 }, ...(flag ? [flag] : []));
    expect(run.code).toBe(1);
    expect(run.out).toContain('"unreserved":2');
    expect(run.out).toContain('::error::circle-read: skipped, not sent: 2 copies.');
  });

  it('names the step, and fails', async () => {
    const run = await fire(500, { ok: false, reason: 'error', step: 'list_members' });
    expect(run.code).toBe(1);
    expect(run.out).toContain('"reason":"error","step":"list_members"');
    expect(run.out).toContain('::error::circle-read: the app stopped at this step: list_members.');
  });
});
