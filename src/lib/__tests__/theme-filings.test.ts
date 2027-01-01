/** A new SEC filing asks whether a company's place in its theme still holds, by the kind of filing alone. */
import { describe, expect, it } from 'vitest';
import { evidenceWeek } from '@/lib/new-evidence';
import { filingCovers } from '@/lib/sec/filings-live';
import { filingQuestion, filingQuestions } from '@/lib/theme-filings';
import type { ThemeCompany } from '@/lib/world-radar';

const TODAY = '2026-12-31';
const filing = (items: string, filed = '2026-12-16', over: { symbol?: string; form?: string; url?: string } = {}) => {
  const form = over.form ?? '8-K';
  return { symbol: 'XAAA', form, filed, covers: filingCovers(form, items), url: `https://www.sec.gov/Archives/edgar/data/1/${items}-${filed}.htm`, ...over };
};
const role = (over: Partial<ThemeCompany> = {}) => ({ symbol: 'XAAA', sourceDate: '2026-11-02', ...over });
const company = (over: Partial<ThemeCompany> = {}): ThemeCompany => ({
  symbol: 'XAAA', name: 'Alder', theme: 'power-grid', nodes: [], sizeBucket: 'mid', exposure: 'direct', whyItMatters: '', evidence: 0, evidenceSummary: 'Alder said so.',
  financialQuality: 0, liquidity: 0, crowding: 0, hypeRisk: 0, dilutionRisk: 0, risks: [], sourceDate: '2026-11-02', sourceUrl: 'https://www.sec.gov/Archives/example/report.htm', ...over,
});

describe('which filings ask', () => {
  // The words come from SEC's item numbers through the app's own filingCovers, so a change there cannot quietly silence a question.
  it.each([
    ['1.02', 'that a major agreement ended'],
    ['1.03', 'about bankruptcy or receivership'],
    ['2.01,9.01', 'that it finished buying or selling a business or assets'],
    ['2.05', 'about the cost of closing or cutting part of its business'],
    ['2.06', 'that something it owns lost value'],
    ['5.01', 'that control of the company changed'],
  ])('asks after an 8-K with item %s', (items, said) => {
    expect(filingQuestion(role(), [filing(items)], TODAY)).toEqual({
      question: `Does its place here still hold, after it told the SEC on 16 Dec 2026 ${said}?`,
      filed: '2026-12-16',
      url: filing(items).url,
    });
  });

  it.each(['1.01', '2.02,9.01', '5.02', '5.07', '7.01', '8.01', '9.01', ''])('leaves an 8-K with item "%s" alone', (items) => {
    expect(filingQuestion(role(), [filing(items)], TODAY)).toBeNull();
  });

  it('leaves other forms, other companies, a day still to come and a link off the SEC site alone', () => {
    const none = [
      filing('2.01', '2026-12-16', { form: '6-K' }),
      filing('2.01', '2026-12-16', { symbol: 'XBBB' }),
      filing('2.01', '2027-01-01'),
      filing('2.01', '2026-12-16', { url: 'https://example.com/a.htm' }),
      filing('2.01', '2026-12-16', { url: 'not a link' }),
    ];
    for (const one of none) expect(filingQuestion(role(), [one], TODAY)).toBeNull();
  });

  it('asks about the most serious first, then the newest of its kind', () => {
    const asked = filingQuestion(role(), [filing('2.06', '2026-12-20'), filing('1.02,2.01', '2026-12-10'), filing('2.01', '2026-12-12')], TODAY);
    expect(asked?.filed).toBe('2026-12-12');
    expect(asked?.question).toContain('buying or selling');
  });
});

describe('only what Lyra has not looked at', () => {
  const on = (filed: string, over: Partial<ThemeCompany>) => filingQuestion(role(over), [filing('2.01', filed)], TODAY) !== null;

  it('takes a filing later than the source, not the one that came out with it', () => {
    expect(on('2026-12-16', { sourceDate: '2026-12-15' })).toBe(true);
    expect(on('2026-12-16', { sourceDate: '2026-12-16' })).toBe(false);
    expect(on('2026-12-16', { sourceDate: '2026-12-17' })).toBe(false);
  });

  it('stops asking once the role was checked on a later day', () => {
    expect(on('2026-12-16', { roleChecked: '2026-12-15' })).toBe(true);
    // The US day starts after the Sydney day of the same date, so that day's filing came after the check.
    expect(on('2026-12-16', { roleChecked: '2026-12-16' })).toBe(true);
    expect(on('2026-12-16', { roleChecked: '2026-12-17' })).toBe(false);
  });

  it('asks about a role with no source and no check', () => {
    expect(on('2026-12-16', { sourceDate: undefined })).toBe(true);
  });
});

describe('in the week', () => {
  const kept = { read: 1, filings: [filing('1.02')] };

  it('counts the company as a question, with the filing beside it', () => {
    const { bySymbol, read, readOn } = filingQuestions([company()], kept, '2026-12-30', TODAY);
    expect([read, readOn]).toEqual([1, '2026-12-30']);
    const week = evidenceWeek(TODAY, [company()], bySymbol);
    expect(week.counts).toEqual({ new: 0, toCheck: 0, questions: 1, current: 0, total: 1 });
    expect(week.questions[0]!.company.openQuestion).toBe(bySymbol.XAAA!.question);
    expect(week.questions[0]!.filing).toEqual(bySymbol.XAAA);
    expect(week.questions[0]!.published).toBe('2026-11-02');
  });

  it('never replaces a question Lyra asked itself', () => {
    const own = company({ openQuestion: 'Is the plant built?' });
    const [asked] = evidenceWeek(TODAY, [own], filingQuestions([own], kept, '2026-12-30', TODAY).bySymbol).questions;
    expect(asked!.company.openQuestion).toBe('Is the plant built?');
    expect(asked!.filing).toBeUndefined();
  });

  it('leaves the week as it was with no filing', () => {
    expect(evidenceWeek(TODAY, [company()], {})).toEqual(evidenceWeek(TODAY, [company()]));
  });
});
