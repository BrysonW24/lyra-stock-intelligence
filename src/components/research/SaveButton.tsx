'use client';

import { useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { Action, ICON } from '@/components/ScreenKit';
import { isSaved, QUEUE_EVENT, toggleSave, type SavedKind } from '@/lib/research-queue';

interface SaveButtonProps {
  symbol: string;
  kind?: SavedKind;
  label?: string;
  score?: number;
  price?: number;
  /** The exchange day the price is from, whether that session had finished, and the close the score counts to. */
  priceDay?: string | null;
  priceFinal?: boolean;
  scoreDay?: string | null;
}

/** Why the button did not change, by what is still true. */
export const notStoredWords = (saved: boolean) => (saved ? 'This is still saved, so try again.' : 'This was not saved, so try again.');

/**
 * Save-to-research-queue toggle. Snapshots the current score + price so the queue can show
 * what changed since you saved it. Listens for the queue event so every Save button + the
 * queue stay in sync within the tab. It is the kit's quiet toggle (mockups/ticker-more.html): the words
 * stay as they are, and saved is said by the pressed look, the tick in the bookmark and aria-pressed.
 */
export function SaveButton({ symbol, kind = 'ticker', label, score, price, priceDay, priceFinal, scoreDay }: SaveButtonProps) {
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const sync = () => {
      setSaved(isSaved(symbol));
      setFailed(false);
    };
    sync();
    window.addEventListener(QUEUE_EVENT, sync);
    // Another tab changed it.
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(QUEUE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [symbol]);

  const onClick = () => {
    const now = toggleSave({
      symbol, kind, label, savedScore: score, savedPrice: price, savedAt: new Date().toISOString(),
      ...(priceDay ? { savedPriceDay: priceDay, savedPriceFinal: priceFinal } : {}),
      ...(scoreDay ? { savedScoreDay: scoreDay } : {}),
    }, !saved);
    setSaved(now);
    // Not what was asked for: it was not stored, and the button keeps saying what is.
    setFailed(now === saved);
  };

  const Icon = saved ? BookmarkCheck : Bookmark;
  return (
    <>
      <Action pressed={saved} onClick={onClick}>
        <Icon aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
        {kind === 'ticker' ? 'Save for research' : 'Save'}
      </Action>
      {failed ? <p role="alert" className="order-last basis-full text-sm text-negative">{notStoredWords(saved)}</p> : null}
    </>
  );
}
