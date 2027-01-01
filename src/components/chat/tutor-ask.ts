/**
 * Asks what the tutor needs and builds its answer, in the browser. Lesson progress is kept on this device, so the quiz
 * and "what next" are worked out here and no lesson done is sent anywhere. Loaded only when a tutor question is asked:
 * it brings every lesson with it.
 */
import { bookOnDevice } from '@/components/chat/tutor-device';
import { ASK_WAIT_MS, AskRefused, refusedReason } from '@/components/chat/ask-request';
import { SIGN_IN_FIRST, explainReply, lastTutored, nextReply, quizAt, quizReply, trialReply } from '@/lib/ai/tutor-answer';
import type { TutorAsk, TutorBook, TutorCardData, TutorReply, TutorTrial } from '@/lib/ai/tutor-question';
import { loadLearnProgress } from '@/lib/learn-progress';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { loadLocalWatchlist } from '@/lib/local-watchlist';

export interface TutorReader {
  /** The cards already in the conversation, for "this" and "Next question". */
  cards: readonly (TutorCardData | undefined)[];
  /** The portfolio is kept on this device: there are no accounts here. */
  onDevice: boolean;
  /** Nobody is signed in on a site with accounts. */
  visitor: boolean;
}

async function post<T>(body: unknown): Promise<T> {
  const response = await fetch('/api/ai/tutor', { method: 'POST', signal: AbortSignal.timeout(ASK_WAIT_MS), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const read = (await response.json()) as T & { ok?: boolean; reason?: string };
  if (!read.ok) throw new AskRefused(refusedReason(read.reason));
  return read;
}

/** The reader's own book. `null` when it could not be read; `none` when there is nobody to read it for. */
async function readBook({ onDevice, visitor }: TutorReader): Promise<TutorBook | null | 'none'> {
  if (onDevice) return bookOnDevice().catch(() => null);
  if (visitor) return 'none';
  const { book } = await post<{ book: TutorBook | null }>({ ask: 'book' });
  // Signed out since the page was opened: the server read nothing, and says so.
  return book ?? 'none';
}

const daysSince = (now: Date) => Math.floor(now.getTime() / 86_400_000);

/** Null when the question is one the tutor has no worked answer to: Ask then answers it as it always has. */
export async function answerAsTutor(ask: TutorAsk, reader: TutorReader, now: Date = new Date()): Promise<TutorReply | null> {
  const last = lastTutored(reader.cards);
  switch (ask.kind) {
    case 'explain': {
      // Told before anything is read, so another lesson goes on to Ask at once.
      if (!explainReply(ask.about, null)) return null;
      const book = await readBook(reader);
      return book === 'none' ? SIGN_IN_FIRST : explainReply(ask.about, book);
    }
    case 'quiz': {
      if (ask.last === 'next') return last.quiz && last.quiz.at + 1 < last.quiz.questions.length ? quizAt(last.quiz.questions, last.quiz.at + 1) : null;
      if (ask.last === 'same' && !last.lesson) return null;
      return quizReply(ask.last === 'same' ? last.lesson : ask.about, loadLearnProgress(), daysSince(now));
    }
    case 'next': {
      // What is held only adds reasons: with none read, the next lessons are still there.
      const book = await readBook(reader).catch(() => null);
      return nextReply(loadLearnProgress(), book === 'none' ? null : book, book !== 'none');
    }
    case 'trial': {
      if (ask.last === 'same' && !last.symbol) return null;
      const name = ask.last === 'same' ? last.symbol : ask.name;
      // With no account, today's idea leaves out what this device holds and watches. Only tickers are sent.
      const sent = !name && (reader.onDevice || reader.visitor) ? [...loadLocalHoldings(), ...loadLocalWatchlist()].map(({ symbol }) => symbol).slice(0, 200) : undefined;
      const { trial, why } = await post<{ trial: TutorTrial | null; why?: string[] }>({ ask: 'trial', ...(name ? { name } : {}), ...(sent?.length ? { sent } : {}) });
      return trialReply(trial, Array.isArray(why) ? why : []);
    }
  }
}
