import { AppShell } from '@/components/AppShell';
import { DataUnavailable } from '@/components/DataUnavailable';
import { PageHeader } from '@/components/ScreenKitForms';
import { GoalSetup } from '@/components/goal/GoalSetup';
import { NoAccountGoal } from '@/components/goal/NoGoal';
import { CURRENCIES } from '@/lib/account';
import { getUserConstraints } from '@/lib/ai/user-context';
import { getDashboardData } from '@/lib/data';
import { goalNow, moneyUnread } from '@/lib/goal-now';
import { readSavedGoal } from '@/lib/goal-saved';
import { draftFrom, EMPTY_DRAFT, type GoalStart } from '@/lib/goal-setup';
import { localDayIso } from '@/lib/local-day';

export const metadata = { title: 'Set a goal' };
export const dynamic = 'force-dynamic';

/** goal-setup-v3.html: what the reader is aiming for, and the growth it needs. */
export default async function SetGoalPage() {
  const [data, saved, constraints] = await Promise.all([getDashboardData(), readSavedGoal(), getUserConstraints().catch(() => null)]);
  const currency = constraints?.baseCurrency ?? null;
  const goal = saved.state === 'saved' ? saved.goal : null;
  /** What the boxes open on in one currency. */
  const startIn = (code: string): GoalStart => {
    const now = goalNow(data.portfolio, { ...constraints, baseCurrency: code }, data.fx ?? null);
    // What they have now, when it is all in this currency and all of it was read. Holdings with none counted and no cash add up to nothing, which is not what they have.
    const haveNow = data.unavailable || now.currency !== code || (now.uncounted && now.amount === 0) ? null : now;
    const filled = haveNow && !haveNow.empty ? haveNow : null;
    return {
      initial: draftFrom({ goal, currency: code, haveNow, monthly: constraints?.monthlyContribution ?? null, figure: constraints?.goalTargetAmount ?? null }),
      // As on Home: a cash balance never saved is not a saved 0, so the figure is shares alone and says so.
      haveNowNote: [filled?.cashUnknown && 'Shares only: no cash balance is saved.', filled?.note].filter(Boolean).join(' ') || null,
      haveNowFrom: filled?.prices ?? null,
    };
  };
  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[16px] pb-28 text-ink lg:max-w-[1160px] xl:pb-6">
        <PageHeader title="Set a goal" sub="Optional, and you can change it any time" backHref="/" />
        {saved.state === 'signed_out' || data.mode !== 'supabase' ? (
          <NoAccountGoal solo={data.mode === 'solo'} />
        ) : saved.state === 'unread' ? (
          <DataUnavailable what="your goal" />
        ) : constraints?.unread || moneyUnread(saved, currency) ? (
          <DataUnavailable what="your cash and currency" />
        ) : currency === null ? (
          // No currency yet: the form asks for it, so a first goal is set on this one page.
          <GoalSetup initial={EMPTY_DRAFT} currency={null} starts={Object.fromEntries(CURRENCIES.map((code) => [code, startIn(code)]))} today={localDayIso(new Date())} additionDay={null} saved={false} />
        ) : (
          <GoalSetup {...startIn(currency)} currency={currency} today={localDayIso(new Date())} additionDay={goal?.additionDay ?? null} saved={goal !== null} />
        )}
      </div>
    </AppShell>
  );
}
