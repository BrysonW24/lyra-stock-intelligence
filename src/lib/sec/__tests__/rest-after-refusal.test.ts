/** Once SEC refuses, every read of it rests for ten minutes: the filings list, the insider forms and the company figures share one note. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { secGetter, SecRefused } from '@/lib/sec/client';
import { readSecFilings } from '@/lib/sec/filings-live';
import { readForm4FromSec } from '@/lib/sec/form4';
import { readSecFundamentals, refreshCompanies } from '@/lib/sec/read';

const URL_ASKED = 'https://data.sec.gov/submissions/CIK0000000001.json';
const answers = (status: number) => vi.fn(async () => new Response('{}', { status }));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-31T00:00:00Z'), toFake: ['Date'] });
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('KV_REST_API_URL', '');
  resetCacheForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const ask = (fetchImpl: typeof fetch) => secGetter({ fetchImpl, spacingMs: 0 }).get(URL_ASKED);

it.each([403, 429])('asks nothing for ten minutes after a %i, then asks again', async (status) => {
  await expect(ask(answers(status))).rejects.toBeInstanceOf(SecRefused);
  const next = answers(200);
  vi.setSystemTime(Date.parse('2026-12-31T00:09:59Z'));
  await expect(ask(next)).rejects.toBeInstanceOf(SecRefused);
  expect(next).not.toHaveBeenCalled();
  vi.setSystemTime(Date.parse('2026-12-31T00:10:01Z'));
  expect((await ask(next)).status).toBe(200);
});

it('does not rest after an answer that is not a refusal', async () => {
  expect((await ask(answers(503))).status).toBe(503);
  expect((await ask(answers(200))).status).toBe(200);
});

it('stops the rest of the read that was refused', async () => {
  const fetchImpl = answers(429);
  const { get } = secGetter({ fetchImpl, spacingMs: 0 });
  await expect(get(URL_ASKED)).rejects.toBeInstanceOf(SecRefused);
  await expect(get(URL_ASKED)).rejects.toBeInstanceOf(SecRefused);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('rests the insider forms and the company figures when the filings list was refused', async () => {
  await readSecFilings({ fetchImpl: answers(429), spacingMs: 0 });
  const next = answers(200);
  expect(await readForm4FromSec('ZZZQ', { fetchImpl: next, spacingMs: 0 })).toEqual({ status: 'unavailable' });
  await refreshCompanies(['ZZZQ'], { fetchImpl: next });
  expect(next).not.toHaveBeenCalled();
});

it('rests the filings list when the company figures were refused, and calls nothing read', async () => {
  await refreshCompanies(['ZZZQ'], { fetchImpl: answers(403) });
  const next = answers(200);
  expect(await readSecFilings({ fetchImpl: next, spacingMs: 0 })).toMatchObject({ read: 0, unavailable: true });
  expect(next).not.toHaveBeenCalled();
});

it('rests the Company figures list when the filings list was refused, and says it did not load', async () => {
  await readSecFilings({ fetchImpl: answers(429), spacingMs: 0 });
  const next = answers(200);
  const { rows } = await readSecFundamentals({ fetchImpl: next, spacingMs: 0 });
  expect(next).not.toHaveBeenCalled();
  expect(new Set(rows.map(({ state }) => state))).toEqual(new Set(['failed']));
});

it('stops the Company figures list at its own refusal, and rests the filings list after it', async () => {
  const refusing = answers(403);
  await readSecFundamentals({ fetchImpl: refusing, spacingMs: 0 });
  expect(refusing).toHaveBeenCalledTimes(1);
  const next = answers(200);
  await readSecFundamentals({ fetchImpl: next, spacingMs: 0 });
  await readSecFilings({ fetchImpl: next, spacingMs: 0 });
  expect(next).not.toHaveBeenCalled();
});
