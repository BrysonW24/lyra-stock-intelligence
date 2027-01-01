/** What leaves the browser when evidence is looked up: a ticker, and nothing about the reader. */
import { afterEach, expect, it, vi } from 'vitest';
import { requestEvidence } from '@/lib/request-evidence';

afterEach(() => void vi.unstubAllGlobals());

it('sends the ticker alone, without the session, and keeps the answer; a failed read is asked for again', async () => {
  const read = { facts: [], subjects: ['sales'], notRead: [], usFilings: true, at: '2026-12-23T03:00:00Z' };
  const fetched = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })).mockImplementation(async () => new Response(JSON.stringify({ ok: true, ...read })));
  vi.stubGlobal('fetch', fetched);
  expect(await requestEvidence('NWR')).toBeNull();
  expect(await requestEvidence('NWR')).toEqual(read);
  expect(await requestEvidence('NWR')).toEqual(read);
  expect(fetched).toHaveBeenCalledTimes(2);
  const [address, init] = fetched.mock.calls[0] as [string, RequestInit];
  expect(address).toBe('/api/holdings/evidence');
  expect(init.credentials).toBe('omit');
  expect(JSON.parse(String(init.body))).toEqual({ symbols: ['NWR'] });
});
