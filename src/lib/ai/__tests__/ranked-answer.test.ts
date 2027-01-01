import { describe, expect, it } from 'vitest';
import { FACTORS, type CompanyFactors, type Factor, type FactorReading, type MissingReason } from '@/lib/research/factors';
import { mayAskForRanking, rankedCompanies, rankedReply, rankingAsk, rankingRefusal, RANKING_UNREAD, type RankHorizon, type RankingAsk } from '../ranked-answer';

const SCANNED = [
  { symbol: 'MU', companyName: 'Micron Technology' },
  { symbol: 'PLTR', companyName: 'Palantir Technologies' },
  { symbol: 'AMD', companyName: 'Advanced Micro Devices' },
  { symbol: 'ZZZ', companyName: 'ZZZ' },
];
/** Every company Lyra has a name for: the scanned ones and one it does not scan. */
const KNOWN = [...SCANNED, { symbol: 'TSLA', companyName: 'Tesla' }];

const SOURCE: Record<Factor, string> = {
  technical: 'Lyra recovery score, from daily prices',
  financial: 'Finnhub company figures',
  funds: 'SEC 13F filings',
  insiders: 'SEC Form 4 filings',
  awards: 'USAspending.gov',
  chain: 'Daily closes of the companies on its supply chain links',
  theme: 'Daily closes of the companies in its themes, or in its industry when it is in no theme',
  news: 'Stored headlines, tone scored by Lyra',
  downside: 'Stored closing prices',
};

type Cell = number | MissingReason;
/** One company from nine cells, in the order rank.ts weighs them: a place from -1 to 1, or why there is none. */
function company(symbol: string, cells: readonly Cell[], figures: Partial<Record<Factor, Record<string, number>>> = {}, asOf = '2026-12-30'): CompanyFactors {
  const readings = FACTORS.map((factor, i): FactorReading => {
    const cell = cells[i]!;
    return typeof cell === 'number'
      ? { factor, value: cell, figures: figures[factor] ?? {}, asOf, publicOn: null, readAt: null, source: SOURCE[factor], missing: null }
      : { factor, value: null, figures: {}, asOf: cell === 'too-old' ? '2026-12-01' : null, publicOn: null, readAt: null, source: SOURCE[factor], missing: cell };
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
    chain: { groupMovedPct: 12.34, othersMovedPct: 13.5 },
    theme: { groupMovedPct: -3.2, othersMovedPct: -4.1 },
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
  ['Rank the companies for the short term', 'recovery', []],
  // Every company named is kept, so the answer can say which it left out.
  ['Rank Micron, Palantir and AMD', null, ['MU', 'PLTR', 'AMD']],
];

/** The question as the ranking takes it. Throws for one it leaves alone or refuses, so a test cannot pass on nothing. */
function taken(question: string): RankingAsk {
  const asked = rankingAsk(question, SCANNED);
  if (asked === null || 'refuse' in asked) throw new Error(`not taken: ${question}`);
  return asked;
}

describe('which questions are put to the ranking', () => {
  it.each(TAKEN)('%s', (question, horizon, symbols) => {
    expect(mayAskForRanking(question)).toBe(true);
    expect(rankingAsk(question, SCANNED)).toEqual({ horizon, symbols, notScanned: [] });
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
    // Something else about a company: it goes on as it did.
    "Assess Micron's latest results",
    'Where do I rank?',
    // A view or a count this answer does not give.
    'Rank the companies over five years',
    'What are the top 10 stocks for the long term?',
    // About buying, but not about which company.
    'What is the best way to buy shares?',
    // What has happened, not what will.
    'Which stocks had the best returns over the last three years?',
    // A name with no capital that Lyra does not scan: it cannot be told from any other word.
    'where does acme rank?',
    // Some of the companies, not one called that: a market or a country is no company's name.
    'Rank the Australian companies',
    'Rank the ASX stocks',
    'Rank the Nasdaq companies',
    'Rank the Tech stocks',
    'Rank the US companies',
    // Somebody else's ranking.
    'What is the Zacks ranking?',
    // A scanned company beside a name in no list of Lyra's: half an answer would be worse than none.
    'How do Micron and Acme rank?',
    'Where does Micron rank in AI?',
  ])('leaves alone: %s', (question) => {
    expect(rankingAsk(question, SCANNED)).toBeNull();
  });
});

describe('a ranking question that asks for more than a place', () => {
  it.each([
    'What are the best stocks to buy for the long term?',
    'Which are the best companies to invest in over three years?',
    'Rank the companies I should buy',
    'Rank the stocks worth buying over six months',
  ])('is advice, never a list: %s', (question) => {
    expect(rankingAsk(question, SCANNED)).toEqual({ refuse: 'advice' });
  });

  it.each(['Which stocks will give the best returns over three years?', 'Which companies will do best over the long term?'])('is a forecast, never a list: %s', (question) => {
    expect(rankingAsk(question, SCANNED)).toEqual({ refuse: 'forecast' });
  });

  it.each([
    'Rank the companies by dividend yield',
    'Rank the companies on debt',
    'Rank the companies by insider buying',
    'Where does Micron rank on debt?',
    'Which companies rank highest with the most insider buying?',
  ])('is a measure Lyra does not rank by, never the nine-factor list: %s', (question) => {
    expect(rankingAsk(question, SCANNED)).toEqual({ refuse: 'measure' });
  });

  it('refuses each in plain words, with no figure and no company', () => {
    const forecast = rankingRefusal('forecast', 'Which stocks will give the best returns over three years?', false);
    expect(forecast.text).toMatch(/^Lyra forecasts no price and no return, so it cannot say which companies do best from here\./);
    const measure = rankingRefusal('measure', 'Rank the companies by dividend yield', false);
    expect(measure.text).toMatch(/^Lyra has one ranking and cannot order companies by another measure\./);
    for (const { text, suggestions } of [forecast, measure]) {
      expect(text).toContain('nine measured factors: recovery score, sales growth and margin, fund filings, insider trades, federal contracts, supply chain neighbours, theme neighbours, headline tone and deepest fall in 180 days.');
      expect(text).toContain('It is research with untested weights, not advice.');
      // The only number is the span one factor is named by: no score, no place and no company.
      expect(text.replace('deepest fall in 180 days', 'deepest fall')).not.toMatch(/\d|Micron|highest first/);
      expect(suggestions).toEqual(['Rank the companies over three years', 'Rank the companies over six months']);
    }
    expect(rankingRefusal('advice', 'What are the best stocks to buy for the long term?', false).text).toContain('Lyra is research only, so I will not tell you whether to buy, sell or hold.');
  });
});

describe('the companies the ranking is of', () => {
  const listed = [
    { symbol: 'MU', companyName: 'Micron Technology', isActive: true, scanEnabled: true },
    // On the scan list with no signal row yet: it has factors, so it is one of the ranked.
    { symbol: 'CRWV', companyName: 'CoreWeave', isActive: true },
    // On file with its scan switched off, and one Lyra has stopped scanning: neither is ranked.
    { symbol: 'SNDK', companyName: 'Sandisk', isActive: true, scanEnabled: false },
    { symbol: 'OLDCO', companyName: 'Oldco', isActive: false, scanEnabled: true },
  ];

  it('are every company the scan is switched on for, with a signal row or without', () => {
    expect(rankedCompanies(SCANNED, listed).map((row) => row.symbol)).toEqual(['MU', 'PLTR', 'AMD', 'ZZZ', 'CRWV']);
    expect(rankedCompanies(SCANNED)).toEqual(SCANNED);
  });

  it('so a listed company with no row yet is asked of the ranking, and one the scan does not cover is said to be that', () => {
    const scanned = rankedCompanies(SCANNED, listed);
    expect(rankingAsk('Where does CoreWeave rank?', scanned, listed)).toEqual({ horizon: null, symbols: ['CRWV'], notScanned: [] });
    expect(rankingAsk('Where does Sandisk rank?', scanned, listed)).toEqual({ horizon: null, symbols: [], notScanned: ['Sandisk (SNDK)'] });
    expect(rankingAsk('Where does Oldco rank?', scanned, listed)).toEqual({ horizon: null, symbols: [], notScanned: ['Oldco (OLDCO)'] });
    // On file and in the wider list of names: said once.
    expect(rankingAsk('Where does Sandisk rank?', scanned, [...listed, { symbol: 'SNDK', companyName: 'Sandisk Corporation' }])).toEqual({ horizon: null, symbols: [], notScanned: ['Sandisk (SNDK)'] });
  });

  it('says a list is short only when it is', () => {
    const six = ['AA', 'BB', 'CC', 'DD', 'EE', 'FF'].map((symbol, i) => company(symbol, [1 - i / 5, ...FACTORS.slice(1).map(() => 'not-collected' as const)]));
    const { text } = rankedReply({ horizon: 'three-year', symbols: [], notScanned: [] }, six, SCANNED);
    expect(text).toContain('5. EE: ');
    expect(text).not.toMatch(/\d\. FF/);
    expect(text).toContain('Three-year view: 6 of 6 companies placed');
    expect(text).toContain('Every placed company has a rank, and only the leading names are listed here: ask for any company by name to see its place.');
  });

  it('writes the net of tracked funds in plain words, either way', () => {
    const funds = (netFunds: number) => rankedReply({ horizon: null, symbols: ['MU'], notScanned: [] }, [company('MU', [1, 1, 1, 1, 1, 1, 1, 1, 1], { funds: { netFunds, fundsNaming: 3 } }), ...ALL.slice(1)], SCANNED).text;
    expect(funds(1)).toContain('from 1 more tracked fund adding than cutting, among 3 whose change could be checked');
    expect(funds(-2)).toContain('from 2 more tracked funds cutting than adding, among 3 whose change could be checked');
    expect(funds(0)).toContain('from as many tracked funds adding as cutting, among 3 whose change could be checked');
  });
});

describe('a company whose name is a trading word', () => {
  const WITH_BEST_BUY = [...SCANNED, { symbol: 'BBY', companyName: 'Best Buy' }];
  it('is ranked like any other, and is never taken for a question about buying', () => {
    expect(rankingAsk('Where does Best Buy rank?', WITH_BEST_BUY)).toEqual({ horizon: null, symbols: ['BBY'], notScanned: [] });
    expect(rankingAsk('Rank Best Buy and Micron over three years', WITH_BEST_BUY)).toEqual({ horizon: 'three-year', symbols: ['MU', 'BBY'], notScanned: [] });
  });
});

describe('a company Lyra does not scan', () => {
  it('is named as not scanned when Lyra has a name for it', () => {
    for (const question of ['Where does Tesla rank?', 'Rank Tesla against the other companies', 'Give me your assessment of TSLA']) {
      expect(rankingAsk(question, SCANNED, KNOWN)).toEqual({ horizon: null, symbols: [], notScanned: ['Tesla (TSLA)'] });
    }
  });

  it('is said without its name when no list of Lyra\'s holds it', () => {
    expect(rankingAsk('Where does Tesla rank?', SCANNED)).toEqual({ horizon: null, symbols: [], notScanned: ['a company by that name'] });
  });

  it('never gets the general list, and no factor is needed to say so', () => {
    const { text, suggestions } = rankedReply(taken('Where does Tesla rank?'), 'unread', SCANNED);
    expect(text).toBe("Lyra's scan does not cover a company by that name, so it has no place in this ranking.\n\nThe ranking covers the 4 companies on Lyra's scan.");
    expect(suggestions).toEqual(['Rank the companies over three years']);
  });

  it('is said beside the place of a company Lyra does scan', () => {
    const asked = rankingAsk('How do MU and TSLA rank over three years?', SCANNED, KNOWN);
    expect(asked).toEqual({ horizon: 'three-year', symbols: ['MU'], notScanned: ['Tesla (TSLA)'] });
    const { text } = rankedReply(asked as RankingAsk, ALL, SCANNED);
    expect(text).toContain('Micron Technology (MU):');
    expect(text).toContain("Lyra's scan does not cover Tesla (TSLA), so it has no place in this ranking.");
  });
});

describe('a ranking question in everyday words (live walk of 1 January 2027)', () => {
  const WITH_TSM = [...SCANNED, { symbol: 'TSM', companyName: 'Taiwan Semiconductor Manufacturing' }];

  it.each([
    ['Rank the whole database over three years', 'three-year'],
    ['Rank the entire universe', null],
    ['Rank everything over six months', 'six-month'],
    ['Can you rank them all for a recovery?', 'recovery'],
  ] as [string, RankHorizon | null][])('takes "%s" for every company', (question, horizon) => {
    expect(rankingAsk(question, SCANNED)).toEqual({ horizon, symbols: [], notScanned: [] });
  });

  it('still leaves a question that asks for something else', () => {
    expect(rankingAsk('Rank everything I hold', SCANNED)).toBeNull();
    expect(rankingAsk('Where do I rank against everything?', SCANNED)).toBeNull();
  });

  it('knows a company by what people call it', () => {
    expect(rankingAsk('Where does TSMC rank?', WITH_TSM)).toEqual({ horizon: null, symbols: ['TSM'], notScanned: [] });
    expect(rankingAsk('Where does TSMC rank over three years?', WITH_TSM)).toEqual({ horizon: 'three-year', symbols: ['TSM'], notScanned: [] });
  });

  it('takes three companies by the names people use, once all three are scanned (the owner\'s test of 1 January 2027)', () => {
    const three = [...WITH_TSM, { symbol: 'MELI', companyName: 'MercadoLibre' }, { symbol: 'LLY', companyName: 'Eli Lilly' }];
    const all = { horizon: null, symbols: ['TSM', 'MELI', 'LLY'], notScanned: [] };
    expect(rankingAsk('Where do TSMC, MercadoLibre and Eli Lilly rank?', three)).toEqual(all);
    expect(rankingAsk('Where do TSMC, Mercado Libre and Lilly rank?', three)).toEqual(all);
    expect(rankingAsk('Where does Lilly rank over three years?', three)).toEqual({ horizon: 'three-year', symbols: ['LLY'], notScanned: [] });
    expect(rankingAsk("Where does Mercado Libre's stock rank?", three)).toEqual({ horizon: null, symbols: ['MELI'], notScanned: [] });
  });

  it('names a company Lyra has a name for and does not scan, beside the one it ranks by its other name', () => {
    const known = [...WITH_TSM, { symbol: 'MELI', companyName: 'MercadoLibre' }];
    expect(rankingAsk('Where do TSMC and MercadoLibre rank?', WITH_TSM, known)).toEqual({ horizon: null, symbols: ['TSM'], notScanned: ['MercadoLibre (MELI)'] });
  });

  // A word Lyra has no record of, beside a company it ranks, may be a company, a sector, a place or a person. Code
  // cannot tell, so the question goes on to a model that is told which companies are scanned, as the saved ranking
  // case "unknown-beside-known" has it. A reader's finding on this draft, 1 January 2027.
  it.each([
    'Where do TSMC, MercadoLibre and Eli Lilly rank?',
    'Where does Micron rank in Semiconductors?',
    'Where does Micron rank in DRAM?',
    'Where does Micron rank in America?',
    'Where does Micron rank for Quality?',
    'Where does Micron rank against Samsung in HBM?',
  ])('leaves a word it has no record of beside a ranked company: %s', (question) => {
    expect(rankingAsk(question, WITH_TSM)).toBeNull();
  });

  it.each([
    ['Is Micron in good shape for the next six months? Use everything you hold.', 'six-month'],
    ['How does Micron look over three years?', 'three-year'],
    ['Is MU well placed for a recovery?', 'recovery'],
    ['How is Micron shaping up over the next six months?', 'six-month'],
    ["How does Micron's stock look over three years, using everything Lyra holds?", 'three-year'],
  ] as [string, RankHorizon][])('takes how a named company stands over a view for its place in that view: %s', (question, horizon) => {
    expect(mayAskForRanking(question)).toBe(true);
    expect(rankingAsk(question, SCANNED)).toEqual({ horizon, symbols: ['MU'], notScanned: [] });
  });

  it.each([
    // No view said: the stock's own read, as before.
    'How does Micron look?',
    'Is Micron in good shape?',
    // No company named.
    'How is the market looking over the next six months?',
    // A trade, or the future: those go where they went.
    'Is Micron in good shape to buy for the next six months?',
    'Will Micron be in good shape in six months?',
    // Time gone is not a view.
    'Is Micron in good shape after its results six months ago?',
    'How does Micron look over the last three years?',
    // It asks about one thing, not how the company stands.
    "How does Micron's revenue look over three years?",
    "How does Micron's debt look over the long term?",
    'How does the dividend of Micron look over three years?',
    "How do Micron's insider sales look over six months?",
    // Words of time that are not a view.
    'How does Micron look in recent months?',
    'How does Micron look after a few weeks of falls?',
    // A company Lyra does not scan is never dropped in silence.
    'How do Micron and Tesla look over three years?',
  ])('leaves: %s', (question) => {
    expect(rankingAsk(question, SCANNED)).toBeNull();
  });

  it.each([
    ['What is the evidence for and against Micron?', null, ['MU'], 'both'],
    ["What's the evidence for and against Micron? Use everything you hold.", null, ['MU'], 'both'],
    ['Give me the case for and against Palantir over three years', 'three-year', ['PLTR'], 'both'],
    ['What are the pros and cons of Micron and AMD?', null, ['MU', 'AMD'], 'both'],
    ['Is there evidence for or against MU for a recovery?', 'recovery', ['MU'], 'both'],
    ['What is the case for Micron and against AMD?', null, ['MU', 'AMD'], 'both'],
    // One side only: the side asked for is said first.
    ['What is the evidence against Micron?', null, ['MU'], 'against'],
    ['What is the case against Micron over six months?', 'six-month', ['MU'], 'against'],
    ['What counts against Micron?', null, ['MU'], 'against'],
    ['What is the evidence for Micron?', null, ['MU'], 'for'],
    // More ways to ask (a reader's note, 1 January 2027). A bear case is what is against a company, whatever "for" follows it.
    ['Make the case for Micron', null, ['MU'], 'for'],
    ['Make the case against Micron', null, ['MU'], 'against'],
    ['What is the bull case for Micron?', null, ['MU'], 'for'],
    ['What is the bear case for Micron?', null, ['MU'], 'against'],
    ['Give me the bear case on Micron over six months', 'six-month', ['MU'], 'against'],
    ['What are the bull and bear cases for Micron?', null, ['MU'], 'both'],
    ['Give me the bull case and the bear case for AMD', null, ['AMD'], 'both'],
    ['What evidence is there for Micron?', null, ['MU'], 'for'],
    ['Is there any evidence against Micron?', null, ['MU'], 'against'],
    ['What evidence do you hold against Micron?', null, ['MU'], 'against'],
    ['What evidence does Lyra have for Palantir over three years?', 'three-year', ['PLTR'], 'for'],
  ] as [string, RankHorizon | null, string[], 'both' | 'for' | 'against'][])('takes the evidence for or against a scanned company for its nine factors: %s', (question, horizon, symbols, weighs) => {
    expect(mayAskForRanking(question)).toBe(true);
    expect(rankingAsk(question, SCANNED, KNOWN)).toEqual({ horizon, symbols, notScanned: [], weighs });
  });

  it.each([
    // No scanned company named, or one Lyra does not scan beside one it does.
    'What is the evidence for and against?',
    'What is the evidence for and against rate cuts?',
    'What is the case for rate cuts?',
    'What is the evidence for and against Micron and Tesla?',
    'What is the evidence against Tesla?',
    // A trade, or the future: those go where they went.
    'What is the evidence for and against buying Micron?',
    'What is the evidence against buying Micron?',
    'What is the case for and against Micron going up?',
    // It asks about one thing, or of a time gone.
    "What is the evidence for and against Micron's dividend?",
    "What is the evidence against Micron's margins?",
    'What is the evidence for and against Micron in the last quarter?',
    // The new ways of asking, with a trade, the future, a company Lyra does not scan, or one part of a business.
    'Make the case for buying Micron',
    'Make the case for Tesla',
    'What is the bull case for the market?',
    'What is the bear case for Micron if rates rise?',
    'What is the bull case for Micron hitting $200?',
    "What is the bull case for Micron's memory business?",
    'What evidence is there for holding Micron?',
    'Should I hold Micron? Is there evidence for it?',
    'What is the bear case for Micron and Tesla?',
    // "Against" and "case" in another sense.
    'How does Micron look against its peers?',
    'In case of a fall, how does Micron look?',
  ])('leaves a question about evidence that asks something else: %s', (question) => {
    expect(rankingAsk(question, SCANNED, KNOWN)).toBeNull();
  });

  it('says what is for a company and what is against it before the nine lines, and what is on neither side', () => {
    const both = rankedReply(rankingAsk('What is the evidence for and against Palantir?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text.split('\n');
    const at = both.indexOf('Palantir Technologies (PLTR):');
    const behind = both.findIndex((line) => line.startsWith('What is behind it'));
    const sides = both.slice(at + 1, behind).filter((line) => !line.startsWith('- '));
    expect(sides).toEqual([
      'For it, placed above the middle of the scanned companies: recovery score (0.5), sales growth and margin (0.5) and theme neighbours (0.2).',
      'Against it, placed under the middle of the scanned companies: deepest fall in 180 days (-0.4).',
      'On neither side: at the middle, insider trades; not measured, fund filings, federal contracts, supply chain neighbours and headline tone.',
    ]);
    // Nobody but the company asked about is in the answer.
    expect(both.join('\n')).not.toMatch(/Micron|Advanced Micro|ZZZ/);
  });

  it('puts the side asked for first, and never reads no figure as nothing against', () => {
    const against = rankedReply(rankingAsk('What is the evidence against Palantir?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text;
    expect(against.indexOf('Against it, placed under the middle')).toBeGreaterThan(-1);
    expect(against.indexOf('Against it, placed under the middle')).toBeLessThan(against.indexOf('For it, placed above the middle'));
    // Micron here is highest on all nine: that is said of the measured factors, not of everything Lyra holds.
    const top = rankedReply(rankingAsk('What is the evidence against Micron?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text;
    expect(top).toContain('Against it: no measured factor places it under the middle of the scanned companies.');
    expect(top).not.toMatch(/holds nothing|nothing that goes/i);
    // A company with nothing measured has nothing on either side, and each factor is named as not measured.
    const bare = rankedReply(rankingAsk('What are the pros and cons of ZZZ?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text;
    expect(bare).toContain('For it: no measured factor places it above the middle of the scanned companies.');
    expect(bare).toMatch(/On neither side: not measured, recovery score, .* and deepest fall in 180 days\./);
  });

  it('gives a bear case what is against the company first', () => {
    const bear = rankedReply(rankingAsk('What is the bear case for Palantir?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text;
    expect(bear.indexOf('Against it, placed under the middle')).toBeGreaterThan(-1);
    expect(bear.indexOf('Against it, placed under the middle')).toBeLessThan(bear.indexOf('For it, placed above the middle'));
    const bull = rankedReply(rankingAsk('What is the bull case for Palantir?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text;
    expect(bull.indexOf('For it, placed above the middle')).toBeLessThan(bull.indexOf('Against it, placed under the middle'));
  });

  it('leaves a plain place question without the two sides', () => {
    expect(rankedReply(rankingAsk('Where does Palantir rank?', SCANNED, KNOWN) as RankingAsk, ALL, SCANNED).text).not.toMatch(/For it|Against it|On neither side/);
  });

  it('does not take a kind of company, or somebody else\'s ranking, for a name beside a ranked one', () => {
    expect(rankingAsk('Where does Micron rank among Australian companies?', SCANNED)).toBeNull();
    expect(rankingAsk('What is the Zacks ranking of Micron?', SCANNED)).toBeNull();
    expect(rankingAsk('Where does Micron rank by Dividend Yield and Free Cash Flow Margin?', SCANNED)).not.toMatchObject({ symbols: ['MU'] });
  });
});

describe('a ranking of every scanned company', () => {
  const said = (question: string, rows: readonly CompanyFactors[] | 'unread' = ALL) => rankedReply(taken(question), rows, SCANNED);

  it('lists one view highest first, each with its score and how much was measured', () => {
    const { text, suggestions } = said('Rank the companies over three years');
    expect(text).toContain('Three-year view, highest first:');
    expect(text).toContain('1. Micron Technology (MU): 100 out of 100, with 100% of the weight measured.');
    expect(text.indexOf('Micron Technology (MU)')).toBeLessThan(text.indexOf('Palantir Technologies (PLTR)'));
    expect(text.indexOf('Palantir Technologies (PLTR)')).toBeLessThan(text.indexOf('Advanced Micro Devices (AMD)'));
    // Nothing of ZZZ was measured, so it has no place, and the count says so.
    expect(text).not.toMatch(/\d\. ZZZ/);
    expect(text).toContain('Three-year view: 3 of 4 companies placed, 1 with the whole weight measured.');
    // Every company with a factor measured is placed, however little of the weight: AMD has 10% of it.
    expect(text).toContain('3. Advanced Micro Devices (AMD): 45 out of 100, with 10% of the weight measured.');
    // All three placed companies are listed, so nothing is said of names left off the list.
    expect(text).not.toContain('only the leading names are listed');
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
    // A list names where each figure came from, as one company's answer does.
    expect(text).toContain('Newest figures, each with its source: recovery score 30 Dec 2026 (Lyra recovery score, from daily prices); sales growth and margin 30 Dec 2026 (Finnhub company figures);');
    expect(text).toContain('federal contracts 30 Dec 2026 (USAspending.gov)');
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
  const said = (question: string) => rankedReply(taken(question), ALL, SCANNED).text;

  it('gives its place in each view, then every factor with its figures, source and day', () => {
    const text = said('Where does Micron rank?');
    expect(text).toContain('Micron Technology (MU):');
    expect(text).toContain('- Recovery view: place 1 of 3, 100 out of 100, with 100% of the weight measured.');
    expect(text).toContain('- Three-year view: place 1 of 3, 100 out of 100, with 100% of the weight measured.');
    expect(text).toContain('- Recovery score: 1, from a score of 82 (Lyra recovery score, from daily prices, 30 Dec 2026).');
    expect(text).toContain('- Sales growth and margin: 1, from sales growth of 46% and an operating margin of 22.5% (Finnhub company figures, 30 Dec 2026).');
    expect(text).toContain('- Fund filings: 1, from 2 more tracked funds adding than cutting, among 5 whose change could be checked (SEC 13F filings, 30 Dec 2026).');
    expect(text).toContain('- Insider trades: 1, from insider purchases of US$1,200,000 and sales outside a plan of US$300,000, over the months Lyra holds (SEC Form 4 filings, 30 Dec 2026).');
    expect(text).toContain('- Federal contracts: 1, from net federal contracts of US$150,000,000 over two years, 0.13% of its market value (USAspending.gov, 30 Dec 2026).');
    expect(text).toContain('- Headline tone: 1, from an average tone of 0.21 over 14 headlines in the last 10 days (Stored headlines, tone scored by Lyra, 30 Dec 2026).');
    expect(text).toContain('- Deepest fall in 180 days: 1, from a deepest fall of 34.6% from a high (Stored closing prices, 30 Dec 2026).');
  });

  it('says why a factor has no value, each reason apart', () => {
    const text = said('How do PLTR and AMD rank?');
    expect(text).toContain('- Fund filings: not measured, because it does not fit this company.');
    expect(text).toContain('- Federal contracts: not measured, because Lyra holds no figure for it, or too few companies have one to compare.');
    expect(text).toContain('- Headline tone: not measured, because Lyra could not read it just now.');
    expect(text).toContain('- Sales growth and margin: not measured, because the newest figure, from 1 Dec 2026, is too old to count.');
    // A place with no figures behind it is given without any.
    expect(text).toContain('- Recovery score: 0.5 (Lyra recovery score, from daily prices, 30 Dec 2026).');
  });

  it('shows only the factors one view weighs, each with its weight', () => {
    const text = said('Where does Micron rank for a recovery?');
    expect(text).toContain('- Recovery score, 55 of 100 in this view: 1, from a score of 82');
    expect(text).toContain('- Deepest fall in 180 days, 20 of 100 in this view:');
    expect(text).not.toContain('Fund filings');
    expect(text).not.toContain('Six-month view');
  });

  it('gives the period a figure covers', () => {
    const text = said('Where does Micron rank?');
    expect(text).toContain('- Supply chain neighbours: 1, from the companies on its links moved 12.3% over the stored price window (');
    expect(text).toContain('- Theme neighbours: 1, from the companies in its themes moved -3.2% over the stored price window (');
    const inNoTheme = ALL.map((one) => ({ ...one, readings: one.readings.map((r) => (r.factor === 'theme' ? { ...r, figures: { ...r.figures, industryOthers: 9 } } : r)) }));
    expect(rankedReply(taken('Where does Micron rank?'), inNoTheme, SCANNED).text).toContain('from the companies in its industry moved -3.2% over');
  });

  it('gives a third company its place on one line, when more than two are asked', () => {
    const { text, suggestions } = rankedReply(taken('Rank Micron, Palantir and AMD'), ALL, SCANNED);
    expect(text).toContain('Micron Technology (MU):');
    expect(text).toContain('Palantir Technologies (PLTR):');
    // Its place in each view, and not the factors behind it: those are one question away.
    expect(text).not.toContain('Advanced Micro Devices (AMD):');
    expect(text).toMatch(/^Advanced Micro Devices \(AMD\), not shown in full to keep the answer short: Recovery view (?:place \d of \d|not placed), Six-month view (?:place \d of \d|not placed) and Three-year view (?:place \d of \d|not placed)\.$/m);
    expect(suggestions).toEqual(['Where does AMD rank?']);
  });

  it('gives that place in the one view asked for, and says so of a company not placed in it', () => {
    const { text } = rankedReply(taken('Rank Micron, Palantir and AMD over three years'), ALL, SCANNED);
    expect(text).toMatch(/^Advanced Micro Devices \(AMD\), not shown in full to keep the answer short: Three-year view place \d of \d\.$/m);
    expect(text).not.toContain('Six-month view');
    const unplaced = rankedReply(taken('Rank Micron, Palantir and ZZZ over three years'), ALL, SCANNED).text;
    expect(unplaced).toContain('ZZZ, not shown in full to keep the answer short: Three-year view not placed.');
  });

  it('says so of a company with nothing measured, and of one with no factors', () => {
    expect(said('Where does ZZZ rank?')).toContain('- Three-year view: not placed, because nothing that counts in it was measured.');
    expect(rankedReply({ horizon: null, symbols: ['NVDA'], notScanned: [] }, ALL, SCANNED).text).toContain('NVDA: Lyra holds no factors for it, so it has no place.');
  });
});
