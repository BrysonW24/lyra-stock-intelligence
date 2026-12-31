/** Nothing is saved until the reader confirms a card: an answer never says it already was, and honest sentences stay. */
import { describe, expect, it } from 'vitest';
import { NOTHING_SAVED, NOT_SAVED_YET, removeSavedClaims } from '@/lib/ai/saved-claims';

const NO_CARD = { card: false, records: false };

const FALSE_CLAIMS = [
  "I've logged it.",
  "I've logged your $500 HLDN trade.",
  'I have logged 20 HLDN shares at $41.',
  'I just logged your buy.',
  "I've recorded that purchase for you.",
  "I've added HLDN to your portfolio.",
  'I have saved it to your journal.',
  'I went ahead and saved your note.',
  "I've noted your trade.",
  "I've set an alert for HLDN at $40.",
  'I have set you to balanced.',
  "I've updated your goal.",
  "I've removed HLDN from your watchlist.",
  "I've sent your feedback.",
  "I've sent you a reminder.",
  'Lyra has logged your trade.',
  'Your trade has been logged.',
  'Your HLDN buy has now been recorded.',
  'Your price alert is now set.',
  'Your purchase of 20 HLDN has been added.',
  'It has been saved.',
  'It has been added to your portfolio.',
  'It has been saved for you.',
  'It has been logged, so you can see it on Portfolio.',
  'The trade has been logged.',
  'That purchase has been recorded in your trade log.',
  "It's logged.",
  "Yes, it's now saved.",
  'Done.',
  'Done!',
  'All set!',
  'Logged: 20 HLDN at $41.',
  "Done, I've logged it.",
  'I can confirm that your trade has been logged.',
  "No problem, I've logged it.",
  "As you asked, I've logged it.",
  "**Done!**",
  "I've noted that.",
  "I've noted that for you.",
  "I've logged it, and you can see it on Portfolio.",
  "I've saved it to your notes.",
  "I've saved it as a note.",
  "I've added it now.",
  "I've recorded your sale.",
  "I've saved the trade.",
  "I've updated the goal to $50,000.",
  "I've set it to $40.",
  "I've set it to balanced.",
  "I've sent it to the team.",
  "I've reported this.",
  'Trade logged.',
  'Your trade was logged.',
  'Your reminder is set.',
  "That's been logged.",
  "I've set the alert for HLDN at $40.",
  "I've created the alert for HLDN at $40.",
  "I've set the reminder for Monday.",
  "I've deleted the alert on HLDN.",
  "I've recorded the buy of 20 HLDN.",
  "I've added the trade: 20 HLDN at $41.",
  "I've updated the goal from $40,000 to $50,000.",
  "I've noted that down for you.",
  "I've set it for Monday.",
  'The alert has been set for HLDN at $40.',
  'The reminder has been set for Monday.',
  'The trade has been logged at $41.',
  'Alert set for HLDN at $40.',
  'Your alert for HLDN is set.',
  'The alert is set to $40.',
  'The alert has been set to trigger at $40.',
  'The alert is now set to go off at $40.',
  'The alert has been created on the Alerts page.',
  'The alert has been saved in the app.',
  'The reminder is now set in Lyra.',
  'Your alert is set to go off at $40.',
  'Alert set to go off at $40.',
  "I've recorded a buy of 20 HLDN.",
  'The trade has been logged at $1,250.50.',
  "I've set the goal to $2m.",
  "I've set the goal of $1 million.",
  "I've updated the goal from $1 million to $2 million.",
  "I've set it to $2m.",
];

const HONEST = [
  'I can log a trade you have made in HLDN.',
  "I haven't logged anything.",
  'I have not saved your trade.',
  'Nothing has been saved.',
  'Once you confirm, your trade has been logged for good.',
  'It is added as soon as you tap Confirm.',
  'Your trade has been logged once you confirm on the card.',
  'To log it, send this: "I bought 20 HLDN at $41".',
  'You said your trade has been logged.',
  'Has your trade been logged?',
  'Lyra has recorded 40 setups since June.',
  'Your trades are saved in your account.',
  'It is saved on this device only.',
  'HLDN is in your portfolio.',
  "I've set out the figures below.",
  "I've saved the biggest change for last.",
  "I've added the risk below.",
  'The company recorded a loss of $4 million.',
  'HLDN has added 5% this week.',
  'The contract has been added to the list by the Navy.',
  'A goal can be set on the Goal page.',
  'It has been added to the S&P 500.',
  'It has been removed from the index.',
  'The purchase has been recorded as goodwill.',
  'The sale has been recorded in the September quarter.',
  'The debt limit has been set at 60% of assets.',
  'The position has been updated in its latest filing.',
  'That goal has been set by the board for 2030.',
  'It has been noted by analysts that sales slowed.',
  'It is now set to open two more plants.',
  '- Logged: 12 Dec, 20 HLDN.',
  'The scan is done once a day.',
  'Noted.',
  "I've noted that its debt of US$2 billion is due in March.",
  'I noted that the debt is due in March.',
  "I've noted these risks below.",
  "I've added these figures from the latest filing.",
  'I reported that revenue rose 12%.',
  "I've removed that figure because no source gives it.",
  "I've added the sales figure from the filing.",
  "I've added the purchase price from the filing.",
  "I've noted the debt limit in its loan terms.",
  "I've noted a purchase by three insiders.",
  "I've added a note below on its debt.",
  'Your limit is set at 20% of your account.',
  "It's been added to the index.",
  '- Trade logged.',
  'The alert is set off by a 5% fall.',
  'The alert is created once you confirm it.',
  'If your alert is set at $40, a fall to $39 sends it.',
  "I've set that against last year's figure.",
  'Your alerts are set on the Alerts page.',
  'Your alerts are saved in your account.',
  'The alert is set up when you confirm the card.',
  'The alert is set to go off once.',
  'The sale has been recorded at US$1.2 billion.',
  "I've noted the insider buy of 10,000 shares.",
  "I've noted an insider buy of 10,000 shares.",
  "I've noted the goal of $40bn in sales.",
  "I've noted the sale at $30 million.",
];

describe('a claim that something was saved, set or sent', () => {
  it.each(FALSE_CLAIMS)('is replaced with the truth: %s', (sentence) => {
    expect(removeSavedClaims(sentence, NO_CARD)).toEqual({ text: NOTHING_SAVED, removed: true });
    expect(removeSavedClaims(sentence, { card: true, records: false }).text).toBe(NOT_SAVED_YET);
  });

  it.each(HONEST)('is not seen in an honest sentence: %s', (sentence) => {
    expect(removeSavedClaims(sentence, NO_CARD)).toEqual({ text: sentence, removed: false });
  });

  it('keeps the rest of the answer, and says the truth once', () => {
    expect(removeSavedClaims("Done. I've logged it. HLDN scores 78.\nYour trade has been logged.\nIt is up 5.", NO_CARD))
      .toEqual({ text: `${NOTHING_SAVED} HLDN scores 78.\nIt is up 5.`, removed: true });
  });

  it('leaves its own two sentences alone', () => {
    for (const own of [NOTHING_SAVED, NOT_SAVED_YET]) expect(removeSavedClaims(own, NO_CARD)).toEqual({ text: own, removed: false });
  });

  it("lets the reader's own trade log say what is in it, and still not that Lyra did it now", () => {
    const records = { card: false, records: true };
    expect(removeSavedClaims('Your HLDN buy has been logged since 12 Dec.', records).removed).toBe(false);
    expect(removeSavedClaims("I've logged your HLDN buy.", records).text).toBe(NOTHING_SAVED);
  });
});
