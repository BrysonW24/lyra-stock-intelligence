'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { LOADING_PATIENCE_MS } from '@/components/LoadingWatchdog';
import { Action, ICON, Notice } from '@/components/ScreenKit';

/** The PIN is being checked, or it was right and the next page is on its way. */
export type SignInStage = 'checking' | 'opening';

/**
 * Sign in, from the press until the next page shows. The next page may be Home, setup or the page Sign in was pressed
 * on, so it is not named. After the wait every loading screen gives, it says so and offers another try.
 */
export function SignInWaiting({ stage, onTryAgain }: { stage: SignInStage; onTryAgain: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), LOADING_PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div data-testid="sign-in-waiting" className="grid gap-4">
      <p role="status" className="flex min-h-[120px] items-center justify-center gap-[8px] text-body font-semibold text-ink">
        <Loader2 aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 motion-safe:animate-spin" />
        {stage === 'checking' ? 'Checking your PIN' : 'You are signed in, opening Lyra'}
      </p>
      {slow && (
        <>
          <Notice headline="Taking longer than usual." />
          <Action block onClick={onTryAgain}>Try again</Action>
        </>
      )}
    </div>
  );
}
