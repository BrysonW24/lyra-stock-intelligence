'use client';

import { Bot } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NoPracticeYet, SimplePractice } from '@/components/simple/SimplePractice';
import { SimpleSection } from '@/components/simple/SimpleSection';
import { hasPracticeOnDevice, practiceFetch } from '@/lib/practice-on-device';
import type { PaperAccountSummary } from '@/lib/trading/paper-account-store';

const READ_LIMIT_MS = 30_000;

/** "Practice trading" on Home on a site with no accounts: the trades are in this browser, so the server cannot draw them. */
export function PracticeOnDevice() {
  const [account, setAccount] = useState<PaperAccountSummary | null | 'reading' | 'none'>('reading');
  useEffect(() => {
    if (!hasPracticeOnDevice()) {
      setAccount('none');
      return;
    }
    let here = true;
    practiceFetch('/api/trading/paper-account', { signal: AbortSignal.timeout(READ_LIMIT_MS) })
      .then(async (response) => (response.ok ? ((await response.json()) as PaperAccountSummary) : null))
      .catch(() => null)
      .then((read) => {
        if (here) setAccount(read);
      });
    return () => {
      here = false;
    };
  }, []);
  // Neither a figure nor "none yet" until this device has been looked at.
  if (account === 'reading') return <SimpleSection title="Practice trading" icon={Bot} group="practice" sub="Pretend money" href="/paper-bot" linkLabel="Open practice trading" />;
  return account === 'none' ? <NoPracticeYet /> : <SimplePractice account={account} />;
}
