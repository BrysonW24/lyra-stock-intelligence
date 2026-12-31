/** A summary that could not be read is told apart from a filing that has none. */
import { beforeEach, expect, it, vi } from 'vitest';

const answer = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => answer() }) }) }) }) }));
vi.mock('@/lib/env', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/env')>();
  return { ...real, env: { ...real.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-only' } };
});

import { readFilingSummary } from '@/lib/sec/filing-summaries';

const ACCESSION = '0000000077-26-000001';

beforeEach(() => {
  answer.mockReset();
});

it('says none only when the store answered and holds none', async () => {
  answer.mockResolvedValue({ data: null, error: null });
  expect(await readFilingSummary(ACCESSION)).toBeNull();
});

it('says it was not read when the store refused, failed, or holds something that cannot be shown', async () => {
  answer.mockResolvedValueOnce({ data: null, error: { message: 'no answer' } });
  expect(await readFilingSummary(ACCESSION)).toBe('unread');
  answer.mockRejectedValueOnce(new Error('no answer'));
  expect(await readFilingSummary(ACCESSION)).toBe('unread');
  answer.mockResolvedValueOnce({ data: { accession: ACCESSION, lines: [] }, error: null });
  expect(await readFilingSummary(ACCESSION)).toBe('unread');
});
