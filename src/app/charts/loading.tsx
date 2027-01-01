import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { TilesOutline } from '@/components/ScreenKitCharts';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

const CARD = 'terminal-panel rounded-panel p-[16px]';

/**
 * Charts while it loads, as explore-charts-v3.html draws it: its name is said from the first moment, over grey
 * outlines in the page's own shape, the leading chart and then the tiles. The page draws the app's header, so
 * this keeps only its height and the logo, as src/app/loading.tsx does.
 */
export default function ChartsLoading() {
  return (
    <RailRoom testId="charts-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] xl:max-w-[1160px]">
          <PageHeader title="Charts" sub="Any series Lyra holds, drawn" backHref="/" />
          <p role="status" className="sr-only">Loading the page</p>
          <div aria-hidden className="flex gap-[8px]">
            {['w-[88px]', 'w-[96px]', 'w-[84px]', 'w-[112px]'].map((width, place) => (
              <span key={place} className={`block h-11 shrink-0 rounded-full ${width} ${SKELETON}`} />
            ))}
          </div>
          <div aria-hidden className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
            <div className={`${CARD} grid gap-[12px]`}>
              <span className={`block h-[20px] w-1/2 ${SKELETON}`} />
              <span className={`block h-[34px] w-1/3 ${SKELETON}`} />
              <span className={`block h-[200px] w-full ${SKELETON}`} />
            </div>
            <div className={`${CARD} grid gap-[12px]`}>
              <span className={`block h-[20px] w-1/2 ${SKELETON}`} />
              <TilesOutline count={4} />
            </div>
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
