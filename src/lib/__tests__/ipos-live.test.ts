/** The events worker's demo IPOs were left in the live table and shown as "Live calendar". */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let result: { data: unknown; error: unknown };
const createSupabaseServerClient = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: () => createSupabaseServerClient() }));

import { getIpoBySymbolLive, getIposLive } from '@/lib/ipos-live';

const now = new Date('2026-12-07T00:00:00Z');
const row = (symbol: string, ipoDate: string, category: string, synced: string) => ({
  symbol,
  company_name: `${symbol} Inc`,
  ipo_date: ipoDate,
  category,
  status: 'upcoming',
  created_at: synced,
  updated_at: synced,
});
const demoStripe = row('STRP', '2026-07-09', 'fintech_tech', '2026-07-16T00:00:00Z');

beforeEach(() => {
  result = { data: [], error: null };
  const query = {
    select: () => query,
    ilike: () => query,
    limit: async () => result,
  };
  createSupabaseServerClient.mockResolvedValue({ from: () => query });
});

describe('getIposLive', () => {
  it('drops the demo listings, whatever date the sample used for them', async () => {
    const { DEMO_IPO_KEYS } = await import('@/lib/ipos-demo-rows');
    const [symbol, date] = [...DEMO_IPO_KEYS].find((key) => key.startsWith('STRP|'))!.split('|');
    result.data = [row(symbol, date, 'fintech_tech', '2026-12-06T00:00:00Z'), row('REAL', '2026-12-20', 'pending', '2026-12-06T00:00:00Z')];
    const data = await getIposLive(now);
    expect(data.source).toBe('live');
    expect(data.ipos.map((ipo) => ipo.symbol)).toEqual(['REAL']);
  });

  it('does not call a calendar live when it has not synced for days', async () => {
    result.data = [row('REAL', '2026-08-01', 'pending', '2026-07-16T00:00:00Z')];
    const data = await getIposLive(now);
    expect(data.source).toBe('stale');
    expect(data.updatedAt).toBe('2026-07-16T00:00:00Z');
  });

  it('counts a re-sync, which the worker stamps on created_at only', async () => {
    result.data = [{ ...row('REAL', '2026-12-20', 'pending', '2026-07-16T00:00:00Z'), created_at: '2026-12-06T00:00:00Z' }];
    expect((await getIposLive(now)).source).toBe('live');
  });

  it('shows nothing, never the bundled sample, when the read fails or the table is empty', async () => {
    expect(await getIposLive(now)).toMatchObject({ ipos: [], source: 'stale', updatedAt: null });
    result = { data: null, error: { message: 'paused' } };
    expect(await getIposLive(now)).toMatchObject({ ipos: [], source: 'unavailable' });
  });

  it('still serves the labelled sample without Supabase', async () => {
    createSupabaseServerClient.mockResolvedValue(null);
    const data = await getIposLive(now);
    expect(data.source).toBe('sample');
    expect(data.ipos.length).toBeGreaterThan(0);
  });

  it('never presents a demo row as a live record on the detail page', async () => {
    const { DEMO_IPO_KEYS } = await import('@/lib/ipos-demo-rows');
    const [symbol, date] = [...DEMO_IPO_KEYS][0].split('|');
    result.data = [{ ...demoStripe, symbol, ipo_date: date }];
    const lookup = await getIpoBySymbolLive(symbol, now);
    expect(lookup?.source).not.toBe('live');
  });
});

describe('getIpoBySymbolLive - a read that failed is not a listing that does not exist', () => {
  it('answers unavailable when the read returns an error, and never the bundled sample in its place', async () => {
    const { getIpos } = await import('@/lib/ipos');
    const sample = getIpos()[0]!.symbol;
    result = { data: null, error: { message: 'paused' } };
    expect(await getIpoBySymbolLive(sample, now)).toEqual({ source: 'unavailable' });
    expect(await getIpoBySymbolLive('NOSUCH', now)).toEqual({ source: 'unavailable' });
  });

  it('answers unavailable when the read throws', async () => {
    const query = { select: () => query, ilike: () => query, limit: async () => { throw new Error('network'); } };
    createSupabaseServerClient.mockResolvedValue({ from: () => query });
    expect(await getIpoBySymbolLive('NOSUCH', now)).toEqual({ source: 'unavailable' });
  });

  it('answers nothing when the read worked and the calendar has no such listing', async () => {
    result = { data: [], error: null };
    expect(await getIpoBySymbolLive('NOSUCH', now)).toBeUndefined();
  });

  it('gives the live row when the read finds one', async () => {
    result = { data: [row('ZZZ', '2026-12-20', 'software', '2026-12-06T00:00:00Z')], error: null };
    const lookup = await getIpoBySymbolLive('ZZZ', now);
    expect(lookup).toMatchObject({ source: 'live', ipo: { symbol: 'ZZZ', companyName: 'ZZZ Inc' } });
  });
});

describe('the model scenario and an unmeasured profit', () => {
  it('gives unknown profit no adjustment and no sentence, unlike a measured loss', async () => {
    const { getIpos } = await import('@/lib/ipos');
    const { mapIpoRow } = await import('@/lib/ipos-live');
    const row = { symbol: 'ZZZ', company_name: 'Zed', ipo_date: '2026-06-01', status: 'recent', offer_price: 10, revenue_growth_pct: 0 } as Parameters<typeof mapIpoRow>[0];
    const unknown = mapIpoRow({ ...row, profitable: false, net_income_usd_m: null })?.modelEstimate;
    const loss = mapIpoRow({ ...row, profitable: false, net_income_usd_m: -5 })?.modelEstimate;
    const gain = mapIpoRow({ ...row, profitable: true })?.modelEstimate;
    expect(unknown && loss && gain).toBeTruthy();
    expect(unknown!.rationale.join(' ')).not.toMatch(/profitable/i);
    expect(unknown!.bearPrice).toBeGreaterThan(loss!.bearPrice);
    expect(unknown!.bearPrice).toBeLessThan(gain!.bearPrice);
    expect(loss!.rationale.join(' ')).toContain('Not yet profitable');
    expect(getIpos().length).toBeGreaterThan(0);
  });
});

describe('mapIpoRow - a status Lyra does not know', () => {
  it('leaves out a withdrawn or postponed row instead of calling it upcoming', async () => {
    const { mapIpoRow } = await import('@/lib/ipos-live');
    const base = { symbol: 'ZZZ', company_name: 'Zed', ipo_date: '2026-12-30' } as Parameters<typeof mapIpoRow>[0];
    expect(mapIpoRow({ ...base, status: 'withdrawn' })).toBeNull();
    expect(mapIpoRow({ ...base, status: 'postponed' })).toBeNull();
    expect(mapIpoRow({ ...base, status: 'upcoming' })?.status).toBe('upcoming');
  });
});

describe('what a stored row may be called', () => {
  /** The live table's shapes on 27 December 2026: what Lyra stored, then the calendar's own word (none on a row last read before 17 December). */
  const STORED: [string, string, string, string | null, string, string][] = [
    ['MDRN', '2026-11-13', 'recent', 'priced', 'recent', 'Listed 13 Nov 2026'],
    ['KHXS', '2026-11-25', 'unconfirmed', 'filed', 'filed', 'Filed 25 Nov 2026'],
    ['NEWF', '2026-12-07', 'upcoming', 'filed', 'filed', 'Filed 7 Dec 2026'],
    ['SAVD', '2026-12-04', 'filed', 'filed', 'filed', 'Filed 4 Dec 2026'],
    ['ABGC', '2026-11-10', 'recent', null, 'unconfirmed', 'Dated 10 Nov 2026, not confirmed'],
    ['KACQU', '2026-12-01', 'upcoming', 'expected', 'unconfirmed', 'Expected 1 Dec 2026, not confirmed'],
    ['LSTD', '2026-12-01', 'recent', 'expected', 'unconfirmed', 'Expected 1 Dec 2026, not confirmed'],
    ['SOON', '2026-12-20', 'upcoming', 'expected', 'upcoming', 'Expected 20 Dec 2026'],
    ['TERM', '2026-12-20', 'priced', 'priced', 'priced', 'Expected 20 Dec 2026'],
  ];

  it.each(STORED)('%s, dated %s, stored %s, called %s by the calendar, is %s', async (symbol, date, status, said, shown, words) => {
    const { listingDayWords } = await import('@/lib/ipos');
    result.data = [{ ...row(symbol, date, 'pending', '2026-12-06T00:00:00Z'), status, provider_status: said }];
    const { ipos } = await getIposLive(now);
    expect(ipos.map((ipo) => ipo.status)).toEqual([shown]);
    expect(listingDayWords(ipos[0]!, ipos[0]!.status)).toBe(words);
    const opened = await getIpoBySymbolLive(symbol, now);
    expect(opened).toMatchObject({ source: 'live', ipo: { status: shown } });
  });

  it('leaves out a row the calendar calls withdrawn, whatever was stored', async () => {
    result.data = [{ ...row('GONE', '2026-12-20', 'pending', '2026-12-06T00:00:00Z'), provider_status: 'withdrawn' }];
    expect((await getIposLive(now)).ipos).toEqual([]);
  });
});

describe('blank-cheque companies on the live list', () => {
  const named = async (companyName: string, symbol = 'ZZZ') => {
    const { isSpacUnit } = await import('@/lib/ipos');
    const { mapIpoRow } = await import('@/lib/ipos-live');
    return isSpacUnit(mapIpoRow({ symbol, company_name: companyName, ipo_date: '2026-12-02', category: 'pending', status: 'unconfirmed', provider_status: 'filed' })!);
  };

  it.each([
    ['KACQU', 'Kartoon Studios Acquisition Corp'], ['EACU', 'Energia Acquisition Corp'], ['JUDYU', 'Judys Acquisition'], ['FBLLU', 'Football Manager SPAC Inc.'],
    ['SSECU', 'Spirit SPAC Europa Acquisition Corp'], ['AICPU', 'Compute AI Acquisition Corp.'], ['RACV', 'Research Alliance Corp V'], ['FFM', 'Fairmount Biotech Opportunities Corp.'],
  ])('marks %s, %s', async (symbol, name) => {
    expect(await named(name, symbol)).toBe(true);
  });

  it.each(['American Barrick Gold Corp', 'Core Specialty Insurance Holdings, Inc.', 'Blue Owl Capital Corp III', 'Blue Owl Technology Opportunities Corp.'])('does not mark %s', async (name) => {
    expect(await named(name)).toBe(false);
  });
});
