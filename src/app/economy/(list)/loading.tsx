import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { ChartOutline, TilesOutline } from '@/components/ScreenKitCharts';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

const CARD = 'terminal-panel grid min-w-0 gap-[12px] rounded-panel p-[16px]';

/**
 * Australian Economy while it loads, as explore-economy-v3.html frame 4 draws it: its name is said from the first
 * moment, over grey outlines of the lead card and the first tiles. The page draws the app's header, so this keeps only
 * its height and the logo, as src/app/loading.tsx does. It sits beside the list page alone, so an opened figure and the
 * Chart Pack do not show it.
 */
export default function EconomyLoading() {
  return (
    <RailRoom testId="economy-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div className="mx-auto max-w-[1160px] space-y-[12px]">
          <PageHeader title="Australian Economy" sub="Official figures · ABS and RBA" backHref="/" />
          <p role="status" className="sr-only">Loading the page</p>
          <div aria-hidden className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
            <div className={CARD}>
              <span className={`block h-[20px] w-[70%] ${SKELETON}`} />
              <span className={`block h-[14px] w-1/2 ${SKELETON}`} />
              <span className={`block h-[38px] w-[30%] ${SKELETON}`} />
              <ChartOutline />
              <span className={`block h-[20px] w-[60%] ${SKELETON}`} />
            </div>
            <div className={CARD}>
              <span className={`block h-[20px] w-2/5 ${SKELETON}`} />
              <TilesOutline count={4} />
            </div>
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
