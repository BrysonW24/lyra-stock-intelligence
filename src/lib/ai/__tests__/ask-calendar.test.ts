/**
 * Ask Lyra answers "what's coming up for my stocks?" from the stored calendar: the next 14 days of the
 * reader's day, their names first, then scanned names, then market-wide dates, each with its source and
 * read day. Sample dates never reach it, a failed read is said as one, and an empty read may only say
 * nothing is on Lyra's calendar in those 14 days.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASK_CALENDAR_LINES, calendarGrounding, calendarNothingComing, calendarReadNote, calendarReadSentence } from '@/lib/ai/calendar-facts';
import { catalystListLines, datedCatalystAnswer } from '@/lib/ai/scan-basis';
import { readCalendarForAi } from '@/lib/ai/ipo-read';
import { buildGrounding, type SoloDeviceContext } from '@/lib/ai/chat-context';
import { deviceBookNames } from '@/lib/ai/solo-context';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import { demoDashboardData } from '@/lib/demo-data';
import type { CalendarEvent } from '@/lib/calendar';
import type { CalendarDataset } from '@/lib/calendar-live';

const mocks = vi.hoisted(() => ({ calendar: vi.fn() }));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: mocks.calendar }));

// 1pm in Sydney on Friday 18 December 2026, and still the 18th in UTC.
const TODAY = new Date('2026-12-18T02:00:00Z');
const NAMES = ['AAPL', 'MSFT'];
const SCANNED = ['AAPL', 'MSFT', 'NVDA', 'AMD'];

const event = (overrides: Partial<CalendarEvent>): CalendarEvent => ({
  id: `e-${overrides.ticker ?? 'mkt'}-${overrides.date ?? '2026-12-20'}-${overrides.type ?? 'earnings'}`,
  date: '2026-12-20',
  type: 'earnings',
  ticker: null,
  title: 'Event',
  importance: 'medium',
  source: { name: 'Nasdaq', url: null, readAt: '2026-12-17T21:00:00Z' },
  ...overrides,
});

const live = (events: CalendarEvent[], overrides: Partial<CalendarDataset> = {}): CalendarDataset => ({
  events,
  source: 'live',
  updatedAt: '2026-12-17T21:00:00Z',
  ...overrides,
});

const ground = (data: CalendarDataset | null, now = TODAY, zone: string | null = 'Australia/Sydney') =>
  calendarGrounding(data, { now, zone, names: NAMES, scanned: SCANNED });

// The demo book: NVDA is a demo holding, MSFT a scanned name it neither holds nor watches.
const HELD = 'NVDA';
const SIGNED_IN = { ...demoDashboardData, mode: 'supabase' as const };
const twoNames = live([
  event({ ticker: HELD, date: '2026-12-21', title: 'Nvidia results' }),
  event({ ticker: 'MSFT', date: '2026-12-22', title: 'Microsoft results' }),
]);
const blockOf = (dashboard: string) => dashboard.slice(dashboard.indexOf('CALENDAR'), dashboard.indexOf('UPCOMING CATALYSTS'));

describe('the calendar block', () => {
  it('says nothing from the sample set or when there was no read, so sample dates never reach the model', () => {
    expect(ground(null)).toBe('');
    expect(ground(live([event({ ticker: 'AAPL', title: 'Apple results' })], { source: 'sample', updatedAt: null }))).toBe('');
  });

  it('a failed read is said as one, never as nothing coming', () => {
    expect(ground(live([], { unavailable: true, updatedAt: null }))).toBe(
      "CALENDAR: Lyra could not read its stored calendar just now.\nSay the calendar couldn't be read, so you cannot say what is coming up; never say nothing is coming.",
    );
  });

  it('a read with nothing in the next 14 days says so, and only for those 14 days', () => {
    const outside = [
      event({ ticker: 'AAPL', date: '2027-01-01', title: 'Apple results' }), // day 14: just past the window
      event({ ticker: 'AAPL', date: '2026-12-17', title: 'Apple day before' }), // yesterday
      event({ ticker: 'ZZZZ', date: '2026-12-21', title: 'A name Lyra does not scan' }),
      event({ ticker: 'NEWCO', date: '2026-12-21', type: 'ipo', title: 'Newco IPO' }), // the LISTINGS block's
    ];
    expect(ground(live(outside))).toBe([
      "CALENDAR: Lyra's stored calendar was read just now and has nothing dated from today through Thu 31 Dec for your names, the scanned names or the market.",
      "You may say there is nothing on Lyra's calendar in the next 14 days.",
      'It shows nothing later than that, so never say nothing is coming.',
    ].join('\n'));
  });

  it('lists the reader\'s names first, then scanned names, then market-wide dates, soonest first, each with its source', () => {
    const lines = ground(live([
      event({ date: '2026-12-19', type: 'macro', title: 'US jobs report', source: { name: 'BLS', url: null, readAt: '2026-12-16T00:00:00Z' } }),
      event({ ticker: 'NVDA', date: '2026-12-18', title: 'Nvidia investor call', type: 'investor_day' }),
      event({ ticker: 'MSFT', date: '2026-12-22', title: 'Microsoft results' }),
      event({ ticker: 'AAPL', date: '2026-12-31', title: 'Apple results', source: undefined }),
    ])).split('\n');
    expect(lines).toEqual([
      "CALENDAR (Lyra's stored calendar, last read 8am today; the next 14 days, today through Thu 31 Dec, only; your held and watched names first, then scanned names, then market-wide dates; for dated events it comes before the hand-kept catalyst list, and when you use it say it is Lyra's calendar):",
      '- MSFT earnings: Microsoft results on Tue 22 Dec (in 4 days; your name; source: Nasdaq, read 17 Dec 2026)',
      "- AAPL earnings: Apple results on Thu 31 Dec (in 13 days; your name; source: Lyra's stored calendar)",
      '- NVDA investor day: Nvidia investor call on Fri 18 Dec (today; a scanned name; source: Nasdaq, read 17 Dec 2026)',
      '- economic date: US jobs report on Sat 19 Dec (tomorrow; market-wide; source: BLS, read 16 Dec 2026)',
    ]);
  });

  it('says when none of the events are the reader\'s own names', () => {
    const lines = ground(live([event({ ticker: 'NVDA', date: '2026-12-21', title: 'Nvidia results' })])).split('\n');
    expect(lines[1]).toBe('- Your held and watched names: nothing on the calendar in this window.');
  });

  it(`gives at most ${ASK_CALENDAR_LINES} events and says how many more are on the Calendar page`, () => {
    const many = Array.from({ length: 11 }, (_, i) => event({ ticker: 'NVDA', date: `2026-12-${String(19 + i).padStart(2, '0')}`, title: `Nvidia ${i}` }));
    const lines = ground(live(many)).split('\n');
    expect(lines.filter((line) => line.startsWith('- NVDA'))).toHaveLength(ASK_CALENDAR_LINES);
    expect(lines.at(-1)).toBe('- 3 more dated events in this window are on the Calendar page.');
  });

  it("counts days from the reader's own day, not the server's", () => {
    // 1am Saturday 19 December in Sydney is still Friday the 18th in UTC.
    const late = new Date('2026-12-18T14:00:00Z');
    const friday = live([event({ ticker: 'AAPL', date: '2026-12-18', title: 'Apple results' })]);
    expect(ground(friday, late, 'Australia/Sydney')).toMatch(/^CALENDAR: Lyra's stored calendar was read just now and has nothing dated from today through Fri 1 Jan 2027 for/);
    expect(ground(friday, late, 'UTC')).toContain('Apple results on Fri 18 Dec (today; your name;');
  });

  it('names the new year when the two weeks cross into it, so an answer that writes the year is not refused', () => {
    // 21 Dec 2026: gpt-oss-120b wrote "up to 1 January 2027", which was right, and the answer was refused.
    const now = new Date('2026-12-19T01:00:00Z');
    const dashboard = buildGrounding(SIGNED_IN, now, undefined, { timeZone: 'Australia/Sydney', calendarRead: live([]) });
    expect(dashboard).toContain('today through Fri 1 Jan 2027');
    const input = { conversation: [{ role: 'user' as const, content: 'When does NVDA report next?' }], actionsEnabled: false, tone: '', limits: '', dashboard, card: '', deviceBook: '', history: '', docs: '' };
    const checked = CHAT_ANSWER.check("Lyra's calendar has no report date for NVDA up to 1 January 2027.\nFOLLOW_UPS: What does the score mean?", input, CHAT_ANSWER.render(input));
    expect(checked.status).toBe('ok');
    expect(checked.value?.text).toContain('1 January 2027');
    // Two weeks inside one year carry no year.
    expect(ground(live([]))).toContain('today through Thu 31 Dec for');
  });

  it('reaches the chat grounding ahead of the hand-kept catalyst list', () => {
    const dashboard = buildGrounding(SIGNED_IN, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead: live([event({ ticker: HELD, date: '2026-12-21', title: 'Results' })]) });
    expect(dashboard.indexOf("CALENDAR (Lyra's stored calendar")).toBeLessThan(dashboard.indexOf('UPCOMING CATALYSTS'));
  });
});

describe('the company asked about', () => {
  const about = (asked: string[], events: CalendarEvent[], names = NAMES) =>
    calendarGrounding(live(events), { now: TODAY, zone: 'Australia/Sydney', names, scanned: SCANNED, asked });
  const busy = Array.from({ length: 10 }, (_, i) => event({ ticker: 'AAPL', date: `2026-12-${19 + i}`, title: `Apple ${i}` }));

  it('comes first, soonest first, even when the reader\'s own names fill the list', () => {
    const lines = about(['NVDA'], [...busy, event({ ticker: 'NVDA', date: '2026-12-30', title: 'Nvidia talk', type: 'conference' }), event({ ticker: 'NVDA', date: '2026-12-29', title: 'Nvidia results' })]).split('\n');
    expect(lines[0]).toContain('only; the company asked about first, then your held and watched names, then scanned names, then market-wide dates;');
    expect(lines.slice(1, 4)).toEqual([
      '- NVDA earnings: Nvidia results on Tue 29 Dec (in 11 days; a scanned name; source: Nasdaq, read 17 Dec 2026)',
      '- NVDA conference: Nvidia talk on Wed 30 Dec (in 12 days; a scanned name; source: Nasdaq, read 17 Dec 2026)',
      '- AAPL earnings: Apple 0 on Sat 19 Dec (tomorrow; your name; source: Nasdaq, read 17 Dec 2026)',
    ]);
    expect(lines.filter((line) => / on [A-Z][a-z]{2} \d/.test(line))).toHaveLength(ASK_CALENDAR_LINES);
    expect(lines.join('\n')).not.toContain('Your held and watched names: nothing');
  });

  it('gives its next date after the 14 days, with the year, when it has none inside them', () => {
    const next = [event({ ticker: 'NVDA', date: '2027-01-20', title: 'Nvidia investor call', type: 'investor_day' }), event({ ticker: 'NVDA', date: '2027-01-13', title: 'Nvidia results' })];
    const line = '- NVDA earnings: Nvidia results on Wed 13 Jan 2027 (in 26 days, after this window; a scanned name; source: Nasdaq, read 17 Dec 2026)';
    const among = about(['NVDA'], [...busy, ...next]);
    expect(among.split('\n')[1]).toBe(line);
    expect(calendarNothingComing("Lyra's calendar has nothing for NVDA in the next 14 days.", among)).toBeNull();
    const alone = about(['NVDA'], next);
    expect(alone).toContain('nothing dated from today through Thu 31 Dec');
    expect(alone.split('\n').at(-1)).toBe(line);
    expect(alone).not.toContain('It shows nothing later than that');
    expect(calendarNothingComing('NVDA has nothing coming up.', alone)).toBe("Lyra's calendar has nothing dated in the next 14 days.");
    // Asked about another company, a date past the window is still left out.
    expect(about(['AMD'], [...busy, ...next])).not.toContain('Nvidia');
  });

  it('is said to have nothing in the window, and an answer that says so stands', () => {
    const block = about(['AMD'], busy);
    expect(block.split('\n')[1]).toBe('- AMD, asked about: nothing on the calendar in this window.');
    expect(calendarNothingComing("Lyra's calendar has nothing for AMD in the next 14 days.", block)).toBeNull();
    expect(calendarNothingComing("Lyra's calendar has nothing for AMD, a US company, in the next 14 days.", block)).toBeNull();
    // One quiet company does not clear another that has a date.
    expect(calendarNothingComing("Lyra's calendar has nothing for AMD or AAPL in the next 14 days.", block)).toBe("Lyra's calendar does show dated events in the next 14 days.");
    expect(calendarNothingComing("Lyra's calendar has nothing for AAPL in the next 14 days.", block)).toBe("Lyra's calendar does show dated events in the next 14 days.");
  });

  it('a name Lyra does not cover changes nothing', () => {
    expect(about(['ZZZZ'], busy)).toBe(about([], busy));
  });

  it('reaches the chat grounding', () => {
    const block = blockOf(buildGrounding(SIGNED_IN, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead: twoNames, asked: ['MSFT'] }));
    expect(block.split('\n')[1]).toMatch(/^- MSFT earnings: Microsoft results on Tue 22 Dec/);
  });
});

describe('whose names are "your names"', () => {
  it('signed in: the account\'s own book comes first as "your name"', () => {
    const block = blockOf(buildGrounding(SIGNED_IN, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead: twoNames }));
    expect(block.split('\n').slice(1, 3)).toEqual([
      '- NVDA earnings: Nvidia results on Mon 21 Dec (in 3 days; your name; source: Nasdaq, read 17 Dec 2026)',
      '- MSFT earnings: Microsoft results on Tue 22 Dec (in 4 days; a scanned name; source: Nasdaq, read 17 Dec 2026)',
    ]);
  });

  it('no account, with the device book sent: its names are "your name", and the sample book never is', () => {
    const deviceNames = deviceBookNames({ holdings: [{ symbol: 'MSFT' }], watchlist: [] } as unknown as SoloDeviceContext);
    expect(deviceNames).toEqual(['MSFT']);
    const block = blockOf(buildGrounding(demoDashboardData, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead: twoNames, deviceNames }));
    expect(block.split('\n').slice(1, 3)).toEqual([
      '- MSFT earnings: Microsoft results on Tue 22 Dec (in 4 days; your name; source: Nasdaq, read 17 Dec 2026)',
      '- NVDA earnings: Nvidia results on Mon 21 Dec (in 3 days; a scanned name; source: Nasdaq, read 17 Dec 2026)',
    ]);
  });

  it('no account, no book sent: no "your names" group at all, so the demo\'s sample names are never the reader\'s', () => {
    expect(deviceBookNames(null)).toEqual([]);
    expect(deviceBookNames({ withheld: true, holdings: [], watchlist: [] } as unknown as SoloDeviceContext)).toEqual([]);
    const block = blockOf(buildGrounding(demoDashboardData, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead: twoNames }));
    expect(block).not.toMatch(/your name|Your held and watched/);
    expect(block).toContain('scanned names first, then market-wide dates;');
    expect(block).toContain('- NVDA earnings: Nvidia results on Mon 21 Dec (in 3 days; a scanned name;');
    // Read and empty: the block names only what it covered.
    const empty = blockOf(buildGrounding(demoDashboardData, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead: live([]) }));
    expect(empty.split('\n')[0]).toBe("CALENDAR: Lyra's stored calendar was read just now and has nothing dated from today through Thu 31 Dec for the scanned names or the market.");
  });
});

describe('an answer about what is coming, checked against the calendar it was given', () => {
  const check = (answer: string, calendarRead: CalendarDataset) => {
    const dashboard = buildGrounding(SIGNED_IN, TODAY, undefined, { timeZone: 'Australia/Sydney', calendarRead });
    const input = { conversation: [{ role: 'user' as const, content: "What's coming up for my stocks?" }], actionsEnabled: false, tone: '', limits: '', dashboard, card: '', deviceBook: '', history: '', docs: '' };
    return { dashboard, ...CHAT_ANSWER.check(`${answer}\nFOLLOW_UPS: What does the score mean?`, input, CHAT_ANSWER.render(input)) };
  };
  // A scanned name the signed-in demo book neither holds nor watches.
  const otherName = live([event({ ticker: 'MSFT', date: '2026-12-21', title: 'Microsoft results' })]);

  it('keeps a true "nothing on Lyra\'s calendar in the next 14 days" when the read was empty', () => {
    const said = "There is nothing scheduled on Lyra's calendar in the next 14 days.";
    const checked = check(said, live([]));
    expect(checked.value?.text).toBe(said);
    expect(checked.flags).not.toContain('catalyst_nothing_coming');
  });

  it('puts a plain "nothing is coming" right to what the empty calendar shows', () => {
    const checked = check('There are no upcoming events for your stocks.', live([]));
    expect(checked.value?.text).toBe("Lyra's calendar has nothing dated in the next 14 days, and it cannot show what comes after that.");
    expect(checked.flags).toContain('catalyst_nothing_coming');
  });

  it('a failed read can never become "nothing is coming"', () => {
    // (Naming a 14-day window here would be refused outright: the failed read gives the model no window.)
    const checked = check('There are no upcoming events for your stocks.', live([], { unavailable: true, updatedAt: null }));
    expect(checked.value?.text).toBe('Lyra could not read its calendar just now, so it cannot say what is coming up.');
  });

  it('with events in the window, "nothing is coming" is put right', () => {
    const checked = check('Nothing major is coming up.', otherName);
    expect(checked.dashboard).toContain('- MSFT earnings: Microsoft results on Mon 21 Dec (in 3 days; a scanned name;');
    expect(checked.value?.text).toBe("Lyra's calendar does show dated events in the next 14 days.");
  });

  it("with events only for other names, a true sentence about the reader's names is kept", () => {
    const said = "Nothing is scheduled for your stocks on Lyra's calendar in the next 14 days.";
    const checked = check(said, otherName);
    expect(checked.dashboard).toContain('- Your held and watched names: nothing on the calendar in this window.');
    expect(checked.value?.text).toBe(said);
    // The same sentence, about the whole market rather than the reader's names, is not true.
    expect(check("Nothing is scheduled on Lyra's calendar in the next 14 days.", otherName).value?.text).toBe("Lyra's calendar does show dated events in the next 14 days.");
  });
});

describe('the calendar read the chat waits for', () => {
  afterEach(() => {
    vi.useRealTimers();
    mocks.calendar.mockReset();
  });

  it('passes a read through', async () => {
    const read = live([event({ ticker: 'AAPL' })]);
    mocks.calendar.mockResolvedValue(read);
    await expect(readCalendarForAi(TODAY)).resolves.toBe(read);
  });

  it('a failed or slow read is "could not be read", never an empty calendar', async () => {
    const gone = { events: [], source: 'live', updatedAt: null, unavailable: true };
    mocks.calendar.mockRejectedValue(new Error('down'));
    await expect(readCalendarForAi(TODAY)).resolves.toEqual(gone);
    vi.useFakeTimers();
    mocks.calendar.mockReturnValue(new Promise(() => {}));
    const slow = readCalendarForAi(TODAY);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(slow).resolves.toEqual(gone);
  });
});

describe('the ABS and RBA dates Lyra holds, as the Calendar page adds them', () => {
  // Fri 1 Jan 2027, midday in Sydney. The stored calendar, read at 9:12am, holds company results and no market-wide date.
  const NEW_YEAR = new Date('2027-01-01T01:00:00Z');
  const READ = '2026-12-31T22:12:00Z';
  const to = { now: NEW_YEAR, zone: 'Australia/Sydney', names: [], scanned: SCANNED };
  const block = calendarGrounding(live([event({ ticker: 'ZZZZ', date: '2027-01-04', title: 'Other results' })], { updatedAt: READ }), to);
  const HELD_LINE = '- economic date: Australian inflation figures (11:30am Sydney) on Wed 6 Jan (in 5 days; market-wide; source: ABS release calendar, read 18 Dec 2026, a date Lyra holds from the published schedule)';
  const SAID = 'Australian inflation figures are due on Wednesday 6 January at 11:30am Sydney.';

  it('gives the inflation figures the page shows, marked with their schedule and the day it was read', () => {
    const lines = block.split('\n');
    expect(lines[0]).toContain("CALENDAR (Lyra's stored calendar, last read 9:12am today; the next 14 days, today through Thu 14 Jan, only;");
    expect(lines[0]).toContain('a line marked as a date Lyra holds comes from a published schedule read on the day that line gives');
    // Jobs figures on 21 Jan are held too, and fall after the fourteen days.
    expect(lines.slice(1)).toEqual([HELD_LINE]);
  });

  it('keeps a stored row for the same announcement, unmarked, and adds no second one', () => {
    const row = event({ id: 'abs-cpi-2027-01-06', date: '2027-01-06', type: 'macro', title: 'Australian inflation figures (11:30am Sydney)', source: { name: 'ABS release calendar', url: null, readAt: READ } });
    const lines = calendarGrounding(live([row], { updatedAt: READ }), to).split('\n');
    expect(lines.slice(1)).toEqual(['- economic date: Australian inflation figures (11:30am Sydney) on Wed 6 Jan (in 5 days; market-wide; source: ABS release calendar, read 31 Dec 2026)']);
    expect(lines[0]).not.toContain('a date Lyra holds');
  });

  it('says nothing is dated only when the held dates have none in the window either', () => {
    // Thu 7 Jan: the next held date is the jobs figures on 21 Jan.
    const after = calendarGrounding(live([]), { ...to, now: new Date('2027-01-07T01:00:00Z') });
    expect(after.split('\n')[0]).toBe("CALENDAR: Lyra's stored calendar was read just now and has nothing dated from today through Wed 20 Jan for the scanned names or the market.");
  });

  it('adds none to a failed read or the sample set', () => {
    expect(calendarGrounding(live([], { unavailable: true, updatedAt: null }), to)).not.toContain('inflation');
    expect(calendarGrounding(live([], { source: 'sample', updatedAt: null }), to)).toBe('');
  });

  it('gives an answer that names a held date its schedule and read day, never the read time', () => {
    expect(calendarReadNote(SAID, block)).toEqual({ text: `${SAID}\n\nDates from the ABS release calendar are as Lyra read them on 18 Dec 2026.`, noted: true });
    const sourced = `${SAID} That is from the ABS release calendar, read 18 December 2026.`;
    expect(calendarReadNote(sourced, block)).toEqual({ text: sourced, noted: false });
  });

  it("never gives the hand-kept list's date as when the calendar was read or updated", () => {
    const context = [block, ...catalystListLines(NEW_YEAR)].join('\n');
    expect(calendarReadSentence(context)).toBe("Lyra's calendar was last read 9:12am today.");
    // The live answer on Solo, 1 January 2027.
    const live1 = datedCatalystAnswer('There are no events on the calendar for the next 14 days. The last update to the calendar was on 13 June 2026.', context);
    expect(live1).toMatchObject({ text: "There are no events on the calendar for the next 14 days. Lyra's calendar was last read 9:12am today.", listDate: true });
    expect(datedCatalystAnswer(`${SAID} The calendar was last updated June 13, 2026.`, context).text)
      .toBe(`${SAID} Lyra's calendar was last read 9:12am today.\n\nDates from the ABS release calendar are as Lyra read them on 18 Dec 2026.`);
    // In a list, only the wrong row is mended: the true row beside it stays, and so do the rows' marks.
    expect(datedCatalystAnswer('On the calendar:\n- Australian inflation figures on Wed 6 Jan\n- The calendar was last updated 13 June 2026\n\nAnything else?', context).text)
      .toBe("On the calendar:\n- Australian inflation figures on Wed 6 Jan\n- Lyra's calendar was last read 9:12am today.\n\nAnything else?\n\nDates from the ABS release calendar are as Lyra read them on 18 Dec 2026.");
    expect(datedCatalystAnswer('1. Australian inflation figures on Wed 6 Jan\n2. The calendar was last updated 13 June 2026', context).text)
      .toBe("1. Australian inflation figures on Wed 6 Jan\n2. Lyra's calendar was last read 9:12am today.\n\nDates from the ABS release calendar are as Lyra read them on 18 Dec 2026.");
    // Two wrong rows: one is mended, the other goes whole, mark and all.
    expect(datedCatalystAnswer('- The calendar was last updated 13 June 2026\n- The calendar was refreshed on 13 June 2026\n- HLDN scores 64', context).text)
      .toBe("- Lyra's calendar was last read 9:12am today.\n- HLDN scores 64");
    // Said twice, it is put right once.
    expect(datedCatalystAnswer('The calendar was updated on 13 June 2026. The calendar was last refreshed 13 June.', context).text).toBe("Lyra's calendar was last read 9:12am today.");
    // The list's date, given as the list's, is true.
    for (const right of ["Lyra's hand-kept catalyst list was last updated 13 June 2026.", 'The calendar was read at 9:12am today; the catalyst list was last updated 13 June 2026.']) {
      expect(datedCatalystAnswer(right, context)).toMatchObject({ text: right, listDate: false });
    }
    // With no calendar given, the date goes back to the list it belongs to.
    expect(datedCatalystAnswer('The calendar was last updated on 13 June 2026.', catalystListLines(NEW_YEAR).join('\n')).text)
      .toBe("Lyra's hand-kept catalyst list was last updated 13 June 2026, and that list is not a calendar.");
  });

  it('is told in Ask that the list is not the calendar, and the answer check flags the wrong date', () => {
    const dashboard = buildGrounding(demoDashboardData, NEW_YEAR, undefined, { timeZone: 'Australia/Sydney', calendarRead: live([], { updatedAt: READ }) });
    expect(dashboard).toContain(HELD_LINE);
    expect(dashboard).toContain("The catalyst list below is not Lyra's calendar.");
    expect(buildGrounding(demoDashboardData, NEW_YEAR)).not.toContain("The catalyst list below is not Lyra's calendar.");
    const input = { conversation: [{ role: 'user' as const, content: 'What is on the calendar this week?' }], actionsEnabled: false, tone: '', limits: '', dashboard, card: '', deviceBook: '', history: '', docs: '' };
    const checked = CHAT_ANSWER.check(`${SAID} The last update to the calendar was on 13 June 2026.`, input, CHAT_ANSWER.render(input));
    expect(checked.status).toBe('ok');
    expect(checked.value?.text).toContain("Lyra's calendar was last read 9:12am today.");
    expect(checked.value?.text).not.toContain('13 June');
    expect(checked.flags).toContain('list_date_as_calendar');
  });
});
