import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { Action, Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { EtfList } from '@/components/education/EtfList';
import { SKELETON } from '@/components/phone/Figure';
import { getDashboardData } from '@/lib/data';
import { readFundList } from '@/lib/market/etf-figures';
import { ETF_LIST_PAGE } from '@/lib/ways-to-invest';

export const metadata = { title: 'ETFs side by side' };
// The figures are read when the page is opened, never when the site is built.
export const dynamic = 'force-dynamic';

function Pending() {
  return (
    <div className="grid gap-[12px]">
      <p role="status" className="sr-only">Reading fund prices</p>
      <span aria-hidden className={`block h-[44px] ${SKELETON}`} />
      <span aria-hidden className={`block h-[52px] ${SKELETON}`} />
      <span aria-hidden className={`block h-[52px] ${SKELETON}`} />
      <div aria-hidden className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
        {[0, 1, 2, 3, 4, 5].map((row) => <span key={row} className={`block h-[40px] ${SKELETON}`} />)}
      </div>
    </div>
  );
}

async function Funds() {
  const list = await readFundList();
  if (list) return <EtfList list={list} />;
  return (
    <>
      <Notice kind="trouble" headline="Fund prices could not be read just now" lines={['The guides still open.']} />
      <form action={ETF_LIST_PAGE} method="get">
        <Action quiet wide type="submit">Try again</Action>
      </form>
    </>
  );
}

/** What 45 funds have returned, by kind (learn-ways-to-invest-v4.html), opened from the ETFs guide. */
export default async function EtfListPage() {
  const data = await getDashboardData();
  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)] gap-[12px] pb-28 xl:pb-6">
        <PageHeader title="ETFs side by side" sub="Past returns, by kind" backFallback="/education/ways/etfs" />
        <Suspense fallback={<Pending />}>
          <Funds />
        </Suspense>
      </div>
    </AppShell>
  );
}
