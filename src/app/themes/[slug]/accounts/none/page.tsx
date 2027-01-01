import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { NoFiguresList } from '@/components/themes/ThemeAccounts';
import { getDashboardData } from '@/lib/data';
import { readThemeAccounts } from '@/lib/theme-accounts';
import { getTheme, getThemeCompanies } from '@/lib/world-radar';
import { tickerPagesFor } from '../../ticker-pages';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const theme = getTheme((await params).slug);
  return { title: theme ? `No figures here: ${theme.name}` : 'Theme' };
}

/** The theme's companies with no yearly figures, each with its reason. */
export default async function ThemeNoFiguresPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const theme = getTheme(slug);
  if (!theme) {
    notFound();
  }
  const [data, accounts] = await Promise.all([getDashboardData(), readThemeAccounts(getThemeCompanies(slug))]);
  const missing = accounts?.missing ?? [];
  const pages = await tickerPagesFor(missing.map(({ symbol }) => symbol), data);
  const count = `${missing.length} ${missing.length === 1 ? 'company' : 'companies'}`;
  return (
    <AppShell data={data}>
      <div className="space-y-[12px] pb-28 xl:pb-6">
        <PageHeader title="No figures here" sub={accounts ? `${theme.name} · ${count}` : theme.name} backHref={`/themes/${slug}/accounts`} />
        <NoFiguresList accounts={accounts} opens={new Set(missing.filter(({ symbol }) => pages[symbol] === 'scanned').map(({ symbol }) => symbol))} accountsHref={`/themes/${slug}/accounts`} />
      </div>
    </AppShell>
  );
}
