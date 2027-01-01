import { describe, expect, it } from 'vitest';
import { kindBySlug, kindOfCode } from '@/lib/emerging-winner/industries';
import { evidenceByIndustry, evidenceWeek, type EvidenceCompany } from '@/lib/new-evidence';
import { themeEvidence } from '@/lib/theme-library';
import { getThemeCompanies, getThemes, type ThemeCompany } from '@/lib/world-radar';

const company = (symbol: string, patch: Partial<ThemeCompany> = {}): ThemeCompany => ({
  symbol, name: `${symbol} Ltd`, theme: 'power-grid', nodes: [], sizeBucket: 'mid', exposure: 'direct', whyItMatters: 'It makes switches.', evidence: 50,
  evidenceSummary: 'One order.', financialQuality: 50, liquidity: 50, crowding: 30, hypeRisk: 30, dilutionRisk: 30, risks: [], ...patch,
});
const from = (sourceDate: string, patch: Partial<ThemeCompany> = {}): Partial<ThemeCompany> => ({ sourceUrl: 'https://www.sec.gov/press/story', sourceDate, ...patch });
const symbols = (list: EvidenceCompany[]) => list.map(({ symbol }) => symbol);
const TODAY = '2026-12-31';

describe('the week', () => {
  it('is the seven days to today, across a year end, each with what came out on it', () => {
    const { days } = evidenceWeek('2027-01-02', [company('AAA', from('2026-12-27')), company('BBB', from('2027-01-02')), company('OUT', from('2026-12-26'))]);
    expect(days.map(({ date }) => date)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(days.map(({ companies }) => symbols(companies))).toEqual([['AAA'], [], [], [], [], [], ['BBB']]);
  });
  it('goes by the day a source came out, never the day Lyra read it, and never takes one from the future', () => {
    const week = evidenceWeek(TODAY, [company('READ', from('2026-06-01', { roleChecked: TODAY })), company('LATER', from('2027-01-01'))]);
    expect(week.cameOut).toEqual([]);
    expect(week.newest?.symbol).toBe('READ');
    expect(week.counts).toEqual({ new: 0, toCheck: 1, questions: 0, current: 1, total: 2 });
  });
});

describe('each company is counted once', () => {
  it('as a question first, then no source, an old source, new, and current', () => {
    const week = evidenceWeek(TODAY, [
      company('ASK', from('2026-12-30', { openQuestion: 'Is the sale done?' })), company('NONE'), company('OLD', from('2025-12-30')),
      company('NEW', from('2026-12-25')), company('YEAR', from('2025-12-31')),
    ]);
    expect(Object.fromEntries(week.themes[0]!.companies.map(({ symbol, state }) => [symbol, state]))).toEqual({ ASK: 'question', NONE: 'no-source', OLD: 'old', NEW: 'new', YEAR: 'current' });
    expect(week.counts).toEqual({ new: 1, toCheck: 2, questions: 1, current: 1, total: 5 });
    // Its publication is still listed in the week it came out.
    expect(symbols(week.cameOut)).toEqual(['NEW', 'ASK']);
  });
  it('and the counts add up to every company, on any day', () => {
    for (const today of ['2026-06-30', '2026-12-03', TODAY, '2028-01-01']) {
      const { counts, themes } = evidenceWeek(today);
      expect(counts.new + counts.toCheck + counts.questions + counts.current, today).toBe(getThemeCompanies().length);
      expect(themes.reduce((sum, { companies }) => sum + companies.length, 0), today).toBe(counts.total);
    }
  });
});

describe('the real list', () => {
  it('has the eight sources that came out in the week to 3 December', () => {
    expect(evidenceWeek('2026-12-03').cameOut.map(({ symbol, published }) => [symbol, published])).toEqual([
      ['CRWD', '2026-11-30'], ['RBRK', '2026-11-30'], ['CRDO', '2026-12-01'], ['ENTG', '2026-12-01'],
      ['OKTA', '2026-12-01'], ['VST', '2026-12-02'], ['AGX', '2026-12-03'], ['S', '2026-12-03'],
    ]);
  });
  it('has a quiet week to 20 December that says what was last, and the week to 31 December says what turns a year old next', () => {
    const quiet = evidenceWeek('2026-12-20');
    expect(quiet.cameOut).toEqual([]);
    expect([quiet.newest?.symbol, quiet.newest?.published]).toEqual(['AVGO', '2026-12-09']);
    const week = evidenceWeek(TODAY);
    expect(week.cameOut.map(({ symbol, published }) => [symbol, published])).toEqual([['RKLB', '2026-12-27'], ['RGTI', '2026-12-29'], ['NVX', '2026-12-30']]);
    expect(week.dueNext).toHaveLength(6);
    expect(week.dueNext.map(({ due }) => due)).toEqual([...week.dueNext.map(({ due }) => due)].sort());
    for (const { due } of week.dueNext) expect(due >= TODAY).toBe(true);
  });
  it('agrees with what each theme page works out for itself', () => {
    for (const today of ['2026-12-03', TODAY]) {
      const { themes } = evidenceWeek(today);
      expect(themes.map(({ slug }) => slug).sort()).toEqual(getThemes().map(({ slug }) => slug).sort());
      for (const { slug, companies } of themes) {
        const own = themeEvidence(slug, today);
        const inState = (...states: string[]) => symbols(companies.filter(({ state }) => states.includes(state)));
        const queued = (reason: string) => own.queue.filter((role) => role.reason === reason).map((role) => role.company.symbol);
        expect(inState('question'), slug).toEqual(queued('open-question'));
        expect(inState('no-source'), slug).toEqual(queued('no-source'));
        expect(inState('old'), slug).toEqual(queued('old-source'));
      }
    }
  });
});

describe('themes and industries', () => {
  it('puts a theme with something new first, then one with a question, then the most to check', () => {
    const week = evidenceWeek(TODAY, [
      company('A1', { theme: 'space-economy' }), company('A2', { theme: 'space-economy' }), company('B1', { theme: 'semiconductors' }),
      company('C1', from('2026-06-01', { theme: 'power-grid', openQuestion: 'Is it built?' })), company('D1', from(TODAY, { theme: 'cybersecurity' })),
    ]);
    expect(week.themes.map(({ slug, toCheck }) => [slug, toCheck])).toEqual([['cybersecurity', 0], ['power-grid', 0], ['space-economy', 2], ['semiconductors', 1]]);
  });
  it('groups by the code each company files under, and keeps one with no code in sight', () => {
    const filed: Record<string, number> = { AAA: 7372, BBB: 7372, CCC: 4911 };
    const groups = evidenceByIndustry(evidenceWeek(TODAY, ['CCC', 'ZZZ', 'BBB', 'AAA'].map((symbol) => company(symbol))).themes[0]!.companies, (symbol) => kindBySlug(kindOfCode(filed[symbol]))?.label ?? null);
    expect(groups.map(({ industry, companies }) => [industry, symbols(companies)])).toEqual([['Software', ['AAA', 'BBB']], ['Utilities', ['CCC']], [null, ['ZZZ']]]);
  });
});
