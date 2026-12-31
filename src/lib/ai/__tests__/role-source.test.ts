/** Ask never gives a company's place in a theme without saying where it comes from and from when. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildGrounding } from '@/lib/ai/chat-context';
import { researchFor, researchText } from '@/lib/ai/company-research';
import { searchEvidence } from '@/lib/ai/tools';
import { demoDashboardData } from '@/lib/demo-data';
import { roleSourceWords } from '@/lib/theme-library';
import { getThemeCompanies, themeTie, type ThemeCompany } from '@/lib/world-radar';
import type { DashboardData } from '@/types/scanner';

const TODAY = '2026-12-31';
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T01:00:00Z`)); });
afterEach(() => { vi.useRealTimers(); });

const role = (patch: Partial<ThemeCompany>) => roleSourceWords(patch as ThemeCompany, TODAY);
const url = 'https://www.sec.gov/press/story';
const OWN_VIEW = 'This role is Lyra’s own view, with no dated source.';

describe('where a role comes from, in words', () => {
  it('names the site, the day of the publication and the day Lyra checked', () => {
    expect(role({ sourceUrl: url, sourceDate: '2026-08-04', roleChecked: '2026-12-30' })).toBe('Source for this role: sec.gov, 4 Aug 2026. Lyra checked it on 30 Dec 2026.');
    expect(role({ sourceUrl: url, sourceDate: '2026-05-04' })).toBe('Source for this role: sec.gov, 4 May 2026. Lyra assessed it in June 2026.');
  });
  it('says when the source is newer than Lyra’s last look', () => {
    const newer = 'published after Lyra’s look at the role';
    expect(role({ sourceUrl: url, sourceDate: '2026-08-04' })).toContain(newer);
    expect(role({ sourceUrl: url, sourceDate: '2026-08-04', roleChecked: '2026-08-03' })).toContain(newer);
    expect(role({ sourceUrl: url, sourceDate: '2026-08-04', roleChecked: '2026-08-04' })).not.toContain(newer);
  });
  it('says when the source is over a year old, and what is still open', () => {
    const words = role({ sourceUrl: url, sourceDate: '2025-05-07', openQuestion: 'Does its other steel still count?' });
    expect(words).toContain('over a year old, and the role has been due another check since 7 May 2026.');
    expect(words).toMatch(/Still open: Does its other steel still count\?$/);
  });
  it('calls a role with no usable source Lyra’s own view, and never shows a day for it', () => {
    for (const patch of [{}, { sourceUrl: url }, { sourceDate: '2026-05-04' }, { sourceUrl: url, sourceDate: '2027-01-01' }, { sourceUrl: 'not an address', sourceDate: '2026-05-04' }]) {
      expect(role(patch)).toBe(`${OWN_VIEW} Lyra assessed it in June 2026.`);
    }
  });
});

describe('every way Ask is given a role', () => {
  it('the search sends each company with its source and day, or says it is Lyra’s own view', () => {
    for (const company of getThemeCompanies()) {
      // The name and the ticker together: a short ticker alone is dropped by the search.
      const found = searchEvidence(`${company.name} ${company.symbol}`, 5000).find(({ id }) => id === `company:${company.symbol}`);
      expect(found?.text, company.symbol).toContain(roleSourceWords(company));
      expect(found?.text, company.symbol).toContain(company.sourceUrl ? 'Source for this role: ' : OWN_VIEW);
    }
  });
  it('the search names each tie in the words the theme page uses, with the research’s own note where it has one', () => {
    for (const company of getThemeCompanies()) {
      const text = searchEvidence(`${company.name} ${company.symbol}`, 5000).find(({ id }) => id === `company:${company.symbol}`)!.text;
      expect(text, company.symbol).toContain(`Tie to the theme: ${themeTie(company).replace(/\.$/, '')}. ${company.whyItMatters}`);
      expect(text, company.symbol).not.toContain(`${company.exposure} exposure`);
    }
  });
  it('the words for a tie never decide what the search finds', () => {
    // "Indirectly" is in the words for a tie, and a company is found by it only where its own research says it.
    const own = getThemeCompanies().filter(({ whyItMatters }) => /indirectly/i.test(whyItMatters)).map(({ symbol }) => `company:${symbol}`);
    expect(searchEvidence('indirectly', 5000).map(({ id }) => id).filter((id) => id.startsWith('company:')).sort()).toEqual(own.sort());
  });
  it('the words about a source never decide what the search finds', () => {
    // Every company line has these words once it is sent, and none was found by them.
    expect(searchEvidence('assessed', 5000).filter(({ id }) => id.startsWith('company:'))).toEqual([]);
  });
  it('the notes on a named company carry it', () => {
    const nvda = getThemeCompanies().find(({ symbol }) => symbol === 'NVDA')!;
    const data = { ...demoDashboardData, mode: 'solo', signals: [{ ...demoDashboardData.signals[0]!, symbol: 'NVDA', sample: false }] } as DashboardData;
    expect(researchText(researchFor(data, ['NVDA']))).toContain(roleSourceWords(nvda));
  });
  it('the notes on the reader’s own names carry it', () => {
    const nvda = getThemeCompanies().find(({ symbol }) => symbol === 'NVDA')!;
    const data = { ...demoDashboardData, portfolio: [{ ...demoDashboardData.portfolio[0]!, symbol: 'NVDA' }], watchlist: [] } as DashboardData;
    expect(buildGrounding(data, new Date())).toContain(`Tie to the theme: ${themeTie(nvda)}. ${roleSourceWords(nvda)}`);
  });
});
