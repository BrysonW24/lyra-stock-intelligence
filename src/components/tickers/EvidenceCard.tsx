import { Notice, PlainRow } from '@/components/ScreenKit';
import { SKELETON } from '@/components/phone/Figure';
import { TryAgain } from '@/components/TryAgain';
import type { Evidence } from '@/lib/research/evidence';
import { CompanyCard } from './CompanyCard';
import { PointsRead } from './EvidenceSquares';
import { CARD_TITLE, HORIZON, evidenceHref, missingLine } from './evidence-words';

/** The card's place while the evidence is read, at the card's own height. */
export function EvidenceLoading() {
  return (
    <CompanyCard title={CARD_TITLE} busy>
      <span role="status" className="sr-only">Counting what was read</span>
      {['h-[112px]', 'h-[42px] w-[90%] lg:h-[21px]', 'h-[64px]'].map((size) => <span key={size} aria-hidden data-skeleton className={`block ${SKELETON} ${size}`} />)}
    </CompanyCard>
  );
}

/** The store did not answer, which is not the same as nothing having been read. */
export function EvidenceUnread() {
  return (
    <>
      <Notice kind="trouble" headline="The evidence did not load." lines={['No place is shown without it.']} />
      <TryAgain />
    </>
  );
}

/** "How much Lyra has read" on a stock's page: the points for six months, what is missing, and the way to all nine. */
export function EvidenceCard({ evidence }: { evidence: Evidence }) {
  const six = evidence.horizons['six-month'];
  return (
    <CompanyCard title={CARD_TITLE}>
      <PointsRead label={HORIZON['six-month'].under} points={six.points} />
      <p className="text-sub text-ink-2">{missingLine(six)}</p>
      <ul className="-mx-[16px] -mb-[16px] border-t border-line px-[16px]">
        <PlainRow tall chevron name="See all nine" second="Each with its source and date" href={evidenceHref(evidence.symbol)} />
      </ul>
    </CompanyCard>
  );
}
