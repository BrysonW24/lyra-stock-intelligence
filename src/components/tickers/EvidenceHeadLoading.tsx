'use client';

import { useParams } from 'next/navigation';
import { EvidenceHead } from './EvidenceHead';

/** The head while the page loads: whose page it is, read from the address. */
export function EvidenceHeadLoading() {
  return <EvidenceHead symbol={decodeURIComponent(useParams<{ symbol?: string }>()?.symbol ?? '').toUpperCase()} />;
}
