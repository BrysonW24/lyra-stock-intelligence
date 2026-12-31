/** One stored match that cannot be shown whole is left out alone: the others still reach the story. */
import { beforeEach, expect, it, vi } from 'vitest';
import { composeStory } from '../compose';
import { crossoverForStory, readCrossovers } from '../crossovers';
import type { StoryInputs } from '../build-facts';

const db = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/lib/supabase/server', () => {
  const table = { select: () => table, order: () => table, limit: async () => ({ data: db.rows, error: null }) };
  return { createSupabaseServerClient: async () => ({ from: () => table }) };
});

const source = (over: Record<string, string> = {}) => ({ name: 'SEC EDGAR', url: 'https://www.sec.gov/a', read_at: '2026-12-10T23:00:00Z', ...over });
const row = (subject: string, second: unknown[] = [source({ name: 'USAspending', url: 'https://www.usaspending.gov/a' })]) => ({
  kind: 'theme', subject, window_end: '2026-12-10', k: 2,
  families: [{ family: 'insider', text: '2 insiders', sources: [source()] }, { family: 'awards', text: '1 in the last 14 days', sources: second }],
});
const ownScan = source({ name: 'Lyra scan', url: '/tickers/NVDA' });
const undated = source({ read_at: '' });
const agree = (read: Awaited<ReturnType<typeof readCrossovers>>) => {
  const inputs: StoryInputs = {
    now: new Date('2026-12-11T01:00:00Z'), timeZone: 'Australia/Sydney', snapshot: null, signals: [], held: [], watched: [],
    catalysts: [], headlines: [], official: [], crossovers: read.crossovers, crossoverStatus: read.status, previousCloseAt: null,
  };
  return composeStory(inputs).beats.find((beat) => beat.beat === 'agree')!;
};

beforeEach(() => {
  db.rows = [];
});

it('shows the whole matches beside one that is not', async () => {
  db.rows = [row('uranium-mining', [ownScan]), row('grid-power', [undated]), row('data-centres')];
  const read = await readCrossovers();
  expect(read.crossovers.map((match) => match.subject.id)).toEqual(['data-centres']);
  expect(agree(read).facts.map((fact) => fact.text)).toEqual([expect.stringContaining('Data centres')]);
});

it('never calls it a quiet day when something stored could not be shown', async () => {
  db.rows = [row('uranium-mining', [ownScan])];
  const read = await readCrossovers();
  expect(read).toEqual({ status: 'incomplete', crossovers: [] });
  expect(agree(read).emptyNote).not.toMatch(/No names or themes/);
});

it('leaves out one item of a source that has others, and keeps the match', () => {
  const kept = crossoverForStory(row('grid-power', [undated, source({ url: 'http://example.org/a' }), source({ url: 'https://example.org/b' })]));
  expect(kept?.families[1].sources.map((item) => item.url)).toEqual(['https://example.org/b']);
});

it('shows the strongest hundred when more are stored, and says the read was not whole', async () => {
  db.rows = Array.from({ length: 100 }, (_, n) => row(`theme-${n}`));
  const read = await readCrossovers();
  expect(read.status).toBe('incomplete');
  expect(read.crossovers).toHaveLength(100);
});
