import { CHART_PACK } from '@/lib/economy/chart-pack-map';

export const externalClass = 'inline-flex min-h-11 items-center gap-1 text-sub font-medium text-blue-info underline underline-offset-2';

/**
 * The five groups of explore-economy-v3.html. Underemployment and participation are figures in
 * Unemployment's detail, and the contributions to growth in GDP growth's: one tap deeper.
 */
export const GROUPS = [
  { title: 'Rates and prices', ids: ['cashRate', 'cpi', 'bondYield10', 'homeLoanRate'] },
  { title: 'Growth', ids: ['gdp', 'gdpPerCapita', 'productivity', 'creditGrowth'] },
  { title: 'Jobs and pay', ids: ['unemployment', 'jobsGrowth', 'wages', 'realWages'] },
  { title: 'Households', ids: ['savingRatio', 'housePrices'] },
  { title: 'Trade and the dollar', ids: ['dollar', 'commodityPrices', 'termsOfTrade', 'currentAccount'] },
];

/**
 * Where a series sits in the RBA Chart Pack (chart-pack-map.ts): the chart that Lyra draws it in,
 * its section, and how many of that section's charts Lyra draws, for "In the Chart Pack".
 */
export function packPlace(id: string) {
  for (const section of CHART_PACK) {
    const chart = section.charts.find((c) => c.drawn.includes(id));
    if (chart) return { slug: section.slug, section: section.title, chart: chart.title, drawn: section.charts.filter((c) => c.drawn.length > 0).length };
  }
  return undefined;
}
