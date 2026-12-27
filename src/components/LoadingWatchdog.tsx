'use client';

import { RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { KeepBar } from '@/components/FrameBar';
import { Action, ICON, Notice } from '@/components/ScreenKit';

/** How long the loading screen may stay up before it offers a reload. */
export const LOADING_PATIENCE_MS = 8000;

/**
 * Sits inside the loading screen: if the page never arrives, say so and offer a reload instead of spinning for ever.
 * `line` is the screen's own words while the wait is short ("Loading the page"). The notice takes their place.
 */
export function LoadingWatchdog({ line }: { line?: string } = {}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), LOADING_PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!slow) {
    return (
      <>
        <KeepBar />
        {line ? <p role="status" className="text-xs leading-[1.6] text-ink-3">{line}</p> : null}
      </>
    );
  }
  // As system-states-v3.html: the two sentences as a blue notice, and Reload as the one button, full width.
  return (
    <div className="grid gap-[12px]">
      <KeepBar />
      <Notice headline="Taking longer than usual." lines={['Lyra may have just been updated.']} />
      <Action wide onClick={() => window.location.reload()}>
        <RotateCw aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
        Reload
      </Action>
    </div>
  );
}
