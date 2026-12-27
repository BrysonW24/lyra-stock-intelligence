'use client';

import { useEffect, useState } from 'react';
import { ListCard } from '@/components/ScreenKit';
import { AboutName } from '@/components/emerging-winner/AboutName';
import { SKELETON } from '@/components/phone/Figure';
import type { EWAbout, EWTheme } from '@/lib/emerging-winner/types';

const WAIT_MS = 12_000;

async function ask(symbol: string): Promise<EWAbout | 'unread' | null> {
  try {
    // Without the reader's session: these are public words about a company.
    const response = await fetch(`/api/company-about?name=${encodeURIComponent(symbol)}`, { credentials: 'omit', signal: AbortSignal.timeout(WAIT_MS) });
    if (!response.ok) return 'unread';
    return ((await response.json()) as { about?: EWAbout | 'unread' | null }).about ?? null;
  } catch {
    return 'unread';
  }
}

/**
 * "What it does" for a name opened from a list of hundreds, asked for when it opens: the list is not sent every company's
 * words. Its place is held while they are read, and goes when none are stored. Give it a `key` of the ticker.
 */
export function AskedAbout({ symbol, theme }: { symbol: string; theme?: EWTheme }) {
  const [about, setAbout] = useState<EWAbout | 'unread' | null | undefined>(undefined);
  useEffect(() => {
    let here = true;
    void ask(symbol).then((answer) => {
      if (here) setAbout(answer);
    });
    return () => {
      here = false;
    };
  }, [symbol]);
  if (about !== undefined) return <AboutName about={about} theme={theme} />;
  return (
    <ListCard title="What it does">
      <li aria-busy="true" className="grid gap-[8px] pb-[12px]">
        <span className="sr-only">Reading what it does</span>
        <span aria-hidden data-skeleton className={`block h-[44px] ${SKELETON}`} />
        <span aria-hidden data-skeleton className={`block h-[34px] w-[80%] ${SKELETON}`} />
      </li>
    </ListCard>
  );
}
