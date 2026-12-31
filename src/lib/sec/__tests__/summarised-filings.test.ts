/** Which of a month's filings have a stored summary: asked for in groups, since each number goes in the web address. */
import { beforeEach, expect, it, vi } from 'vitest';

const asked = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: () => ({ select: () => ({ in: (_column: string, group: string[]) => asked(group) }) }) }) }));
vi.mock('@/lib/env', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/env')>();
  return { ...real, env: { ...real.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-only' } };
});

import { readSummarisedAccessions } from '@/lib/sec/filing-summaries';

const accession = (n: number) => `0000006951-26-${String(n).padStart(6, '0')}`;
const month = Array.from({ length: 230 }, (_, i) => accession(i));

// In braces: a mock handed back from here is called again as the test's own clean-up.
beforeEach(() => {
  asked.mockReset();
});

it('asks about every filing once, at most a hundred at a time, and joins the answers', async () => {
  asked.mockImplementation(async (group: string[]) => ({ data: [{ accession: group[0] }], error: null }));
  const { found, unread } = await readSummarisedAccessions([...month, month[0]!, 'not a number']);
  expect(asked.mock.calls.map(([group]) => group.length)).toEqual([100, 100, 30]);
  expect(asked.mock.calls.flatMap(([group]) => group)).toEqual(month);
  expect([...found]).toEqual([accession(0), accession(100), accession(200)]);
  expect(unread).toBe(false);
});

it('says so when a group failed, and keeps the others', async () => {
  asked
    .mockImplementationOnce(async () => ({ data: null, error: { message: 'no answer' } }))
    .mockImplementationOnce(async () => { throw new Error('no answer'); })
    .mockImplementationOnce(async (group: string[]) => ({ data: [{ accession: group[0] }], error: null }));
  const { found, unread } = await readSummarisedAccessions(month);
  expect([...found]).toEqual([accession(200)]);
  expect(unread).toBe(true);
});

it('is not a failed read when every group answered with none', async () => {
  asked.mockImplementation(async () => ({ data: [], error: null }));
  expect(await readSummarisedAccessions(month)).toEqual({ found: new Set(), unread: false });
});
