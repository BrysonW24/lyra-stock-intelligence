import { describe, expect, it } from 'vitest';
import type { CalendarDataset } from '@/lib/calendar-live';
import type { CalendarEvent } from '@/lib/calendar';
import type { DashboardData, SignalRow } from '@/types/scanner';
import { TOPIC_LEADS, figuresOnlyAnswer } from '../figures-answer';
import { askedTopic, calendarAnswer, closeAnswer, hoursAnswer, lessonAnswer, SMALL_COMPANIES } from '../figures-topics';

const topicName = (question: string) => {
  const topic = askedTopic(question);
  return topic && typeof topic === 'object' ? `lesson ${topic.id}` : topic;
};

describe('what a question with no company is about', () => {
  it.each([
    ['What moved the market today?', 'market'], ['What is on the calendar this week?', 'calendar'], ['What is new on the radar today?', 'radar'],
    ['What small companies stand out today?', 'small'], ['What changed on my watchlist?', 'watchlist'],
    ['What moved my portfolio today?', 'day'], ['Why is my portfolio down today?', 'day'],
    ['Is any holding past its stop or target?', 'plan'], ['Which of my holdings are near their stop?', 'plan'], ['Which holdings have no stop?', 'plan'],
    ['Which names on my watchlist are closest to their level?', 'levels'],
    ['What does RSI mean?', 'lesson rsi'], ["What's the P/E?", 'lesson earnings-per-share'], ['what is free cash flow', 'lesson free-cash-flow'],
    ['Is the market open today?', 'hours'], ['When does the ASX close?', 'hours'], ['what time do US markets open', 'hours'],
    ['Is the ASX open on Australia Day?', 'hours'], ['Is the market open on Monday?', 'hours'], ['When does the market open tomorrow?', 'hours'],
    ['Will the market close higher today?', 'market'], ['Will the market be up when it opens?', 'market'], ['What is a bear market?', 'term'], ['What are small caps?', 'term'], ['What does contango mean?', 'term'],
    ['How did the market close?', 'market'], ['What is the market doing today?', 'market'], ['What are small companies doing today?', 'small'],
  ])('%s', (question, topic) => expect(topicName(question)).toBe(topic));

  it.each(['How is my portfolio doing?', 'Is my portfolio close to its target?', 'Does my portfolio stop at the weekend?', 'How do I set a stop on my holding?', 'How did my holdings do against the market?', 'What does RSI mean for my book?', 'What is its market cap?', 'what happened today?'])(
    'leaves the rest as they were: %s', (question) => expect(askedTopic(question)).toBeNull(),
  );
});

describe('the calendar', () => {
  const event = (date: string, title: string, ticker: string | null, type: CalendarEvent['type'] = 'earnings'): CalendarEvent => ({ id: `${date}${title}`, date, title, ticker, type, importance: 'medium' });
  const read = (events: CalendarEvent[], extra: Partial<CalendarDataset> = {}): CalendarDataset => ({ events, source: 'live', updatedAt: '2026-12-09T22:10:00Z', ...extra });
  const at = { now: new Date('2026-12-10T01:00:00Z'), zone: 'Australia/Sydney', own: ['nwrx'], scanned: ['NWRX', 'QBHZ'] };

  it('gives seven days by day, with the time it was read, and leaves out other names, listings and later days', () => {
    const { lines, link } = calendarAnswer(read([
      event('2026-12-16', 'Interest rate decision', null, 'macro'), event('2026-12-11', 'Northwander results', 'NWRX'), event('2026-12-17', 'Later results', 'QBHZ'),
      event('2026-12-11', 'Unknown results', 'ZZQX'), event('2026-12-12', 'Quillbank IPO (QBHZ)', 'QBHZ', 'ipo'), event('2026-12-09', 'Past results', 'NWRX'),
    ]), at);
    expect(lines).toEqual(['- Fri 11 Dec: Northwander results (NWRX)', '- Wed 16 Dec: Interest rate decision', "Lyra's calendar, last read 9:10am today."]);
    expect(link.href).toBe('/calendar');
  });

  it("keeps the reader's own names when there is not room for all, and counts the rest", () => {
    const { lines } = calendarAnswer(read([...['11', '12', '13', '14', '15', '16'].map((day) => event(`2026-12-${day}`, `Date ${day}`, null, 'macro')), event('2026-12-16', 'Northwander results', 'NWRX')]), at);
    expect(lines).toContain('- Wed 16 Dec: Northwander results (NWRX)');
    expect(lines).toContain('- 2 more by Wed 16 Dec.');
  });

  it('tells nothing dated, a failed read and no live calendar apart', () => {
    expect(calendarAnswer(read([]), at).lines[0]).toBe('- Nothing is on it from today to Wed 16 Dec for the market, your names or the names Lyra scans.');
    expect(calendarAnswer(read([], { unavailable: true }), at).lines).toEqual(['- The calendar could not be read just now, so nothing can be said about what is coming.']);
    expect(calendarAnswer(read([event('2026-12-11', 'Sample results', 'NWRX')], { source: 'sample' }), at).lines.join()).not.toContain('Sample results');
  });
});

describe('whether the market is open', () => {
  const at = (iso: string) => hoursAnswer(new Date(iso), 'Australia/Sydney', 'Sydney').lines;

  it('says each exchange apart, over a holiday and a weekend', () => {
    expect(at('2026-12-31T17:24:00Z')).toEqual(['- New York is open until 8:00am Fri 1 Jan.', '- The ASX is shut until 10:00am Mon 4 Jan.', 'Times are Sydney time.']);
    expect(at('2027-01-04T01:00:00Z').slice(0, 2)).toEqual(['- New York is shut until 1:30am Tue 5 Jan.', '- The ASX is open until 4:00pm Mon 4 Jan.']);
  });

  it.each([['Is the ASX open on Monday?', true], ['Is the market open next Friday?', true], ['Is the market open this Friday?', false], ['Is the market open today?', false]])(
    'says so when the day asked about is not today: %s', (question, another) => {
      // Friday 1 January in Sydney.
      const { lines } = hoursAnswer(new Date('2026-12-31T17:24:00Z'), 'Australia/Sydney', 'Sydney', question);
      expect(lines[0] === '- This is how they stand now, not on the day you asked about.').toBe(another);
      expect(lines).toHaveLength(another ? 4 : 3);
    },
  );

  it('knows a day that closes early', () => {
    expect(at('2026-12-24T17:00:00Z')[0]).toBe('- New York is open until 5:00am Fri 25 Dec.');
    expect(at('2026-12-24T18:30:00Z')[0]).toBe('- New York is shut until 1:30am Tue 29 Dec.');
  });

  it('gives no opening past the end of the list of closed days', () => {
    expect(at('2027-12-31T06:00:00Z')[1]).toBe('- The ASX is shut, and its next opening is not known here.');
  });
});

describe("Solo's last close", () => {
  const close = { session: '2026-12-10', strong: [], covered: [], figures: [
    { title: 'The session', lines: ['28 closed higher, 31 lower, 2 flat.'] },
    { title: 'Setups at the close', lines: ['Strong setups: 1 (NWRX).', 'New this session: 1 (NWRX).', 'No longer strong: none.'] },
  ] };

  it('answers the market with its counts, and the radar with what changed, not with every strong setup', () => {
    expect(closeAnswer(close, 'market')!.lines).toEqual(['- 28 closed higher, 31 lower, 2 flat.', 'The names Lyra lists, at the US close of Thursday 10 December 2026.']);
    expect(closeAnswer(close, 'radar')!.lines.slice(0, 2)).toEqual(['- New this session: 1 (NWRX).', '- No longer strong: none.']);
    expect(closeAnswer(null, 'market')).toBeNull();
    expect(closeAnswer({ ...close, figures: undefined }, 'market')).toBeNull();
  });
});

describe('the answer they are printed in', () => {
  const data = { signals: [{ symbol: 'NWRX', score: 71, scoreDelta: 2, status: 'no_signal', priceChange1d: 1, rsi: 50, volumeRatio: 1 } as SignalRow], portfolio: [], watchlist: [] } as unknown as DashboardData;
  const rsi = askedTopic('What does RSI mean?');

  it("has its own first line, and never the reader's holding or the count of the scan", () => {
    const lesson = lessonAnswer(rsi as Parameters<typeof lessonAnswer>[0]);
    const answer = figuresOnlyAnswer('What does RSI mean?', data, null, ['NWRX'], 'not_configured', null, [], lesson.lines);
    expect(answer.split('\n')).toEqual([TOPIC_LEADS.not_configured, 'RSI (Relative Strength Index):', '- Recent rises against recent falls, 0 to 100.']);
    expect(lesson.link.href).toBe('/education/topics/rsi');
  });

  it('gives way to a company the question names', () => {
    const answer = figuresOnlyAnswer('How is NWRX in the market?', data, null, [], 'not_configured', null, [], SMALL_COMPANIES.lines);
    expect(answer).toContain('- NWRX: score 71');
    expect(answer).not.toContain('Choosing among small companies');
  });
});
