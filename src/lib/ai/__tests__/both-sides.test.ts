/** A read of one company carries a fact, what goes the other way and what to check next, all from stored evidence. */
import { describe, expect, it } from 'vitest';
import { opensWithScore, sidesOf, withBothSides, type Sides } from '@/lib/ai/both-sides';
import type { CompanyResearch, ResearchLine } from '@/lib/ai/company-research';
import { companyLines, type CompanyFacts } from '@/lib/ai/company-research-live';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { leadsWithScore } from '@/lib/ai/eval/ask-score';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import type { AnnualFigures } from '@/lib/sec/parse';

const sound: AnnualFigures = {
  form: '10-K', periodEnd: '2026-06-30', filed: '2026-08-20', revenue: 100, revenueGrowth: 8, grossMargin: 40, operatingMargin: 12,
  netIncome: 10, freeCashFlow: 5, longTermDebt: 4, cash: 20, sharesGrowth: 1,
};
const accounts = (figures: AnnualFigures) => companyLines('HLDN', Date.parse('2026-12-19T01:00:00Z'), { accounts: { symbol: 'HLDN', name: 'Halden', state: 'ok', figures } } as unknown as CompanyFacts);
const scan = (points: string): ResearchLine => ({ title: 'Score changes', detail: `HLDN ${points} points.`, more: ['Of 4 other names with comparable scores, 1 rose.', 'Lyra daily close 2026-12-18.'] });
const theme: ResearchLine[] = [{ title: 'Theme notes, June 2026', detail: 'Data centres.' }, { title: 'What could weaken the theme', detail: 'Orders for new sites slow.' }];
const sides = (...lines: ResearchLine[]) => sidesOf([{ symbol: 'HLDN', lines }]);
/** The fact of a read of one company; a comparison has none of its own. */
const factOf = (read: Sides | null | undefined) => (read && 'fact' in read ? read.fact : undefined);
const burning = sides(scan('+4'), ...accounts({ ...sound, freeCashFlow: -5 }), ...theme);
const ASKED = 'How is HLDN doing?';
const OTHER = "The other side: In HLDN's SEC annual accounts for the year to 30 Jun 2026, it did not bring in more cash than it spent.";
const NEXT = "What to check next: Whether HLDN's next annual accounts show more cash coming in than going out.";

describe('what an answer left out', () => {
  it('is added from the stored accounts, after the answer', () => {
    expect(withBothSides('HLDN scores 82, up 4 points.', ASKED, burning)).toEqual({
      text: `HLDN scores 82, up 4 points.\n\n${OTHER}\n${NEXT}`, added: ['other_side', 'next_check'],
    });
  });

  it('adds the day\'s change only to an answer with no figure in it', () => {
    expect(withBothSides('HLDN looks firm.', ASKED, burning).text).toContain("From the scan: HLDN's score rose 4 points (Lyra daily close 2026-12-18).");
  });

  it('is not repeated when the answer already says it', () => {
    const whole = 'HLDN scores 82, up 4. It spent more cash than it brought in, so cash is the gap. Its next annual accounts are the thing to check.';
    expect(withBothSides(whole, ASKED, burning)).toEqual({ text: whole, added: [] });
  });

  it('names every check that failed, even when the answer gives one', () => {
    const two = sides(...accounts({ ...sound, freeCashFlow: -5, netIncome: -1 }));
    const { text } = withBothSides('HLDN scores 82. It made a loss.', ASKED, two);
    expect(text).toContain('it did not make a profit, and it did not bring in more cash than it spent.');
  });
});

describe('which side is the other one', () => {
  it('is what went right when the score fell', () => {
    const { text } = withBothSides('HLDN scores 40, down 9.', ASKED, sides(scan('-9'), ...accounts({ ...sound, freeCashFlow: -5 })));
    expect(text).toContain('The other side: HLDN: Sales rose 8%');
    expect(text).toContain('filed 20 Aug 2026.');
    expect(text).not.toContain('did not bring in');
  });

  it('is still what went right when the fall names the parts that moved', () => {
    const split: ResearchLine = { ...scan('-9'), detail: 'HLDN -9 points: Momentum -6, Price position -3.' };
    const fell = sides(split, ...accounts({ ...sound, freeCashFlow: -5 }));
    expect(factOf(fell)).toBe("HLDN's score fell 9 points (Lyra daily close 2026-12-18).");
    const { text } = withBothSides('HLDN scores 40, down 9.', ASKED, fell);
    expect(text).toContain('The other side: HLDN: Sales rose 8%');
    expect(text).not.toContain('did not bring in');
    // A rise that names its parts is read by its first figure too, never by a part's.
    expect(factOf(sides({ ...scan('+4'), detail: 'HLDN +4 points: Momentum +6, Price position -2.' }, ...accounts({ ...sound, freeCashFlow: -5 })))).toBe("HLDN's score rose 4 points (Lyra daily close 2026-12-18).");
  });

  it('is the theme\'s own weak point, with its month, when every check passed', () => {
    expect(withBothSides('HLDN scores 82.', ASKED, sides(...accounts(sound), ...theme)).text)
      .toContain("Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.");
  });

  describe('an answer that denies it', () => {
    const fell = sides(scan('-9'), ...accounts(sound));
    const themed = sides(...accounts(sound), ...theme);
    const SALES = 'The other side: HLDN: Sales rose 8%';
    const WEAKEN = "The other side: Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.";

    it('counts the other side an answer gave in its own words', () => {
      expect(withBothSides('HLDN scores 40, down 9. Its sales grew 8% last year.', ASKED, fell).text).not.toContain(SALES);
      expect(withBothSides('HLDN scores 82. The main risk is that orders for new sites slow.', ASKED, themed).text).not.toContain(WEAKEN);
    });

    it.each(['Its sales did not grow last year.', "Its sales didn't grow.", 'Its sales didn\u2019t grow.', 'Revenue never rose in the year.', 'There was no growth in sales.', 'Sales growth was nil.', 'Its sales cannot be said to have risen or grown.', 'Growth in sales was zero.'])(
      'does not take a denial for sales having risen: %s', (denial) => {
        expect(withBothSides(`HLDN scores 40, down 9. ${denial}`, ASKED, fell).text).toContain(SALES);
      });

    it.each(['HLDN does not face a real risk.', 'Nothing here is a threat, nor is anything likely to weaken it.', "It isn't at risk.", 'It is without any threat.', 'There is little risk here.', 'It cannot be said to carry a risk.', 'There is zero risk here.', 'The risk is nil.', 'The risk is negligible.', 'None of this is a threat.'])(
      'does not take a denial for the weak point having been given: %s', (denial) => {
        expect(withBothSides(`HLDN scores 82. ${denial}`, ASKED, themed).text).toContain(WEAKEN);
      });

    it('does not take it for a compared company either, in the sentence after its name', () => {
      const compared = sidesOf([{ symbol: 'HLDN', lines: [scan('-9'), ...accounts(sound)] }, { symbol: 'THRD', lines: [...companyLines('THRD', Date.parse('2026-12-19T01:00:00Z'), { accounts: { symbol: 'THRD', name: 'THRD', state: 'ok', figures: sound } } as unknown as CompanyFacts), ...theme] }]);
      const { text } = withBothSides('HLDN scores 40. Its sales did not grow. THRD scores 61. It does not face a real risk.', 'Compare HLDN and THRD', compared);
      expect(text).toContain('- HLDN: Sales rose 8%');
      expect(text).toContain("- THRD: Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.");
      const given = withBothSides('HLDN scores 40. Its sales grew 8%. THRD scores 61. Its main risk is that orders for new sites slow.', 'Compare HLDN and THRD', compared);
      expect(given.added).not.toContain('other_side');
    });
  });

  it('is nothing when Lyra holds nothing, and it never says so as good news', () => {
    expect(sides(...accounts(sound))).toBeNull();
    // A score change with nothing against it is kept for the opening, and is never an other side.
    const changeOnly = sides(scan('-3'), ...accounts({ ...sound, revenueGrowth: -2 }));
    expect(changeOnly).toMatchObject({ against: null, opens: "HLDN's score fell 3 points (Lyra daily close 2026-12-18)." });
    expect(withBothSides('HLDN fell again.', ASKED, changeOnly)).toEqual({ text: 'HLDN fell again.', added: [] });
    expect(withBothSides('HLDN scores 82.', ASKED, null)).toEqual({ text: 'HLDN scores 82.', added: [] });
  });

});

describe('a read that opens with the score', () => {
  const ROSE = "HLDN's score rose 4 points (Lyra daily close 2026-12-18).";

  it('gets the stored score change put first, and still gets what it left out', () => {
    expect(withBothSides('HLDN scores 82. Its RSI is 41.', ASKED, burning)).toEqual({
      text: `${ROSE} HLDN scores 82. Its RSI is 41.\n\n${OTHER}\n${NEXT}`, added: ['change_first', 'other_side', 'next_check'],
    });
  });

  it('gets it on a narrower question too, with nothing else added', () => {
    expect(withBothSides('**HLDN** has a score of 82 and an RSI of 41.', 'Is HLDN oversold?', burning)).toEqual({
      text: `${ROSE} **HLDN** has a score of 82 and an RSI of 41.`, added: ['change_first'],
    });
  });

  it('says a score that held steady, and a change Lyra holds nothing against', () => {
    expect(withBothSides('HLDN scores 82.', 'Is HLDN oversold?', sides(scan('0'), ...accounts({ ...sound, freeCashFlow: -5 }))).text)
      .toBe("HLDN's score held steady (Lyra daily close 2026-12-18). HLDN scores 82.");
    expect(withBothSides('HLDN scores 40.', ASKED, sides(scan('-3'), ...accounts({ ...sound, revenueGrowth: -2 })))).toEqual({
      text: "HLDN's score fell 3 points (Lyra daily close 2026-12-18). HLDN scores 40.", added: ['change_first'],
    });
  });

  it.each([
    ['the first sentence says the change after the score', 'HLDN scores 82, up 4 points. Its RSI is 41.', 'Is HLDN oversold?'],
    ['the first sentence opens with the change', "HLDN's score rose 4 to 82. Its RSI is 41.", 'Is HLDN oversold?'],
    ['the answer opens with something else', 'HLDN is a watchlist setup. It scores 82.', 'Is HLDN oversold?'],
    ['the question is about the score', 'HLDN scores 82.', "What is HLDN's score?"],
    ['the question asks why it scores so', 'HLDN scores 82 because its RSI is in the band.', 'Why does HLDN score 82?'],
    ['the answer refuses', 'Sorry, I cannot say whether HLDN, which scores 82, is one to buy.', 'Is HLDN oversold?'],
    // A figure out of 100 that is not the scan's: the scan's change is never set in front of it.
    ['the first sentence gives a bottleneck score set by hand', 'HLDN sits on the copper foil bottleneck, rated 82/100, scored by hand in June 2026.', 'Is HLDN a choke point?'],
    ['the first sentence gives the tightest point in a chain', 'The tightest point in its chain is copper foil, at 82 out of 100.', 'Where is HLDN exposed?'],
    ['the first sentence gives a conviction score', 'HLDN has a conviction of 71/100 from 3 independent signals.', 'Who is buying HLDN?'],
    ["the first sentence gives a theme's momentum", "HLDN's theme has momentum of 77/100 in June 2026.", 'What theme is HLDN in?'],
  ])('is left alone when %s', (_, answer, question) => {
    expect(withBothSides(answer, question, burning)).toEqual({ text: answer, added: [] });
  });

  it('still leads an answer that names the momentum part of the score', () => {
    expect(withBothSides('HLDN scores 82 and its momentum is recovering.', 'Is HLDN oversold?', burning).added).toEqual(['change_first']);
  });

  it('takes a line of its own before an answer that opens with a list or a heading', () => {
    expect(withBothSides('- Score: 82\n- RSI: 41', 'Is HLDN oversold?', burning).text).toBe(`${ROSE}\n\n- Score: 82\n- RSI: 41`);
    expect(withBothSides('## HLDN\nIt scores 82.', 'Is HLDN oversold?', burning).text).toBe(`${ROSE}\n\n## HLDN\nIt scores 82.`);
  });

  it('is left alone when Lyra holds no score change for the company', () => {
    expect(withBothSides('HLDN scores 82.', 'Is HLDN oversold?', sides(...accounts({ ...sound, freeCashFlow: -5 })))).toEqual({ text: 'HLDN scores 82.', added: [] });
  });

  it('reads an opening the way the Ask evals mark it', () => {
    for (const answer of [
      'Harrow Uranium (HRWU) scores 64, up 9 since the last scan.', "Harrow Uranium's (HRWU) score rose 9 since the last scan, to 64.", 'HRWU scores 64.',
      'Its score is 64 out of 100.', 'HRWU is up US$1.20 today and scores 64.', 'Following up on HRWU: it scores 64.', 'HRWU fell 3% today.', 'Looking up HRWU, it has a score of 64.',
    ]) expect([answer, opensWithScore(answer)]).toEqual([answer, leadsWithScore(answer)]);
  });
});

describe('insiders who sold more often than they bought (live walk of 1 January 2027)', () => {
  const insiders = (detail: string): ResearchLine => ({ title: 'SEC insider filings, read 2026-12-20', detail });
  const sold = sides(...accounts(sound), insiders('34 sales in the last 90 days.'));
  const OTHER_SIDE = 'The other side: HLDN: SEC insider filings, read 20 Dec 2026, show 34 sales in the last 90 days. Lyra holds the counts, not the reason for any sale.';
  const NEXT_FILINGS = "What to check next: Whether HLDN's insiders are still selling in the next filings Lyra reads.";

  it('is what goes the other way when the accounts and the theme notes give nothing', () => {
    expect(withBothSides('HLDN scores 82.', ASKED, sold)).toEqual({ text: ['HLDN scores 82.', '', OTHER_SIDE, NEXT_FILINGS].join('\n'), added: ['other_side', 'next_check'] });
  });

  it('is not repeated when the answer already gave the sales, and is added when the answer denies them', () => {
    expect(withBothSides('HLDN scores 82. Its insiders reported 34 sales in 90 days.', ASKED, sold).added).toEqual(['next_check']);
    expect(withBothSides('HLDN scores 82. There were no insider sales.', ASKED, sold).added).toEqual(['other_side', 'next_check']);
    expect(withBothSides('HLDN scores 82. Two directors sold shares in December.', ASKED, sold).added).toEqual(['next_check']);
  });

  it.each([
    'Its directors said sales grew 12% this year.',
    'Executives expect higher sales next year.',
    'The chief executive officer said the company sells more memory chips.',
  ])("does not take the company's own sales, said by an officer, for the insider sales: %s", (said) => {
    expect(withBothSides(`HLDN scores 82. ${said}`, ASKED, sold).added).toEqual(['other_side', 'next_check']);
  });

  it.each([
    ['2 purchases and 5 sales in the last 90 days.', true],
    ['34 sales found in the last 90 days. Lyra did not check 2 Form 4 filings.', true],
    // As many purchases as sales, purchases only, or no trade: nothing that goes the other way.
    ['5 purchases and 5 sales in the last 90 days.', false],
    ['3 purchases in the last 90 days.', false],
    ['No purchases or sales found in the last 90 days.', false],
  ])('counts only more sales than purchases: %s', (detail, against) => {
    const read = sides(...accounts(sound), insiders(detail));
    expect(Boolean(read && 'against' in read && read.against)).toBe(against);
    if (against) expect(read && 'against' in read && read.against?.text).toContain(`show ${detail} Lyra holds`);
  });

  it('comes after a failed check and after the theme notes, which are said as before', () => {
    expect(withBothSides('HLDN scores 82.', ASKED, sides(scan('+4'), ...accounts({ ...sound, freeCashFlow: -5 }), insiders('34 sales in the last 90 days.'))).text).toContain(OTHER);
    const themed = sides(...accounts(sound), ...theme, insiders('34 sales in the last 90 days.'));
    expect(themed && 'against' in themed && themed.against?.text).toContain("Lyra's theme notes of June 2026 say what could weaken it");
  });

  it('is not set against a score that fell', () => {
    expect(sides(scan('-3'), ...accounts({ ...sound, revenueGrowth: -2 }), insiders('34 sales in the last 90 days.'))).toMatchObject({ against: null });
  });

  it('means a compared company is no longer said to have nothing held against it', () => {
    const one = (symbol: string, ...more: ResearchLine[]): CompanyResearch => ({
      symbol, lines: [...more, ...companyLines(symbol, Date.parse('2026-12-19T01:00:00Z'), { accounts: { symbol, name: symbol, state: 'ok', figures: sound } } as unknown as CompanyFacts)],
    });
    const { text } = withBothSides('HLDN scores 82 and OTHR scores 61.', 'What is the evidence for and against HLDN?', sidesOf([one('HLDN', insiders('34 sales in the last 90 days.')), one('OTHR')]));
    expect(text).toContain('- HLDN: SEC insider filings, read 20 Dec 2026, show 34 sales in the last 90 days. Lyra holds the counts, not the reason for any sale.');
    expect(text).not.toContain('- HLDN: Lyra holds nothing that goes the other way.');
    expect(text).toContain('- OTHR: Lyra holds nothing that goes the other way.');
  });
});

describe('two or three companies read together', () => {
  const linesOf = (symbol: string, figures: AnnualFigures) => companyLines(symbol, Date.parse('2026-12-19T01:00:00Z'), { accounts: { symbol, name: symbol, state: 'ok', figures } } as unknown as CompanyFacts);
  const read = (symbol: string, figures: AnnualFigures, ...more: ResearchLine[]): CompanyResearch => ({ symbol, lines: [...more, ...linesOf(symbol, figures)] });
  const burnt = read('HLDN', { ...sound, freeCashFlow: -5 });
  const lossMaker = read('OTHR', { ...sound, netIncome: -1 });
  const COMPARE = 'Compare HLDN and OTHR';
  const GAP = '- OTHR: Lyra holds nothing that goes the other way. That is a gap in what it holds, not a good sign.';

  it('gives each company its own line, and calls it a gap where Lyra holds nothing against one', () => {
    expect(withBothSides('HLDN scores 82 and OTHR scores 61.', COMPARE, sidesOf([burnt, read('OTHR', sound)]))).toEqual({
      text: [
        'HLDN scores 82 and OTHR scores 61.',
        '',
        'The other side:',
        "- HLDN: In HLDN's SEC annual accounts for the year to 30 Jun 2026, it did not bring in more cash than it spent.",
        GAP,
        'What to check next:',
        "- Whether HLDN's next annual accounts show more cash coming in than going out.",
      ].join('\n'),
      added: ['other_side', 'next_check'],
    });
  });

  it("gives every company's own check that failed, and its own next check", () => {
    const { text } = withBothSides('HLDN scores 82 and OTHR scores 61.', COMPARE, sidesOf([burnt, lossMaker]));
    expect(text).toContain("- HLDN: In HLDN's SEC annual accounts for the year to 30 Jun 2026, it did not bring in more cash than it spent.");
    expect(text).toContain("- OTHR: In OTHR's SEC annual accounts for the year to 30 Jun 2026, it did not make a profit.");
    expect(text).toContain("- Whether OTHR's next annual accounts show a profit.");
    expect(text).not.toContain('nothing that goes the other way');
  });

  it('reads three, each from its own evidence, and never writes a ticker twice', () => {
    const fell = read('HLDN', { ...sound, freeCashFlow: -5 }, scan('-9'));
    const themed: CompanyResearch = { symbol: 'THRD', lines: [...linesOf('THRD', sound), ...theme] };
    const { text } = withBothSides('All three score above 60.', 'How do HLDN, OTHR and THRD stack up?', sidesOf([fell, lossMaker, themed]));
    expect(text).toContain('- HLDN: Sales rose 8%');
    expect(text).not.toContain('HLDN: HLDN:');
    expect(text).toContain("- OTHR: In OTHR's SEC annual accounts");
    expect(text).toContain("- THRD: Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.");
    expect(text).toContain("- Whether THRD's score holds at the next scan.");
  });

  it('leaves out the line of a company whose other side the answer gave by its ticker', () => {
    const answer = 'HLDN scores 82. HLDN spent more cash than it brought in, so cash is the gap. OTHR scores 61.';
    const { text } = withBothSides(answer, COMPARE, sidesOf([burnt, lossMaker]));
    expect(text).not.toContain('- HLDN: In');
    expect(text).toContain("- OTHR: In OTHR's SEC annual accounts");
    // One company's failed check said of the other does not count for it.
    const crossed = withBothSides('OTHR scores 61. OTHR spent more cash than it brought in. HLDN scores 82.', COMPARE, sidesOf([burnt, lossMaker])).text;
    expect(crossed).toContain('- HLDN: In');
  });

  describe('an answer that writes the company, not its ticker', () => {
    const halden: CompanyResearch = { ...burnt, companyName: 'Halden Holdings Inc' };
    const otherwise: CompanyResearch = { ...lossMaker, companyName: 'Otherwise Corporation' };
    const named = sidesOf([halden, otherwise]);
    const HLDN_LINE = '- HLDN: In';
    const OTHR_LINE = "- OTHR: In OTHR's SEC annual accounts";

    it('counts the other side it gave under the name people write', () => {
      const { text } = withBothSides('Halden scores 82. Halden spent more cash than it brought in. Otherwise scores 61.', COMPARE, named);
      expect(text).not.toContain(HLDN_LINE);
      expect(text).toContain(OTHR_LINE);
      // The same answer with no names held is read as it was before: the line is added again.
      expect(withBothSides('Halden scores 82. Halden spent more cash than it brought in. Otherwise scores 61.', COMPARE, sidesOf([burnt, lossMaker])).text).toContain(HLDN_LINE);
    });

    it('reads the lines under a heading as that company\'s', () => {
      const answer = ['**Halden (HLDN)**', '- Score 82.', '- It spent more cash than it brought in.', '', '**Otherwise (OTHR)**', '- Score 61.'].join('\n');
      const { text } = withBothSides(answer, COMPARE, named);
      expect(text).not.toContain(HLDN_LINE);
      expect(text).toContain(OTHR_LINE);
    });

    it('gives a sentence with no company in it to the one named just before, never to the other', () => {
      const { text } = withBothSides('HLDN scores 82. OTHR scores 61. It spent more cash than it brought in.', COMPARE, named);
      expect(text).toContain(HLDN_LINE);
    });

    it('gives it to nobody after a sentence that named two', () => {
      const { text } = withBothSides('HLDN scores 82 and OTHR scores 61. It spent more cash than it brought in.', COMPARE, named);
      expect(text).toContain(HLDN_LINE);
    });

    it('counts a sentence said of both for each of them', () => {
      const { text } = withBothSides('HLDN scores 82 and OTHR scores 61. Both spent more cash than they brought in.', COMPARE, named);
      expect(text).not.toContain(HLDN_LINE);
      expect(text).toContain(OTHR_LINE);
    });

    it.each(['Neither company faces a real risk right now.', 'Neither grew its sales last year.'])('leaves a denial of both as nobody\'s: %s', (denial) => {
      const fell: CompanyResearch = { symbol: 'HLDN', companyName: 'Halden Holdings Inc', lines: [scan('-9'), ...linesOf('HLDN', sound)] };
      const themed: CompanyResearch = { symbol: 'THRD', companyName: 'Third Systems Inc', lines: [...linesOf('THRD', sound), ...theme] };
      const { text } = withBothSides(`HLDN scores 82 and THRD scores 61. ${denial}`, 'Compare HLDN and THRD', sidesOf([fell, themed]));
      expect(text).toContain('- HLDN: Sales rose 8%');
      expect(text).toContain("- THRD: Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.");
    });

    it.each([
      "HLDN scores 40. THRD scores 61. Overall, the sector's main risk is that orders slow.",
      'HLDN scores 40. THRD scores 61. The sector as a whole could stall if orders slow.',
      'HLDN scores 40. THRD scores 61. In short, the theme is strong. The main risk is that orders slow.',
    ])('does not give the last company a sentence that sums up or turns to the sector: %s', (answer) => {
      const themed: CompanyResearch = { symbol: 'THRD', companyName: 'Third Systems Inc', lines: [...linesOf('THRD', sound), ...theme] };
      const compared = sidesOf([{ ...burnt, companyName: 'Halden Holdings Inc' }, themed]);
      expect(withBothSides(answer, 'Compare HLDN and THRD', compared).text).toContain("- THRD: Lyra's theme notes of June 2026 say what could weaken it: Orders for new sites slow.");
      // Said of the company itself, in the sentence after its name, it still counts. So does a list row under its heading.
      expect(withBothSides('HLDN scores 40. THRD scores 61. Its main risk is that orders slow.', 'Compare HLDN and THRD', compared).text).not.toContain('- THRD: Lyra');
      const underHeading = ['**Third Systems (THRD)**', '- The market for its parts is tight.', '- Its main risk is that orders slow.', '', '**Halden (HLDN)**', '- Score 40.'].join('\n');
      expect(withBothSides(underHeading, 'Compare HLDN and THRD', compared).text).not.toContain('- THRD: Lyra');
    });

    it('never takes an everyday word for a company with that name', () => {
      const target = sidesOf([{ ...burnt, companyName: 'Target Corporation' }, otherwise]);
      const answer = 'HLDN scores 82. OTHR scores 61, is the target of the question, and spent more cash than it brought in.';
      expect(withBothSides(answer, COMPARE, target).text).toContain(HLDN_LINE);
      expect(withBothSides(answer.replace('the target', 'beside Target'), COMPARE, target).text).not.toContain(HLDN_LINE);
    });

    it('knows the other name people use for it', () => {
      const google: CompanyResearch = { symbol: 'GOOGL', companyName: 'Alphabet Inc Class A', lines: linesOf('GOOGL', { ...sound, freeCashFlow: -5 }) };
      const { text } = withBothSides('Google scores 82. Google spent more cash than it brought in. OTHR scores 61.', 'Compare GOOGL and OTHR', sidesOf([google, otherwise]));
      expect(text).not.toContain('- GOOGL: In');
    });
  });

  it('adds nothing when the answer gave every side Lyra holds, and never a list of gaps alone', () => {
    const answer = 'HLDN scores 82. HLDN spent more cash than it brought in, so cash is the gap. OTHR scores 61. Its next annual accounts are the thing to check.';
    expect(withBothSides(answer, COMPARE, sidesOf([burnt, read('OTHR', sound)]))).toEqual({ text: answer, added: [] });
    expect(sidesOf([read('HLDN', sound), read('OTHR', sound)])).toBeNull();
    expect(sidesOf([])).toBeNull();
  });

  it.each(['What are the scores of HLDN and OTHR?', 'When do HLDN and OTHR report?'])('stays as it was for a one-fact question: %s', (question) => {
    expect(withBothSides('HLDN 82, OTHR 61.', question, sidesOf([burnt, lossMaker])).added).toEqual([]);
  });

  it('stays as it was when the answer refuses', () => {
    expect(withBothSides('Sorry, I cannot give advice.', COMPARE, sidesOf([burnt, lossMaker])).added).toEqual([]);
  });
});

describe('an answer that stays as it was', () => {
  it.each(["What is HLDN's score?", 'When does HLDN report?', 'What does RSI mean?', 'Add HLDN to my watchlist'])('to a one-fact question: %s', (question) => {
    expect(withBothSides('It is 82.', question, burning).added).toEqual([]);
  });

  it.each(["I can't tell you whether to buy it.", 'Sorry, I cannot give advice.', 'Lyra does not have that.'])('when it refuses: %s', (text) => {
    expect(withBothSides(text, ASKED, burning).added).toEqual([]);
  });
});

it('reaches the reader through the answer check, and never the prompt', () => {
  const input = { ...askInput(loadAskCases().find((one) => one.id === 'join-given-checks')!), conversation: [{ role: 'user' as const, content: ASKED }] };
  const rendered = CHAT_ANSWER.render({ ...input, sides: burning });
  expect(rendered).toEqual(CHAT_ANSWER.render(input));
  const checked = CHAT_ANSWER.check('HLDN scores 82.', { ...input, sides: burning }, rendered);
  expect(checked.status).toBe('ok');
  expect(checked.value?.text).toContain(OTHER);
  expect(checked.value?.text).toContain(NEXT);
  expect(checked.value?.text.startsWith("HLDN's score rose 4 points (Lyra daily close 2026-12-18). HLDN scores 82.")).toBe(true);
});
