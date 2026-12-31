/**
 * What Ask needs from the server to answer as the tutor (learn-ai-v3.html). No model is asked and nothing is saved.
 * POST { ask: 'book' } - each name's share of the caller's own portfolio, and which lessons fit it. Read under their own
 *   session, for them alone: it is in no shared copy. `book` is null for a caller with no account.
 * POST { ask: 'trial', name?, sent? } - a pretend trade in the company named, or in today's idea when none is, at the
 *   scan's price, for as many shares as the practice form would open on. It is filled in and never placed. `sent` is what someone with no account holds and watches.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { askedNames } from '@/lib/ai/asked-names';
import { newIdeaReply, nothingNewReply } from '@/lib/ai/idea-answer';
import { readAskIdeas } from '@/lib/ai/idea-live';
import { priceWords } from '@/lib/ai/price-words';
import { tutorBook } from '@/lib/ai/tutor-book';
import type { TutorTrial } from '@/lib/ai/tutor-question';
import { guardAiRoute } from '@/lib/api/ai-guard';
import { getDashboardData } from '@/lib/data';
import { tradingCurrency } from '@/lib/fx';
import { markPrice } from '@/lib/mark-price';
import { wholeMoneyNamed } from '@/lib/money-named';
import { whyNotTry } from '@/lib/trading/can-try';
import { PAPER_BOT_DEFAULT_SHARES } from '@/lib/trading/paper-bot-link';
import { practiceShares } from '@/lib/trading/practice-form';
import type { DashboardData } from '@/types/scanner';

export const dynamic = 'force-dynamic';

const BODY = z.discriminatedUnion('ask', [
  z.object({ ask: z.literal('book') }),
  z.object({ ask: z.literal('trial'), name: z.string().max(120).optional(), sent: z.array(z.string().max(12)).max(200).optional() }),
]);

/** The one name the words mean, or null when they name none that is scanned, or more than one. */
function nameIn(data: DashboardData, words: string): string | null {
  const names = askedNames(data.signals, words, null);
  if (names.length !== 1) {
    // A ticker typed in small letters can be a word too ("on", "all"). Alone here it is meant as the ticker.
    const typed = words.trim().toUpperCase();
    return data.signals.some((row) => row.symbol === typed) ? typed : null;
  }
  return names[0]!;
}

async function trialOf(data: DashboardData, symbol: string, now: Date): Promise<{ trial: TutorTrial | null; why: string[] }> {
  const signal = data.signals.find((row) => row.symbol === symbol);
  const refused = whyNotTry(signal, symbol, now);
  if (refused || !signal) return { trial: null, why: refused ? [refused.reason] : [] };
  const words = priceWords(signal, now);
  const fit = await practiceShares(symbol, data.signals);
  // Their practice balance is left out: what Ask says can be sent on with the next question.
  if (fit?.noneFit) return { trial: null, why: [`One ${symbol} share, at about ${words.price}, is more than your practice account can buy in one order right now.`] };
  // Not worked out: the usual number, and the form's own check says if it doesn't fit.
  const shares = fit?.quantity ?? PAPER_BOT_DEFAULT_SHARES;
  return {
    trial: { symbol, company: signal.companyName, shares, price: words.price, total: wholeMoneyNamed(markPrice(signal) * shares, tradingCurrency(symbol)), from: words.from ?? 'its day was not read' },
    why: [],
  };
}

export async function POST(request: NextRequest) {
  const guard = await guardAiRoute<unknown>(request, { scope: 'tutor' });
  if (!guard.ok) return guard.response;
  const body = BODY.safeParse(guard.body);
  if (!body.success) return NextResponse.json({ ok: false, reason: 'bad_request' }, { status: 400 });
  const data = await getDashboardData().catch(() => null);
  if (!data || data.unavailable) return NextResponse.json({ ok: false, reason: 'unavailable' }, { status: 503 });
  const now = new Date();
  const account = guard.authenticated && data.mode === 'supabase' && !data.lookAround;

  if (body.data.ask === 'book') {
    // The example portfolio of someone looking around is not theirs.
    const book = account ? tutorBook({ ...data, watched: data.watchlist }, now) : null;
    return NextResponse.json({ ok: true, book });
  }

  const { name = '', sent = [] } = body.data;
  if (name.trim()) {
    const symbol = nameIn(data, name);
    return NextResponse.json({ ok: true, ...(symbol ? await trialOf(data, symbol, now) : { trial: null, why: ['Lyra could not match that to one company it scans.'] }) });
  }
  // The rule Home's goal card and "Any ideas?" use, so no two screens name a different company on the same day.
  const mine = account ? [...data.portfolio, ...data.watchlist].map((row) => row.symbol) : sent.length ? sent : null;
  const chosen = data.mode === 'supabase' ? await readAskIdeas(guard.authenticated, mine ?? [], now) : null;
  const idea = await newIdeaReply(data, mine, chosen, now);
  if (idea) return NextResponse.json({ ok: true, ...(await trialOf(data, idea.idea.symbol, now)) });
  const none = nothingNewReply(data, mine, chosen);
  return NextResponse.json({ ok: true, trial: null, why: none ? none.text.split('\n') : ["Lyra could not read today's idea just now."] });
}
