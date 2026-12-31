import { daysBefore } from '@/lib/news/talk';

/**
 * Made-up counts for the tests of how much a company is talked about. It is 10:40am on Wed 23 Dec 2026 in New York, the
 * news was read an hour before, and Tue 22 Dec is the last day counted.
 */
export const NOW = new Date('2026-12-23T15:40:00Z');
export const READ = '2026-12-23T14:40:00.000Z';
export const LAST = '2026-12-22';
/** One day nobody read. */
export const GAP = '2026-11-10';
/** NVDA's unusual days. The headlines of the last one are still kept. */
export const LOUD = { '2026-12-17': 20, '2026-11-20': 21, '2026-03-10': 16 };

const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

export function countRows(symbol: string, usual: number, loud: Record<string, number> = {}, days = 450) {
  return Array.from({ length: days }, (_, ago) => daysBefore(LAST, ago)).filter((day) => day !== GAP)
    .map((day) => ({ symbol, day, stories: loud[day] ?? (weekend(day) ? Math.min(1, usual) : usual), outlets: 1, rule: 1 }));
}

const WEEK: Array<[string, Record<string, number>]> = [
  ['2026-12-17', { Ward: 6, Lantern: 5, Beacon: 4, Harbour: 2, Device: 1, Kestrel: 1, Morning: 1 }],
  ['2026-12-22', { Lantern: 3 }],
  ['2026-12-23', { Ward: 2 }],
];

/** The headlines still kept about one name, as the two news tables hold them, and when it was last read. */
export function storyRows(symbol = 'NVDA') {
  const tags = WEEK.flatMap(([day, outlets]) => Object.entries(outlets).flatMap(([source, count]) =>
    Array.from({ length: count }, (_, n) => ({ ticker: symbol, headline: `${source} ${day} item ${n}`, source, published_at: `${day}T14:${String(n).padStart(2, '0')}:00.000Z` }))));
  return {
    ticker_news_map: tags,
    news_items: tags.map(({ headline, source, published_at }, id) => ({ id, headline, source, published_at, url: `https://${source.toLowerCase()}.test/${id}` })),
    hype_scores: [{ ticker: symbol, recent_count: tags.length, computed_at: READ }],
  };
}

/** A database client that answers every read with this error. */
export function refusing(error: { code?: string; message: string }) {
  const query: object = new Proxy({}, { get: (_target, key) => (key === 'then' ? (done: (answer: unknown) => unknown) => Promise.resolve({ data: null, error }).then(done) : () => query) });
  return { from: () => query };
}
