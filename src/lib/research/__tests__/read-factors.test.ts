/** Made-up companies only, against a small stand-in for the database that filters, sorts and pages as it does. */
import { expect, it } from 'vitest';
import { rank } from '../rank';
import { readFactorDay, readFactorDays } from '../read-factors';
import { SAVED_ORDER } from '../save-factors';

type Saved = Record<string, unknown> & { symbol: string; day: string; revision: number };

const row = (symbol: string, day: string, revision = 0, first: number | null = 0): Saved => ({
  symbol,
  day,
  revision,
  saved_at: `${day}T22:00:00+00:00`,
  rules_version: 'factors-1 weights-1',
  app_version: 'v1',
  correction: revision ? `reason ${revision}` : null,
  factor_values: [first, ...Array(8).fill(null)],
  missing: [first === null ? 'too-old' : null, ...Array(8).fill('not-read')],
  source_days: [day, ...Array(8).fill(null)],
  public_days: Array(9).fill(null),
  read_times: [`${day}T21:00:00+00:00`, ...Array(8).fill(null)],
  figures: { technical: { score: 61.5 } },
  origin: { sources: SAVED_ORDER.map((factor) => `Source of ${factor}`) },
});

interface Query {
  select: () => Query;
  eq: (column: string, value: unknown) => Query;
  gte: (column: string, value: string) => Query;
  lte: (column: string, value: string) => Query;
  order: (column: string, how?: { ascending?: boolean }) => Query;
  range: (from: number, to: number) => Promise<{ data: Saved[] | null; error: { code: string } | null }>;
}

/** Below nought when `a` comes first going up. */
const compared = (a: Saved, b: Saved, column: string) => (String(a[column]) < String(b[column]) ? -1 : String(a[column]) > String(b[column]) ? 1 : 0);

function database(rows: Saved[], failOnPage?: { page: number; code: string }) {
  let page = 0;
  return {
    from(table: string): Query {
      expect(table).toBe('ranking_factor_days');
      let kept = [...rows];
      const sorts: [string, number][] = [];
      const query: Query = {
        select: () => query,
        eq: (column: string, value: unknown) => { kept = kept.filter((one) => one[column] === value); return query; },
        gte: (column: string, value: string) => { kept = kept.filter((one) => String(one[column]) >= value); return query; },
        lte: (column: string, value: string) => { kept = kept.filter((one) => String(one[column]) <= value); return query; },
        order: (column: string, { ascending = true } = {}) => { sorts.push([column, ascending ? 1 : -1]); return query; },
        range: async (from: number, to: number) => {
          if (failOnPage?.page === page++) return { data: null, error: { code: failOnPage.code } };
          kept.sort((a, b) => sorts.reduce((found, [column, way]) => found || way * compared(a, b, column), 0));
          return { data: kept.slice(from, to + 1), error: null };
        },
      };
      return query;
    },
  };
}

const daysOf = (answer: Awaited<ReturnType<typeof readFactorDays>>) => (answer.status === 'read' ? answer.days : answer.status);

it("reads one company's days, newest first, inside the days asked for", async () => {
  const client = database([row('AAA', '2026-12-01'), row('AAA', '2026-12-03'), row('BBB', '2026-12-03'), row('AAA', '2026-12-02'), row('AAA', '2026-11-30')]);
  expect(daysOf(await readFactorDays('aaa', { from: '2026-12-01', client }))).toMatchObject([
    { symbol: 'AAA', day: '2026-12-03' }, { symbol: 'AAA', day: '2026-12-02' }, { symbol: 'AAA', day: '2026-12-01' },
  ]);
  expect(daysOf(await readFactorDays('AAA', { from: '2026-12-01', to: '2026-12-02', client }))).toHaveLength(2);
});

it('gives each factor its own value, reason, figures, source and dates, and keeps nought apart from missing', async () => {
  const [day] = daysOf(await readFactorDays('AAA', { from: '2026-12-01', client: database([row('AAA', '2026-12-01')]) })) as Exclude<ReturnType<typeof daysOf>, string>;
  expect(day).toMatchObject({ savedAt: '2026-12-01T22:00:00+00:00', rulesVersion: 'factors-1 weights-1', appVersion: 'v1', correction: null });
  expect(day!.readings.map((one) => one.factor)).toEqual([...SAVED_ORDER]);
  expect(day!.readings[0]).toEqual({
    factor: 'technical', value: 0, missing: null, figures: { score: 61.5 }, source: 'Source of technical', asOf: '2026-12-01', publicOn: null, readAt: '2026-12-01T21:00:00+00:00',
  });
  expect(day!.readings[8]).toEqual({ factor: 'downside', value: null, missing: 'not-read', figures: {}, source: 'Source of downside', asOf: null, publicOn: null, readAt: null });
});

it('gives the newest correction, or the first save when asked for it', async () => {
  const client = database([row('AAA', '2026-12-01', 0, 0.5), row('AAA', '2026-12-01', 2, 0.75), row('AAA', '2026-12-01', 1, 0.25)]);
  const corrected = daysOf(await readFactorDays('AAA', { from: '2026-12-01', client }));
  expect(corrected).toHaveLength(1);
  expect(corrected).toMatchObject([{ correction: 'reason 2', factors: [0.75, ...Array(8).fill(null)] }]);
  expect(daysOf(await readFactorDays('AAA', { from: '2026-12-01', corrected: false, client }))).toMatchObject([{ correction: null, factors: [0.5, ...Array(8).fill(null)] }]);
});

it('reads every company of one day past the first page, ready to rank', async () => {
  const names = Array.from({ length: 1001 }, (_, i) => `Z${String(i).padStart(4, '0')}`);
  const client = database([...names.map((name, i) => row(name, '2026-12-01', 0, i / 1001)), row('AAA', '2026-12-02')]);
  const answer = await readFactorDay({ day: '2026-12-01', client });
  if (answer.status !== 'read') throw new Error(answer.status);
  expect(answer.companies).toHaveLength(1001);
  expect(rank(answer.companies, 'recovery')[0]).toMatchObject({ symbol: 'Z1000', rank: 1 });
});

it('never calls a failed read an empty one', async () => {
  const ask = (client: ReturnType<typeof database> | null) => readFactorDays('AAA', { from: '2026-12-01', client });
  expect(await ask(database([]))).toEqual({ status: 'read', days: [] });
  expect(await ask(null)).toEqual({ status: 'no-database' });
  expect(await ask(database([], { page: 0, code: 'PGRST205' }))).toEqual({ status: 'not-applied' });
  expect(await ask(database([], { page: 0, code: '57014' }))).toEqual({ status: 'not-read' });
  expect(await ask({ from: () => { throw new Error('down'); } })).toEqual({ status: 'not-read' });
  const long = Array.from({ length: 1001 }, (_, i) => row(`Z${i}`, '2026-12-01'));
  expect(await readFactorDay({ day: '2026-12-01', client: database(long, { page: 1, code: '57014' }) })).toEqual({ status: 'not-read' });
});

it('gives the newest day when none is named, whole, with the companies nothing was read for', async () => {
  const bare = { ...row('BBB', '2026-12-02', 0, null), missing: Array(9).fill('not-read') };
  const client = database([row('AAA', '2026-12-01'), row('CCC', '2026-12-01'), row('AAA', '2026-12-02'), bare]);
  const answer = await readFactorDay({ expect: ['AAA', 'bbb', 'CCC'], client });
  expect(answer).toMatchObject({ status: 'read', day: '2026-12-02', rulesVersion: 'factors-1 weights-1', lacking: ['CCC'], companies: [{ symbol: 'AAA' }, { symbol: 'BBB' }] });
  if (answer.status !== 'read') throw new Error(answer.status);
  // Kept as saved: "did not load" is never turned into "none held".
  expect(answer.companies[1]!.readings.map((one) => one.missing)).toEqual(Array(9).fill('not-read'));
});

it('says a day has mixed rules, and corrects every company or none', async () => {
  const client = database([row('AAA', '2026-12-01'), row('BBB', '2026-12-01', 0, 0.5), { ...row('BBB', '2026-12-01', 1, 0.25), rules_version: 'factors-2 weights-1' }]);
  expect(await readFactorDay({ client })).toMatchObject({ rulesVersion: null, companies: [{ correction: null }, { correction: 'reason 1' }] });
  expect(await readFactorDay({ corrected: false, client })).toMatchObject({ rulesVersion: 'factors-1 weights-1', companies: [{ correction: null }, { correction: null }] });
});

it('keeps no day saved apart from a newest day that could not be read', async () => {
  expect(await readFactorDay({ client: database([]) })).toEqual({ status: 'none-saved' });
  expect(await readFactorDay({ day: '2026-12-05', client: database([row('AAA', '2026-12-01')]) })).toEqual({ status: 'none-saved' });
  expect(await readFactorDay({ client: null })).toEqual({ status: 'no-database' });
  expect(await readFactorDay({ client: database([], { page: 0, code: 'PGRST205' }) })).toEqual({ status: 'not-applied' });
  expect(await readFactorDay({ client: database([row('AAA', '2026-12-01')], { page: 0, code: '57014' }) })).toEqual({ status: 'not-read' });
  expect(await readFactorDay({ client: database([row('AAA', '2026-12-01')], { page: 1, code: '57014' }) })).toEqual({ status: 'not-read' });
});
