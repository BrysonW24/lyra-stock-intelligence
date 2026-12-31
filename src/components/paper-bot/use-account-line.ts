'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AccountLineReply } from '@/lib/trading/account-line';
import type { Account } from './paper-bot-types';

/** Over the server's own limit of eight seconds, so its answer is the one shown. */
const LIMIT_MS = 14_000;

/** `reading` until the first answer; `unread` when it could not be read; `off` for an account with no line to read. */
export type LineRead = AccountLineReply | 'reading' | 'unread' | 'off';

/**
 * The account over time, read once the account itself is on screen: again after a buy or a sale and once a new session's
 * prices are in, and never on the page's 15 second read. The answer before stays up while the next is read. Only an
 * account kept in Lyra has trades to read, so a visitor and a site with no accounts ask for nothing.
 */
export function useAccountLine(account: Account | null): { read: LineRead; again: () => void } {
  const [asked, setAsked] = useState(0);
  const [read, setRead] = useState<LineRead>('reading');
  const kept = account !== null && account.dataSource === 'persisted' && !account.signedOut && (account.openPositions > 0 || account.closedTrades > 0);
  const wanted = kept
    ? [account.fillCount, account.closedTrades, account.positions.map(({ symbol }) => symbol).join(','), ...(account.priceSessions ?? []).map(({ day }) => day)].join('|')
    : null;
  useEffect(() => {
    if (wanted === null) return undefined;
    let live = true;
    fetch('/api/trading/paper-account/line', { signal: AbortSignal.timeout(LIMIT_MS) })
      .then((reply) => (reply.ok ? (reply.json() as Promise<Partial<AccountLineReply> | null>) : null))
      .catch(() => null)
      .then((answer) => {
        // An answer in another shape is one that was not read, never a page that breaks.
        if (live) setRead(answer?.held && answer.fills ? { ...answer, line: answer.line ?? null, fills: answer.fills, held: answer.held } : 'unread');
      });
    return () => {
      live = false;
    };
  }, [wanted, asked]);
  const again = useCallback(() => {
    setRead('reading');
    setAsked((count) => count + 1);
  }, []);
  return { read: wanted === null ? 'off' : read, again };
}
