import { AppShell } from '@/components/AppShell';
import { PracticeReview, type OpenGroup } from '@/components/track-record/PracticeReview';
import { getDashboardData } from '@/lib/data';

export const metadata = {
  title: 'Practice review',
  description: 'Your finished practice trades, by the reason you tried them and what you would change.',
};

/**
 * The address can name one group to open, in Lyra's own words ("Bought too soon"). It never holds a stock, a person or
 * anything the reader wrote. Their trades are read in the browser, from the signed-in person's own routes.
 */
export default async function PracticeReviewPage({ searchParams }: { searchParams: Promise<{ reason?: string | string[]; change?: string | string[] }> }) {
  const [data, { reason, change }] = await Promise.all([getDashboardData(), searchParams]);
  const open: OpenGroup = typeof change === 'string' ? { by: 'change', key: change } : typeof reason === 'string' ? { by: 'reason', key: reason } : null;
  return (
    <AppShell data={data}>
      <PracticeReview open={open} />
    </AppShell>
  );
}
