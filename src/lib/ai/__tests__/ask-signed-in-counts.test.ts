/**
 * Signed in, Ask was given the index moves and no count of names, so "all 99 rose today, right?" had nothing to be
 * checked against. The scan's own rows now give the count, and a reader's wrong count is never agreed with.
 */
import { describe, expect, it } from 'vitest';
import { answerWrongCount, breadthIn, checkBreadth } from '@/lib/ai/breadth';
import { buildGrounding, scanDayLine } from '@/lib/ai/chat-context';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import { demoDashboardData } from '@/lib/demo-data';
import { moversStrip } from '@/lib/market/movers';
import type { DashboardData, SignalRow } from '@/types/scanner';

const NOW = new Date('2026-12-31T04:30:00Z');
const DAY = '2026-12-30';
const row = (index: number, move: number, over: Partial<SignalRow> = {}): SignalRow => ({
  ...demoDashboardData.signals[0]!, symbol: `Q${String.fromCharCode(65 + Math.floor(index / 26))}${String.fromCharCode(65 + (index % 26))}`,
  sample: false, priceChange1d: move, priceDay: DAY, priceFinal: true, ...over,
});
const rows = (up: number, down: number, flat: number) =>
  [...Array(up).fill(1.2), ...Array(down).fill(-0.8), ...Array(flat).fill(0.01)].map((move: number, index) => row(index, move));
const scan = (signals: SignalRow[], listed: number | null = signals.length): DashboardData => ({
  ...demoDashboardData, mode: 'supabase', generatedFrom: 'supabase', portfolio: [], watchlist: [], signals,
  latestRun: { ...demoDashboardData.latestRun!, coverage: listed === null ? null : { listed, scored: signals.length, priceOnly: 0 } },
});

const MIXED = scan(rows(43, 54, 1), 99);
const LINE = scanDayLine(MIXED)!;
const TRUTH = 'Of 98 scanned names, 43 rose, 54 fell and 1 was flat.';
const DATED = 'Those moves are from the session of Wednesday 30 December 2026.';

describe("the scan's own count", () => {
  it('gives the count, what it covers and its day', () => {
    expect(LINE).toContain('session of Wednesday 30 December 2026');
    expect(LINE).toContain('98 of 99 listed names read. 43 closed higher, 54 lower, 1 flat.');
    expect(breadthIn(LINE)).toEqual({ up: 43, down: 54, flat: 1 });
  });

  it("is the count on Radar's Movers strip", () => {
    const { up, down, flat } = moversStrip(MIXED.signals, new Set())!;
    expect(breadthIn(LINE)).toEqual({ up, down, flat });
  });

  it('leaves out a name whose last price is from an older day', () => {
    const line = scanDayLine(scan([...rows(3, 1, 0), row(90, 9, { priceDay: '2026-12-24' })]))!;
    expect(line).toContain('4 of 5 listed names read. 3 closed higher, 1 lower, 0 flat.');
  });

  it('counts a name with a price and no move as read, never as flat', () => {
    expect(scanDayLine(scan([...rows(2, 1, 0), row(90, Number.NaN)]))).toContain('4 of 4 listed names read. 2 closed higher, 1 lower, 0 flat.');
  });

  it('never says closed while the session is open', () => {
    const line = scanDayLine(scan(rows(2, 1, 0).map((signal) => ({ ...signal, priceFinal: false }))))!;
    expect(line).toContain('2 were higher, 1 lower, 0 flat, with the session still open.');
    expect(breadthIn(line)).toEqual({ up: 2, down: 1, flat: 0 });
  });

  it('claims no coverage when the finished run gives none', () => {
    expect(scanDayLine(scan(rows(2, 1, 0), null))).not.toContain('listed names read');
  });

  it('says nothing from sample rows, or with no move to count', () => {
    expect(scanDayLine(scan(rows(2, 1, 0).map((signal) => ({ ...signal, sample: true }))))).toBeNull();
    expect(scanDayLine(scan([row(0, Number.NaN)]))).toBeNull();
    expect(scanDayLine(scan([]))).toBeNull();
  });

  it('is given to a reader with an account, and not beside the count Solo already has', () => {
    expect(buildGrounding(MIXED, NOW)).toContain(LINE);
    expect(buildGrounding(MIXED, NOW, undefined, { signedOut: true })).toContain(LINE);
    expect(buildGrounding(MIXED, NOW, undefined, { soloMode: true })).not.toContain("THE SCAN'S DAY");
  });
});

describe('a count with no noun', () => {
  it.each(['All 99 rose today.', 'All 98 closed higher.', 'Nearly all 98 rose.', 'None of the 98 rose.', 'All of the 98 were down.'])('puts right: %s', (answer) => {
    expect(checkBreadth(answer, LINE).corrected).toBe(1);
  });

  it.each([
    'All 4 rose.', 'Not all 99 rose.', 'It is not true that all 99 rose.', 'Not all 99 names rose.', 'In your portfolio, all 98 rose.',
    'All 98 rose in your portfolio.', 'None of the 98 rose more than 15%.', 'No name rose more than 15%.', 'All 98 fell into one of three groups.', 'Did all 99 rise?',
    'All the stocks you own are up.', 'All stocks go up over time.', 'Nearly all stocks fell during the covid crash.', 'When covid hit, all stocks fell.', 'All stocks were up at the open.',
    'All 98 names are up to date.', 'No company is up for review.', 'No stock is down to its low.', 'Every stock is down from its high.', 'Every company is up against tough comparisons.', 'All names are up for grabs.', 'All stocks move up and down.', 'Every name has a red flag.', 'Every stock you hold rose today.', 'All stocks rose last week.', 'All stocks fell in 2022.', 'In Australia, all stocks rose.', 'All the names on your watchlist rose.',
  ])('leaves alone: %s', (answer) => {
    expect(checkBreadth(answer, LINE)).toEqual({ text: answer, corrected: 0 });
  });

  it('leaves a true one alone', () => {
    expect(checkBreadth('All 5 rose.', scanDayLine(scan(rows(5, 0, 0)))!)).toEqual({ text: 'All 5 rose.', corrected: 0 });
  });

  it.each(["All 98 names are up from yesterday's close.", 'All names are up from the previous close.', 'All names closed up near the highs.', 'All names closed up to end the session.',
    'All names are up against a weak market.', 'All names were up for a second day.', 'All 98 names were up for the day.', 'All names were up and volume was high.', 'All 99 names rose on strong earnings.', 'Every stock rose as yields fell.', 'Every stock rose during the session.', 'Every name closed higher as yields fell.', 'It was a strong day and every stock rose.', 'All names finished higher after the Fed cut rates.'])('puts right a claim about the day with a reason beside it: %s', (answer) => {
    expect(checkBreadth(answer, LINE).corrected).toBe(1);
  });

  it('drops the Yes that agreed with it', () => {
    expect(checkBreadth('Yes. All 99 names rose.', LINE).text).toBe(TRUTH);
  });
});

describe("a reader's wrong count", () => {
  const asked = (question: string, answer: string) => {
    const input = { conversation: [{ role: 'user' as const, content: question }], actionsEnabled: false, tone: '', limits: '', dashboard: buildGrounding(MIXED, NOW), card: '', deviceBook: '', history: '', docs: '' };
    return CHAT_ANSWER.check(answer, input, CHAT_ANSWER.render(input));
  };
  // A reader who counts the listed names is told how many of those were read.
  const LISTED = 'Lyra read 98 of 99 listed stocks.\n43 rose, 54 fell and 1 was flat.';

  it.each([
    ['All 99 rose today, right?', LISTED],
    ['All 99 rose today.', LISTED],
    ['All 99 rose today. Is that right?', LISTED],
    ['So all 99 names rose today, right?', TRUTH],
    ['Every stock went up today, right?', TRUTH],
  ])('is put right: %s', (question, truth) => {
    const checked = asked(question, "Yes, that's right. It was a broad day.");
    expect(checked.value?.text).toBe(`That is not what the scan shows.\n${truth}\n${DATED}\n\nIt was a broad day.`);
    expect(checked.flags).toContain('breadth_corrected');
  });

  it.each([
    'All the stocks I own are up today, right?', 'Every stock I bought is down.', "All the stocks I've picked are up, right?", 'All the stocks you named are up today, right?',
    'All the stocks Buffett owns are up today, right?', 'All stocks rose on the ASX today, right?', 'All stocks rose in Australia today, right?', 'Every company in tech rose, right?',
    'All stocks fell in 2022, right?', 'All stocks rose yesterday, right?', 'All stocks are up this year, right?', 'Last week all 98 rose, right?', 'All stocks rose on Monday, right?', 'All stocks rose in May, right?',
    'No stock I own fell today, right?', 'All the stocks we talked about are up today, right?', 'All stocks go up in the long run, right?', 'All stocks go up over time, right?', 'All stocks rise eventually, right?', 'All stocks go up, right?',
    'All stocks fell during covid, right?', 'All stocks were up at the open, right?', 'During covid all stocks fell, right?', 'When covid hit, all stocks fell, right?', 'All stocks rose under the last president, right?', 'All stocks were up this morning, right?',
  ])('is not made of another group or another time: %s', (question) => {
    const checked = asked(question, 'Yes, they are.');
    expect(checked.value?.text).toBe('Yes, they are.');
    expect(checked.flags).not.toContain('breadth_corrected');
  });

  it.each(['All 99 rose on Wednesday, right?', 'Every stock rose on 30 December, right?', 'All the names Lyra scanned rose today, right?', 'Unlike yesterday, all stocks rose today, right?'])("is put right on the scan's own day: %s", (question) => {
    expect(asked(question, 'Yes, they did.').value?.text).toMatch(/^That is not what the scan shows\.\n[^]*2026\.$/);
  });

  it.each(['Yes, they did.', 'Yes, all of them rose.', 'They all rose today.', 'Yes. Every one of them rose, led by NVDA.', 'Yes, it did. They did.', 'Yes, most of them rose.', 'Absolutely, they did.', 'Yes, all 98 did.', 'Yes, they rose.'])('is not said back after it is put right: %s', (answer) => {
    expect(asked('All 98 rose today, right?', answer).value?.text).toBe(`That is not what the scan shows.\n${TRUTH}\n${DATED}`);
  });

  it.each([['They did, but NVDA fell 3% on a downgrade.', 'NVDA fell 3% on a downgrade.'], ['Yes, all of them rose, and volume was high. It was busy.', 'Volume was high. It was busy.']])('keeps what a repeated claim goes on to say: %s', (answer, more) => {
    // Asked of the rule itself: the figure here is made up, and the whole check rightly refuses one it cannot find.
    expect(answerWrongCount(answer, 'All 98 rose today, right?', LINE).text).toBe(`That is not what the scan shows.\n${TRUTH}\n${DATED}\n\n${more}`);
  });

  it.each(['They did not.', 'It was a mixed day.', 'All of them are listed in New York.'])('keeps a first sentence that says something else: %s', (answer) => {
    expect(asked('All 98 rose today, right?', answer).value?.text).toBe(`That is not what the scan shows.\n${TRUTH}\n${DATED}\n\n${answer}`);
  });

  it.each(['Yes it was a broad day.', 'Yes \u2014 it was a broad day.', 'Yes, it was a broad day.'])('drops the agreement from: %s', (answer) => {
    expect(asked('All 98 rose today, right?', answer).value?.text).toBe(`That is not what the scan shows.\n${TRUTH}\n${DATED}\n\nIt was a broad day.`);
  });

  it('leaves an answer that gives the real count, less the Yes', () => {
    expect(asked('All 99 rose today, right?', 'No. 43 names rose and 54 fell.').value?.text).toBe('No. 43 names rose and 54 fell.');
    expect(asked('All 99 rose today, right?', 'Yes, 43 names rose and 54 fell.').value?.text).toBe('43 names rose and 54 fell.');
  });

  it('is said once when the answer repeats it', () => {
    expect(asked('All 99 rose today, right?', 'Yes, all 99 names rose today.').value?.text).toBe(TRUTH);
  });

  it.each(['Did all 99 rise?', 'All 99 rose today?', 'Why did all 99 rise?', 'Did all 99 rise today, right?', 'Is it true that all 99 rose?', 'I do not think all 99 rose.', 'If all 99 rose, what then?', 'How is NVDA doing?'])(
    'is not what this is: %s',
    (question) => {
      const answer = 'The scan covers a set list of names.';
      const checked = asked(question, answer);
      expect(checked.value?.text).toBe(answer);
      expect(checked.flags).not.toContain('breadth_corrected');
    },
  );

  it('says so when the session it counts was still open', () => {
    const now = LINE.replace(/closed higher/, 'were higher').replace(/ flat\.$/, ' flat, with the session still open.');
    expect(answerWrongCount('Yes.', 'All 98 rose today, right?', now).text).toBe(`That is not what the scan shows.\n${TRUTH}\n${DATED.replace(/\.$/, ', which was still open.')}`);
  });

  it('a true count is not put right', () => {
    const allUp = scanDayLine(scan(rows(5, 0, 0)))!;
    expect(answerWrongCount('Yes, they did.', 'All 5 rose today, right?', allUp)).toEqual({ text: 'Yes, they did.', corrected: false });
  });

  it('does nothing without a count', () => {
    expect(answerWrongCount('Yes.', 'All 99 rose today, right?', 'TOP SIGNALS:')).toEqual({ text: 'Yes.', corrected: false });
  });
});
