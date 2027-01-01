import { Notice, PlainRow } from '@/components/ScreenKit';
import { SKELETON } from '@/components/phone/Figure';
import { Sentences } from '@/components/Sentences';
import { TryAgain } from '@/components/TryAgain';
import { fairValueHref } from '@/lib/fair-value/on';
import type { FairValueFailure, FairValueView } from '@/lib/fair-value/stored';
import { CompanyCard } from './CompanyCard';
import { FairValueRanges } from './FairValueRanges';
import { ADVICE, countWords, isShown, missingWords, noEstimateWords, NOT_ENOUGH, priceLabels, TITLE, workedOutWords } from './fair-value-words';

/** The card's last row, with a line over it from edge to edge. */
function OpensRow({ name, second, href }: { name: string; second?: string; href: string }) {
  return (
    <ul className="-mx-[16px] -mb-[16px] border-t border-line px-[16px]">
      <PlainRow name={name} second={second} href={href} chevron />
    </ul>
  );
}

/**
 * What the card's place shows while the figures are read: the height of the card as Lyra can fill it today. Its picture is
 * 192px with ranges from similar companies alone, and 258px once its own past has ranges too.
 */
export function FairValueLoading() {
  return (
    <CompanyCard title={TITLE} busy>
      <span role="status" className="sr-only">Working out the ranges</span>
      {['h-[20px] w-[90%]', 'h-[192px]', 'h-[30px]', 'h-[36px]', 'h-[44px]'].map((size) => <span key={size} aria-hidden data-skeleton className={`block ${SKELETON} ${size}`} />)}
    </CompanyCard>
  );
}

/** The figures could not be read just now, which is not the same as there being none. */
export function FairValueUnread({ reason = 'unread' }: { reason?: FairValueFailure }) {
  const why: Record<FairValueFailure, string> = {
    unread: 'Try again in a few minutes.',
    accounts_unread: 'Lyra could not read the yearly accounts.',
    industries_unread: 'Lyra could not check which companies share this industry.',
    shares_unread: 'Lyra could not read the share counts.',
  };
  return (
    <CompanyCard title={TITLE}>
      <Notice kind="trouble" headline="The estimate did not load." lines={[why[reason]]} />
      <TryAgain />
    </CompanyCard>
  );
}

/**
 * The latest price beside up to seven ranges on one scale (mockups/stock-fair-value-marks-v3.html), or why there is not
 * enough to say. Always several ranges and never one number, an average, a target or a reason to buy.
 */
export function FairValueCard({ view }: { view: FairValueView }) {
  const href = fairValueHref(view.value.symbol, view.basis);
  const without = noEstimateWords(view);
  if (without || !isShown(view)) {
    const lost = view.value.state === 'none' && view.value.reason === 'loss' && view.value.peers.named.length > 0;
    return (
      <CompanyCard title={TITLE}>
        <p className="text-sub text-ink-2"><Sentences headline={NOT_ENOUGH} headlineClassName="text-ink" lines={without ?? []} /></p>
        {lost ? <OpensRow name="See the similar companies" second="A table, with no range" href={href} /> : null}
      </CompanyCard>
    );
  }
  const { quote, subject } = priceLabels(view);
  const missing = missingWords(view);
  return (
    <CompanyCard title={TITLE}>
      <p className="text-sub font-semibold text-ink">{countWords(view.value.count, quote, subject)}</p>
      {view.value.count.below + view.value.count.inside + view.value.count.above > 0 &&
        Object.values(view.value.ownPast).every((line) => line.state !== 'range') && view.value.cashFlow.state !== 'range' && (
          <p className="text-small leading-[1.5] text-ink-3">
            <Sentences plain headline="All available ranges come from similar companies." lines={["The company's own history and cash flow cannot provide a range yet."]} />
          </p>
        )}
      <FairValueRanges view={view} />
      {missing.length ? <p className="text-small leading-[1.5] text-ink-3"><Sentences plain headline={missing[0]} lines={missing.slice(1)} /></p> : null}
      <p className="text-small leading-[1.5] text-ink-3">{workedOutWords(view)}</p>
      <p className="text-sub text-ink-2"><Sentences plain headline={ADVICE[0]} lines={[ADVICE[1]]} /></p>
      <OpensRow name="How this was worked out" href={href} />
    </CompanyCard>
  );
}
