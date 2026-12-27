'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { FlaskConical } from 'lucide-react';
import { PretendTradeSheet } from '@/components/practice/PretendTradeSheet';
import { PlainRow } from '@/components/ScreenKit';
import type { PaperIdea } from '@/lib/trading/paper-idea';

/**
 * "Try it with pretend money" as a row in a card (learn-nudges-v3.html, frame 3), where `TryWithPretendMoney` is the
 * button. It opens the same sheet with the name filled in, and nothing is bought until the sheet's own button.
 */
export function TryRow({ symbol, cameFrom }: { symbol: string; cameFrom: PaperIdea['cameFrom'] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PlainRow icon={FlaskConical} group="practice" chevron name="Try it with pretend money" second={`A practice trade in ${symbol}, nothing bought`} onClick={() => setOpen(true)} />
      {/* Drawn at the page root: a frosted card would otherwise hold the fixed sheet inside itself. */}
      {open ? createPortal(<PretendTradeSheet symbol={symbol} cameFrom={cameFrom} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  );
}
