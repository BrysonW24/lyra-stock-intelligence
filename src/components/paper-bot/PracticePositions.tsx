'use client';

import { useState } from 'react';
import { Action, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { HoldingTiles, seriesSlots } from '@/components/ScreenKitCharts';
import { Sheet } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { TickerLogo } from '@/components/TickerLogo';
import { endedListing } from '@/lib/ended-listings';
import { noYear, withinTheWeek } from '@/lib/local-day';
import { oldPriceDayWords } from '@/lib/mark-price';
import { wholeMoneyNamed } from '@/lib/money-named';
import { dayOfWeekWords, signedPct } from '@/lib/portfolio-first-card';
import type { HeldLine } from '@/lib/trading/account-line';
import { beforeCurrencyCostWords } from '@/lib/trading/currency-cost-words';
import type { Account, AccountPosition } from './paper-bot-types';
import { cashText, sharePrice, signedMoney } from './paper-money-words';
import { heldAt, positionTile, unpricedWords } from './position-tiles';

/** "Tue 8 Dec" within the week it happened, then "8 Dec". */
const filledOn = (day: string) => (withinTheWeek(day) ? dayOfWeekWords(day) : noYear(day));
const sharesWords = (quantity: number) => `${quantity.toLocaleString('en-AU')} ${quantity === 1 ? 'share' : 'shares'}`;

/** One position opened: what was bought and when, what it has made, and the way to close it. */
function OpenedPosition({ position: p, account, held, closing, onClose }: { position: AccountPosition; account: Account; held?: HeldLine; closing: boolean; onClose: () => void }) {
  const [asking, setAsking] = useState(false);
  // The day an old price is from, "26 Oct". Null for a price from the last session, which needs no day said.
  const old = p.oldPriceDay && !p.priceMissing ? oldPriceDayWords(p.oldPriceDay) : null;
  const buys = held?.buys ?? [];
  const ended = endedListing(p.symbol);
  const [only] = buys;
  const made = p.notCounted ? signedMoney(p.unrealisedPnl, 2, p.currency ?? 'unknown') : signedMoney(p.unrealisedPnl, 2, account.currency);
  return (
    <div className="space-y-2 text-sub">
      <p className="text-body font-semibold text-ink">
        {sharesWords(p.quantity)}{p.priceMissing ? null : `, worth ${p.notCounted ? wholeMoneyNamed(p.marketValue, p.currency) : cashText(p.marketValue, account.currency)}`}
      </p>
      <p>Bought at {sharePrice(p.avgEntryPrice, p.currency)}{buys.length === 1 && only ? `, filled ${filledOn(only.day)}` : buys.length > 1 ? ' on average' : ''}</p>
      {buys.length > 1 ? (
        <ul aria-label="Each buy" className="text-ink-3">
          {buys.map((buy, place) => <li key={`${buy.day}-${place}`}>{`${buy.quantity.toLocaleString('en-AU')} at ${sharePrice(buy.price, p.currency)}, filled ${filledOn(buy.day)}`}</li>)}
        </ul>
      ) : null}
      {/* As drawn (sell-old-price): a sale at an old price says the day in place of the last price and the question. */}
      {!p.priceMissing && !(old && asking) && <p>Last price {sharePrice(p.currentPrice, p.currency)}{` · ${made} unrealised, ${signedPct(p.unrealisedPnlPct)} after fees`}</p>}
      {p.priceMissing && <p>{unpricedWords(p)}</p>}
      {p.beforeCurrencyCost && <p className="text-ink-3">{beforeCurrencyCostWords(p.beforeCurrencyCost)}</p>}
      {p.priceMissing && ended ? (
        // No price is coming, so nothing here says "yet".
        <Notice kind="caution" headline={`${ended.short}.`} lines={[ended.sentence, 'Practice has no price to close it at, so it stays as it is.']} />
      ) : p.priceMissing && !p.splitsUnread ? (
        // No price at all: the sale would be refused, so the row says so and offers no button that cannot work.
        <Notice kind="caution" headline="Lyra has no price for this share right now." lines={["It can't be sold yet.", 'Your holding is unchanged.']} />
      ) : asking ? <>
        {old ? <Notice kind="caution" headline={`The latest price Lyra has is from ${old}.`} lines={[`It was ${sharePrice(p.currentPrice, p.currency)}.`, 'The price now may be very different.']} />
          : <p>Close the entire {p.symbol} practice position?</p>}
        {p.saleCurrencyCost ? <p>Currency cost about {sharePrice(p.saleCurrencyCost, p.currency)}.</p> : p.beforeCurrencyCost && <p>This sale adds no currency cost.</p>}
        <Action block quiet={!old} disabled={closing} onClick={onClose}>{old ? `Close ${sharesWords(p.quantity)} at the ${old} price` : 'Confirm practice close'}</Action>
        <Action block quiet onClick={() => setAsking(false)}>Cancel</Action>
      </> : <Action block quiet disabled={closing} onClick={() => setAsking(true)}>Close practice trade in {p.symbol}</Action>}
    </div>
  );
}

/**
 * The open positions as practice-paper-bot-b-v3.html draws them: a small chart for each, from its fill, with the price
 * paid dashed. A tile opens the position. `held` is each share's daily closes, which come after the figures: a tile has
 * its price and its change without them, and its line once they are in. With no price for any share there is nothing to
 * chart, so each is a row (frame 7).
 */
export function PracticePositions({ account, held, reading = false, closing, onClosePosition }: { account: Account; held: Record<string, HeldLine>; /** Those closes have not come yet, so each tile keeps the room for its line. */ reading?: boolean; closing: string | null; onClosePosition: (symbol: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const { positions } = account;
  if (positions.length === 0) return null;
  const opened = positions.find(({ symbol }) => symbol === open);
  const slots = seriesSlots([...positions].sort((a, b) => b.marketValue - a.marketValue).map(({ symbol }) => symbol));
  const tiles = positions.map((position) => positionTile(position, { sessions: account.priceSessions, held: held[position.symbol], reading, slot: slots.get(position.symbol) ?? 'other', onOpen: () => setOpen(position.symbol) }));
  return (
    <>
      {positions.every(({ priceMissing }) => priceMissing) ? (
        <ListCard title="Open positions">
          {positions.map((position) => (
            <PlainRow key={position.symbol} tall chevron lead={<TickerLogo symbol={position.symbol} size={34} />} name={position.symbol} second={heldAt(position)} value={unpricedWords(position)} onClick={() => setOpen(position.symbol)} />
          ))}
        </ListCard>
      ) : (
        <section aria-label="Open positions" className="terminal-panel rounded-panel p-4">
          <h2 className="text-body font-[650] text-ink">Open positions</h2>
          <p className="mt-[2px] text-xs text-ink-3">
            <Sentences plain headline="Since each fill, before dividends and fees." lines={tiles.some(({ values, reading: waits }) => values || waits) ? ['The dashed line is your fill price.'] : []} />
          </p>
          <div className="mt-[12px]">
            <HoldingTiles tiles={tiles} label="Open positions, a small chart for each" />
          </div>
        </section>
      )}
      <Sheet open={opened !== undefined} title={opened?.symbol ?? ''} onClose={() => setOpen(null)}>
        {opened ? (
          <OpenedPosition
            key={opened.symbol}
            position={opened}
            account={account}
            held={held[opened.symbol]}
            closing={closing !== null}
            // The page says what became of the sale, so the sheet over it goes.
            onClose={() => { setOpen(null); onClosePosition(opened.symbol); }}
          />
        ) : null}
      </Sheet>
    </>
  );
}
