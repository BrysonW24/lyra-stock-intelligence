import { useEffect, useState } from 'react';
import { awardIdOf, type AwardMoney } from '@/lib/award-money';
import { requestPortfolioJson } from '@/lib/request-portfolio-json';

export type AwardMoneyRead = { status: 'none' | 'reading' } | { status: 'failed'; again: () => void } | { status: 'read'; money: AwardMoney };

/** An opened contract's own record. 'none' where its link is not to one, so there is nothing to ask. */
export function useAwardMoney(url: string): AwardMoneyRead {
  const id = awardIdOf(url);
  const [read, setRead] = useState<{ id: string; money: AwardMoney | null } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    let here = true;
    void requestPortfolioJson<{ money?: AwardMoney | null }>(`/api/gov-awards/money?record=${encodeURIComponent(url)}`).then((answer) => {
      if (here) setRead({ id, money: answer?.money ?? null });
    });
    return () => {
      here = false;
    };
  }, [id, url, turn]);
  if (!id) return { status: 'none' };
  // An answer for the contract opened before this one is not this one's.
  if (read?.id !== id) return { status: 'reading' };
  if (read.money) return { status: 'read', money: read.money };
  return { status: 'failed', again: () => { setRead(null); setTurn((last) => last + 1); } };
}
