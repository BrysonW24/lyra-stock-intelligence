import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ICON, Tag } from '@/components/ScreenKit';
import { TickerLogo } from '@/components/TickerLogo';
import { questionHref } from '@/components/research/question-words';
import { tickerNow, type ResearchQuestion } from '@/lib/research-questions';
import type { DashboardData } from '@/types/scanner';

/** Where the evidence is from, one sentence to a line. Solo keeps no filings or headlines, so it names neither. */
export const sourcesFor = (mode: DashboardData['mode']) => [
  { text: mode === 'solo' ? 'Scores worked out from daily prices.' : 'SEC filings, headlines and scores Lyra stored.' },
  { text: 'Saved on this device.' },
];

/** A question as a row: the company's logo, the words, and what is new. */
export function QuestionRow({ item, second, tag }: { item: ResearchQuestion; second?: string; tag?: { label: string; kind?: 'info' | 'good' } }) {
  const symbol = tickerNow(item.symbol) ?? item.symbol;
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={questionHref(item.id)} prefetch={false} className="flex min-h-[52px] items-center gap-[12px] py-[12px] hover:text-blue-info">
        <TickerLogo symbol={symbol} companyName={item.company} size={36} drawn />
        <span className="min-w-0 flex-1">
          <span className="sr-only">{`${symbol}: `}</span>
          <span className="block break-words text-body text-ink">{item.question}</span>
          {second ? <span className="block text-small text-ink-3">{second}</span> : null}
          {tag ? <span className="mt-[6px] block"><Tag kind={tag.kind}>{tag.label}</Tag></span> : null}
        </span>
        <ChevronRight aria-hidden size={ICON.small} className="shrink-0 text-ink-3" />
      </Link>
    </li>
  );
}
