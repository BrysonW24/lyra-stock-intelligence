/**
 * The walk of 18 Dec on Solo (v0.491.0): asked what the market looked like, the free model wrote "saw all
 * 62 scanned names move higher, with 43 up, 17 down and 2 flat", and wrote its falls with U+2011
 * non-breaking hyphens ("‑4.1%"). A claim about how many names rose or fell now has to agree with the
 * read's own count, and every hyphen-like sign is a plain hyphen before any figure is checked.
 */
import { describe, expect, it } from 'vitest';
import { breadthIn, checkBreadth, plainHyphens } from '@/lib/ai/breadth';
import { buildGrounding } from '@/lib/ai/chat-context';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import { demoDashboardData } from '@/lib/demo-data';
import { demoMarketContext } from '@/lib/market-context';
import type { DashboardData } from '@/types/scanner';

const WALK_SENTENCE = 'The US session on Wednesday 16 December 2026 saw all 62 scanned names move higher, with 43 up, 17 down and 2 flat, giving a modest +1.4% middle move.';
const TRUTH = 'Of 62 scanned names, 43 rose, 17 fell and 2 were flat.';
const CONTEXT = '- The session: 62 of 64 listed names read. 43 closed higher, 17 lower, 2 flat. Middle move +1.4%.';

describe('plain hyphens', () => {
  it('turns the non-breaking hyphen, the hyphen sign and the minus sign into a plain hyphen', () => {
    expect(plainHyphens('Watch‑list setups; COIN (‑4.1%), QLYS (−3.3%), RBLX (‐3.1%)')).toBe('Watch-list setups; COIN (-4.1%), QLYS (-3.3%), RBLX (-3.1%)');
  });
});

describe("a claim about how many names rose or fell agrees with the read's count", () => {
  it("reads the count from code's own line", () => {
    expect(breadthIn(CONTEXT)).toEqual({ up: 43, down: 17, flat: 2 });
    expect(breadthIn('TOP SIGNALS:\n- NVDA: score 70')).toBeNull();
  });

  it("puts the read's count in place of the walk's sentence, keeping the rest of the answer", () => {
    expect(checkBreadth(`${WALK_SENTENCE}\nStrong setups at the close were ENTG, SWKS, TSM and VRT.`, CONTEXT)).toEqual({
      text: `${TRUTH}\nStrong setups at the close were ENTG, SWKS, TSM and VRT.`,
      corrected: 1,
    });
  });

  it.each([
    'Every stock finished lower.',
    'Most names fell.',
    'None of the names fell.',
    'Nearly all names rose.',
    'The majority of names closed lower.',
  ])('puts right: %s', (sentence) => {
    expect(checkBreadth(sentence, CONTEXT)).toEqual({ text: TRUTH, corrected: 1 });
  });

  it.each([
    'Most names rose.',
    'Most of the 62 names closed higher, led by CRWV.',
    'Most stocks were up on the day.',
    // A threshold, not a count: true here, since the top rise was +14.4%.
    'No name closed more than 15% higher.',
    // A group, not the whole read: the read's total does not decide it.
    'All 4 names rose.',
    'Most names in AI infrastructure rose.',
    'Every name on your watchlist rose.',
    'All of your stocks fell.',
    // Words between the amount and "names" that make a smaller group.
    'All four names rose.',
    'Each of the three biggest names rose.',
    'Most strong-setup names rose.',
    'All semiconductor stocks fell.',
    // Ordinary sentences with the same words.
    'Most of the gains came from chip names.',
    'There was no clear direction: some names rose and others fell.',
    'NVDA rose 2.1% while AMD fell 0.4%.',
  ])('leaves alone: %s', (sentence) => {
    expect(checkBreadth(sentence, CONTEXT)).toEqual({ text: sentence, corrected: 0 });
  });

  it.each(['Most of the scanned stocks fell.', 'Almost all tracked names fell.', 'All the covered names rose.', 'Every name listed here fell.'])(
    'still corrects a wrong whole-read claim: %s',
    (sentence) => {
      expect(checkBreadth(sentence, CONTEXT)).toEqual({ text: TRUTH, corrected: 1 });
    },
  );

  it('changes nothing when the model was given no count', () => {
    expect(checkBreadth(WALK_SENTENCE, 'TOP SIGNALS:\n- NVDA: score 70')).toEqual({ text: WALK_SENTENCE, corrected: 0 });
  });

  it('says the true sentence once when two sentences are wrong', () => {
    expect(checkBreadth('Every name rose. Most stocks fell.', CONTEXT).text).toBe(TRUTH);
  });
});

describe("inside Ask Lyra's own check, on Solo's grounding", () => {
  const NOW = new Date('2026-12-17T16:08:00Z');
  const solo = { ...demoDashboardData, mode: 'solo', signals: demoDashboardData.signals.map((s) => ({ ...s, sample: false })), portfolio: [], watchlist: [], latestRun: { ...demoDashboardData.latestRun!, finishedAt: '2026-12-17T16:07:00Z' } } as DashboardData;
  const read = {
    session: '2026-12-16',
    strong: [{ symbol: 'SWKS', score: 95 }, { symbol: 'TSM', score: 80 }, { symbol: 'ENTG', score: 75 }, { symbol: 'VRT', score: 75 }],
    covered: ['ENTG', 'SWKS', 'TSM', 'VRT'],
    figures: [
      { title: 'The session', lines: ['62 of 64 listed names read.', '43 closed higher, 17 lower, 2 flat.', 'Middle move +1.4%.'] },
      { title: 'Biggest rises', lines: ['CRWV +14.4%'] },
      { title: 'Biggest falls', lines: ['COIN -4.1%'] },
    ],
  };
  const check = (answer: string, closeSetups = read) => {
    const dashboard = buildGrounding(solo, NOW, { ...demoMarketContext, source: 'sample' } as typeof demoMarketContext, { timeZone: 'Australia/Sydney', soloMode: true, closeSetups });
    const input = { conversation: [{ role: 'user' as const, content: 'What does the market look like today?' }], actionsEnabled: false, tone: '', limits: '', dashboard, card: '', deviceBook: '', history: '', docs: '' };
    return CHAT_ANSWER.check(`${answer}\nFOLLOW_UPS: What does the score mean?`, input, CHAT_ANSWER.render(input));
  };

  it("the walk's answer gets the read's count, and its falls are plain figures", () => {
    const checked = check(`${WALK_SENTENCE}\nBiggest decliner was COIN (‑4.1%).`);
    expect(checked.status).toBe('ok');
    expect(checked.value?.text).toBe(`${TRUTH}\nBiggest decliner was COIN (-4.1%).`);
    expect(checked.flags).toContain('breadth_corrected');
  });

  it('checks a spelt-out whole-scan claim through the rendered answer contract', () => {
    const checked = check('All six scanned names rose.', {
      ...read,
      figures: [{ title: 'The session', lines: ['6 of 9 listed names read.', '2 closed higher, 1 lower, 1 flat.'] }],
    });
    expect(checked.value?.text).toBe('Of 6 names read, 4 had a comparable move.\n2 rose, 1 fell and 1 was flat.');
    expect(checked.flags).toContain('breadth_corrected');
  });

  it('a true claim passes untouched', () => {
    const checked = check('Most names rose: 43 closed higher and 17 lower.');
    expect(checked.value?.text).toBe('Most names rose: 43 closed higher and 17 lower.');
    expect(checked.flags).not.toContain('breadth_corrected');
  });
});

describe('scored names and comparable moves', () => {
  const line = '2 closed higher, 1 lower, 1 flat.';
  const partial = `6 of 9 listed names read. ${line}`;
  const truth = 'Of 6 names read, 4 had a comparable move.\n2 rose, 1 fell and 1 was flat.';
  it.each(['All six scanned names rose.', 'All 6 names rose.', 'Every scanned name rose.', 'All four measured names rose.'])('qualifies %s', (answer) => {
    expect(checkBreadth(answer, partial)).toEqual({ text: truth, corrected: 1 });
  });
  it('withholds unsupported totals even without a separate coverage line', () => {
    expect(checkBreadth('All six scanned companies rose.', line).corrected).toBe(1);
    expect(checkBreadth('Every name rose.', '0 closed higher, 0 lower, 0 flat.').text).toBe('No day moves were available for comparison.');
  });
  it('allows measured agreement but does not extend it to unmeasured names', () => {
    const all = '6 of 9 listed names read. 4 closed higher, 0 lower, 0 flat.';
    expect(checkBreadth('All four measured names rose.', all).corrected).toBe(0);
    expect(checkBreadth('All six scanned names rose.', all).corrected).toBe(1);
  });
  it('handles larger written counts and only uses coverage beside this session', () => {
    const other = '19 of 25 listed names read. 10 closed higher, 5 lower, 4 flat.';
    for (const n of ['twenty-one', 'twenty one', '21']) {
      const checked = checkBreadth(`All ${n} scanned names rose.`, `${line} Later: ${other}`);
      expect(checked.text).toBe('Of 4 names with comparable moves, 2 rose, 1 fell and 1 was flat.');
    }
  });
  it('preserves narrower and unrelated group descriptions', () => {
    for (const answer of ['All two names rose.', 'All six semiconductor stocks rose.', 'Every stock in your holdings rose.', 'No name closed more than 15% higher.']) {
      expect(checkBreadth(answer, partial)).toEqual({ text: answer, corrected: 0 });
    }
  });
});

describe('Ask counts for six listed names with four comparable closes', () => {
  // A and F rose, B fell, C was flat. D and E have no prior close.
  const input = {
    conversation: [{ role: 'user' as const, content: 'What does the market look like today?' }],
    actionsEnabled: false, tone: '', limits: '', card: '', deviceBook: '', history: '', docs: '',
    dashboard: '- The session: 4 of 6 listed names read. 2 closed higher, 1 lower, 1 flat. Middle move +1.0%.',
  };
  const check = (text: string) => CHAT_ANSWER.check(text, input, CHAT_ANSWER.render(input));
  const listed = 'Lyra read 4 of 6 listed stocks.\n2 rose, 1 fell and 1 was flat.';
  const measured = 'Of 4 scanned names, 2 rose, 1 fell and 1 was flat.';

  it.each([
    ['4 of 6 rose.', listed],
    ['All four comparable names rose.', measured],
    ['2 of 4 fell.', measured],
  ])('corrects %s through the answer checker', (claim, truth) => {
    const result = check(claim);
    expect(result.flags).toContain('breadth_corrected');
    expect(result.value?.text).toBe(truth);
  });

  it.each([
    '2 of 4 rose.', '1 of 4 fell.', 'No name in your holdings rose.', 'All measured semiconductor stocks rose.',
  ])('preserves %s', (claim) => {
    expect(check(claim).value?.text).toBe(claim);
  });

  it('corrects once without using the market count to judge another group', () => {
    const subset = 'In your holdings, 4 of 6 rose.';
    expect(checkBreadth(`${subset} 4 of 6 rose. All four comparable names rose.`, input.dashboard))
      .toEqual({ corrected: 2, text: `${subset} ${listed}` });
    for (const claim of [
      '4 of 6 holdings rose.', 'All four comparable semiconductor stocks rose.', 'All comparable stocks rose in the energy sector.',
      'All four comparable names in your holdings rose.', 'In my holdings, all four comparable names rose.',
      'All four comparable names rose in your portfolio.', '1 of 2 rose.', '4 of 6 rose above the threshold.',
    ]) {
      expect(checkBreadth(claim, input.dashboard)).toEqual({ corrected: 0, text: claim });
    }
  });

  it('distinguishes comparable moves from read and listed counts in the other coverage format', () => {
    const context = 'Prices for 6 of the 9 names Lyra lists. 4 closed higher, 0 lower, 0 flat.';
    for (const claim of ['All four comparable names rose.', '4 of 4 rose.']) {
      expect(checkBreadth(claim, context)).toEqual({ text: claim, corrected: 0 });
    }
    expect(checkBreadth('4 of 6 rose.', context).text).toBe('Of 6 names read, 4 had a comparable move.\n4 rose, 0 fell and 0 were flat.');
    expect(checkBreadth('4 of 9 rose.', context).text).toBe('Lyra read 6 of 9 listed stocks.\nOnly 4 had a comparable move.\n4 rose, 0 fell and 0 were flat.');
  });
});

describe('price coverage and the entire list', () => {
  const allUp = '6 of 9 listed names read. 6 closed higher, 0 lower, 0 flat.';
  const partial = '6 of 9 listed names read. 2 closed higher, 1 lower, 1 flat.';
  it.each([
    ['All listed names rose.', allUp],
    ['All six scanned names rose, so every listed stock rose.', allUp],
    ['Every listed stock rose.', 'Prices for 6 of the 9 names Lyra lists. 6 closed higher, 0 lower, 0 flat.'],
    ['All nine listed stocks fell.', '6 of 9 listed names read. 0 closed higher, 6 lower, 0 flat.'],
    ['None of the listed names rose.', '6 of 9 listed names read. 0 closed higher, 5 lower, 1 flat.'],
    ['All the stocks Lyra lists rose.', allUp],
  ])('corrects an unsupported claim across the whole list: %s', (claim, session) => {
    const result = checkBreadth(claim, session);
    expect(result.corrected).toBe(1);
    expect(result.text).toContain('Lyra read 6 of 9 listed stocks.');
  });
  it.each(['company', 'share', 'stock', 'name', 'ticker'])('checks every listed %s in both session formats', (noun) => {
    const claim = `Every listed ${noun}`;
    for (const line of ['6 of 9 listed names read.', 'Prices for 6 of the 9 names Lyra lists.']) {
      expect(checkBreadth(`${claim} rose.`, `${line} 6 closed higher, 0 lower, 0 flat.`).corrected).toBe(1);
    }
    const full = '9 of 9 listed names read. 9 closed higher, 0 lower, 0 flat.';
    expect(checkBreadth(`${claim} fell.`, full).corrected).toBe(1);
    expect(checkBreadth(`${claim} rose.`, full).corrected).toBe(0);
    expect(checkBreadth(`${claim} in your holdings fell.`, full).corrected).toBe(0);
    expect(checkBreadth(`Every semiconductor ${noun} rose.`, partial).corrected).toBe(0);
    expect(checkBreadth(`Every ${noun} in the scan rose.`, partial).corrected).toBe(1);
    expect(checkBreadth(`Every ${noun} in the scan from my portfolio rose.`, partial).corrected).toBe(0);
  });
  it('gives all three counts once when several claims need correction', () => {
    expect(checkBreadth('All scanned stocks rose. All listed stocks rose.', partial)).toEqual({
      corrected: 2, text: 'Lyra read 6 of 9 listed stocks.\nOnly 4 had a comparable move.\n2 rose, 1 fell and 1 was flat.',
    });
  });
  it('never infers listing coverage from a count of directions alone', () => {
    expect(checkBreadth('Every listed stock rose.', '6 closed higher, 0 lower, 0 flat.').text).toContain('6 names with comparable moves');
    expect(checkBreadth('All listed names rose.', '0 of 9 listed names read. 0 closed higher, 0 lower, 0 flat.').text)
      .toBe('Lyra read 0 of 9 listed stocks.\nNo day moves were available for comparison.');
  });
  it('keeps supported coverage and distinct groups', () => {
    for (const claim of ['All six scanned names rose.', 'All six measured stocks rose.', 'Every listed stock in your portfolio fell.', 'All listed energy stocks fell.']) {
      expect(checkBreadth(claim, allUp)).toEqual({ text: claim, corrected: 0 });
    }
    expect(checkBreadth('Every listed stock rose.', '6 of 6 listed names read. 6 closed higher, 0 lower, 0 flat.').corrected).toBe(0);
  });
});


describe('mixed measured and narrower market claims', () => {
  const session = '6 of 9 listed names read. 2 closed higher, 3 lower, 1 flat.';
  it('corrects the whole-market claim without erasing the energy subset', () => {
    const claim = 'All measured stocks rose in the energy sector. All scanned stocks rose.';
    const result = checkBreadth(claim, session);
    expect(result.corrected).toBe(1);
    expect(result.text).toContain('All measured stocks rose in the energy sector.');
    expect(result.text).toContain('Of 6 scanned names, 2 rose, 3 fell and 1 was flat.');
  });
  it('leaves narrower comparable and measured groups alone', () => {
    for (const claim of ['All comparable energy stocks fell.', 'All measured stocks rose in the energy sector.']) {
      expect(checkBreadth(claim, session)).toEqual({ text: claim, corrected: 0 });
    }
  });
  it.each(['comparable listed', 'measured listed', 'listed', 'scanned'])('respects a trailing sector qualifier on %s stocks', (group) => {
    const statement = `All ${group} stocks rose in the energy sector.`;
    expect(checkBreadth(statement, session)).toEqual({ text: statement, corrected: 0 });
    expect(checkBreadth(`All ${group} stocks rose.`, session).corrected).toBe(1);
  });
  it('corrects unsupported whole-market rise and fall separately', () => {
    for (const claim of ['All scanned stocks rose.', 'All listed stocks fell.']) {
      const result = checkBreadth(claim, session);
      expect(result.corrected).toBe(1);
      expect(result.text).toContain(claim.includes('listed') ? 'Lyra read 6 of 9 listed stocks.' : 'Of 6 scanned names, 2 rose, 3 fell and 1 was flat.');
      expect(result.text).not.toContain(claim);
    }
  });
});
