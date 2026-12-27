import { ChartOutline, TilesOutline } from '@/components/ScreenKitCharts';
import { EconomyOutline, OUTLINE_CARD } from '@/components/economy/EconomyOutline';
import { SKELETON } from '@/components/phone/Figure';

/**
 * Australian Economy while it loads, as explore-economy-v3.html frame 4 draws it: grey outlines of the lead card and the
 * first tiles. It sits beside the list page alone, so an opened figure does not show it, and the Chart Pack has its own.
 */
export default function EconomyLoading() {
  return (
    <EconomyOutline testId="economy-loading" title="Australian Economy" sub="Official figures · ABS and RBA" backHref="/">
      <div className={OUTLINE_CARD}>
        <span className={`block h-[20px] w-[70%] ${SKELETON}`} />
        <span className={`block h-[14px] w-1/2 ${SKELETON}`} />
        <span className={`block h-[38px] w-[30%] ${SKELETON}`} />
        <ChartOutline />
        <span className={`block h-[20px] w-[60%] ${SKELETON}`} />
      </div>
      <div className={OUTLINE_CARD}>
        <span className={`block h-[20px] w-2/5 ${SKELETON}`} />
        <TilesOutline count={4} />
      </div>
    </EconomyOutline>
  );
}
