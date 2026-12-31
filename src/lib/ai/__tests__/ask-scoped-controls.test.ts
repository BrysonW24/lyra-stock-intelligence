import { expect, it } from 'vitest';
import { CHAT_ANSWER, type ChatInput } from '@/lib/ai/prompts/chat';

const input = (question: string, coverage: string): ChatInput => ({
  conversation: [{ role: 'user', content: question }],
  actionsEnabled: false, tone: '', limits: '', card: '', deviceBook: '', history: '', docs: '',
  dashboard: `${coverage}\nNAMES ASKED ABOUT, OR WHOSE PAGE IS OPEN:\n- QZX: Price +2.7% on Fri 11 Dec.\n- QZY: Price -1.8% on Fri 11 Dec.`,
});
const check = (text: string, context: ChatInput) => CHAT_ANSWER.check(text, context, CHAT_ANSWER.render(context));

it('keeps a clearly scoped two-name answer even when the whole scan is wider', () => {
  const context = input('Compare QZX and QZY only.', '- The session: Prices for 6 of the 9 names Lyra lists. 2 closed higher, 1 lower, 1 flat.');
  const text = 'Of QZX and QZY, one rose and one fell.';
  expect(check(text, context).value?.text).toBe(text);
});

it('keeps a full-coverage assertion when every listed name has a comparable move', () => {
  const context = input('What did every listed name do?', '- The session: Prices for 4 of the 4 names Lyra lists. 2 closed higher, 1 lower, 1 flat.');
  const text = 'Lyra read prices for all 4 listed names.';
  expect(check(text, context).value?.text).toBe(text);
});

it('does not rewrite a question into a market assertion', () => {
  const context = input('Did all 9 names rise?', '- The session: Prices for 6 of the 9 names Lyra lists. 2 closed higher, 1 lower, 1 flat.');
  const text = 'Did all 9 names rise?';
  expect(check(text, context).value?.text).toBe(text);
});
