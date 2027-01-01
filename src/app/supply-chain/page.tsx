import { AppShell } from '@/components/AppShell';
import { SupplyChainGraph } from '@/components/supply-chain/SupplyChainGraph';
import { getDashboardData } from '@/lib/data';

export const metadata = { title: 'Supply chains' };

/**
 * explore-supply-chain-v3.html: a theme's chain from demand down to the bottleneck, and who sits at its tightest link,
 * beside each other on a laptop. A link can name the
 * theme to open on: /supply-chain?theme=power-grid (Small Caps, See its value chain; Back from a link).
 */
export default async function SupplyChainPage({ searchParams }: { searchParams?: Promise<{ theme?: string }> }) {
  const data = await getDashboardData();
  const { theme } = (await searchParams) ?? {};

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:max-w-none xl:pb-6">
        <SupplyChainGraph initialSlug={theme} />
      </div>
    </AppShell>
  );
}
