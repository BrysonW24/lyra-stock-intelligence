import type { TradeReadinessVerdict } from '@/lib/ai/agents/registry';

/** What Lyra's read came to, in the reader's words. The stored states keep their own names. */
const WORDS: Record<TradeReadinessVerdict, string> = {
  paper_trade_eligible: 'Fine to practise',
  research_only: 'Research only',
  blocked_missing_evidence: 'Blocked: evidence missing',
};

/** With no read, or a state that has no words yet, it says the evidence is missing rather than print a stored name. */
export const readinessWords = (state: string | undefined) => WORDS[state as TradeReadinessVerdict] ?? 'Evidence missing';
