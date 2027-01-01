/**
 * The practice form a link opens on a company (paper-bot-link.ts), as "Try it with pretend money" in the evening goal
 * message does: how many shares it opens on, and the buy it ends in. No model is asked here, and no real order can be
 * placed: the checks and the fill are the ones every other pretend trade goes through.
 */
import { markPrice, orderPriceFrom } from '@/lib/mark-price';
import type { SignalRow } from '@/types/scanner';
import { buildPaperOrderIntent } from './order-intent-builder';
import { inTime } from './paper-account-repo';
import { PAPER_BOT_DEFAULT_SHARES, readPaperBotStart, sharesNamed, type PaperBotStart } from './paper-bot-link';
import { checkPracticeBuy, executeBotRun, readRoom, simulatePaperFill, snapshotOf, type BotRun } from './paper-fills';
import type { PaperIdea } from './paper-idea';
import { buildOrder } from './paper-try';
import type { OrderIntent } from './types';

/** A practice account that is slow to answer never holds the page: the form then opens as the link alone says. */
const ACCOUNT_LIMIT_MS = 4_000;

export interface PracticeFormStart extends PaperBotStart {
  /** Kept with the trade when this company is bought. Three places build the link: Ask, which says so in it; small-cap research, which names a number of shares; and the goal message, which does neither. */
  cameFrom: PaperIdea['cameFrom'];
  /** Set when not even one share passes the checks: why, in the check's own words. */
  noneFit?: string;
}

/**
 * The most whole shares, never more than the form's usual 10, that pass the checks the order itself will meet: the
 * practice cash with the fee and any currency cost, and the limit for one order. Null when there is nothing to work it
 * out on: no price (an example one is not a price), no rate, or an account that could not be read. The form's own check then says which.
 */
async function sharesThatFit(symbol: string, signals: readonly SignalRow[]): Promise<Pick<PracticeFormStart, 'quantity' | 'noneFit'> | null> {
  const signal = signals.find((row) => row.symbol === symbol);
  const price = markPrice(signal);
  if (!signal || !price) return null;
  const room = await readRoom(symbol);
  if (typeof room === 'string') return null;
  let noneFit: string | undefined;
  for (let quantity = PAPER_BOT_DEFAULT_SHARES; quantity >= 1; quantity -= 1) {
    const intent = buildPaperOrderIntent({ userId: 'local', symbol, side: 'buy', quantity, referencePrice: price, signalSnapshot: snapshotOf(signal), evidenceRefs: [] });
    const report = checkPracticeBuy(intent, simulatePaperFill(intent, price, room.accountCurrency), room);
    if (report.passed) return { quantity };
    noneFit = report.blocking[0]?.detail;
  }
  return { quantity: 1, noneFit: noneFit ?? 'It does not pass the checks.' };
}

/** The same for the form and for Ask's practice card, so the two never name a different number. Null when it could not be worked out in time. */
export const practiceShares = (symbol: string, signals: readonly SignalRow[]) => inTime(sharesThatFit(symbol, signals).catch(() => null), null, ACCOUNT_LIMIT_MS);

/** What the form opens on, from the page's address. Null when the address names no company. */
export async function practiceFormStart(params: Parameters<typeof readPaperBotStart>[0], signals: readonly SignalRow[]): Promise<PracticeFormStart | null> {
  const start = readPaperBotStart(params);
  if (!start) return null;
  if (sharesNamed(params) !== null) return { ...start, cameFrom: start.fromAsk ? 'ask' : 'small_caps' };
  const fit = await practiceShares(start.symbol, signals);
  return { ...start, cameFrom: start.fromAsk ? 'ask' : 'message', ...fit };
}

/**
 * The form's approved buy, for someone signed in. It is worked out again from Lyra's own scan, as every pretend trade
 * with an idea is, so the price, its day and the score kept with it never come from the browser. The idea is kept
 * beside it, which is what puts it in Track Record.
 */
export async function buyFromForm(approved: OrderIntent, owner: string | null, idea: PaperIdea, now = new Date()): Promise<BotRun> {
  const built = await buildOrder(approved.symbol, approved.quantity, now, now);
  if ('reason' in built) return { status: 'error', error: built.reason };
  const { intent, price, signal } = built;
  // Track Record calls 'message' the Test an idea page. This one came from a message's own link, so it says that instead.
  const opened = idea.cameFrom === 'message' ? { openedFrom: 'message_link' } : {};
  const order = { ...approved, notionalValue: intent.notionalValue, signalSnapshot: { ...intent.signalSnapshot, ...opened } };
  const run = await executeBotRun(order, owner, idea, price);
  return run.status === 'paper_executed' || run.waits ? { ...run, price: orderPriceFrom({ signals: [signal] }, intent.symbol) } : run;
}
