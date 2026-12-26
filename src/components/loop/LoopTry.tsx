'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { PretendTradeSheet } from '@/components/practice/PretendTradeSheet';
import { Action } from '@/components/ScreenKit';

/**
 * The one main button on the Test an idea page: "Try it with pretend money". The first of the two taps opens the
 * pretend trade sheet main already has, and the second buys with pretend money. No real order is placed anywhere.
 * When the sheet closes the page is read again, so a trade just made moves down to Trying now. The trade keeps where
 * it came from: 'message' for this page's own idea, 'message_link' for a share a message's link opened (paper-idea.ts
 * says why the names are so). A link only names the share: neither tap is ever made for the reader.
 */
export function LoopTry({ symbol, cameFrom = 'message' }: { symbol: string; cameFrom?: 'message' | 'message_link' }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const close = () => {
    setOpen(false);
    router.refresh();
  };
  return (
    <>
      <Action wide onClick={() => setOpen(true)}>
        Try it with pretend money
      </Action>
      {/* Drawn at the page root: a frosted card would otherwise hold the fixed sheet inside itself. */}
      {open ? createPortal(<PretendTradeSheet symbol={symbol} cameFrom={cameFrom} onClose={close} />, document.body) : null}
    </>
  );
}
