import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
// @ts-expect-error a plain Node module, run as it is by the picture job
import { HELD_READERS } from './held-reads.mjs';
// @ts-expect-error a plain Node module, run as it is by the picture job
import { startStandIn, tokenFor } from './stand-in.mjs';

/** The four readers of held-reads.mjs, asked for the way the app asks. If one of these is wrong its picture is of the wrong state. */
type Held = { id: string; email: string; table: 'stock_scanner_runs' | 'signal_outcomes'; how: 'waits' | 'fails' };
const HELD = HELD_READERS as Held[];
const ANYONE_ELSE = '00000000-0000-4000-8000-00000000a1e7';
let server: Server;

const as = (userId: string) =>
  createClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 'sample-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${tokenFor(userId)}` } },
  });

/** What a read has come to a quarter of a second after it was asked for, then let go. */
async function soon(userId: string, table: Held['table']) {
  const stop = new AbortController();
  const asked = as(userId).from(table).select('*').limit(1).abortSignal(stop.signal).then(({ error }) => (error ? 'failed' : 'answered'));
  const came = await Promise.race([asked, new Promise<string>((done) => setTimeout(() => done('still waiting'), 250))]);
  stop.abort();
  return came;
}

beforeAll(async () => {
  server = (await startStandIn({ port: 0 })) as Server;
});
afterAll(() => new Promise((done) => server.close(done)));

describe('the readers whose one read waits or fails', () => {
  it.each(HELD)('$email is a reader past setup', async ({ id, email }) => {
    const { data } = await as(id).auth.getUser(tokenFor(id));
    expect(data.user).toMatchObject({ id, email, user_metadata: { onboarded: true } });
  });

  it.each(HELD)('$email: the read of $table $how, and the other one is answered', async ({ id, table, how }) => {
    expect(await soon(id, table)).toBe(how === 'waits' ? 'still waiting' : 'failed');
    expect(await soon(id, table === 'signal_outcomes' ? 'stock_scanner_runs' : 'signal_outcomes')).toBe('answered');
  });

  it('leaves both reads alone for anyone else', async () => {
    expect(await soon(ANYONE_ELSE, 'stock_scanner_runs')).toBe('answered');
    expect(await soon(ANYONE_ELSE, 'signal_outcomes')).toBe('answered');
  });
});
