'use client';

import { useState } from 'react';
import { ProofCard, ProofFailed, shortDay } from '@/components/track-record/ProofCard';
import { ProofIdeas } from '@/components/track-record/ProofIdeas';
import type { PicksProof } from '@/lib/picks-proof';
import type { ScoreTest } from '@/lib/score-test';

/** One state of the card, and the list its last row opens. `failed` starts as a read that failed, and Try again draws the card, as a read that works does. `at` keeps the days still. */
export function ProofSample({ proof, at, failed = false, list = false, test }: { proof: PicksProof; at: string; failed?: boolean; list?: boolean; test?: ScoreTest }) {
  const [open, setOpen] = useState(list);
  const [unread, setUnread] = useState(failed);
  if (unread) return <ProofFailed trying={false} onRetry={() => setUnread(false)} />;
  const now = new Date(at);
  return open ? <ProofIdeas proof={proof} now={now} measured={`Measured ${shortDay(at.slice(0, 10))}`} onBack={() => setOpen(false)} /> : <ProofCard proof={proof} test={test} now={now} onOpen={() => setOpen(true)} />;
}
