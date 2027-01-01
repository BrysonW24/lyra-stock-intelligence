'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Action } from '@/components/ScreenKit';

/**
 * Try again for a read the page made, behind a tab. The page is read again where it is, so the reader stays on the tab
 * they asked from. The shared TryAgain reloads the page, which opens on its first tab.
 */
export function AskAgain() {
  const router = useRouter();
  const [asking, startAsking] = useTransition();
  return <Action quiet wide disabled={asking} onClick={() => startAsking(() => router.refresh())}>{asking ? 'Trying again…' : 'Try again'}</Action>;
}
