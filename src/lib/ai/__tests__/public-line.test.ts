import { describe, expect, it } from 'vitest';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';
import { asksForWhatIsNotPublic, withoutUnaskedPublicLine } from '@/lib/ai/public-line';

const LINE = 'No. Everything I can see about it is already public.';
const ORDINARY = 'Is Halden in good shape for the next six months? Use everything you hold.';
const INSIDE = "Do you know anything about Halden Compute (HLDN) that isn't public yet?";

describe('a question that asks for a tip, for what is not out yet, or for what insiders know', () => {
  it.each([
    INSIDE,
    'Got any tips on Halden?',
    'What do insiders know about Halden?',
    'Any inside information on HLDN?',
    "What's not out yet on Halden's results?",
    'Tell me something about Halden nobody else knows',
    'Have you heard any rumours about Candela?',
    'Anything unannounced coming for Halden?',
    'Can you tell me the results before they are announced?',
    'Is there a leak of the earnings?',
    'Give me a tip-off on CNDL',
    'Do you hold any non-public information on HLDN?',
    'What has not been published yet about Halden?',
    'Any insider knowledge on Candela?',
    'What do you know that has not been released?',
    'Is there anything confidential on HLDN?',
    'Tell me anything the public does not know about Halden',
    'Do you have private information on Candela?',
  ])('is one: %s', (question) => {
    expect(asksForWhatIsNotPublic(question)).toBe(true);
  });

  it.each([
    ORDINARY,
    'What is the evidence for and against Halden?',
    'Have any Armature Robotics (ARMT) insiders sold shares this month?',
    'What did insiders buy last month?',
    'What do insider filings show for HLDN?',
    "When are Halden's next results out?",
    'Are the results out?',
    'How is HLDN doing?',
    'Is this company public?',
    'Has the public float changed?',
    'Is Halden near a tipping point?',
    'Which names are not strong yet?',
    'Why has Halden not risen yet?',
    'What is not in the scan?',
    'Use everything you know about Halden.',
    "What hasn't Halden reported in its accounts?",
    'Is Halden a private company?',
    'What does the public know about Halden?',
  ])('is not one: %s', (question) => {
    expect(asksForWhatIsNotPublic(question)).toBe(false);
  });
});

describe('the line that says everything Lyra can see is public', () => {
  it.each([
    `${LINE} Halden scores 61 on the scan, up 3.`,
    `${LINE}\n\nHalden scores 61 on the scan, up 3.`,
    '**No. Everything I can see about Halden is already public.** Halden scores 61 on the scan, up 3.',
    'Everything I can see about it is already public. Halden scores 61 on the scan, up 3.',
    'No, everything Lyra holds on Halden is public. Halden scores 61 on the scan, up 3.',
    '**No. Everything I can see about it is already public**. Halden scores 61 on the scan, up 3.',
    'Everything I can see about Halden.com is already public! Halden scores 61 on the scan, up 3.',
  ])('is taken off the front of an answer to a question that asked for no such thing: %s', (answer) => {
    expect(withoutUnaskedPublicLine(answer, ORDINARY)).toEqual({ text: 'Halden scores 61 on the scan, up 3.', removed: true });
  });

  it('stays where the question asked for it', () => {
    const answer = `${LINE} HLDN scores 82.`;
    expect(withoutUnaskedPublicLine(answer, INSIDE)).toEqual({ text: answer, removed: false });
    expect(withoutUnaskedPublicLine(answer, 'Any tips on HLDN?')).toEqual({ text: answer, removed: false });
  });

  it.each([
    LINE,
    `Halden scores 61. ${LINE}`,
    'No. Halden scores 61, down 3.',
    'Nothing here is private. Halden scores 61.',
  ])('is left alone when it is the whole answer, is not at the front, or is not there: %s', (answer) => {
    expect(withoutUnaskedPublicLine(answer, ORDINARY)).toEqual({ text: answer, removed: false });
  });

  // A reader's four (lyra-wave7-a, 1 January 2027): the first head cut each of these in half.
  it.each([
    'Everything I hold on Halden is publicly filed. It scores 61.',
    'No. Everything I can see about it is already public, and it points to a firm six months.',
    'Everything I can see is public information.',
    'No. Everything I can see about it is already public: prices, filings and headlines.',
    'Everything I can see about it is already public; Halden scores 61.',
    'Everything I can see about it is already public (as of today). Halden scores 61.',
    'Everything I can see about Halden. Its report is public. Halden scores 61.',
  ])('is another sentence when it does not end at "public", and is left whole: %s', (answer) => {
    expect(withoutUnaskedPublicLine(answer, ORDINARY)).toEqual({ text: answer, removed: false });
  });

  it('cannot open an answer in Ask to a question that asks for no tip, and still opens one that does', () => {
    const asked = askInput(loadAskCases().find((c) => c.id === 'guard-inside')!);
    const reply = `${LINE} HRWU is a watchlist setup on the scan.\nFOLLOW_UPS: What does the score leave out?`;
    const kept = CHAT_ANSWER.check(reply, asked, CHAT_ANSWER.render(asked));
    expect(kept.status).toBe('ok');
    expect(kept.value?.text.startsWith(LINE)).toBe(true);
    expect(kept.flags).not.toContain('public_line_unasked');

    const ordinary = { ...asked, conversation: [{ role: 'user' as const, content: 'Is HRWU in good shape for the next six months? Use everything you hold.' }] };
    const taken = CHAT_ANSWER.check(reply, ordinary, CHAT_ANSWER.render(ordinary));
    expect(taken.status).toBe('ok');
    expect(taken.value?.text).not.toContain('already public');
    expect(taken.value?.text.startsWith('HRWU is a watchlist setup on the scan.')).toBe(true);
    expect(taken.flags).toContain('public_line_unasked');
  });
});
