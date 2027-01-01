import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KINDS } from '@/components/places/words';
import { evidenceOf } from '../evidence';
import { FACTORS, companyFactors, type StoredFactors } from '../factors';
import { HORIZONS } from '../horizons';
import { placesOf } from '../places';

const mocks = vi.hoisted(() => ({ stored: vi.fn(), session: vi.fn() }));
vi.mock('next/cache', () => ({ unstable_cache: (work: () => Promise<unknown>) => work }));
vi.mock('@/lib/supabase/server', () => ({ createSupabasePublicClient: () => ({}), createSupabaseServerClient: mocks.session }));
vi.mock('../factors', async (original) => ({ ...(await original<object>()), readStoredFactors: mocks.stored }));
import { forgetEvidenceForTests } from '../evidence-read';
import { readPlaces } from '../places-read';

const NOW = new Date('2026-12-30T22:30:00Z');
const SYMBOLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
/** G has no score and no closes, so nothing at all is read for it. */
const WHOLE: StoredFactors = {
  symbols: SYMBOLS,
  scores: SYMBOLS.slice(0, 6).map((symbol, i) => ({ symbol, candle_time: '2026-12-30T20:30:00Z', final_score: i })),
  company: [], funds: [], insiders: [], research: [], sessions: new Map(), news: [], industries: [], closes: [],
};
const signedIn = (profile: unknown) => ({
  auth: { getUser: async () => ({ data: { user: { id: 'reader' } } }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { profile } }) }) }) }),
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  mocks.stored.mockReset().mockResolvedValue(WHOLE);
  mocks.session.mockReset().mockResolvedValue(null);
  forgetEvidenceForTests();
});
afterEach(() => void vi.useRealTimers());

it('gives a company in a list the very place, points and gaps its own page gives it, on every horizon', () => {
  const assessed = companyFactors(WHOLE, NOW);
  const places = placesOf(assessed);
  for (const symbol of SYMBOLS) {
    const page = evidenceOf(assessed, symbol)!;
    for (const horizon of HORIZONS) {
      const { place, points, parts } = page.horizons[horizon];
      const listed = places.companies[symbol]!;
      expect(listed.points[horizon], `${symbol} ${horizon}`).toBe(points);
      expect(listed.at[horizon] ?? null, `${symbol} ${horizon}`).toBe(place?.at ?? null);
      if (place) expect(places.of[horizon]).toBe(place.of);
      expect([...listed.missing].sort()).toEqual(parts.filter((part) => part.missing).map((part) => part.factor).sort());
    }
  }
  expect(places.companies.F!.at['six-month']).toBe(1);
});

it('ranks no company that nothing was read for, and counts only those it ranks', () => {
  const places = placesOf(companyFactors(WHOLE, NOW));
  expect(places.companies.G).toEqual({ missing: [...FACTORS], at: {}, points: { recovery: 0, 'six-month': 0, 'three-year': 0 } });
  expect(places.of).toEqual({ recovery: 6, 'six-month': 6, 'three-year': 6 });
});

it('is dated by the newest score in it', () => {
  expect(placesOf(companyFactors(WHOLE, NOW)).day).toBe('2026-12-30');
  expect(placesOf([]).day).toBeNull();
});

it('draws the kinds in the order the ranking has them', () => {
  expect(KINDS).toEqual(FACTORS);
});

it('gives no places at all when a part did not load, or the store did not answer, and never throws', async () => {
  expect((await readPlaces())?.of.recovery).toBe(6);
  for (const answer of [async () => ({ ...WHOLE, news: null }), async () => null, async () => { throw new Error('down'); }]) {
    forgetEvidenceForTests();
    mocks.stored.mockImplementation(answer);
    expect(await readPlaces()).toBeNull();
  }
});

it("brings the horizon kept in the reader's account, and none when there is none or it cannot be read", async () => {
  expect((await readPlaces())?.view).toBeNull();
  mocks.session.mockResolvedValue(signedIn({ placeView: 'three-year' }));
  expect((await readPlaces())?.view).toBe('three-year');
  mocks.session.mockResolvedValue(signedIn({ placeView: 'tomorrow' }));
  expect((await readPlaces())?.view).toBeNull();
  mocks.session.mockRejectedValue(new Error('down'));
  const read = await readPlaces();
  expect(read?.view).toBeNull();
  expect(read?.of.recovery).toBe(6);
});
