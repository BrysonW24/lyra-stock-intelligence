/** Evidence on a reason: matched by its words, for and against the company both, and never a guess about the reason. */
import { describe, expect, it } from 'vitest';
import { evidenceOn as evidenceFrom, notCheckedWords, subjectsIn, type EvidenceFact, type Subject } from '@/lib/holding-evidence';
import { contractFacts, insiderFacts, insidersRead, quarterFacts, quarterSubjects, trendFacts, trendRead, yearFacts, yearSubjects } from '@/lib/holding-evidence-facts';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import type { NewContractList } from '@/lib/ingestion/new-contracts';
import type { FundamentalsRow } from '@/lib/sec/read';
import type { Quarter, QuarterFigure } from '@/lib/sec/quarters';

const NOW = new Date('2026-12-23T03:00:00Z');
const fact = (id: string, side: 'for' | 'against', subject: EvidenceFact['subject']): EvidenceFact => ({ id, side, subject, fact: id, source: 'made up', href: null });
const FACTS = [fact('sales up', 'for', 'sales'), fact('growth slowed', 'against', 'sales'), fact('profit up', 'for', 'profit'), fact('debt high', 'against', 'debt')];
const ALL: Subject[] = ['sales', 'profit', 'margin', 'cash', 'debt', 'shares', 'insiders', 'contracts', 'trend'];
const evidenceOn = (reason: string, facts: EvidenceFact[], subjects: Subject[] = ALL) => evidenceFrom(reason, { facts, subjects });
const ids = (side: { facts: EvidenceFact[] }) => side.facts.map(({ id }) => id);

describe('what a reason is about', () => {
  it.each([
    ['Data centre demand keeps growing', ['sales']],
    ['data-center demand', ['sales']],
    ['Results beat forecasts', ['sales', 'profit']],
    ['too much debt', ['debt', 'cash']],
    ['The CEO keeps buying', ['insiders']],
    ['share buyback', ['cash', 'shares']],
    ['momentum', ['trend']],
  ])('%s', (reason, subjects) => expect(subjectsIn(reason)).toEqual(subjects));

  it('is nothing when no word names what Lyra reads: a word inside another is not a match', () => {
    for (const reason of ['', 'it feels right', 'New chip on time', 'Worried about export limits', 'cheap after the dip', 'the ordering is forecourt']) expect(subjectsIn(reason)).toEqual([]);
  });
});

describe('the evidence beside it', () => {
  it('shows both sides on the same subject', () => {
    const evidence = evidenceOn('demand keeps growing', FACTS);
    expect(evidence).toMatchObject({ about: 'Looked up: sales', onReason: true });
    expect(ids(evidence.for)).toEqual(['sales up']);
    expect(ids(evidence.against)).toEqual(['growth slowed']);
  });

  it('says so when one side has nothing on the subject, and shows what else points that way', () => {
    const evidence = evidenceOn('profit is strong', FACTS);
    expect(ids(evidence.for)).toEqual(['profit up']);
    expect(evidence.against).toMatchObject({ note: 'Nothing on profit. On other things:' });
    expect(ids(evidence.against)).toEqual(['growth slowed', 'debt high']);
    expect(evidenceOn('profit is strong', [FACTS[2]!]).against).toEqual({ facts: [], note: 'None in what Lyra reads.' });
  });

  it('never claims to have looked up a reason it could not, or one that was not given', () => {
    expect(evidenceOn('it feels right', FACTS)).toMatchObject({ onReason: false, about: 'Lyra has no figures on that reason. This is what it does have.' });
    expect(evidenceOn(' ', FACTS)).toMatchObject({ onReason: false, about: 'You gave no reason, so this is all Lyra has.' });
  });

  it("says it was only the week's largest contracts that were looked at, and that defence ones come late", () => {
    const evidence = evidenceOn('Pentagon contracts keep coming', FACTS);
    expect(evidence).toMatchObject({ onReason: true, about: "Looked up: the week's largest government contracts. Defence contracts are published about 90 days late." });
    expect(evidence.for.note).toBe("Nothing in the week's largest government contracts. On other things:");
    expect(evidence.against.note).toBe("Nothing in the week's largest government contracts. On other things:");
  });

  it('never says "nothing on" a subject it could not look up', () => {
    const withoutInsiders = ALL.filter((subject) => subject !== 'insiders');
    const alone = evidenceOn('The CEO keeps buying', FACTS, withoutInsiders);
    expect(alone).toMatchObject({ onReason: false, about: 'Lyra could not look up insider trades. This is what it does have.' });
    expect(alone.for).toMatchObject({ note: null });
    const both = evidenceOn('The CEO keeps buying and demand is up', FACTS, withoutInsiders);
    expect(both).toMatchObject({ onReason: true, about: 'Looked up: sales. Could not look up: insider trades.' });
    expect(ids(both.for)).toEqual(['sales up']);
    // Read lately, with no trade in it: then "nothing on" is true.
    expect(evidenceOn('The CEO keeps buying', FACTS).for.note).toBe('Nothing on insider trades. On other things:');
  });

  it('always names the news, and whatever could not be read', () => {
    expect(notCheckedWords({ notRead: [], usFilings: true })).toBe('Not checked: news');
    expect(notCheckedWords({ notRead: ['insider trades', 'the price'], usFilings: true })).toBe('Not checked: news, insider trades and the price');
    expect(notCheckedWords({ notRead: [], usFilings: false })).toBe('Not checked: news and company accounts, which Lyra reads for US companies only');
  });
});

const ACCESSION = '0000000001-26-000001';
const figure = (value: number, over: Partial<QuarterFigure> = {}): QuarterFigure => ({ value, accession: ACCESSION, filed: '2026-11-19', form: '10-Q', ...over });
/** Quarter ends, oldest first: two whole years, the newest on 31 Oct 2026. */
const ENDS = [['2024-11-01', '2025-01-31'], ['2025-02-01', '2025-04-30'], ['2025-05-01', '2025-07-31'], ['2025-08-01', '2025-10-31'], ['2025-11-01', '2026-01-31'], ['2026-02-01', '2026-04-30'], ['2026-05-01', '2026-07-31'], ['2026-08-01', '2026-10-31']];
function kept(sales: number[], over: (quarter: Quarter, place: number) => Partial<Quarter> = () => ({})) {
  const quarters = ENDS.map(([periodStart, periodEnd], place): Quarter => {
    const quarter: Quarter = { periodStart: periodStart!, periodEnd: periodEnd!, fiscalYear: 2026, fiscalQuarter: 1, sales: figure(sales[place]!), grossProfit: null, operatingProfit: null, netIncome: null };
    return { ...quarter, ...over(quarter, place) };
  });
  return { cik: 1, quarters, newestEnd: '2026-10-31' };
}
const says = (facts: EvidenceFact[]) => facts.map(({ side, fact: words }) => `${side}: ${words}`);
const M = 1_000_000;

describe('the facts from a quarterly report', () => {
  it('sets sales against a year earlier, and growth that slowed against that', () => {
    // Growth of 100%, 80%, 60% and 50% on a year earlier.
    const facts = quarterFacts(kept([100, 100, 100, 100, 200, 180, 160, 150].map((value) => value * M)), NOW);
    expect(says(facts)).toEqual(['for: Sales up 50% on a year earlier', 'against: Sales growth slowed three quarters running: 100%, 80%, 60%, 50%']);
    expect(facts[0]).toMatchObject({ source: 'Quarterly results, 19 Nov · company filing', href: `https://www.sec.gov/Archives/edgar/data/1/000000000126000001/${ACCESSION}-index.htm` });
  });

  it('says nothing about one quarter of slower growth, nor across a restated figure', () => {
    expect(says(quarterFacts(kept([100, 100, 100, 100, 150, 150, 160, 150].map((value) => value * M)), NOW))).toEqual(['for: Sales up 50% on a year earlier']);
    const restated = kept([100, 100, 100, 100, 200, 180, 160, 150].map((value) => value * M), (quarter, place) =>
      place === 6 ? { sales: { ...quarter.sales!, revisions: [{ value: 1, accession: ACCESSION, filed: '2026-11-19', form: '10-Q' }] } } : {});
    expect(says(quarterFacts(restated, NOW))).toEqual(['for: Sales up 50% on a year earlier']);
  });

  it('reads profit and the operating margin, a loss as a loss', () => {
    const money = (netIncome: [number, number], operating: [number, number]) =>
      quarterFacts(kept(Array(8).fill(100 * M), (_, place) => (place === 7 ? { netIncome: figure(netIncome[1]), operatingProfit: figure(operating[1]) } : place === 3 ? { netIncome: figure(netIncome[0]), operatingProfit: figure(operating[0]) } : {})), NOW);
    expect(says(money([20 * M, 26 * M], [25 * M, 32 * M]))).toEqual(['for: Profit up 30% on a year earlier', 'for: Operating margin up to 32% from 25% a year earlier']);
    expect(says(money([-5 * M, 26 * M], [25 * M, 25 * M]))).toEqual(['for: Made US$26m in the quarter, after a loss a year earlier']);
    expect(says(money([20 * M, -5 * M], [25 * M, 21 * M]))).toEqual(['against: Lost US$5.0m in the quarter', 'against: Operating margin down to 21% from 25% a year earlier']);
  });

  it('is empty for an old report, a missing one, or none', () => {
    expect(quarterFacts(kept(Array(8).fill(M)), new Date('2027-06-01T00:00:00Z'))).toEqual([]);
    expect(quarterFacts({ ...kept(Array(8).fill(M)), newestEnd: '2027-01-31' }, NOW)).toEqual([]);
    expect(quarterFacts(null, NOW)).toEqual([]);
    // And none of them can be asked about sales.
    expect(quarterSubjects(kept(Array(8).fill(M)), new Date('2027-06-01T00:00:00Z'))).toEqual([]);
    expect(quarterSubjects(null, NOW)).toEqual([]);
    expect(quarterSubjects(kept(Array(8).fill(100 * M)), NOW)).toEqual(['sales']);
  });
});

describe('the facts from elsewhere', () => {
  const figures = { periodEnd: '2026-01-31', filed: '2026-02-21', form: '10-K', revenue: 100, revenueGrowth: 10, grossMargin: 50, operatingMargin: 20, netIncome: 10, freeCashFlow: 5, cash: 10, longTermDebt: 100, sharesGrowth: 6.24 };

  it('takes cash, debt and share count from the yearly accounts, and leaves out what they do not hold', () => {
    const row = (over: object): FundamentalsRow => ({ symbol: 'NWR', name: 'Northwind', state: 'ok', readAt: '2026-12-20T00:00:00Z', cik: 1, figures: { ...figures, ...over } });
    expect(says(yearFacts(row({}), NOW))).toEqual(['for: Brought in more cash than it spent last year', 'against: Long-term debt is more than its cash and 4 years of spare cash', 'against: Share count up 6.2% in a year']);
    expect(says(yearFacts(row({ freeCashFlow: null, longTermDebt: null, sharesGrowth: undefined }), NOW))).toEqual([]);
    expect(yearFacts({ symbol: 'NWR', name: 'Northwind', state: 'failed' }, NOW)).toEqual([]);
    expect(yearSubjects(row({}))).toEqual(['cash', 'debt', 'shares']);
    expect(yearSubjects(row({ freeCashFlow: null, longTermDebt: null, sharesGrowth: undefined }))).toEqual([]);
  });

  it('adds up insider trades each way, from a read no older than two weeks', () => {
    const trade = (side: 'buy' | 'sell', value_usd: number) => ({ date: '2026-12-01', side, shares: 1, price_usd: value_usd, value_usd });
    const read = (over: object = {}): InsiderFilingsRead => ({
      status: 'available', predictedAt: '2026-12-20T00:00:00Z', notRead: 0,
      filings: [{ filed: '2026-12-03', url: 'https://www.sec.gov/a', read_at: null, transactions: [trade('sell', 2 * M), trade('buy', M)] }, { filed: '2026-11-03', url: 'https://www.sec.gov/b', read_at: null, transactions: [trade('sell', 3 * M)] }], ...over,
    });
    expect(says(insiderFacts(read(), NOW))).toEqual(['for: Insiders bought US$1.0m of shares in 90 days', 'against: Insiders sold US$5.0m of shares in 90 days']);
    expect(insiderFacts(read(), NOW)[1]).toMatchObject({ source: 'Insider filings, newest 3 Dec · often planned ahead', href: 'https://www.sec.gov/a' });
    expect(insiderFacts(read({ notRead: 2 }), NOW)[0]!.fact).toContain('at least US$1.0m');
    expect(insiderFacts(read({ predictedAt: '2026-12-01T00:00:00Z' }), NOW)).toEqual([]);
    expect(insiderFacts(null, NOW)).toEqual([]);
    // Fresh and empty is an answer. Too old, or with filings still unread, is not.
    expect(insidersRead(read({ filings: [] }), NOW)).not.toBeNull();
    expect(insidersRead(read({ filings: [], notRead: 2 }), NOW)).toBeNull();
    expect(insidersRead(read({ predictedAt: '2026-12-01T00:00:00Z' }), NOW)).toBeNull();
  });

  it('names a government contract only for the company that won it', () => {
    const list = { status: 'ok', coverage: '', coverageShort: '', contracts: [{ id: '1', agency: 'A', recipient: 'Northwind', amountUsd: 120 * M, amountText: '', awardedOn: '2026-12-21', description: '', sourceUrl: 'https://www.usaspending.gov/1', tickers: ['NWR'], readAt: '' }] } as NewContractList;
    expect(says(contractFacts(list, 'NWR', NOW))).toEqual(['for: Won a US$120m US government contract']);
    expect(contractFacts(list, 'OAK', NOW)).toEqual([]);
    expect(contractFacts({ status: 'unavailable' }, 'NWR', NOW)).toEqual([]);
  });

  it('sets the last finished close beside its 50-day average', () => {
    const dates = Array.from({ length: 60 }, (_, place) => new Date(Date.parse('2026-10-24') + place * 86_400_000).toISOString().slice(0, 10));
    const at = (last: number) => ({ dates, closes: dates.map((_, place) => (place === 59 ? last : 100)), lastDayFinished: true });
    expect(says(trendFacts(at(120), NOW))).toEqual(['for: Price 20% above its 50-day average']);
    expect(says(trendFacts(at(80), NOW))).toEqual(['against: Price 20% below its 50-day average']);
    // Close to its average, a day still trading, too few days: nothing.
    expect(trendFacts(at(101), NOW)).toEqual([]);
    expect(trendRead(at(101))).toBe(true);
    expect(trendRead({ dates: dates.slice(0, 40), closes: Array(40).fill(100) })).toBe(false);
    expect(trendFacts({ ...at(120), lastDayFinished: false }, NOW)).toEqual([]);
    expect(trendFacts({ dates: dates.slice(0, 40), closes: Array(40).fill(100) }, NOW)).toEqual([]);
  });
});
