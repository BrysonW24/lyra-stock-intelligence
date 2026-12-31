import { cache } from 'react';
import { readEvidence } from '@/lib/research/evidence-read';
import { CompanyCard } from './CompanyCard';
import { EvidenceCard, EvidenceUnread } from './EvidenceCard';
import { CARD_TITLE } from './evidence-words';

export const readEvidenceOnce = cache(readEvidence);

/** The card on the stock page. A name that was not among the companies assessed has none. */
export async function EvidenceOnPage({ symbol }: { symbol: string }) {
  const evidence = await readEvidenceOnce(symbol);
  if (evidence === 'unread') return <CompanyCard title={CARD_TITLE}><EvidenceUnread /></CompanyCard>;
  return evidence ? <EvidenceCard evidence={evidence} /> : null;
}
