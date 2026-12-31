/**
 * A question typed in the private chat a Lyra account connected, answered there. It uses the circle's own answerer: the
 * free models, facts computed by code, and the same check on every figure (src/lib/circle/converse.ts).
 *
 * The model is given the question and market facts, and nothing about the account. Neither the question nor the answer
 * is kept or logged here, so each question stands on its own.
 */
import { converse, liveConverseDeps, type ConverseDeps } from '@/lib/circle/converse';
import { CircleStore } from '@/lib/circle/store';
import { record } from '@/lib/messaging/ledger';
import { sendChatAction, sendTelegramMessage } from './telegram';

const ONCE_SECONDS = 86_400;

/** The one button under an answer. */
const askUrl = (base: string) => `${base}/ask`;

/** Whether a message is one of these answers, by its button: a reply to it is the next question, not a note on it. */
export function isTypedAnswer(markup: { inline_keyboard: Array<Array<{ callback_data?: string; url?: string }>> } | undefined, base: string): boolean {
  const buttons = markup?.inline_keyboard.flat() ?? [];
  return buttons.length === 1 && buttons[0]!.url === askUrl(base);
}

/** Words that may be asking Lyra to stop. A market question can hold them too. */
export const OPT_OUT_RE = /\b(unsubscribe|opt[ -]?out|remove me)\b|\bstop (sending|messaging|these|this|them|it|the briefing)\b|\bno more (messages|briefings|of these)\b/i;
/** How a question about a market can open. "How" is left out: "How to stop these" is a request. */
const QUESTION_OPENER = /^\s*(what|why|when|who|which|will|would|could|can|did|does|do|is|are|was|has|have)\b/i;
/** What makes it about this chat: someone in it, its messages, leaving it, or a "stop these" with nothing named after it. */
const ABOUT_THIS_CHAT = /\b(you|your|i|me|my|we|us|lyra|unsubscribe|opt[ -]?out|messages?|messaging|alerts?|briefings?|reads?|notifications?|texts?|pings?|updates?)\b|\bstop (these|this|them|it)( now)?( please)?[\s.!?]*$/i;

/**
 * "Please stop sending these", and not "What would stop this rally?". When unsure it says yes: a market question told
 * how to stop costs a retype, while a request to stop that gets an answer is not heard.
 */
export const asksToStop = (text: string): boolean => OPT_OUT_RE.test(text) && !(QUESTION_OPENER.test(text) && !ABOUT_THIS_CHAT.test(text));

export interface TypedQuestion {
  chatId: string;
  text: string;
  updateId: number;
  base: string;
}

export async function answerTypedQuestion(asked: TypedQuestion, deps: ConverseDeps = liveConverseDeps, store: Pick<CircleStore, 'claimOnce'> = new CircleStore()): Promise<void> {
  const { chatId, updateId } = asked;
  try {
    // Telegram may deliver one message twice. With the store away the sender's own key still stops a second copy.
    if (!(await store.claimOnce(`update:${updateId}`, ONCE_SECONDS).catch(() => true))) return;
    await sendChatAction(chatId);
    const result = await converse({ chatId, holdings: [], topics: [] }, asked.text, [], deps, undefined, 'account');
    const button = asked.base.startsWith('https://') ? { replyMarkup: { inline_keyboard: [[{ text: 'Open Ask', url: askUrl(asked.base) }]] } } : {};
    const sent = await sendTelegramMessage(chatId, result.html ?? result.text, `tg:question:${updateId}`, { ...(result.html ? { parseMode: 'HTML' as const } : {}), ...button });
    if (sent.status === 'sent' || sent.status === 'failed') await record({ type: 'question', channel: 'telegram', metric: sent.status === 'sent' ? 'accepted' : 'failed' });
    // The outcome only, never the question or the answer.
    console.info(JSON.stringify({ at: 'telegram.webhook', event: 'question', outcome: result.outcome, sent: sent.status }));
  } catch (error) {
    console.warn(JSON.stringify({ at: 'telegram.webhook', event: 'question_error', error: error instanceof Error ? error.name : 'unknown' }));
    await sendTelegramMessage(chatId, 'Something went wrong on my side.\nAsk again in a minute.', `tg:question-error:${updateId}`).catch(() => undefined);
  }
}
