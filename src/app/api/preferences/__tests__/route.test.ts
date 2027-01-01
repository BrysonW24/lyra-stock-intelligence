import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Result = { data?: { profile: unknown } | null; error?: { code: string } | null };
const db = { user: 'u1' as string | null, read: {} as Result, write: {} as Result, written: [] as Array<{ user_id: string; profile: { capTiers: string[]; subjects: string[] } }> };

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null, ...db.read }) }) }),
      upsert: async (row: (typeof db.written)[number]) => {
        db.written.push(row);
        return { error: null, ...db.write };
      },
    }),
  }),
}));

import { GET, PUT } from '../route';

const put = async (body: unknown) => {
  const response = await PUT(new NextRequest('http://lyra.test/api/preferences', { method: 'PUT', body: JSON.stringify(body) }));
  return { status: response.status, ...(await response.json()) };
};

describe('/api/preferences', () => {
  beforeEach(() => Object.assign(db, { user: 'u1', read: {}, write: {}, written: [] }));

  it('saves the ticked sizes for the signed-in person, dropping what is not a size and keeping the rest', async () => {
    db.read = { data: { profile: { subjects: ['ipo'] } } };
    expect((await put({ capTiers: ['mega', 'huge'], user_id: 'someone-else' })).ok).toBe(true);
    expect(db.written[0]).toMatchObject({ user_id: 'u1', profile: { capTiers: ['mega'], subjects: ['ipo'] } });
  });

  it('says unavailable, not failed, while the migration is not applied', async () => {
    db.read = { error: { code: 'PGRST205' } };
    expect(await put({ capTiers: ['mega'] })).toMatchObject({ status: 200, unavailable: true });
    expect(await (await GET()).json()).toMatchObject({ unavailable: true });
    expect(db.written).toHaveLength(0);
  });

  it('reports a real failure, and refuses a stranger or a bad body', async () => {
    db.write = { error: { code: '23514' } };
    expect((await put({ capTiers: [] })).status).toBe(500);
    expect((await put({ capTiers: 'mega' })).status).toBe(400);
    db.user = null;
    expect((await put({ capTiers: [] })).status).toBe(401);
  });

  it('saves a schedule without touching the sizes, and says whether a schedule is kept', async () => {
    db.read = { data: { profile: { capTiers: ['mega'] } } };
    const schedule = { morning: '07:30', evening: null, morningDays: [6], days: [1, 3], timezone: 'Australia/Perth', quietStart: '22:00', quietEnd: '07:00' };
    expect((await put({ schedule })).ok).toBe(true);
    expect(db.written[0].profile).toMatchObject({ capTiers: ['mega'], schedule });
    db.read = { data: { profile: db.written[0].profile } };
    expect(await (await GET()).json()).toMatchObject({ stored: true, profile: { schedule } });
    // A row that holds other choices is not a kept schedule: the schedule screen goes on showing this device's times.
    db.read = { data: { profile: { readTune: clean } } };
    expect(await (await GET()).json()).toMatchObject({ stored: false, profile: { readTune: clean } });
    db.read = {};
    expect(await (await GET()).json()).toMatchObject({ stored: false });
    expect((await put({})).status).toBe(400);
  });

  const readTune = { themes: ['cybersecurity', 'names-of-nothing'], other: ' sales ', detail: 'paragraph', when: 'evening' };
  const clean = { themes: ['cybersecurity'], other: 'sales', detail: 'paragraph', when: 'evening' };

  it('saves what a read is built around, and adds nothing else: a schedule nobody chose would move their messages', async () => {
    db.read = { data: { profile: { subjects: ['ipo'], marketReads: { on: false, toldAt: null } } } };
    expect(await put({ readTune })).toMatchObject({ ok: true, profile: { readTune: clean } });
    expect(db.written[0].profile).toEqual({ subjects: ['ipo'], marketReads: { on: false, toldAt: null }, readTune: clean });
    db.read = {};
    expect((await put({ readTune })).ok).toBe(true);
    expect(db.written[1].profile).toEqual({ readTune: clean });
  });

  it('saves which places the lists show, and adds nothing else', async () => {
    db.read = { data: { profile: { subjects: ['ipo'], readTune: clean } } };
    expect(await put({ placeView: 'recovery' })).toMatchObject({ ok: true, profile: { placeView: 'recovery' } });
    expect(db.written[0].profile).toEqual({ subjects: ['ipo'], readTune: clean, placeView: 'recovery' });
    // It stays when something else is saved after it.
    db.read = { data: { profile: db.written[0].profile } };
    expect((await put({ capTiers: ['mega'] })).ok).toBe(true);
    expect(db.written[1].profile).toMatchObject({ capTiers: ['mega'], placeView: 'recovery' });
    expect((await put({ placeView: 'tomorrow' })).status).toBe(400);
  });

  it('keeps that choice when something else is saved, and refuses one that is not a choice', async () => {
    db.read = { data: { profile: { readTune: clean } } };
    expect((await put({ capTiers: ['mega'] })).ok).toBe(true);
    expect(db.written[0].profile).toMatchObject({ capTiers: ['mega'], readTune: clean });
    expect((await put({ readTune: { ...clean, when: 'noon' } })).status).toBe(400);
    expect((await put({ readTune: { ...clean, themes: ['macro', 'policy', 'semiconductors', 'cybersecurity'] } })).status).toBe(400);
    expect((await put({ readTune: { ...clean, other: 'a'.repeat(61) } })).status).toBe(400);
  });
});
