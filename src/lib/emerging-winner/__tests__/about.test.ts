/** What an opened name's company does: stored words with their source, and nothing where none are stored. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ client: vi.fn(), facts: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: db.client }));
vi.mock('@/lib/ingestion/company-facts', async (original) => ({ ...(await original<object>()), readCompanyFacts: db.facts }));

import { listedWords, readAbout, researchAbout } from '@/lib/emerging-winner/about';
import { themedNames, themeOfName, themesOf } from '@/lib/emerging-winner/themes';

const does = { text: 'Makes robots that move goods.', yearEnded: '2025-12-31', filed: '2026-02-12', sourceUrl: 'https://www.sec.gov/Archives/edgar/data/1/report.htm', readAt: '2026-12-21T04:00:00Z' };

beforeEach(() => {
  db.client.mockReset().mockResolvedValue({});
  db.facts.mockReset().mockResolvedValue({ facts: {} });
});

describe('what it does', () => {
  it('is the sentence from its annual report where one is stored, with that report', async () => {
    db.facts.mockResolvedValue({ facts: { does } });
    expect(await readAbout('RKLB')).toEqual({ text: does.text, listed: 'Listed in the US (source: SEC ticker list)', source: 'Written from its annual report for the year to 31 Dec 2025', href: does.sourceUrl });
  });

  it('is the theme research\'s own few words without one, or the link of the supply chain it sits on', async () => {
    expect(await readAbout('VOYG')).toEqual({ text: 'Commercial space station (Starlab) and defence technology', listed: 'Listed in the US (source: SEC ticker list)', source: "From Lyra's research, June 2026" });
    expect(researchAbout('LUNR')?.text).toBe('In-space services');
  });

  it('is nothing for a name with neither, and never a word made up', async () => {
    expect(await readAbout('ZZZZ')).toBeNull();
    expect(researchAbout('ZZZZ')).toBeNull();
  });

  it('says a read that failed was not read, but keeps to the research where there is some', async () => {
    db.facts.mockResolvedValue({ facts: {}, unread: 'all' });
    expect(await readAbout('ZZZZ')).toBe('unread');
    expect(await readAbout('LUNR')).toMatchObject({ text: 'In-space services' });
  });

  it('asks for nothing stored where there is no database', async () => {
    db.client.mockResolvedValue(null);
    expect(await readAbout('ZZZZ')).toBeNull();
    expect(db.facts).not.toHaveBeenCalled();
  });
});

it('says where a name is listed by its ticker, and nothing for a market it has no words for', () => {
  expect(['RKLB', 'BRK-B', 'XRO.AX', '5801.T'].map((symbol) => listedWords(symbol))).toEqual([
    'Listed in the US (source: SEC ticker list)', 'Listed in the US (source: SEC ticker list)', 'Listed on the ASX (source: FinanceDatabase)', null,
  ]);
});

it('names Lyra\'s own scan list as the source for a name on Today\'s scan', async () => {
  expect(['NVDA', 'XRO.AX', '5801.T'].map((symbol) => listedWords(symbol, 'scan'))).toEqual(["Listed in the US (source: Lyra's scan list)", "Listed on the ASX (source: Lyra's scan list)", null]);
  expect(await readAbout('LUNR', 'scan')).toMatchObject({ text: 'In-space services', listed: "Listed in the US (source: Lyra's scan list)" });
});

describe('the theme a name is in', () => {
  it('is given for each name a list asks about, and for no other', () => {
    expect(themesOf(['OKLO', 'ZZZZ', undefined])).toEqual({ OKLO: themeOfName('OKLO')!.theme });
    expect(themesOf([])).toEqual({});
  });

  it('is the one the research files it under, named as Themes names it', () => {
    expect(themeOfName('OKLO')).toEqual({ company: 'Oklo', theme: { slug: 'nuclear-uranium', name: 'Nuclear and Uranium', label: 'Nuclear' } });
    expect(themeOfName('ZZZZ')).toBeUndefined();
  });

  it('is the same on the list as on the name\'s own page, for every company', () => {
    const { themes, names } = themedNames();
    for (const [symbol, { theme, company }] of Object.entries(names)) {
      expect(themeOfName(symbol)).toEqual({ company, theme: themes.find(({ slug }) => slug === theme) });
    }
  });
});
