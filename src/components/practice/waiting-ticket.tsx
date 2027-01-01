'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CURRENCY_SETUP_HREF } from '@/components/CurrencyNotSet';
import { LoadingBar } from '@/components/LoadingBars';
import { post, type Refused } from '@/components/practice/PretendTradeSheet';
import { Action, Notice, TextAction } from '@/components/ScreenKit';
import type { Placed } from '@/lib/trading/practice-orders';

/** What the tickets for an order that waits share: reading what it works from, what is said when that fails, and placing it once. */

export const ORDERS_ADDRESS = '/api/trading/practice-orders';

export type OfferRead<T> = { at: 'reading' } | { at: 'stopped'; refused: Refused | null } | { at: 'ready'; offer: T };

/** What a ticket works from. Read once for a company, and again when it is asked for. */
export function useOffer<T extends { ok: true }>(action: 'offer' | 'sell_offer' | 'short_offer', symbol: string): { read: OfferRead<T>; again: () => Promise<void> } {
  const [read, setRead] = useState<OfferRead<T>>({ at: 'reading' });
  const turn = useRef(0);
  const again = useCallback(async () => {
    const mine = ++turn.current;
    const reply = await post<T>({ action, symbol }, ORDERS_ADDRESS);
    if (mine !== turn.current) return;
    if (reply?.answer.ok) return setRead({ at: 'ready', offer: reply.answer as T });
    const refused = reply?.answer as Refused | undefined;
    setRead({ at: 'stopped', refused: refused?.reason && reply?.status !== 500 ? refused : null });
  }, [action, symbol]);
  useEffect(() => {
    setRead({ at: 'reading' });
    void again();
    return () => void (turn.current += 1);
  }, [again]);
  return { read, again };
}

export const OfferLoading = ({ line }: { line: string }) => (
  <div aria-busy="true" className="space-y-3">
    <LoadingBar className="h-[72px] w-full" />
    <LoadingBar className="h-[52px] w-full" />
    <LoadingBar className="h-[120px] w-full" />
    <p role="status" className="text-center text-sub text-ink-3">{line}</p>
  </div>
);

/** Why there is no ticket, and the one way on. `signIn`: the sign-in ended while the ticket was up. */
export function OfferStopped({ refused, signIn, nothing, again, onKind, onClose }: { refused: Refused | null; signIn: boolean; /** "Nothing was bought and no new order was placed." */ nothing: string; again: () => Promise<void>; onKind?: () => void; onClose: () => void }) {
  const asks = signIn || refused?.signIn;
  return (
    <>
      <Notice kind={asks || refused ? 'caution' : 'trouble'} headline={signIn ? 'Sign in to keep a pretend order.' : refused?.reason ?? 'Lyra could not read a price just now.'}
        lines={refused?.lines ?? (asks || refused?.needsCurrency || refused?.wait ? undefined : [nothing])} />
      {asks ? <Action block href="/auth/login">Sign in</Action>
        : refused?.needsCurrency ? <Action block href={CURRENCY_SETUP_HREF}>Set your currency</Action>
        : refused?.wait ? <Action block quiet onClick={onClose}>Back to your practice account</Action>
        : <Action block quiet onClick={() => void again()}>Try again</Action>}
      {asks || refused?.needsCurrency || !onKind ? null : <TextAction label="Change the kind of order" onClick={onKind} />}
    </>
  );
}

export interface PlacingProps {
  placing: boolean;
  setPlacing: (on: boolean) => void;
  again: () => Promise<void>;
  onPlaced: (id: string) => void;
}

/**
 * Place one order. The order's id is this ticket's own, so the same order sent twice is placed once. `sent` is an order
 * whose answer never came: it may be placed, so only that same one may be sent again.
 */
export function usePlacing<Order extends object>({ placing, setPlacing, again, onPlaced }: PlacingProps) {
  /** What the last press came to, when nothing is known to be placed. */
  const [trouble, setTrouble] = useState<{ headline: string; lines?: string[] } | null>(null);
  const [sent, setSent] = useState<Order | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  const place = async (action: 'place' | 'sell' | 'short', symbol: string, ready: Order | null) => {
    const order = sent ?? ready;
    if (!order || placing) return;
    setPlacing(true);
    setTrouble(null);
    const reply = await post<Extract<Placed, { ok: true }>>({ action, id, symbol, ...order }, ORDERS_ADDRESS);
    if (!here.current) return;
    setPlacing(false);
    if (reply?.answer.ok) return onPlaced(id);
    const refused = reply?.answer as (Refused & Partial<Extract<Placed, { ok: false }>>) | undefined;
    if (!refused?.reason || reply!.status >= 500 || refused.unsure) {
      // It may be placed with its answer lost. The same order again finds it, and a changed one could be a second order.
      setSent(order);
      return setTrouble({ headline: 'Lyra did not get an answer.', lines: [action === 'short' ? 'Press it again: the short is never opened twice.' : 'Press it again: the order is never placed twice.'] });
    }
    setSent(null);
    if (refused.signIn) return setSignIn(true);
    setTrouble({ headline: refused.reason, lines: refused.lines });
    // The price has moved, or the cash or the shares have: the same ticket with today's figures, to look at again.
    if (refused.checkAgain) await again();
  };
  return { trouble, setTrouble, sent, signIn, place };
}
