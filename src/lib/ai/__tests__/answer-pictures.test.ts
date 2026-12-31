import { describe, expect, it } from 'vitest';
import { accountsPicture, answerSources, asksAboutAccounts, asksHowBookWent, bookPicture, pulseLine, rowsPulse, type AnswerSourcesInput } from '@/lib/ai/answer-pictures';
import { bookDayLines } from '@/lib/ai/chat-context';
import { monthFall } from '@/lib/ai/month-fall';
import type { MarketContextSnapshot } from '@/lib/market-context';
import type { AnnualFigures } from '@/lib/sec/parse';
import type { DashboardData, PortfolioHolding, SignalRow } from '@/types/scanner';

/** Thursday 24 Dec 2026, 9pm in New York: Friday afternoon in Sydney, both markets' Thursday closed. */
const NOW = new Date('2026-12-25T02:00:00Z');
const DAY = '2026-12-24';

const holding = (symbol: string, marketValue: number, more: Partial<PortfolioHolding> = {}) => ({
  symbol, quantity: 10, averagePrice: 1, currentPrice: marketValue / 10, marketValue, unrealisedPnl: 0, unrealisedPnlPercent: 0, portfolioWeight: 0, ...more,
}) as PortfolioHolding;
const signal = (symbol: string, priceChange1d: number, more: Partial<SignalRow> = {}) => ({ symbol, priceChange1d, priceDay: DAY, priceFinal: true, ...more }) as SignalRow;
const book = (portfolio: PortfolioHolding[], signals: SignalRow[], more: Partial<DashboardData> = {}) =>
  ({ mode: 'supabase', portfolio, signals, baseCurrency: 'USD', cashAvailable: 0, fx: null, ...more }) as DashboardData;
const market = (sp500ChangePct: number, day = DAY, more: Partial<MarketContextSnapshot> = {}) => ({ source: 'live', sp500ChangePct, days: { sp500: day }, ...more }) as MarketContextSnapshot;

describe('which questions are about how the portfolio went', () => {
  it.each([
    'How is my portfolio doing?', 'What moved my portfolio today?', 'How did my holdings do today?', 'Is my portfolio up or down?',
    "How's my portfolio going?", 'Show my portfolio', 'Why is my portfolio down today?', 'How are my shares performing?',
  ])('%s', (question) => expect(asksHowBookWent(question)).toBe(true));

  it.each([
    // Another question about the book, or another span: one session's bars would answer neither.
    'What is the biggest risk in my portfolio?', 'Show my portfolio risk after this', 'Which of my holdings has the weakest setup?', 'How has my portfolio done this year?',
    'How is my portfolio exposed to China?', 'How much tax is on my shares?', 'What changed on my watchlist?', 'How is NVDA doing?', 'Add NVDA to my portfolio', 'What is new on the radar today?',
  ])('not %s', (question) => expect(asksHowBookWent(question)).toBe(false));
});

describe("which questions are about a company's accounts", () => {
  it.each(["Are ADBE's accounts sound?", 'Is ADBE profitable?', 'How much debt does ADBE have?', 'Is ADBE financially healthy?'])('%s', (question) => expect(asksAboutAccounts(question)).toBe(true));
  it.each(['What is on my account?', 'Is ADBE a strong setup?', 'How is my Lyra account set up?', 'What is new on ADBE?'])('not %s', (question) => expect(asksAboutAccounts(question)).toBe(false));
});

describe('what moved the portfolio', () => {
  // US$1,010 after +1% and US$490 after -2%: US$10 up and US$10 down, on US$1,500 before.
  const two = book([holding('AAA', 1010), holding('BBB', 490)], [signal('AAA', 1), signal('BBB', -2)]);

  it('draws each holding in money, the largest lift first, and says the whole move', () => {
    const drawn = bookPicture(book([holding('AAA', 1050), holding('BBB', 490)], [signal('AAA', 5), signal('BBB', -2)]), null, NOW)!;
    expect(drawn.book.bars.map(({ name, text }) => `${name} ${text}`)).toEqual(['AAA +US$50', 'BBB -US$10']);
    expect(drawn.pulse).toBe('up 2.7% on Thursday');
  });

  it('says a day that comes to nothing is flat, and draws no lead over the index for a day it was not read on', () => {
    expect(bookPicture(two, market(0.4, '2026-12-23'), NOW)!.pulse).toBe('flat on Thursday');
  });

  it('sets the S&P 500 beside it only on the same day, both at the close', () => {
    expect(bookPicture(two, market(-1.4), NOW)!.pulse).toBe('flat on Thursday, 1.4 points ahead of the S&P 500');
    expect(bookPicture(two, market(0.6), NOW)!.pulse).toBe('flat on Thursday, 0.6 points behind the S&P 500');
    expect(bookPicture(two, market(0.01), NOW)!.pulse).toBe('flat on Thursday, level with the S&P 500');
    expect(bookPicture(two, market(-1.4, DAY, { movingAt: { sp500: '2026-12-24T18:00:00Z' } }), NOW)!.pulse).toBe('flat on Thursday');
    expect(bookPicture(two, market(-1.4, DAY, { source: 'sample' }), NOW)!.pulse).toBe('flat on Thursday');
  });

  it('names a holding with no move as left out, gives money and never a percent for a part, and sets no index beside it', () => {
    const drawn = bookPicture(book([holding('AAA', 1010), holding('CCC', 400)], [signal('AAA', 1)]), market(-1.4), NOW)!;
    expect(drawn.pulse).toBe('up US$10 on Thursday, from 1 of 2 holdings');
    expect(drawn.book.notes).toEqual(['No move to count for CCC, so it is left out']);
    expect(drawn.book.bars.map(({ name }) => name)).toEqual(['AAA']);
  });

  it('leaves out a holding whose shares may not count a split', () => {
    const drawn = bookPicture(book([holding('AAA', 1010), holding('BBB', Number.NaN)], [signal('AAA', 1), signal('BBB', -2)]), null, NOW)!;
    expect(drawn.book.notes[0]).toContain('BBB');
  });

  it("credits the exchange rate's bank when a holding was brought into another currency", () => {
    const drawn = bookPicture(book([holding('AAA', 1010), holding('BHP.AX', 1010)], [signal('AAA', 1), signal('BHP.AX', 1)], { baseCurrency: 'AUD', fx: { asOf: '24 Dec', usdPer: { AUD: 0.5 } } }), null, NOW)!;
    expect(drawn.book.bars.map(({ name, text }) => `${name} ${text}`)).toEqual(['AAA +A$20', 'BHP.AX +A$10']);
    expect(drawn.book.notes).toEqual(['Rate of 24 Dec: European Central Bank', 'Worked out by Lyra from euro rates']);
  });

  it('draws five bars at most, and the last adds up the rest', () => {
    const names = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG'];
    const drawn = bookPicture(book(names.map((name, place) => holding(name, 1010 * (place + 1))), names.map((name) => signal(name, 1))), null, NOW)!;
    expect(drawn.book.bars).toHaveLength(5);
    expect(drawn.book.bars.at(-1)).toMatchObject({ name: '3 others', rest: true, text: '+US$60' });
  });

  it("is never drawn from sample data, a failed read, a device's book or an empty one", () => {
    for (const more of [{ mode: 'demo' }, { mode: 'solo' }, { unavailable: true }, { portfolio: [] }] as Partial<DashboardData>[]) expect(bookPicture({ ...two, ...more }, null, NOW)).toBe(null);
    expect(bookPicture(book([holding('AAA', 1010)], []), null, NOW)).toBe(null);
  });
});

describe('the same day, in the lines Ask is given', () => {
  const lines = (...given: Parameters<typeof bookDayLines>) => bookDayLines(...given)!.split('\n');

  it("gives the whole move, then each holding's part in money with its own price move and day", () => {
    const given = lines(book([holding('AAA', 1050), holding('BBB', 490)], [signal('AAA', 5), signal('BBB', -2)]), null, NOW);
    expect(given[0]).toMatch(/^YOUR PORTFOLIO'S DAY \(worked out by code/);
    expect(given.slice(1)).toEqual([
      '- The whole portfolio: up 2.7% on Thursday (+US$40).',
      '- AAA: +US$50 of that, its price +5.0% on Thursday.',
      '- BBB: -US$10 of that, its price -2.0% on Thursday.',
      'Lyra does not know why a price moved. Say which holdings moved the portfolio and by how much, and never give a cause.',
    ]);
  });

  it('says the same figures as the bars under the answer', () => {
    const data = book([holding('AAA', 1010), holding('BHP.AX', 1010)], [signal('AAA', 1), signal('BHP.AX', 1)], { baseCurrency: 'AUD', fx: { asOf: '24 Dec', usdPer: { AUD: 0.5 } } });
    const drawn = bookPicture(data, market(0.4), NOW)!;
    const given = bookDayLines(data, market(0.4), NOW)!;
    expect(given).toContain(`- The whole portfolio: ${drawn.pulse} (`);
    for (const { name, text } of drawn.book.bars) expect(given).toContain(`- ${name}: ${text} of that`);
  });

  it('names a holding with no move as left out, and gives money and no percent for a part of the book', () => {
    const given = lines(book([holding('AAA', 1010), holding('CCC', 400)], [signal('AAA', 1)]), market(-1.4), NOW);
    expect(given[1]).toBe('- The whole portfolio: up US$10 on Thursday, from 1 of 2 holdings.');
    expect(given).toContain('- No move to count for CCC: left out of these figures, and never unmoved.');
    expect(given.join(' ')).not.toMatch(/CCC: [+-]/);
  });

  it('names twelve at most, the largest moves first, and adds up the rest', () => {
    const names = Array.from({ length: 14 }, (_, place) => `N${String(place).padStart(2, '0')}`);
    const given = lines(book(names.map((name, place) => holding(name, 1010 * (place + 1))), names.map((name) => signal(name, 1))), null, NOW);
    const named = given.filter((line) => /^- N\d\d:/.test(line));
    expect(named).toHaveLength(12);
    expect(named[0]).toMatch(/^- N13: \+US\$140 of that/);
    expect(given).toContain('- 2 other holdings: +US$30 together.');
  });

  it('says no move was read, and never a flat day, for a book with none', () => {
    const given = bookDayLines(book([holding('AAA', 1010)], []), null, NOW)!;
    expect(given).toMatch(/^YOUR PORTFOLIO'S DAY: no day's move was read for any holding/);
    expect(given).toContain('never call it a flat or unchanged day');
  });

  it("is never given from sample data, a failed read, a device's book or an empty one", () => {
    const two = book([holding('AAA', 1010), holding('BBB', 490)], [signal('AAA', 1), signal('BBB', -2)]);
    for (const more of [{ mode: 'demo' }, { mode: 'solo' }, { unavailable: true }, { portfolio: [] }] as Partial<DashboardData>[]) expect(bookDayLines({ ...two, ...more }, null, NOW)).toBe(null);
  });
});

describe('the pulse over the names under an answer', () => {
  it('counts the rows that are drawn and says it counts those', () => {
    expect(rowsPulse([signal('A', 1), signal('B', 2), signal('C', 3)], NOW)).toBe('all 3 names below rose on Thursday');
    expect(rowsPulse([signal('A', -1), signal('B', -2)], NOW)).toBe('both names below fell on Thursday');
    expect(rowsPulse([signal('A', 1), signal('B', -2), signal('C', 0)], NOW)).toBe('1 of the 3 names below rose on Thursday, 1 fell, 1 was flat');
    expect(rowsPulse([signal('A', 0), signal('B', 0.001)], NOW)).toBe('both names below were flat on Thursday');
    expect(rowsPulse([signal('A', 1), signal('B', 1, { priceDay: '2026-12-23' })], NOW)).toBe('both names below rose last session');
  });
  it('says nothing for one name, or when a move was not read', () => {
    expect(rowsPulse([signal('A', 1)], NOW)).toBe(null);
    expect(rowsPulse([signal('A', 1), signal('B', Number.NaN)], NOW)).toBe(null);
    expect(pulseLine(null)).toBe(undefined);
  });
});

describe("a company's five checks", () => {
  const sound: AnnualFigures = {
    periodEnd: '2025-11-28', filed: '2026-01-15', form: '10-K', revenue: 21e9, revenueGrowth: 10, grossMargin: 80, operatingMargin: 30, netIncome: 5e9, freeCashFlow: 1e9, cash: 1.1e9, longTermDebt: 4e9, sharesGrowth: 1,
  };

  it('says all five pass only when all five do', () => {
    const drawn = accountsPicture('ADBE', sound, 796343)!;
    expect(drawn.pulse).toBe('all 5 checks pass');
    expect(drawn.accounts).toMatchObject({ fails: [], missing: [] });
    expect(drawn.accounts.debt).toBe(undefined);
    expect(drawn.sources[0]).toMatchObject({ said: 'SEC annual accounts, year to Nov 2025', detail: 'ADBE, year to 28 Nov 2025', href: 'https://www.sec.gov/edgar/browse/?CIK=796343' });
  });

  it('draws the debt and the most that passes when that check fails', () => {
    const drawn = accountsPicture('ADBE', { ...sound, longTermDebt: 6.2e9 })!;
    expect(drawn.pulse).toBe('4 of 5 checks pass, 1 fails');
    expect(drawn.accounts.fails).toEqual([{ name: 'Can cover its long-term debt', why: 'Long-term debt is more than cash plus four years of free cash' }]);
    expect(drawn.accounts.debt).toMatchObject({ owedWords: 'US$6.2bn', lineWords: 'US$5.1bn' });
  });

  it("gives each failing check the filing's own figure", () => {
    const drawn = accountsPicture('ADBE', { ...sound, netIncome: -2e8, freeCashFlow: -5e8, longTermDebt: 6.2e9, revenueGrowth: -4, sharesGrowth: 7.5 })!;
    expect(drawn.pulse).toBe('0 of 5 checks pass, 5 fail');
    expect(drawn.accounts.fails.map(({ why }) => why)).toEqual([
      'It lost US$200m in the year', 'It spent US$500m more than it brought in', 'Long-term debt is more than its cash, and no free cash came in', 'Sales fell 4.0% on the year before', 'Its share count rose 7.5% in a year',
    ]);
    expect(drawn.accounts.debt!.lineWords).toBe('US$1.1bn');
  });

  it('calls a figure the filing does not carry neither a pass nor a fail, and draws nothing from too few', () => {
    const drawn = accountsPicture('ADBE', { ...sound, longTermDebt: null })!;
    expect(drawn.pulse).toBe('4 of 4 checks pass, 1 not in the filing');
    expect(drawn.accounts.missing).toEqual(['Can cover its long-term debt']);
    expect(accountsPicture('ADBE', { ...sound, longTermDebt: null, revenueGrowth: null, sharesGrowth: undefined })).toBe(null);
  });
});

describe('where an answer came from', () => {
  const base: AnswerSourcesInput = { question: 'Which names stand out?', scanned: 62, scanAt: '2026-12-25T01:41:00Z', zone: 'Australia/Sydney', priced: ['Yahoo Finance, Thu 24 Dec'], scored: true };
  const said = (input: Partial<AnswerSourcesInput>) => answerSources({ ...base, ...input }, NOW).map((source) => source.said ?? source.name);

  it("gives the scan its time in the reader's zone, then the prices, then how the score works", () => {
    const [scan, prices, score] = answerSources(base, NOW);
    expect(scan).toMatchObject({ name: "Today's scan", said: "Today's scan, 12:41pm", detail: '62 names read · 12:41pm Sydney', href: '/radar' });
    expect(prices).toMatchObject({ name: 'Yahoo Finance prices', detail: 'Prices and daily closes · Thu 24 Dec' });
    expect(score).toMatchObject({ kind: 'score', href: '/account/how-it-works#score' });
  });
  it("never calls another day's scan today's", () => {
    expect(said({ scanAt: '2026-12-23T01:41:00Z' })[0]).toBe("Lyra's last scan, Wed 23 Dec");
    expect(said({ scanAt: null })[0]).toBe("Lyra's last scan");
  });
  it('names the scan only for its own rows or a question about it, and never for sample rows', () => {
    expect(said({ priced: [], scored: false, guides: true, question: 'How does Lyra make money?' })).toEqual(["Lyra's own guides"]);
    expect(said({ priced: [], scored: false, guides: true, question: 'What is a stop?' })).toEqual([]);
    expect(said({ priced: [], scored: false, calendar: true, question: 'What is on the calendar this week?' })).toEqual(["Lyra's calendar"]);
    expect(said({ priced: [], scored: false, calendar: true, question: 'What is a stop?' })).toEqual([]);
    expect(said({ priced: [], scored: false, question: 'Are there any strong setups?' })).toEqual(["Today's scan, 12:41pm"]);
    expect(said({ priced: [], scored: true, scanned: 0 })[0]).not.toContain('scan');
  });
  it('puts what the picture is drawn from first, before the scan a named holding brings', () => {
    const book = [{ kind: 'holdings' as const, name: 'Your holdings' }, { kind: 'prices' as const, name: 'Yahoo Finance prices' }];
    expect(said({ book })).toEqual(['Your holdings', 'Yahoo Finance prices', "Today's scan, 12:41pm", 'How the score works']);
    expect(said({ accounts: [{ kind: 'accounts', name: 'SEC annual accounts' }] })[0]).toBe('SEC annual accounts');
  });
  it('names the market snapshot only for a question about the market', () => {
    expect(said({ priced: [], scored: false, market: '2026-12-25T01:00:00Z', question: 'What moved the market today?' })).toEqual(['Market snapshot, 12pm']);
    expect(said({ priced: [], scored: false, market: '2026-12-25T01:00:00Z', question: 'What is NVDA?' })).toEqual([]);
  });
});

describe('the holding that fell most over 30 days', () => {
  const dates = ['2026-11-24', '2026-12-10', '2026-12-24'];
  const series = (...closes: number[]) => ({ dates, closes });
  const indices = { USD: series(100, 101, 102), AUD: series(100, 100, 101) };

  it("is set beside its own market's index over the same days", () => {
    expect(monthFall(['AAA', 'BHP.AX'], { AAA: series(100, 99, 97), 'BHP.AX': series(100, 95, 92) }, indices)).toEqual({ line: 'BHP.AX is down 8% over 30 days', symbol: 'BHP.AX', index: 'The ASX 200 rose 1%' });
    expect(monthFall(['AAA'], { AAA: series(100, 99, 97) }, indices).index).toBe('The S&P 500 rose 2%');
    expect(monthFall(['AAA'], { AAA: series(100, 99, 97) }, null).index).toBe(undefined);
    // An index line that ends on another day is no comparison.
    expect(monthFall(['AAA'], { AAA: series(100, 99, 97) }, { USD: { dates: ['2026-11-24', '2026-12-23'], closes: [100, 102] }, AUD: null })).toEqual({ line: 'AAA is down 3% over 30 days', symbol: 'AAA' });
  });
  it('stops at the last finished day while the market is open', () => {
    const open = { dates: ['2026-11-24', '2026-12-10', '2026-12-23', '2026-12-24'], closes: [100, 99, 95, 50], lastDayFinished: false };
    expect(monthFall(['AAA'], { AAA: open }, null).line).toBe('AAA is down 5% over 30 days');
  });
  it('says so when none fell, when only some were read, and when none were', () => {
    expect(monthFall(['AAA'], { AAA: series(100, 101, 102) }, indices).line).toBe('AAA is not down over 30 days');
    expect(monthFall(['AAA', 'BBB'], { AAA: series(100, 101, 102), BBB: series(100, 101, 100) }, indices).line).toBe('None of them is down over 30 days');
    expect(monthFall(['AAA', 'BBB'], { AAA: series(100, 101, 102) }, indices).line).toBe('None that could be read is down over 30 days');
    expect(monthFall(['AAA'], null, indices).line).toBe('30 days of prices did not load');
    expect(monthFall(['AAA'], { AAA: { dates: dates.slice(1), closes: [100, 50] } }, indices).line).toBe('30 days of prices did not load');
  });
});
