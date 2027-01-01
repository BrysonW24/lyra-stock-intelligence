/**
 * The figures-only answer: what chat says when no model can answer. Pins that it is built from
 * scanner rows alone, names the tickers the question asked about (else the reader's own book, else
 * the day's brief, else a count of setups), never prints a sample row or sample backdrop as
 * today's, never answers a different question from the one asked, and never hands out a shortlist.
 */
import { describe, expect, it } from 'vitest';
import type { DashboardData, SignalRow } from '@/types/scanner';
import type { DailyBrief } from '@/lib/daily-brief';
import { FIGURES_ONLY_CLOSE, FIGURES_ONLY_LEADS, figuresOnlyAnswer } from '../figures-answer';

const signal = (symbol: string, score: number, extra: Partial<SignalRow> = {}): SignalRow =>
  ({ symbol, score, scoreDelta: 6, status: 'strong_setup', priceChange1d: -4.4, rsi: 41.2, volumeRatio: 1.34, scoredDay: '2026-12-10', priceDay: '2026-12-11', ...extra }) as SignalRow;

const DATA = {
  signals: [signal('NVDA', 82), signal('AMD', 48, { status: 'weakening', scoreDelta: -37, priceChange1d: -17.3 }), signal('CRWD', 91, { status: 'strong_setup' }), signal('MSFT', 60, { status: 'watchlist_setup' })],
  portfolio: [],
  watchlist: [],
} as unknown as DashboardData;

const BRIEF: DailyBrief = {
  headline: 'Risk-off: 60 of 61 names fell.',
  regimeLabel: 'Risk-off',
  regimeTone: 'neg',
  lines: [
    { label: 'Breadth', text: '1 up, 60 down', tone: 'neg' },
    { label: 'Setups', text: '0 strong, 7 on watch', tone: 'warn' },
  ],
};

describe('figuresOnlyAnswer', () => {
  it('keeps technical scan questions out of the company-evidence disclaimer', () => {
    const rsi = figuresOnlyAnswer('What does NVDA\'s RSI mean?', DATA, null);
    const rank = figuresOnlyAnswer('Rank NVDA on this scan', DATA, null);
    expect(rsi).not.toContain('company report');
    expect(rsi).not.toContain('company description');
    expect(rank).not.toContain('peers');
    expect(rank).not.toContain('company report');
  });

  it('does not add a company-evidence disclaimer for an unknown or sample-only name', () => {
    const unknown = figuresOnlyAnswer('What does PLTR do?', DATA, null);
    const sample = { ...DATA, signals: [signal('NWRX', 71, { companyName: 'Northwander', sample: true })] } as DashboardData;
    const sampleAnswer = figuresOnlyAnswer('What does Northwander do?', sample, null);
    expect(unknown).not.toContain('company description');
    expect(sampleAnswer).not.toContain('company description');
    expect(sampleAnswer).not.toContain('score 71');
  });

  it('answers a peer-ranking request with the specific evidence limit before the score', () => {
    const data = { ...DATA, signals: [signal('NWRX', 71, { companyName: 'Northwander' })] } as DashboardData;
    const answer = figuresOnlyAnswer('Can I rank Northwander against peers?', data, null);
    expect(answer).toContain('This scan cannot rank the company against peers');
    expect(answer).toContain('comparable, dated reports');
    expect(answer.indexOf('cannot rank')).toBeLessThan(answer.indexOf('- NWRX: score'));
    expect(answer).not.toContain('business results');
  });

  it('names the company and limits business claims when only scan figures can answer', () => {
    const data = { ...DATA, signals: [signal('NWRX', 71, { companyName: 'Northwander' })] } as DashboardData;
    const answer = figuresOnlyAnswer('What does Northwander do and did revenue improve?', data, null);
    expect(answer).toContain('Northwander (NWRX):');
    expect(answer).toContain('- NWRX: score 71');
    expect(answer).toContain('cannot verify the company\'s business results');
    expect(answer).toContain('Check a dated company report');
    expect(answer.indexOf('cannot verify')).toBeLessThan(answer.indexOf('- NWRX: score'));
    expect(answer).not.toContain('peer ranking');
    expect(answer).not.toMatch(/revenue (rose|grew|fell)/i);
  });

  it('prints the engine figures for the tickers the question named', () => {
    const answer = figuresOnlyAnswer('How are NVDA and AMD looking after that fall?', DATA, BRIEF);
    expect(answer.split('\n')).toEqual([
      FIGURES_ONLY_LEADS.used_up,
      '- NVDA: score 82 (+6), strong setup, -4.4% on Fri 11 Dec, RSI 41, volume 1.34x, scored at the Thu 10 Dec close',
      '- AMD: score 48 (-37), weakening, -17.3% on Fri 11 Dec, RSI 41, volume 1.34x, scored at the Thu 10 Dec close',
      FIGURES_ONLY_CLOSE,
    ]);
  });

  it("says a day's move was not read, never +0.0%", () => {
    const unread = { ...DATA, signals: DATA.signals.map((signal) => (signal.symbol === 'NVDA' ? { ...signal, priceChange1d: Number.NaN } : signal)) };
    expect(figuresOnlyAnswer('How is NVDA looking?', unread, BRIEF)).toContain("- NVDA: score 82 (+6), strong setup, day's move not read, RSI 41, volume 1.34x, scored at the Thu 10 Dec close");
  });

  it('gives the price and the score a day each, and says so when one is not known', () => {
    const undated = { ...DATA, signals: [signal('NVDA', 82, { scoredDay: null, priceDay: null })] } as DashboardData;
    expect(figuresOnlyAnswer('How is NVDA looking?', undated, BRIEF)).toContain('-4.4% on a day not known, RSI 41, volume 1.34x, the day of the score not known');
    const unscored = { ...DATA, signals: [signal('NVDA', Number.NaN)] } as DashboardData;
    expect(figuresOnlyAnswer('How is NVDA looking?', unscored, BRIEF)).toMatch(/- NVDA: no score yet.*, volume 1\.34x\n/);
  });

  it('says why there is no written answer: used up is not the same as unavailable', () => {
    expect(figuresOnlyAnswer('NVDA?', DATA, BRIEF, [], 'used_up').split('\n')[0]).toContain('used up');
    const unavailable = figuresOnlyAnswer('NVDA?', DATA, BRIEF, [], 'unavailable').split('\n')[0];
    expect(unavailable).toContain('could not answer just now');
    expect(unavailable).not.toContain('used up');
  });

  it("falls back to the reader's own book when the question names no ticker", () => {
    const answer = figuresOnlyAnswer('how is my book doing?', DATA, BRIEF, ['crwd', 'QQQ', 'MSFT']);
    expect(answer).toContain('- CRWD: score 91');
    expect(answer).toContain('- MSFT: score 60 (+6), watchlist setup');
    expect(answer).not.toContain('QQQ'); // held, but not on the scan: nothing is invented for it
    expect(answer).not.toContain('NVDA');
  });

  it("uses the day's brief when there is no ticker and no book", () => {
    const lines = figuresOnlyAnswer('what happened today?', DATA, BRIEF).split('\n');
    expect(lines.slice(1, 4)).toEqual(['Risk-off: 60 of 61 names fell.', '- Breadth: 1 up, 60 down', '- Setups: 0 strong, 7 on watch']);
  });

  it("prints whose the brief's figures are under its headline", () => {
    const lines = figuresOnlyAnswer('what happened today?', DATA, { ...BRIEF, sources: ["Scores: Lyra, US Friday's close", "Share prices: Yahoo Finance, Friday's close"] }).split('\n');
    expect(lines[2]).toBe("Scores: Lyra, US Friday's close. Share prices: Yahoo Finance, Friday's close.");
    expect(lines[3]).toBe('- Breadth: 1 up, 60 down');
  });

  it('dates the count of names, says when a close was not recorded, and gives a sample no source', () => {
    expect(figuresOnlyAnswer('what happened today?', DATA, null).split('\n')[2]).toMatch(/^Scores: Lyra, .*close/);
    const undated = { ...DATA, signals: [signal('NVDA', 82, { scoredDay: null })] } as DashboardData;
    expect(figuresOnlyAnswer('what happened today?', undated, null).split('\n')[2]).toMatch(/^Scores: Lyra, .*not/);
    expect(figuresOnlyAnswer('what happened today?', { ...DATA, mode: 'demo' } as DashboardData, null)).not.toContain('Scores: Lyra');
  });

  it('counts the setups instead of naming a shortlist when the brief is not live', () => {
    const answer = figuresOnlyAnswer('what happened today?', DATA, null);
    expect(answer.split('\n')[1]).toBe('- On the scan now: 4 names - 2 strong setups, 1 watchlist setup, 1 weakening.');
    // No ticker is offered that the reader did not ask about: a top-three list reads like picks.
    for (const symbol of ['NVDA', 'AMD', 'CRWD', 'MSFT']) expect(answer).not.toContain(symbol);
    expect(answer).not.toContain('Risk-off');
    expect(figuresOnlyAnswer('anything?', { ...DATA, signals: [] } as DashboardData, null)).toContain('No live figures are available right now.');
  });

  it('says so when the scan has nothing live for the ticker asked about - and answers nothing else in its place', () => {
    const answer = figuresOnlyAnswer('What about PLTR?', DATA, BRIEF, ['NVDA']);
    expect(answer.split('\n')).toEqual([
      FIGURES_ONLY_LEADS.used_up,
      '- PLTR: no live figures on the scan right now, so there is nothing to show for it.',
      FIGURES_ONLY_CLOSE,
    ]);
    const mixed = figuresOnlyAnswer('Compare NVDA and PLTR', DATA, BRIEF);
    expect(mixed).toContain('- NVDA: score 82');
    expect(mixed).toContain('- PLTR: no live figures');
  });

  it('never prints a sample row the no-account screen kept when a live recompute failed', () => {
    const data = { ...DATA, signals: [signal('NVDA', 82, { sample: true }), signal('AMD', 48, { status: 'weakening' })] } as DashboardData;
    const asked = figuresOnlyAnswer('How is NVDA?', data, null);
    expect(asked).not.toContain('score 82');
    expect(asked).toContain('- NVDA: no live figures on the scan right now');
    // Nor is it counted, or offered as the reader's own holding.
    expect(figuresOnlyAnswer('what happened?', data, null)).toContain('- On the scan now: 1 name - 1 weakening.');
    expect(figuresOnlyAnswer('my book?', data, null, ['NVDA'])).not.toContain('score 82');
  });

  it('ends with when written answers come back only when the day is known to be spent', () => {
    const last = (...rest: [('used_up' | 'unavailable' | 'not_configured')?, (string | null)?]) => figuresOnlyAnswer('How is NVDA?', DATA, null, [], ...rest).split('\n').at(-1);
    expect(last('used_up', '11am Sydney time')).toBe('Written answers come back at 11am Sydney time.');
    expect(last('used_up')).toBe(FIGURES_ONLY_CLOSE);
    expect(last('unavailable')).toBe(FIGURES_ONLY_CLOSE);
  });

  it('caps how many names it prints', () => {
    const many = { ...DATA, signals: ['NVDA', 'AMD', 'CRWD', 'MSFT', 'ORCL', 'ADBE'].map((symbol, index) => signal(symbol, 90 - index)) } as DashboardData;
    const answer = figuresOnlyAnswer('NVDA AMD CRWD MSFT ORCL ADBE', many, null);
    expect(answer.split('\n').filter((line) => line.startsWith('- ')).length).toBe(4);
  });

  it('says a made-up ticker has no figures, and never shows the reader their own book instead', () => {
    for (const question of ['How is ZZQX doing?', 'what about $ZZQX']) {
      expect(figuresOnlyAnswer(question, DATA, BRIEF, ['NVDA']).split('\n')).toEqual([
        FIGURES_ONLY_LEADS.used_up,
        '- ZZQX: no live figures on the scan right now, so there is nothing to show for it.',
        FIGURES_ONLY_CLOSE,
      ]);
    }
  });

  it('knows any name the scan has, by its company or its short ticker, and says it once', () => {
    const data = { ...DATA, signals: [signal('NWRX', 71, { companyName: 'Northwander' }), signal('QBHZ.AX', 64, { companyName: 'Quillbank' })] } as DashboardData;
    expect(figuresOnlyAnswer('how is Northwander looking?', data, BRIEF, ['QBHZ.AX'])).toContain('- NWRX: score 71');
    for (const question of ['How is QBHZ looking?', 'How is QBHZ.AX looking?']) {
      const lines = figuresOnlyAnswer(question, data, BRIEF).split('\n').filter((line) => line.startsWith('- '));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('- QBHZ.AX: score 64');
    }
  });

  it('does not take a short form, or a line typed all in capitals, for a ticker', () => {
    for (const question of ['What does RSI mean for my book?', 'HOW IS MY BOOK DOING', 'Should I SELL my book?', 'How was my book at 4 PM?']) {
      const answer = figuresOnlyAnswer(question, DATA, BRIEF, ['CRWD']);
      expect(answer).toContain('- CRWD: score 91');
      expect(answer).not.toContain('no live figures');
    }
  });
});

describe('a company the scan does not know', () => {
  const ask = (question: string, earlier: string[] = []) => figuresOnlyAnswer(question, DATA, BRIEF, ['MSFT'], 'not_configured', null, earlier);

  it.each([
    ['What about Rivian?', 'Rivian'], ['Is Rivian a fit for my portfolio?', 'Rivian'], ['Thanks. What about Rivian’s debt?', 'Rivian'],
    ['How are Rivian and Lucid doing?', 'Rivian, Lucid'], ['Tell me about Johnson & Johnson', 'Johnson & Johnson'],
  ])('is said to have no figures, with no holding and no brief in its place: %s', (question, names) => {
    const answer = ask(question);
    expect(answer).toContain(`- ${names}: no live figures on the scan right now`);
    expect(answer).not.toContain('MSFT');
    expect(answer).not.toContain('Risk-off');
  });

  it('is still the one a follow-up is about', () => {
    expect(ask('And what is its score?', ["What is NVDA's RSI?", 'What about Rivian?'])).toContain('- Rivian: no live figures');
  });

  it.each([['Rivian?', 'Rivian'], ['Rocket Lab', 'Rocket Lab']])('is named when it is all that was typed: %s', (question, name) => {
    expect(ask(question)).toContain(`- ${name}: no live figures`);
    expect(ask(question)).not.toContain('MSFT');
  });

  it.each(['Thanks!', 'Why?', 'Dividends?', 'Radar', 'Momentum?', 'Tuesday?', 'Morning Brief'])('is not made out of one word that is no name: %s', (question) => {
    expect(ask(question)).not.toContain('no live figures');
  });

  it.each(['Compare NVDA and Rivian', 'Compare Rivian with NVDA', 'Rivian or NVDA?', 'How are NVDA, Rivian doing?', 'Is NVDA cheaper than Rivian?', 'Rivian vs NVDA'])(
    'is said beside one the scan has: %s', (question) => {
      const answer = ask(question);
      expect(answer).toContain('- NVDA: score 82');
      expect(answer).toContain('- Rivian: no live figures');
      expect(answer).not.toContain('MSFT');
    },
  );

  it('is one name when it has two words and opens the question', () => {
    expect(ask('Rocket Lab or NVDA?')).toContain('- Rocket Lab: no live figures');
  });

  it.each(['Compare NVDA, Rivian and Lucid', 'Compare Rivian and Lucid with NVDA'])('is said for each of two: %s', (question) => {
    expect(ask(question)).toContain('- NVDA: score 82');
    expect(ask(question)).toContain('- Rivian, Lucid: no live figures');
  });

  it.each(["Compare NVDA's Data Center and Gaming", 'Why did NVDA fall when Blackwell slipped?', 'Did NVDA rise after Jensen Huang spoke?', 'How did NVDA do in December and January?', 'Compare NVDA and AMD'])(
    'is not made out of a product, a person or a month in a question about another company: %s', (question) => {
      expect(ask(question)).toContain('- NVDA: score 82');
      expect(ask(question)).not.toContain('no live figures');
    },
  );

  it.each([
    'How did my portfolio do with Commsec?', 'How was my book in December?', 'What did the Reserve Bank do on Tuesday?', 'What is Wall Street doing?',
    'Can Lyra tell me how I am doing?', 'What Is The Best Setup Now?', 'How do I connect Telegram?',
    'What changed since Christmas Day?', 'What is on the Morning Brief?', 'Which setups are Bullish?', 'Can you show Sell signals?', 'What is a Stage 2 breakout?', 'What does Relative Strength mean?',
  ])('is not made out of a place, a day, a bank, a page of Lyra or a word of the scan: %s', (question) => {
    expect(ask(question)).toContain('- MSFT: score 60');
    expect(ask(question)).not.toContain('no live figures');
  });
});

describe('a follow-up that names no company', () => {
  const HELD = ['MSFT'];
  const after = (earlier: string[], question: string, own = HELD) => figuresOnlyAnswer(question, DATA, BRIEF, own, 'not_configured', null, earlier);

  it.each([
    'And what is its score?', 'what about its debt?', 'Is it oversold?', 'Should I sell it?', 'and the RSI?', 'what about debt?',
    'Does it beat the market?', 'How does it compare with my holdings?', 'and the price today?', 'why did it fall today?',
    'what is driving it?', 'What do analysts think of it?', 'is now a good time to buy it?', 'tell me about its business', 'and any insiders?', 'And the price of it?',
  ])('is about the company named before it, not one the reader holds: %s', (question) => {
    const answer = after(["What is NVDA's RSI?"], question);
    expect(answer).toContain('- NVDA: score 82');
    expect(answer).not.toContain('MSFT');
  });

  it('is carried past other follow-ups, and says a debt is not in the scan', () => {
    const answer = after(["What is NVDA's RSI?", 'And what is its score?'], 'what about its debt?');
    expect(answer).toContain("cannot verify the company's business results");
    expect(answer).toContain('- NVDA: score 82');
  });

  it('says so when that company is not in the scan', () => {
    const answer = after(['Tell me about PLTR'], 'and what is its score?');
    expect(answer).toContain('- PLTR: no live figures');
    expect(answer).not.toContain('MSFT');
  });

  it.each(['And my portfolio?', 'What about my holdings?', 'How is my portfolio, is it down?'])("is the reader's own book when it asks for that: %s", (question) => {
    const answer = after(["What is NVDA's RSI?"], question);
    expect(answer).toContain('- MSFT: score 60');
    expect(answer).not.toContain('NVDA');
  });

  it.each(['And the market?', 'What moved the market, and why did it fall?', 'And how is the stock market?', 'What about Rivian?', 'What about Rivian and its debt?', 'what happened today?',
    // Typed small on a phone, a name Lyra does not know is still another company.
    'what about rivian and its debt?', 'how about rivian, is it cheap?', 'is rivian cheaper than it?', 'how is rivian doing and is it cheap?', 'and bitcoin, is it up?',
    // A figure of something else is about that something else.
    'And the price of gold?', 'What about the price of oil?', 'what about the price of oil and is it up?', 'and news about rivian?'])(
    'does not give the earlier company for another subject: %s', (question) => {
      expect(after(["What is NVDA's RSI?"], question, [])).not.toContain('NVDA');
    },
  );

  it.each(['How much cash should I keep?', 'Can I pay off my debt?'])("does not take the reader's own money for a company's: %s", (question) => {
    expect(after([], question)).not.toContain('cannot verify');
    expect(after(["What is NVDA's RSI?"], question)).not.toContain('cannot verify');
  });

  it('still says a debt it is asked for by name is not in the scan', () => {
    expect(after([], 'How much debt does NVDA have?')).toContain("cannot verify the company's business results");
  });

  it('stops at a change of subject', () => {
    expect(after(["What is NVDA's RSI?", 'what happened today?'], 'and what is its score?', [])).not.toContain('NVDA');
  });
});
