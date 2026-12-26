import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The table as the database answers for it: only rows whose columns match every filter. */
interface Query {
  select(columns: string): Query;
  eq(column: string, value: unknown): Query;
  maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: { code: string } | null }>;
}
const { db } = vi.hoisted(() => ({ db: { set: true, down: false, rows: [] as Record<string, unknown>[] } }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    if (!db.set) return null;
    const from = (table: string) => {
      let found = table === 'small_cap_source_events' ? db.rows : [];
      const query: Query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          found = found.filter((row) => row[column] === value);
          return query;
        },
        maybeSingle: async () => (db.down ? { data: null, error: { code: '57014' } } : { data: found[0] ?? null, error: null }),
      };
      return query;
    };
    return { from };
  },
}));
vi.mock('@/lib/local-day-server', () => ({ savedZone: async () => 'Australia/Sydney' }));

import { FilingsCard, SmallCapFilings } from '@/components/smallcaps/SmallCapFilings';
import { readCompanyFilings } from '@/lib/sec/company-filings';

// The very row the nightly job writes: tests/test_small_company_filings.py holds the job to it.
const SAVED = JSON.parse(readFileSync('tests/fixtures/small-company-filings.json', 'utf8')) as { checksum: string; payload: Record<string, unknown> };
const save = (payload: Record<string, unknown>) => {
  db.rows = [{ ...SAVED, payload: { ...SAVED.payload, ...payload } }];
};
const page = async (symbol = 'POWL') => renderToStaticMarkup(await SmallCapFilings({ symbol }));

const asked = vi.fn(async () => new Response('', { status: 500 }));
beforeEach(() => {
  Object.assign(db, { set: true, down: false, rows: [SAVED] });
  asked.mockClear();
  vi.stubGlobal('fetch', asked);
});
afterEach(() => {
  // Whatever was saved, or was not, opening the page asked nobody.
  expect(asked).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('what a small company filed', () => {
  it('says what each filing is, when it was filed, and when the SEC was read', async () => {
    const html = await page();
    expect(html).toContain('Unregistered share sale');
    expect(html).toContain('Filed Mon 21 Dec');
    expect(html).toContain('href="https://www.sec.gov/Archives/edgar/data/80420/000008042026000004/news.htm"');
    expect(html).toContain('Source: SEC EDGAR, read 10:50pm, 26 Dec.');
    expect(html).toContain('Anything filed since is not listed yet.');
    expect(html).toContain('424B');
  });

  it("opens the company's own row and no other", async () => {
    expect((await readCompanyFilings('powl')).status).toBe('read');
    expect(await readCompanyFilings('LUNR')).toEqual({ status: 'not-saved' });
  });

  it('says nothing is saved yet, before the first night and with no database', async () => {
    db.rows = [];
    expect(await page()).toContain('Lyra has not saved what this company filed yet.');
    db.set = false;
    expect(await page()).toContain('Lyra has not saved what this company filed yet.');
  });

  it('tells an empty list from one it could not open', async () => {
    save({ filings: [] });
    expect(await page()).toContain('None of the forms Lyra lists was filed in the 30 days before the SEC was read.');
    db.down = true;
    const failed = await page();
    expect(failed).toContain('Lyra could not open what it saved');
    expect(failed).not.toMatch(/None of|not saved|read 10:50pm/);
  });

  it('shows nothing it cannot trust', async () => {
    const [good] = SAVED.payload.filings as Record<string, unknown>[];
    for (const wrong of [{ state: 'other' }, { readAt: 'last night' }, { filings: null }, { filings: [{ ...good, url: 'https://example.com/a' }] }, { filings: [{ ...good, filed: '21 Dec' }] }]) {
      save(wrong);
      expect(await readCompanyFilings('POWL')).toEqual({ status: 'unavailable' });
    }
  });

  it('never guesses a company, and says when it was looked for', async () => {
    save({ state: 'unclear', filings: [] });
    expect(await page()).toMatch(/do not point to one company.*read 10:50pm, 26 Dec/);
    save({ state: 'not-listed', filings: [] });
    expect(await page()).toMatch(/lists no company under this ticker.*read 10:50pm, 26 Dec/);
  });

  it('shows the newest eight of a longer list, and says so', async () => {
    const [first] = SAVED.payload.filings as Record<string, unknown>[];
    save({ filings: Array.from({ length: 9 }, (_, n) => ({ ...first, url: `https://www.sec.gov/${n}` })) });
    const html = await page();
    expect(html).toContain('The newest 8 of 9 are shown.');
    expect(html.match(/href="https:\/\/www\.sec\.gov\//g)).toHaveLength(8);
  });

  it('gives the time in the zone asked for', async () => {
    expect(renderToStaticMarkup(<FilingsCard read={await readCompanyFilings('POWL')} zone="America/New_York" />)).toContain('read 6:50am, 26 Dec.');
  });
});
