import { AppShell } from '@/components/AppShell';
import { DataUnavailable } from '@/components/DataUnavailable';
import { NoGoalYet } from '@/components/goal/NoGoal';
import { YourLimits } from '@/components/goal/YourLimits';
import { SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { getUserConstraints } from '@/lib/ai/user-context';
import { getDashboardData } from '@/lib/data';
import { holdingsPriceLines } from '@/lib/goal-picture-cards';
import { nameShares } from '@/lib/goal-pictures';
import { readSavedGoal } from '@/lib/goal-saved';
import { howItWorks } from '@/lib/how-it-works-links';
import { bookTotals } from '@/lib/portfolio-totals';
import { oneNameLimit } from '@/lib/size-limit';

export const metadata = { title: 'Your limits' };
export const dynamic = 'force-dynamic';

/** Both limits on one page, each with where the reader is today (goal-everything-v3.html, frame 5). Kept with an account only. */
export default async function YourLimitsPage() {
  // Null is an account with nothing saved yet, which is not the same as one that could not be read.
  const [data, saved, money] = await Promise.all([getDashboardData(), readSavedGoal(), getUserConstraints().catch(() => 'failed' as const)]);
  const constraints = money === 'failed' ? null : money;
  const own = data.mode === 'supabase' && saved.state !== 'signed_out';
  const book = own && !data.unavailable ? bookTotals(data.portfolio, constraints?.baseCurrency ?? null, 0, data.fx ?? null) : null;
  // A share of what they hold, as Portfolio's own flag counts it: cash is not in it.
  const shares = book ? nameShares(book.valued) : [];
  const priced = book ? holdingsPriceLines(book.valued.map(({ holding }) => holding), data.fx ?? null) : [];
  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[16px] pb-28 text-ink lg:max-w-[1160px] xl:pb-6">
        <PageHeader title="Your limits" sub="Lyra flags these and never trades" backFallback="/goal" />
        {!own ? (
          <section className="terminal-panel rounded-panel">
            {data.mode === 'solo' ? (
              <NoGoalYet line="Solo keeps no limits here." button="Open your portfolio" href="/portfolio" quiet />
            ) : (
              <NoGoalYet line="Sign in to set your limits" second="A free account keeps them" button="Sign in" href="/auth/login" link={{ label: 'Create a free account', href: '/auth/signup' }} />
            )}
          </section>
        ) : !book ? (
          <DataUnavailable what="your holdings" />
        ) : (
          <>
            <YourLimits
              share={oneNameLimit(constraints?.maxPositionSizePct ?? null)}
              shareUnread={money === 'failed' || (constraints?.unread === true && !constraints.fromProfile)}
              biggest={shares[0] ?? null}
              none={data.portfolio.length > 0 ? 'Your holdings could not be counted.' : 'You hold no shares yet.'}
              holdings={data.portfolio}
              currency={book.currency}
              since={saved.state === 'saved' ? saved.goal.startDate : null}
            />
            <SourceLine lines={[...priced, ...(data.portfolio.length > 0 ? ['Past prices: Yahoo Finance'] : []), 'With a goal set, each stock page checks both'].map((text) => ({ text }))} href={howItWorks('watchlistPortfolio')} />
          </>
        )}
      </div>
    </AppShell>
  );
}
