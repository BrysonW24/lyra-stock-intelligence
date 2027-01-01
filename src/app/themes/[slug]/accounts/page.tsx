import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { AccountsLoading, AccountsRead } from '@/components/themes/ThemeAccounts';
import { getDashboardData } from '@/lib/data';
import { getThemeFacts } from '@/lib/theme-facts';
import { getTheme, getThemeCompanies } from '@/lib/world-radar';

/** What is kept changes through the day, so it is never the copy from when the app was built. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const theme = getTheme((await params).slug);
  return { title: theme ? `By their own accounts: ${theme.name}` : 'Theme' };
}

/** A theme by its companies' own accounts. Opening it asks SEC nothing. */
export default async function ThemeAccountsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const theme = getTheme(slug);
  if (!theme) {
    notFound();
  }
  // The page that lists the companies, and the row that opens this one: the longer idea, where a theme opens on its ten parts.
  const themeHref = getThemeFacts(slug) ? `/themes/${slug}/idea` : `/themes/${slug}`;
  return (
    <AppShell data={await getDashboardData()}>
      <div className="space-y-[12px] pb-28 xl:pb-6">
        <PageHeader title={theme.name} sub="By their own accounts" backHref={themeHref} />
        <Suspense fallback={<AccountsLoading />}>
          <AccountsRead slug={slug} companies={getThemeCompanies(slug)} themeHref={themeHref} />
        </Suspense>
      </div>
    </AppShell>
  );
}
