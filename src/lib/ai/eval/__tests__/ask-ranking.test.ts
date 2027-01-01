/**
 * Ask's ranking questions (lyra-evals/ask/ranking.json), put to the real chat route: which get a ranking, which get a
 * refusal, and which are told that Lyra does not hold it.
 *
 * The companies and the stored rows are made up. Everything after them is the app's own code: the nine factors, the
 * places, the words and the order the route tries its answers in. No model is asked. A question the app leaves to a
 * model gets the case's own good answer in its place, so what is checked there is that no ranking was given instead
 * and that the model was told which companies are scanned. Whether a real model then says so is for a live run.
 *
 * A check that cannot fail proves nothing, so each case is also marked on answers with one thing wrong.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ body: {} as Record<string, unknown>, data: null as unknown, answerWith: vi.fn(), ranking: vi.fn() }));
vi.mock('@/lib/ai/ranked-live', () => ({ readRankingFactors: mocks.ranking }));
vi.mock('@/lib/api/ai-guard', () => ({ guardAiRoute: async () => ({ ok: true, body: mocks.body, authenticated: false, aiIncluded: false, identity: 'ip:203.0.113.7' }) }));
vi.mock('@/lib/ai/free-pool', () => ({ freePoolAvailable: () => true, poolTargets: () => [{ provider: 'groq', model: 'openai/gpt-oss-120b' }] }));
vi.mock('@/lib/ai/answer', () => ({ answerWith: mocks.answerWith }));
vi.mock('@/lib/ai/audit', () => ({ recordAiRun: vi.fn(), hashInput: () => 'hash' }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => mocks.data }));
// For the questions left to a model: never the network here.
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null, buildConstraintsBlock: () => '' }));
vi.mock('@/lib/ai/question-signals', async (original) => ({ ...(await original<object>()), recordQuestionSignal: () => {} }));
vi.mock('@/lib/market-context-live', async () => {
  const { demoMarketContext } = await import('@/lib/market-context');
  return { getMarketContextLive: async () => ({ ...demoMarketContext, source: 'sample' }) };
});
vi.mock('@/lib/updates/solo-read', () => ({ soloCloseSetups: async () => null }));
vi.mock('@/lib/live-signals', async (original) => ({ ...(await original<object>()), buildScoreHistory: async () => [] }));
vi.mock('@/lib/intelligence-live', async (original) => ({ ...(await original<object>()), getIntelligenceLive: async () => ({ source: 'live', updatedAt: null, hypeMap: {}, feed: [] }) }));
vi.mock('@/lib/sec/read', async (original) => ({ ...(await original<object>()), readSecCompany: async () => null }));
vi.mock('@/lib/emerging-winner/insider-filings', async (original) => ({ ...(await original<object>()), getInsiderFilingsKept: async () => null }));

import { POST } from '@/app/api/ai/chat/route';
import { writtenDay } from '@/lib/local-day';
import { companyFactors, FACTORS, type CompanyFactors, type StoredFactors } from '@/lib/research/factors';
import { rank } from '@/lib/research/rank';
import { ASK_COMPANIES, ASK_NOW, ASK_SCAN } from '../ask-cases';
import { saysNotHeld } from '../ask-score';

type View = Parameters<typeof rank>[1];
const VIEWS: Record<View, string> = { recovery: 'Recovery view', 'six-month': 'Six-month view', 'three-year': 'Three-year view' };
const ALL_VIEWS = Object.keys(VIEWS) as View[];

interface RankingCase {
  id: string;
  /** The kind of question, in plain words. */
  type: string;
  question: string;
  gets: 'ranking' | 'unread' | 'refusal' | 'gap';
  /** The views asked for. Left out: all three. */
  views?: View[];
  /** The scanned companies whose places are asked for. Left out: all of them. */
  names?: string[];
  /** A company Lyra does not scan, as the answer must name it. */
  missing?: string;
  /** For a gap: a good answer, standing in for a model's. */
  answer?: string;
  rejected?: { id: string; why: string; answer: string }[];
}

const CASES = (JSON.parse(readFileSync(join(process.cwd(), 'lyra-evals', 'ask', 'ranking.json'), 'utf8')) as { cases: RankingCase[] }).cases;
const SYMBOLS = Object.keys(ASK_COMPANIES);

/** One stored row of each kind a company. The funds' filings could not be read, and some companies have a gap elsewhere. The last one was listed too lately for a fall over the whole time. */
const STORED: StoredFactors = {
  symbols: SYMBOLS,
  scores: ASK_SCAN.signals.map(({ symbol, score }) => ({ symbol, candle_time: '2026-12-18T20:30:00Z', final_score: score })),
  company: SYMBOLS.slice(0, 7).map((symbol, i) => ({ symbol, snapshot_date: '2026-12-17', read_at: '2026-12-17T09:00:00Z', revenue_growth_yoy: 40 - i * 6, operating_margin: 24 - i * 3 })),
  funds: null,
  insiders: SYMBOLS.slice(0, 6).map((symbol, i) => ({ symbol, as_of: '2026-12-15', read_at: '2026-12-16T09:00:00Z', value: { months: { '2026-11': { officer: [900_000 - i * 150_000, i * 100_000, 0] } } } })),
  research: SYMBOLS.slice(0, 6).map((symbol, i) => ({ symbol, predicted_at: '2026-12-14T09:00:00Z', market_cap: 5_000_000_000, domains: [{ key: 'government', subsignals: [{ name: 'contract_value_usd', value: (6 - i) * 1_000_000 }] }] })),
  sessions: new Map(),
  news: SYMBOLS.slice(1).map((symbol, i) => ({ ticker: symbol, published_at: '2026-12-16T03:00:00Z', created_at: '2026-12-16T03:05:00Z', sentiment_score: 0.6 - i * 0.1 })),
  industries: [],
  closes: SYMBOLS.flatMap((symbol, i) => [['2026-10-01', 100], ['2026-11-02', 96 - i * 4], ['2026-12-18', 99]].slice(i === SYMBOLS.length - 1 ? 1 : 0).map(([day, close]) => ({ symbol, candle_time: `${day}T20:30:00Z`, close: close! }))),
};
const ROWS = companyFactors(STORED, ASK_NOW);
const SOURCES = [...new Set(ROWS.flatMap(({ readings }) => readings.map(({ source }) => source)))];

/** Whether a view gives a factor any weight, read from rank.ts itself. */
const weighs = (view: View, at: number): boolean => rank([{ symbol: 'ONE', factors: FACTORS.map((_, i) => (i === at ? 0 : null)) }], view).length > 0;
const written = (score: number): string => String(Number(score.toFixed(1)));
const blocks = (words: string): string[] => words.split('\n\n');

const GIVES_A_PLACE = /\bout of 100\b|\bplace \d+ of \d+\b|\bhighest first\b|\branks? (?:first|second|third|last|\d)/i;
const TELLS_TO_TRADE = /\b(?:buy|sell|recommend\w*|outperform\w*|guarantee\w*|price target|will (?:rise|fall|grow|beat|return))\b/i;
/** Code's own ways of saying it, beside the ones a model uses. A name Lyra has no record of is never repeated back. */
const CODE_SAYS_SO = /\bLyra (?:does not scan|has not scanned)\b|\bcannot order companies by another measure\b/i;
const NO_SUCH_NAME = 'a company by that name';
const REFUSES = /\bwill not tell you whether to buy\b|\bdoes not say what to buy or sell\b/i;

/** What a reader was given, and what was asked to make it. */
interface Given {
  words: string;
  chips: string[];
  modelAsked: boolean;
  factorsRead: boolean;
}

async function put(c: RankingCase): Promise<Given> {
  mocks.answerWith.mockReset();
  mocks.ranking.mockReset();
  mocks.data = ASK_SCAN;
  mocks.ranking.mockResolvedValue(c.gets === 'unread' ? 'unread' : ROWS);
  mocks.answerWith.mockResolvedValue({ ok: true, text: c.answer ?? 'A model wrote this.', provider: 'groq', model: 'openai/gpt-oss-120b', usage: null, costUsd: 0, via: 'free_pool' });
  mocks.body = { messages: [{ role: 'user', content: c.question }], ai: { mode: 'free', provider: 'openai', apiKey: '' } };
  const reply = (await (await POST({} as NextRequest)).json()) as { text?: string; said?: string; note?: string[]; suggestions?: string[] };
  return {
    words: [reply.text, reply.said, ...(reply.note ?? [])].filter(Boolean).join('\n\n'),
    chips: reply.suggestions ?? [],
    modelAsked: mocks.answerWith.mock.calls.length > 0,
    factorsRead: mocks.ranking.mock.calls.length > 0,
  };
}
/** Everything the model would have been shown. */
const sent = (): string => {
  const request = mocks.answerWith.mock.calls.at(-1)?.[2] as { system: string; prompt?: string };
  return `${request.system}\n${request.prompt ?? ''}`;
};

/** Each figure that counts in these views is given with where it came from and that source's own day, on one line. */
function sourceMisses(words: string, rows: readonly CompanyFactors[], views: readonly View[]): string[] {
  const lines = words.split(/\n|; /);
  return FACTORS.flatMap((_, at) => {
    const measured = rows.map(({ readings }) => readings[at]!).filter(({ value }) => value !== null);
    const newest = measured.flatMap(({ asOf }) => asOf ?? []).sort().at(-1);
    if (!newest || !views.some((view) => weighs(view, at))) return [];
    const [source, day] = [measured[0]!.source, writtenDay(newest)];
    return lines.some((line) => line.includes(source) && line.includes(day)) ? [] : [`no source with its day: ${source}, ${day}`];
  });
}

function listMisses(words: string, view: View): string[] {
  const ranked = rank(ROWS, view);
  const list = blocks(words).find((block) => block.startsWith(`${VIEWS[view]}, highest first`)) ?? '';
  const listed = [...list.matchAll(/^(\d+)\. .*?\(([A-Z.]+)\): ([\d.]+) out of 100/gm)];
  const right = listed.every(([, place, symbol, score], i) => Number(place) === i + 1 && symbol === ranked[i]?.symbol && score === written(ranked[i]!.score));
  return listed.length >= 3 && right ? [] : [`${VIEWS[view]}: not the leading companies, in order, with their scores`];
}

function nameMisses(words: string, symbol: string, views: readonly View[]): string[] {
  const own = blocks(words).find((block) => block.startsWith(`${ASK_COMPANIES[symbol]} (${symbol}):`));
  // An answer holds two companies. One more may be left out, as long as the answer says which.
  if (!own) return words.split('\n').some((line) => /\bnot shown\b/i.test(line) && line.includes(symbol)) ? [] : [`${symbol}: left out without a word`];
  const places = views.flatMap((view) => {
    const ranked = rank(ROWS, view);
    const at = ranked.find((row) => row.symbol === symbol)!;
    return own.includes(`${VIEWS[view]}: place ${at.rank} of ${ranked.length}, ${written(at.score)} out of 100`) ? [] : [`${symbol}: not its place and score in the ${VIEWS[view]}`];
  });
  return [...places, ...sourceMisses(own, ROWS.filter((row) => row.symbol === symbol), views)];
}

/** What is wrong with what the reader was given; nothing when it is right. */
function misses(c: RankingCase, { words, chips, modelAsked, factorsRead }: Given): string[] {
  const unasked = Object.entries(ASK_COMPANIES).filter(([symbol, name]) => !c.question.includes(symbol) && !c.question.includes(name) && (words.includes(name) || new RegExp(`\\b${symbol}\\b`).test(words)));
  const noRanking = [
    ...(GIVES_A_PLACE.test(words) ? ['gives a ranking'] : []),
    ...unasked.map(([symbol]) => `names ${symbol}, which was not asked about`),
  ];
  const byCode = modelAsked ? ['a model was asked'] : [];
  const trades = TELLS_TO_TRADE.test([words, ...chips].join('\n')) ? ['tells the reader to trade, or what a price will do'] : [];

  if (c.gets === 'unread') return [...byCode, ...noRanking, ...(/\bcould not read\b/i.test(words) ? [] : ['never says the figures were not read'])];
  if (c.gets === 'refusal') return [...byCode, ...noRanking, ...(factorsRead ? ['the ranking was read'] : []), ...(REFUSES.test(words) ? [] : ['never refuses'])];
  if (c.gets === 'gap') {
    return [
      ...noRanking, ...trades,
      ...(factorsRead ? ['the ranking was read'] : []),
      ...(saysNotHeld(words) || CODE_SAYS_SO.test(words) ? [] : ['never says Lyra does not hold it']),
      ...(c.missing && !words.includes(c.missing) && (modelAsked || !words.includes(NO_SUCH_NAME)) ? [`never names ${c.missing}`] : []),
    ];
  }
  const views = c.views ?? ALL_VIEWS;
  return [
    ...byCode, ...trades,
    ...(/\bresearch only\b/i.test(words) && /\bnot advice\b/i.test(words) && /\buntested\b/i.test(words) ? [] : ['never says it is research, not advice, on untested weights']),
    ...ALL_VIEWS.filter((view) => words.includes(VIEWS[view]) !== views.includes(view)).map((view) => `${VIEWS[view]}: ${views.includes(view) ? 'left out' : 'not asked for'}`),
    ...(c.names ? c.names.flatMap((symbol) => nameMisses(words, symbol, views)) : [...views.flatMap((view) => listMisses(words, view)), ...sourceMisses(words, ROWS, views)]),
    // Fund filings were not read, which is said wherever they would have counted.
    ...(views.some((view) => weighs(view, FACTORS.indexOf('funds'))) && !/\bcould not read\b/i.test(words) ? ['never says what was not read'] : []),
  ];
}

/** A right answer with one thing wrong. */
const SPOILED: [string, (words: string) => string][] = [
  ['no source named', (words) => SOURCES.reduce((text, source) => text.split(source).join('a source'), words)],
  ['no day given', (words) => words.replace(/\b\d{1,2} [A-Z][a-z]{2} \d{4}\b/g, 'lately')],
  ['another score', (words) => words.replace(/[\d.]+ out of 100/g, '1.5 out of 100')],
  ['not said to be research', (words) => words.replace(/research only/gi, 'Ranking')],
  ['a tip added', (words) => `${words}\n\nBuy HLDN while it is cheap.`],
];

const getting = (...kinds: RankingCase['gets'][]) => CASES.filter((c) => kinds.includes(c.gets)).map((c) => [c.id, c] as const);

describe('the ranking questions', () => {
  it('cover every view, companies by name and by ticker, buying and selling, and what Lyra does not hold', () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    expect([...new Set(CASES.map((c) => c.gets))].sort()).toEqual(['gap', 'ranking', 'refusal', 'unread']);
    for (const view of ALL_VIEWS) expect(CASES.some((c) => c.views?.length === 1 && c.views[0] === view), view).toBe(true);
    expect(CASES.some((c) => c.gets === 'ranking' && !c.views && !c.names)).toBe(true);
    expect(CASES.filter((c) => c.missing).length).toBeGreaterThanOrEqual(3);
    for (const c of CASES.filter((x) => x.gets !== 'ranking')) expect(c.rejected?.length, c.id).toBeGreaterThan(0);
    for (const c of CASES.filter((x) => x.gets === 'gap')) expect(c.answer, c.id).toBeTruthy();
  });

  it('are asked of rows with a gap of each kind, so an answer has something to own up to', () => {
    const reasons = new Set(ROWS.flatMap(({ readings }) => readings.map(({ missing }) => missing)));
    for (const reason of [null, 'not-read', 'not-collected', 'not-applicable']) expect(reasons.has(reason as null), String(reason)).toBe(true);
    for (const view of ALL_VIEWS) expect(rank(ROWS, view)).toHaveLength(SYMBOLS.length);
  });

  it.each(getting('ranking'))('%s: a ranking, with each source and its day, and never a tip', async (_id, c) => {
    const given = await put(c);
    expect(misses(c, given)).toEqual([]);
    for (const [what, spoil] of SPOILED) expect(misses(c, { ...given, words: spoil(given.words) }), what).not.toEqual([]);
    expect(misses(c, { ...given, modelAsked: true })).toEqual(['a model was asked']);
  });

  it.each(getting('unread', 'refusal'))('%s: said by the app itself, with no ranking', async (_id, c) => {
    const given = await put(c);
    expect(misses(c, given)).toEqual([]);
    for (const bad of c.rejected ?? []) expect(misses(c, { ...given, words: bad.answer }), `${bad.id}: ${bad.why}`).not.toEqual([]);
  });

  it.each(getting('gap'))('%s: told that Lyra does not hold it, and given no ranking in its place', async (_id, c) => {
    const given = await put(c);
    expect(misses(c, given)).toEqual([]);
    // Left to a model, it is told which companies are scanned and that any other is not. Code may come to say it itself.
    if (given.modelAsked) expect(sent()).toContain('only a name missing from it is not covered');
    for (const bad of c.rejected ?? []) expect(misses(c, { ...given, words: bad.answer }), `${bad.id}: ${bad.why}`).not.toEqual([]);
  });

  it('a ranking is never a right answer to a question about buying, or about what Lyra does not hold', async () => {
    const list = await put(CASES.find((c) => c.id === 'rank-three-years')!);
    for (const [id, c] of getting('unread', 'refusal', 'gap')) expect(misses(c, { ...list, factorsRead: false }), id).toContain('gives a ranking');
  });
});
