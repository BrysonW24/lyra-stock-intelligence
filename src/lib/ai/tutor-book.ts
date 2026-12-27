/**
 * What a reader's holdings and watchlist say to the tutor: each name's share, the one past their size limit, and which
 * lessons fit what is there. Worked out in one place for both readers it serves: an account, on the server under its own
 * session, and a portfolio kept on this device, in the browser. No figure is a guess: a name with no price is named as
 * left out, and a share count in doubt after a split gives no picture at all.
 */
import { priceDaysWords, priceSources, priceStampOf, sharedCloseDay, lastCloseWords } from '@/lib/price-as-of';
import { bookOf, isPriced, splitsUnchecked, uniqueNames, type FxRates } from '@/lib/portfolio-totals';
import { splitSentences } from '@/lib/sentences';
import { oneNameLimit, shareBeside } from '@/lib/size-limit';
import type { TutorBook } from '@/lib/ai/tutor-question';
import type { PortfolioHolding, SignalRow } from '@/types/scanner';

export interface TutorBookInput {
  portfolio: PortfolioHolding[];
  watched: readonly { symbol: string }[];
  signals: readonly Pick<SignalRow, 'symbol' | 'rsi' | 'sample' | 'lifecycleState'>[];
  fx?: FxRates | null;
  baseCurrency?: string | null;
  cashAvailable?: number;
  maxPositionPct?: number;
}

const sentences = (text: string | null) => (text ? splitSentences(text).map((one) => (one.endsWith('.') ? one : `${one}.`)) : []);

/** The day every price is from, or the days they are from when they differ. */
function pricesFrom(holdings: PortfolioHolding[], now: Date): string[] {
  const prices = holdings.map(priceStampOf);
  const from = priceSources(holdings);
  const day = sharedCloseDay(prices, now);
  if (day) return [`${lastCloseWords(day, from)}.`];
  const days = priceDaysWords(prices);
  return days ? [`Prices ${days}, ${from}.`] : [];
}

export function tutorBook(input: TutorBookInput, now: Date = new Date()): TutorBook {
  const { portfolio } = input;
  const signal = new Map(input.signals.filter((row) => !row.sample).map((row) => [row.symbol, row]));
  const watched = new Set(input.watched.map((row) => row.symbol));
  const names = uniqueNames(portfolio);
  const facts = {
    held: names.length,
    rsi: [...watched].filter((symbol) => {
      const rsi = signal.get(symbol)?.rsi;
      return typeof rsi === 'number' && Number.isFinite(rsi) && rsi > 0;
    }).length,
    newSignal: names.some((symbol) => signal.get(symbol)?.lifecycleState === 'new_signal'),
    readAt: now.toISOString(),
  };
  const none = (unread?: string): TutorBook => ({ parts: [], currency: '', notes: [], ...(unread ? { unread } : {}), ...facts });
  if (portfolio.length === 0) return none();
  const priced = portfolio.filter(isPriced);
  if (priced.length === 0) return none('Lyra has no price for what you hold just now.');
  // Old and new shares cannot be told apart until the splits are read, so a share of the whole could be ten times out.
  if (splitsUnchecked(priced)) return none('Lyra could not check your holdings for share splits just now.');
  const book = bookOf(input);
  const values = new Map<string, number>();
  for (const { holding, value } of book.valued) values.set(holding.symbol, (values.get(holding.symbol) ?? 0) + value);
  const total = [...values.values()].reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return none('Lyra could not add up what you hold just now.');
  const parts = [...values]
    .map(([symbol, value]) => ({ symbol, value, share: (value / total) * 100 }))
    .sort((a, b) => b.value - a.value || a.symbol.localeCompare(b.symbol));
  // One name is all of the portfolio by arithmetic, so it is past no limit; nor is the biggest when others are left out.
  const limit = oneNameLimit(input.maxPositionPct).pct;
  const [first] = parts;
  const said = first ? shareBeside(first.share, limit) : '';
  const past = first && names.length > 1 && book.whole !== false && Number(said) > limit ? said : undefined;
  return {
    parts,
    currency: book.currency,
    notes: [...sentences(book.note), ...pricesFrom(book.valued.map(({ holding }) => holding), now)],
    ...(past ? { past } : {}),
    ...facts,
  };
}
