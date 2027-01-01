/**
 * What a practice buy keeps while it waits for the market to open (paper_orders.placed, migration 178): everything that
 * is saved with a trade, since there is no trade until it is bought. Server only.
 *
 * The person owns the line, so they could write to it. Lyra's own reading is therefore sealed with the order's id, as
 * one string of the exact words sealed, and a reading whose seal does not hold is left out and never trusted.
 */
import { z } from 'zod';
import { sealHolds, sealOf } from './intent-signing';
import { PaperIdeaInput, type PaperIdea } from './paper-idea';
import { LimitReasonInput, ReasonInput, type ReasonGiven } from './paper-reasons';
import type { OrderIntent } from './types';

/** The `reason_code` of a buy that waits for the open. No other market line has it: those are a record beside a trade. */
export const OPEN_TICKET = 'practice_open';

/** What stopped a buy the practice cash did not cover: the share's price in its own currency, the rest in the account's. */
const Short = z.object({ price: z.number(), cost: z.number(), cash: z.number(), currency: z.string() });
export type ShortBy = z.infer<typeof Short>;

const Placed = z.object({
  /** The share's price when Buy was pressed, in its own currency, and the day it was from. */
  price: z.number().positive(),
  priceDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  idea: PaperIdeaInput.nullable(),
  reason: ReasonInput.optional(),
  reading: z.string(),
  seal: z.string(),
  short: Short.optional(),
});
export type PlacedBuy = z.infer<typeof Placed>;

/** Lyra's own part of the trade, from when Buy was pressed. */
export interface PlacedReading {
  signal: Record<string, unknown>;
  risk?: Record<string, unknown>;
  explanation?: string;
}

const sealed = (orderId: string, reading: string) => `${orderId}|${reading}`;

export function keepPlaced(orderId: string, intent: OrderIntent, price: number, priceDay: string, idea: PaperIdea | null, reason?: ReasonGiven): PlacedBuy {
  const reading = JSON.stringify({ signal: intent.signalSnapshot ?? {}, risk: intent.riskSnapshot, explanation: intent.aiExplanation } satisfies PlacedReading);
  return { price, priceDay, idea, ...(reason ? { reason } : {}), reading, seal: sealOf(sealed(orderId, reading)) };
}

/** Null: the line has none, or it is not one this app wrote. */
export function placedOf(saved: unknown): PlacedBuy | null {
  const read = Placed.safeParse(saved);
  return read.success ? read.data : null;
}

/**
 * A limit buy keeps only the reader's reason there: its price and its shares are on the line itself. It is there from
 * when the order is placed and is never changed, so it always says why the order was made.
 */
const LimitPlaced = z.object({ reason: LimitReasonInput });
export const keepLimitReason = (reason: ReasonGiven): z.infer<typeof LimitPlaced> => ({ reason });
/** Null: none was written, or it is not one this app wrote. */
export function limitReasonOf(saved: unknown): ReasonGiven | null {
  const read = LimitPlaced.safeParse(saved);
  return read.success ? read.data.reason : null;
}

/** Null when the seal does not hold: the score and the rest are then not known. */
export function readingOf(orderId: string, placed: PlacedBuy): PlacedReading | null {
  if (!sealHolds(sealed(orderId, placed.reading), placed.seal)) return null;
  try {
    return JSON.parse(placed.reading) as PlacedReading;
  } catch {
    return null;
  }
}
