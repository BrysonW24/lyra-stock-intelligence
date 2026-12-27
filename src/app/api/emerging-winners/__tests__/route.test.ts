/** The public run: whole for the Model Lab, or one company of it for a name opened on Rising names. */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ whole: vi.fn(), one: vi.fn(), about: vi.fn() }));
vi.mock('@/lib/emerging-winner/load', () => ({ loadEmergingWinnerQueue: read.whole, loadEmergingWinnerName: read.one }));
vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: async () => ({ allowed: true, remaining: 10, retryAfterSec: 0 }) }));

vi.mock('@/lib/emerging-winner/about', () => ({ readAbout: read.about }));

import { GET } from '../route';

const get = (query = '') => GET(new NextRequest(`http://lyra.test/api/emerging-winners${query}`));
const run = (symbols: string[]) => ({ queue: symbols.map((symbol) => ({ symbol })), generated_at: '2026-12-22T20:00:00Z', engine_version: 'ew-test', demo: false, note: '' });

beforeEach(() => {
  read.whole.mockReset().mockResolvedValue(run(['XQTM', 'XNWR']));
  read.one.mockReset().mockResolvedValue(run(['XNWR']));
  read.about.mockReset().mockResolvedValue({ text: 'Example words', listed: null, source: 'Example source' });
});

describe('GET /api/emerging-winners', () => {
  it('answers with the whole run when no name is asked for', async () => {
    const body = await (await get()).json();
    expect(body.queue).toHaveLength(2);
    expect(body).not.toHaveProperty('about');
    expect(read.about).not.toHaveBeenCalled();
    expect(read.one).not.toHaveBeenCalled();
  });

  it('answers with the one company asked for, and never reads the run for it', async () => {
    const answer = await get('?name=xnwr');
    expect(answer.status).toBe(200);
    const body = await answer.json();
    expect(body.queue).toEqual([{ symbol: 'XNWR' }]);
    expect(body.about.text).toBe('Example words');
    expect(read.about.mock.calls).toEqual([['XNWR']]);
    expect(read.one.mock.calls).toEqual([['XNWR']]);
    expect(read.whole).not.toHaveBeenCalled();
  });

  it('gives a name with no stored words the industry the run read for it', async () => {
    read.about.mockResolvedValue(null);
    read.one.mockResolvedValue({ ...run([]), queue: [{ symbol: 'XNWR', company: { sic: 7372, industry: 'Services-Prepackaged Software', exchange: 'NYSE' } }] });
    expect((await (await get('?name=XNWR')).json()).about).toEqual({
      text: 'Prepackaged software', listed: 'Listed on NYSE (source: SEC, read 23 Dec)', source: 'Its industry on file with the SEC, read 23 Dec',
    });
  });

  it.each(['?name=', '?name=not%20a%20ticker', '?name=%25'])('refuses %s, which is no ticker, before any read', async (query) => {
    expect((await get(query)).status).toBe(400);
    expect(read.one).not.toHaveBeenCalled();
    expect(read.whole).not.toHaveBeenCalled();
  });

  it('says it is unavailable when the read failed', async () => {
    read.one.mockResolvedValue({ ...run([]), unavailable: true });
    const answer = await get('?name=XNWR');
    expect(answer.status).toBe(503);
    expect((await answer.json()).ok).toBe(false);
  });
});
