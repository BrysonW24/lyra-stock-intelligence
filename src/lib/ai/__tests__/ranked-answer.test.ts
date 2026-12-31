import { describe, expect, it } from 'vitest';
import { FACTORS, type CompanyFactors, type Factor, type FactorReading, type MissingReason } from '@/lib/research/factors';
import { mayAskForRanking, rankedReply, rankingAsk, RANKING_UNREAD, type RankHorizon } from '../ranked-answer';

const SCANNED = [
  { symbol: 'MU', companyName: 'Micron Technology' },
  { symbol: 'PLTR', companyName: 'Palantir Technologies' },
  { symbol: 'AMD', companyName: 'Advanced Micro Devices' },
  { symbol: 'ZZZ', companyName: 'ZZZ' },
];

const SOURCE: Record<Factor, string> = {
  technical: 'Lyra recovery score, from hourly prices',
  financial: 'Finnhub company figures',
  funds: 'SEC 13F filings',
  insiders: 'SEC Form 4 filings',
  awards: 'USAspending.gov',
  chain: 'Daily closes of the other companies on its supply chain links',
  theme: 'Daily closes of the other companies in its themes',
  news: 'Stored headlines, tone scored by Lyra',
  downside: 'Stored closing prices',
};

type Cell = number | MissingReason;
/** One company from nine cells, in the order rank.ts weighs them: a place from -1 to 1, or why there is none. */
function company(symbol: string, cells: readonly Cell[], figures: Partial<Record<Factor, Record<string, number>>> = {}, asOf = '2026-12-30'): CompanyFactors {
  const readings = FACTORS.map((factor, i): FactorReading => {
    const cell = cells[i]!;
    return typeof cell === 'number'
      ? { factor, value: cell, figures: figures[factor] ?? {}, asOf, source: SOURCE[factor], missing: null }
      : { factor, value: null, figures: {}, asOf: cell === 'too-old' ? '2026-12-01' : null, source: SOURCE[factor], missing: cell };
  });
  return { symbol, factors: readings.map((reading) => reading.value), readings };
}

const ALL = [
  company('MU', [1, 1, 1, 1, 1, 1, 1, 1, 1], {
    technical: { score: 82 },
    financial: { salesGrowthPct: 46.04, operatingMarginPct: 22.5 },
    funds: { netFunds: 2, fundsNaming: 5 },
    insiders: { balance: 0.6, boughtUsd: 1_200_000, soldUsd: 300_000 },
    awards: { shareOfValuePct: 0.125, awardsUsd: 150_000_000 },
    chain: { othersMovedPct: 12.34 },
    theme: { othersMovedPct: -3.2 },
    news: { averageTone: 0.214, headlines: 14 },
    downside: { deepestFallPct: -34.56 },
  }),
  company('PLTR', [0.5, 0.5, 'not-applicable', 0, 'not-collected', 'not-applicable', 0.2, 'not-read', -0.4]),
  company('AMD', [-1, 'too-old', 'not-collected', 'not-collected', 'not-collected', 'not-collected', 'not-collected', 'not-read', 'not-collected']),
  company('ZZZ', ['not-collected', 'not-collected', 'not-collected', 'not-collected', 'not-collected', 'not-collected', 'not-collected', 'not-read', 'not-collected']),
];

const TAKEN: [string, RankHorizon | null, string[]][] = [
  ['Rank the companies over three years', 'three-year', []],
  ['rank every stock for the long term', 'three-year', []],
  ['Rank the scanned names over six months', 'six-month', []],
  ['Which companies rank highest for a recovery?', 'recovery', []],
  ['What is the ranking?', null, []],
  ['Where does Micron rank?', null, ['MU']],
  ['How do MU and PLTR rank over 3 years?', 'three-year', ['MU', 'PLTR']],
  ['Give me your assessment of Palantir', null, ['PLTR']],
  ['What are the strongest companies for the long term?', 'three-year', []],
  ['Which are the best stocks in the whole database?', null, []],
];

describe('which questions are put to the ranking', () => {
  it.each(TAKEN)('%s', (question, horizon, symbols) => {
    expect(mayAskForRanking(question)).toBe(true);
    expect(rankingAsk(question, SCANNED)).toEqual({ horizon, symbols });
  });

  it.each([
    // Another list, a reading of the scan's own, or the reader's own book.
    'Rank my holdings',
    'Can I rank MU against peers?',
    'Which themes rank highest?',
    'Rank the scan by RSI',
    'Which names rank highest on volume?',
    'What are the top-scoring names today?',
    // How it is made is for the guides.
    'How does the ranking work?',
    // No view and not all of them: the scan answers these as it did.
    'What are the top stocks today?',
    'Which is the strongest name on the scan?',
    // An assessment of nothing named.
    'Assess the market for me',
    'What does Micron do?',
  ])('leaves alone: %s', (question) => {
    expect(rankingAsk(question, SCANNED)).toBeNull();
  });
});

describe('a ranking of every scanned company', () => {
  const said = (question: string, rows: readonly CompanyFactors[] | 'unread' = ALL) => rankedReply(rankingAsk(question, SCANNED)!, rows, SCANNED);

  it('lists one view highest first, each with its score and how much was measured', () => {
    const { text, suggestions } = said('Rank the companies over three years');
    expect(text).toContain('Three-year view, highest first:');
    expect(text).toContain('1. Micron Technology (MU): 100 out of 100, with 100% of the weight measured.');
    expect(text.indexOf('Micron Technology (MU)')).toBeLessThan(text.indexOf('Palantir Technologies (PLTR)'));
    expect(text.indexOf('Palantir Technologies (PLTR)')).toBeLessThan(text.indexOf('Advanced Micro Devices (AMD)'));
    // Nothing of ZZZ was measured, so it has no place, and the count says so.
    expect(text).not.toMatch(/\d\. ZZZ/);
    expect(text).toContain('Three-year view: 3 of 4 companies placed, 1 with the whole weight measured.');
    expect(text).not.toContain('Recovery view');
    expect(suggestions).toEqual(['Rank the companies for a recovery', 'Rank the companies over six months']);
  });

  it('gives all three views when none is named', () => {
    const { text } = said('What is the ranking?');
    for (const view of ['Recovery view, highest first:', 'Six-month view, highest first:', 'Three-year view, highest first:']) expect(text).toContain(view);
  });

  it('says what was least measured, what could not be read, and the day the figures run to', () => {
    const { text } = said('Rank the companies over six months');
    expect(text).toContain('Least measured: fund filings for 1, federal contracts for 1 and supply chain neighbours for 1 of 4 companies.');
    expect(text).toContain('Lyra could not read headline tone just now, so nothing is counted there.');
    expect(text).toContain('recovery score 30 Dec 2026');
    expect(text).toContain('A factor with no figure adds nothing either way');
  });

  it('counts only the factors a view weighs', () => {
    // The recovery view gives fund filings no weight, so their gaps are not its gaps.
    expect(said('Rank the companies for a recovery').text).not.toContain('fund filings');
  });

  it('is research, with untested weights, and never a tip or a promise', () => {
    for (const question of ['Rank the companies over three years', 'What is the ranking?', 'Where does Micron rank?', 'What are the best stocks for the long term?']) {
      const { text, suggestions } = said(question);
      expect(text).toMatch(/^Research only: this is where a company sits among the 4 that Lyra scans/);
      expect(text).toContain('It is not advice and it forecasts no price.');
      expect(text).toContain('The weights are untested');
      for (const words of [text, ...suggestions]) expect(words).not.toMatch(/\b(?:buy|sell|should|recommend|will|return|returns|outperform|guarantee|target)\b/i);
    }
  });

  it('says a failed read as a failed read, and gives no names', () => {
    expect(said('Rank the companies over three years', 'unread')).toEqual(RANKING_UNREAD);
    expect(said('Rank the companies over three years', [])).toEqual(RANKING_UNREAD);
    expect(RANKING_UNREAD.text).toContain('could not read its stored figures');
  });

  it('gives no ranking when nothing at all was measured', () => {
    const none = [company('MU', FACTORS.map(() => 'not-read' as const)), company('PLTR', FACTORS.map(() => 'not-read' as const))];
    const { text } = said('Rank the companies over three years', none);
    expect(text).toContain('None of the 2 companies Lyra scans had a factor measured just now');
    expect(text).not.toContain('highest first');
  });
});

describe("one company's place", () => {
  const said = (question: string) => rankedReply(rankingAsk(question, SCANNED)!, ALL, SCANNED).text;

  it('gives its place in each view, then every factor with its figures, source and day', () => {
    const text = said('Where does Micron rank?');
    expect(text).toContain('Micron Technology (MU):');
    expect(text).toContain('- Recovery view: place 1 of 3, 100 out of 100, with 100% of the weight measured.');
    expect(text).toContain('- Three-year view: place 1 of 3, 100 out of 100, with 100% of the weight measured.');
    expect(text).toContain('- Recovery score: 1, from a score of 82 (Lyra recovery score, from hourly prices, 30 Dec 2026).');
    expect(text).toContain('- Sales growth and margin: 1, from sales growth of 46% and an operating margin of 22.5% (Finnhub company figures, 30 Dec 2026).');
    expect(text).toContain('- Fund filings: 1, from tracked funds adding less those cutting came to 2, among 5 that name it (SEC 13F filings, 30 Dec 2026).');
    expect(text).toContain('- Insider trades: 1, from insider purchases of US$1,200,000 and sales outside a plan of US$300,000 (SEC Form 4 filings, 30 Dec 2026).');
    expect(text).toContain('- Federal contracts: 1, from federal contracts of US$150,000,000 over two years, 0.13% of its market value (USAspending.gov, 30 Dec 2026).');
    expect(text).toContain('- Headline tone: 1, from an average tone of 0.21 over 14 headlines (Stored headlines, tone scored by Lyra, 30 Dec 2026).');
    expect(text).toContain('- Deepest fall in a year: 1, from a deepest fall of 34.6% from a high (Stored closing prices, 30 Dec 2026).');
  });

  it('says why a factor has no value, each reason apart', () => {
    const text = said('How do PLTR and AMD rank?');
    expect(text).toContain('- Fund filings: not measured, because it does not fit this company.');
    expect(text).toContain('- Federal contracts: not measured, because Lyra holds no figure for it, or too few companies have one to compare.');
    expect(text).toContain('- Headline tone: not measured, because Lyra could not read it just now.');
    expect(text).toContain('- Sales growth and margin: not measured, because the newest figure, from 1 Dec 2026, is too old to count.');
    // A place with no figures behind it is given without any.
    expect(text).toContain('- Recovery score: 0.5 (Lyra recovery score, from hourly prices, 30 Dec 2026).');
  });

  it('shows only the factors one view weighs, each with its weight', () => {
    const text = said('Where does Micron rank for a recovery?');
    expect(text).toContain('- Recovery score, 55 of 100 in this view: 1, from a score of 82');
    expect(text).toContain('- Deepest fall in a year, 20 of 100 in this view:');
    expect(text).not.toContain('Fund filings');
    expect(text).not.toContain('Six-month view');
  });

  it('says so of a company with nothing measured, and of one with no factors', () => {
    expect(said('Where does ZZZ rank?')).toContain('- Three-year view: not placed, because nothing that counts in it was measured.');
    expect(rankedReply({ horizon: null, symbols: ['NVDA'] }, ALL, SCANNED).text).toContain('NVDA: Lyra holds no factors for it, so it has no place.');
  });
});
