import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { AccountGoalRow, GoalRowPending } from '@/components/account/GoalRow';
import { AccountHub } from '@/components/account/AccountHub';
import { issuesAreOn } from '@/lib/feedback';
import { parseViewMode, VIEW_MODE_COOKIE } from '@/lib/view-mode';

// The tab says what the page says, on Solo too.
export const metadata = { title: 'Account' };

export default async function AccountPage() {
  const jar = await cookies();
  // Solo keeps no goal, so Account has no row for one.
  const solo = !(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const goal = solo ? null : (
    <Suspense fallback={<GoalRowPending />}>
      <AccountGoalRow />
    </Suspense>
  );
  return <AccountHub yourFeedback={issuesAreOn()} viewMode={parseViewMode(jar.get(VIEW_MODE_COOKIE)?.value)} goal={goal} />;
}
