import { useEffect, useState } from 'react';
import type { AwardChanges } from '@/lib/award-changes';
import { awardIdOf } from '@/lib/award-money';
import { requestPortfolioJson } from '@/lib/request-portfolio-json';

export type AwardChangesRead = { status: 'none' | 'reading' } | { status: 'failed'; again: () => void } | { status: 'read'; list: AwardChanges };

/** An opened contract's changes. 'none' where its link is not to one contract's record, so there is nothing to ask. */
export function useAwardChanges(url: string): AwardChangesRead {
  const id = awardIdOf(url);
  const [read, setRead] = useState<{ id: string; list: AwardChanges | null } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    let here = true;
    void requestPortfolioJson<{ changes?: AwardChanges | null }>(`/api/gov-awards/changes?record=${encodeURIComponent(url)}`).then((answer) => {
      if (here) setRead({ id, list: answer?.changes ?? null });
    });
    return () => {
      here = false;
    };
  }, [id, url, turn]);
  if (!id) return { status: 'none' };
  // An answer for the contract opened before this one is not this one's.
  if (read?.id !== id) return { status: 'reading' };
  if (read.list) return { status: 'read', list: read.list };
  return { status: 'failed', again: () => { setRead(null); setTurn((last) => last + 1); } };
}
