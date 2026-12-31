import { describe, expect, it } from 'vitest';
import { roleBasis, roleReviewDue, roleReviewQueue, themeDefinition, themeEvidence, THEME_LIBRARY } from '@/lib/theme-library';
import { getCapitalEvents, getThemeCompanies, getThemes, scoreCompany, type ThemeCompany } from '@/lib/world-radar';

const company = (patch: Partial<ThemeCompany>): ThemeCompany => ({
  symbol: 'ZZA', name: 'Zed A', theme: 'power-grid', nodes: [], sizeBucket: 'mid', exposure: 'direct', whyItMatters: 'It makes switches.', evidence: 50,
  evidenceSummary: 'One order.', financialQuality: 50, liquidity: 50, crowding: 30, hypeRisk: 30, dilutionRisk: 30, risks: [], ...patch,
});
const url = 'https://www.sec.gov/press/story';

describe('what each theme means', () => {
  it('defines every theme once, with what counts, what does not, other names and an example the theme really lists', () => {
    expect(THEME_LIBRARY.map(({ slug }) => slug).sort()).toEqual(getThemes().map(({ slug }) => slug).sort());
    for (const { slug } of getThemes()) {
      const entry = themeDefinition(slug)!;
      expect(entry.version, slug).toBeGreaterThanOrEqual(1);
      expect(entry.finished.length, slug).toBeGreaterThan(0);
      expect(entry.reviewed, slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const list of [entry.includes, entry.excludes, entry.aliases]) expect(list.length, slug).toBeGreaterThan(0);
      const example = getThemeCompanies(slug).find(({ symbol }) => symbol === entry.example.symbol);
      expect(example && roleBasis(example, '2026-12-31').kind, `${slug}: ${entry.example.symbol}`).toBe('published');
    }
  });
  it('gives no two themes the same other name', () => {
    const names = THEME_LIBRARY.flatMap(({ aliases }) => aliases.map((name) => name.toLowerCase()));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('where a role comes from', () => {
  it('is a publication only with a link and a real day that has come, and Lyra’s own view otherwise', () => {
    expect(roleBasis(company({ sourceUrl: url, sourceDate: '2026-06-01' }), '2026-12-31')).toEqual({ kind: 'published', date: '2026-06-01', due: '2027-06-01', overdue: false });
    for (const patch of [{}, { sourceUrl: url }, { sourceDate: '2026-06-01' }, { sourceUrl: url, sourceDate: '2026-02-30' }, { sourceUrl: url, sourceDate: '2027-01-01' }]) {
      expect(roleBasis(company(patch), '2026-12-31')).toEqual({ kind: 'lyra-view' });
    }
  });
  it('is due another look a year after its source, and overdue from the next day', () => {
    expect(roleReviewDue('2024-02-29')).toBe('2025-03-01');
    const role = company({ sourceUrl: url, sourceDate: '2025-12-31' });
    expect(roleBasis(role, '2026-12-31')).toMatchObject({ overdue: false });
    expect(roleBasis(role, '2027-01-01')).toMatchObject({ overdue: true });
  });
});

describe('the review queue', () => {
  it('puts a questioned role first, then one with no source, then an old source, each company once', () => {
    const queue = roleReviewQueue([
      company({ symbol: 'OLD', sourceUrl: url, sourceDate: '2024-01-01' }),
      company({ symbol: 'FINE', sourceUrl: url, sourceDate: '2026-12-01' }),
      company({ symbol: 'NONE' }),
      company({ symbol: 'ASKED', sourceUrl: url, sourceDate: '2024-01-01', openQuestion: 'The plant was dropped.' }),
    ], '2026-12-31');
    expect(queue.map(({ company: { symbol }, reason }) => [symbol, reason])).toEqual([['ASKED', 'open-question'], ['NONE', 'no-source'], ['OLD', 'old-source']]);
  });
});

describe('new evidence in a theme', () => {
  it('counts a publication as new for seven days and never again, however lately its role was checked', () => {
    // SentinelOne's results are dated 3 Dec 2026 and its role was read again on 31 Dec.
    const isNew = (today: string) => themeEvidence('cybersecurity', today).newThisWeek.map(({ symbol }) => symbol).includes('S');
    expect(['2026-12-02', '2026-12-03', '2026-12-09', '2026-12-10', '2026-12-31'].map(isNew)).toEqual([false, true, true, false, false]);
  });
  it('still names the newest source when the week brought none', () => {
    const { newThisWeek, newest } = themeEvidence('cybersecurity', '2026-12-31');
    expect(newThisWeek).toEqual([]);
    expect(newest?.symbol).toBe('S');
  });
});

describe('one rule for the tie to a theme', () => {
  const tie = (slug: string, symbol: string) => getThemeCompanies(slug).find((one) => one.symbol === symbol)?.exposure;
  it('gives companies that sell the same kind of thing the same tie', () => {
    for (const symbol of ['VRT', 'ETN', 'MOD', 'POWL', 'GEV']) expect(tie('agi-infrastructure', symbol), symbol).toBe('direct'); // complete equipment in the data centre
    for (const symbol of ['TSM', 'AVGO', 'CRDO', 'ALAB', 'CEG', 'VST']) expect(tie('agi-infrastructure', symbol), symbol).toBe('supplier'); // chips, cables and power for it
    for (const symbol of ['UMAC', 'AMPX', 'MRCY', 'HWM']) expect(tie('defence-drones', symbol), symbol).toBe('supplier'); // parts for someone else's system
    for (const symbol of ['GFS', 'AMKR', 'AAPL', 'TXN']) expect(tie('semiconductors', symbol), symbol).toBe('direct'); // designs or makes chips
    for (const symbol of ['SNPS', 'ARM', 'ONTO', 'ENTG']) expect(tie('semiconductors', symbol), symbol).toBe('supplier'); // tools and building blocks
    for (const symbol of ['LDOS', 'TLS']) expect(tie('cybersecurity', symbol), symbol).toBe('direct');
  });
  it('leaves the June score where it was when a label is corrected', () => {
    const june = company({ exposure: 'second-order', nodes: [] });
    const corrected = company({ exposure: 'direct', nodes: ['agi-cooling-thermal'], theme: 'agi-infrastructure', scoredAs: { exposure: 'second-order', nodes: [], theme: 'power-grid' } });
    expect(scoreCompany(corrected, undefined, [])).toEqual(scoreCompany(june, undefined, []));
    expect(scoreCompany({ ...corrected, scoredAs: undefined }, undefined, []).total).not.toBe(scoreCompany(june, undefined, []).total);
  });
});

describe('the company list', () => {
  it('does not list a company whose shares have stopped trading', () => {
    const listed = getThemeCompanies().map(({ symbol }) => symbol);
    // Varonis was bought by Proofpoint on 28 December 2026, and Iridium by Rocket Lab on 17 December 2026.
    for (const gone of ['VRNS', 'IRDM']) expect(listed).not.toContain(gone);
  });
  it('names each company once in a theme, and a role with no publication says whose view it is', () => {
    const all = getThemeCompanies();
    expect(new Set(all.map(({ symbol, theme }) => `${theme}:${symbol}`)).size).toBe(all.length);
    for (const one of all) if (roleBasis(one, '2026-12-31').kind === 'lyra-view') expect(one.themeTieNote, one.symbol).toMatch(/^Lyra’s own view\./);
  });
  it('keeps the magnet contract with Tokamak Energy, not Furukawa', () => {
    const furukawa = getThemeCompanies('fusion-energy').find(({ symbol }) => symbol === '5801.T')!;
    expect(`${furukawa.whyItMatters} ${furukawa.evidenceSummary}`).not.toMatch(/partner for|70M|70 million/i);
    expect(getCapitalEvents('fusion-energy').find(({ id }) => id === 'ce-2026-06-furukawa-tokamak-uk-hts')?.summary).toContain('Tokamak Energy, not Furukawa, was named');
  });
});
