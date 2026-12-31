/** One company's stored words, asked for by its ticker when a name is opened from a list. */
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ about: vi.fn(), limit: vi.fn() }));
vi.mock('@/lib/emerging-winner/about', () => ({ readAbout: read.about }));
vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: read.limit }));
vi.mock('@/lib/api/ai-guard', () => ({ clientIp: () => '192.0.2.1' }));

import { GET } from '../route';

const get = (query: string) => GET(new NextRequest(`https://lyra.test/api/company-about${query}`));

beforeEach(() => {
  read.about.mockReset().mockResolvedValue({ text: 'Example words', listed: null, source: 'Example source' });
  read.limit.mockReset().mockResolvedValue({ allowed: true });
});

it('answers with the words of the company asked for, and is never kept by a browser', async () => {
  const answer = await get('?name=brk-b');
  expect((await answer.json()).about.text).toBe('Example words');
  expect(read.about.mock.calls).toEqual([['BRK-B', 'scan']]);
  expect(answer.headers.get('cache-control')).toContain('no-store');
});

it('says none are stored, or that they could not be read, as they are', async () => {
  read.about.mockResolvedValueOnce(null).mockResolvedValueOnce('unread');
  expect(await (await get('?name=NWR')).json()).toEqual({ about: null });
  expect(await (await get('?name=NWR')).json()).toEqual({ about: 'unread' });
});

it.each(['', '?name=', '?name=not%20a%20ticker', '?name=../secrets'])('reads nothing for %s, which is no ticker', async (query) => {
  expect((await get(query)).status).toBe(400);
  expect(read.about).not.toHaveBeenCalled();
});

it('reads nothing past the limit', async () => {
  read.limit.mockResolvedValue({ allowed: false });
  expect((await get('?name=NWR')).status).toBe(429);
  expect(read.about).not.toHaveBeenCalled();
});
