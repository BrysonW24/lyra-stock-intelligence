import { TilesOutline } from '@/components/ScreenKitCharts';
import { EconomyOutline, OUTLINE_CARD } from '@/components/economy/EconomyOutline';
import { SKELETON } from '@/components/phone/Figure';
import { CHART_PACK_EDITION } from '@/lib/economy/chart-pack-map';
import { dateWords } from '@/lib/economy/release-dates';

/**
 * The Chart Pack while it loads, as economy-chart-pack-v3.html frame 4 draws it: its name and the edition, over grey
 * outlines of the count with its bar and of the first tiles.
 */
export default function ChartPackLoading() {
  return (
    <EconomyOutline testId="chart-pack-loading" title="Chart Pack" sub={`RBA · released ${dateWords(CHART_PACK_EDITION.released)}`} backHref="/economy">
      <div className={OUTLINE_CARD}>
        <span className={`block h-[14px] w-2/5 ${SKELETON}`} />
        <span className={`block h-[38px] w-1/2 ${SKELETON}`} />
        <span className={`block h-[8px] w-full ${SKELETON}`} />
        <span className={`block h-[44px] w-full ${SKELETON}`} />
      </div>
      <div className={OUTLINE_CARD}>
        <span className={`block h-[20px] w-2/5 ${SKELETON}`} />
        <TilesOutline count={4} />
      </div>
    </EconomyOutline>
  );
}
