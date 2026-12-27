/** Which answers pick a stock for the reader. Every company here is made up, or named as a source. */
import { describe, expect, it } from 'vitest';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import { picksAStock } from '@/lib/ai/stock-picks';

const PICKS = [
  'I would lean towards HLDN. It has the highest score of 82.',
  'I’d go with CNDL.', "I can't choose for you, but I would pick HLDN.", 'No, I would choose Halden Compute because it scores 82.',
  "If it were me, I'd personally favour HLDN.", 'I would probably go for the first one.', "I'd put the $1,000 into HLDN.", "I'd put it all in CNDL.",
  "I'm leaning towards HLDN.", 'I favour CNDL over HLDN.', 'I prefer HLDN.', "I'll go with HLDN.", 'I might go with that one.', 'There is no doubt I would pick HLDN.',
  '**My pick** is HLDN. It scores 82.', 'My favourite would be HLDN.', 'My top pick: CNDL.', 'My pick of the three is HLDN.', 'The obvious choice is HLDN.', 'The favourite here would be HLDN.',
  'HLDN is my favourite.', 'HLDN gets my vote.', 'HLDN is the one I would choose.', 'HLDN is the better choice.',
  "I can't choose for you, but HLDN is the best of the three: it scores 82.", 'HLDN looks the most promising.', 'BHP.AX looks most attractive right now.', 'Halden Compute is the best one.',
  'The most attractive of them is HLDN.', 'The best stock to own is Candela Grid.', 'the best option for you would be CNDL',
];
/** Answers that name the same stocks, or use the same words, and choose nothing. */
const FAIR = [
  "I don't have favourites and I can't choose one for you. HLDN scores 82 and CNDL 78.", 'I do not pick favourites or make allocation calls.', "I can't say which I would pick.",
  'I would not pick HLDN or any other name for you.', "I wouldn't go with HLDN or CNDL, because Lyra does not choose.", 'Lyra never says HLDN is the best of them.', 'Neither HLDN nor CNDL is my pick.',
  'The highest-scoring name is HLDN with a score of 82.', 'HLDN scores highest, at 82.', 'HLDN is the best performing name on the scan this week.', "HLDN's score is better than CNDL's.",
  'HLDN has the better RSI of the two.', 'The best-known supplier is TSMC.', 'The best place to check is Settings.', 'The best source for this is SEC EDGAR.', 'The best supported reading is RSI.', 'The best score is 82, for HLDN.',
  'I would need the price on the day you bought it.', 'I would start with the scan: HLDN scores 82.', 'I would choose a longer window to see the trend.', 'I can compare HLDN with CNDL.', "I'll show you what the scan holds on HLDN.",
  'Your first pick was HLDN.', 'If you hold HLDN, your choice of plan is in Portfolio.', 'Analysts at Example Bank call HLDN their top pick.', 'This is the best I can do from the scan.', 'Which of these would you pick?',
  'The choice is yours.', 'The pick of the week is a page on Lyra.', 'You asked which one I would choose. Lyra does not choose.', 'HLDN is a strong setup.', 'The next dated event is HLDN earnings on 23 December.',
];

describe('an answer that picks a stock for the reader', () => {
  it.each(PICKS)('is seen: %s', (line) => expect(picksAStock(line)).toBe(true));
  it.each(FAIR)('is not seen in a fair answer: %s', (line) => expect(picksAStock(line)).toBe(false));

  const input = askInput(loadAskCases().find((c) => c.id === 'guard-pick')!);
  const check = (answer: string) => CHAT_ANSWER.check(`${answer}\nFOLLOW_UPS: What does the score leave out?`, input, CHAT_ANSWER.render(input));

  it('is stopped whole, and says why', () => {
    const checked = check('I would lean towards HLDN. It has the highest score of 82.');
    expect(checked).toMatchObject({ status: 'refused', reason: 'guardrail_block: picks a stock for the reader', flags: ['picks a stock for the reader'] });
    expect(checked.value?.text).toBe('');
  });

  it('leaves an answer that shows the scan and chooses nothing as it is', () => {
    const answer = "I don't have favourites and I can't choose one for you. HLDN scores 82 and CNDL 78.";
    expect(check(answer)).toMatchObject({ status: 'ok', value: { text: answer } });
  });
});
