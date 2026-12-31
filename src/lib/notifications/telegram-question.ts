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
    const button = asked.base.startsWith('https://') ? { replyMarkup: { inline_keyboard: [[{ text: 'Open Ask', url: `${asked.base}/ask` }]] } } : {};
    const sent = await sendTelegramMessage(chatId, result.html ?? result.text, `tg:question:${updateId}`, { ...(result.html ? { parseMode: 'HTML' as const } : {}), ...button });
    if (sent.status === 'sent' || sent.status === 'failed') await record({ type: 'question', channel: 'telegram', metric: sent.status === 'sent' ? 'accepted' : 'failed' });
    // The outcome only, never the question or the answer.
    console.info(JSON.stringify({ at: 'telegram.webhook', event: 'question', outcome: result.outcome, sent: sent.status }));
  } catch (error) {
    console.warn(JSON.stringify({ at: 'telegram.webhook', event: 'question_error', error: error instanceof Error ? error.name : 'unknown' }));
    await sendTelegramMessage(chatId, 'Something went wrong on my side.\nAsk again in a minute.', `tg:question-error:${updateId}`).catch(() => undefined);
  }
}
