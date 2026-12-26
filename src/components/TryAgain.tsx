'use client';

import { Action, TextAction } from '@/components/ScreenKit';

const ask = () => window.location.reload();

/**
 * The kit's Try again for a failed read: reloads the page, so the read is asked again. Full width under the words that
 * say so, or `small` at the end of a card's header: plain words there, as Home's other cards have, since a button with
 * an edge folds the card's name on a narrow phone and the card then grows when its figures arrive.
 */
export function TryAgain({ small = false }: { small?: boolean }) {
  return small ? <TextAction label="Try again" onClick={ask} /> : <Action quiet wide onClick={ask}>Try again</Action>;
}
