'use client';

import { Action } from '@/components/ScreenKit';
import { HandsOver } from '@/components/HandsOver';
import { openLauncher, type CardAsk } from '@/lib/launcher-events';

/**
 * Watch and Ask, the page's two next steps. Watch opens the price level form with this company filled in: nothing is
 * saved until the reader saves it there. Ask opens with the one question. The company goes by hand-over and by event,
 * never in a web address, as it may be one the reader holds.
 */
export function InTheNewsActions({ symbol, ask }: { symbol: string; ask: CardAsk | null }) {
  return (
    <div data-stack className={`grid gap-[8px] ${ask ? 'grid-cols-2' : ''}`}>
      <HandsOver to="price-level" symbol={symbol}>
        <Action wide href="/watchlist#watch-rule">Watch</Action>
      </HandsOver>
      {ask ? <Action quiet wide onClick={() => openLauncher('chat', ask)}>Ask</Action> : null}
    </div>
  );
}
