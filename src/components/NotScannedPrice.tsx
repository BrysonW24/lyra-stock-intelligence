'use client';

import { useEffect, useState } from 'react';
import { loadLocalHoldings, PORTFOLIO_CHANGED_EVENT } from '@/lib/local-portfolio';
import { ownedLine, type OwnedLine } from '@/components/OwnedNotScored';
import { requestTickerLookup } from '@/lib/request-quote';
import { dayMove } from '@/lib/day-move';
import { formatSharePrice } from '@/lib/format';
import { formatMove, moveSide } from '@/lib/updates/flat-band';
import { dayInWords } from '@/lib/local-day';
import { LocalTime } from '@/components/LocalTime';
import { SourceLink } from '@/components/SourceLink';
import { kitLabelClass } from '@/components/ScreenKit';

export interface Lookup {
  valid: boolean;
  price?: number | null;
  currency?: string | null;
  name?: string | null;
  /** The move from the close before, in percent. The source gives it only with a price that carries its time. */
  changePercent?: number | null;
  /** ISO instant the price is from (server read only). */
  asOf?: string | null;
  sessionDate?: string;
  source?: string;
}

/** The price's move from the close before it, for a price that carries its own time. Null when the quote has none, never 0%. */
export function moveOf(symbol: string, quote: Lookup): { figure: string; tone: 'up' | 'down' | 'flat' } | null {
  const move = quote.asOf ? dayMove(symbol, { quote }) : null;
  return move ? { figure: formatMove(move.pct), tone: moveSide(move.pct) } : null;
}

/** What the figure is measured from, on both price cards. */
export const MOVE_FROM = 'from the close before';

/**
 * Any company can be opened: a name Lyra does not score still shows its name and the exchange's own price,
 * read in the browser, and says plainly that there is no score or chart for it (row 530). A name the reader
 * holds shows the richer "You hold this" card instead, so this stays quiet then. `saysNoScore` is as in OwnedNotScored.
 */
export function NotScannedPrice({ symbol, accountLots = [], initial = null, saysNoScore = true }: { symbol: string; accountLots?: OwnedLine[]; initial?: Lookup | null; saysNoScore?: boolean }) {
  const [held, setHeld] = useState<boolean | null>(null);
  const [quote, setQuote] = useState<Lookup | null>(initial);

  useEffect(() => {
    const read = () =>
      setHeld(
        accountLots.length > 0
          ? true
          : ownedLine(symbol, loadLocalHoldings()) !== null,
      );
    read();
    window.addEventListener(PORTFOLIO_CHANGED_EVENT, read);
    return () => window.removeEventListener(PORTFOLIO_CHANGED_EVENT, read);
  }, [symbol, accountLots.length]);

  useEffect(() => {
    // The server already read the price and its time (and a held name is not priced here): no second read.
    if (held !== false || initial) return;
    let live = true;
    requestTickerLookup(symbol)
      .then((res) => res.json())
      .then((body: Lookup) => live && setQuote(body))
      .catch(() => live && setQuote({ valid: false }));
    return () => {
      live = false;
    };
  }, [symbol, held, initial]);

  if (held !== false) return null;
  const price = quote?.valid && typeof quote.price === 'number' && quote.price > 0
    && typeof quote.currency === 'string' && quote.currency.length > 0 ? quote.price : null;
  const move = price !== null ? moveOf(symbol, quote!) : null;
  return (
    <div className="terminal-panel rounded-panel p-[16px]" data-testid="not-scanned-price">
      <p className={kitLabelClass}>Price only</p>
      <p className="mt-1 text-sm text-ink">
        {quote === null ? (
          `Reading the price of ${symbol}...`
        ) : price !== null ? (
          <>
            {quote?.name ? `${quote.name} (${symbol})` : symbol} is {formatSharePrice(price, quote!.currency!)}.
          </>
        ) : (
          `${symbol}'s price could not be read just now.`
        )}
      </p>
      {price !== null && (
        <>
          {move ? <p className="mt-1 text-sub text-ink-2">{`${move.figure} ${MOVE_FROM}`}</p> : null}
          <p className="mt-1 text-xs text-ink-2">
            {quote?.sessionDate
              ? `Exchange close, ${dayInWords(quote.sessionDate)}`
              : quote?.asOf
                ? <>Market price at <LocalTime iso={quote.asOf} /></>
                : 'Price date unavailable'}
          </p>
          <SourceLink
            className="mt-[8px]"
            name={quote?.source ?? 'Yahoo Finance'}
            href={quote?.source === 'EODHD' ? null : `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`}
          />
        </>
      )}
      {saysNoScore ? (
        <p className="mt-1 text-[12px] leading-5 text-ink-2">
          Lyra does not score {symbol}, so there is no score, RSI or chart here.
        </p>
      ) : null}
    </div>
  );
}
