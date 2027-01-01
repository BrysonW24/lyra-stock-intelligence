import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

const CARD = 'terminal-panel rounded-panel p-[16px] grid gap-[12px]';

/**
 * Compare names while it loads, as explore-comparison-v3.html draws it: the page's name from the first moment, over
 * grey outlines in the page's own shape, which are the field, two names, the chart and the table. The page draws the
 * app's header, so this keeps only its height and the logo, as src/app/loading.tsx does.
 */
export default function ComparisonLoading() {
  return (
    <RailRoom testId="comparison-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] xl:max-w-[1160px]">
          <PageHeader title="Compare names" sub="Up to six names, side by side" backHref="/" />
          <p role="status" className="sr-only">Loading the page</p>
          <div aria-hidden className="grid gap-[8px]">
            <span className={`block h-[20px] w-[30%] ${SKELETON}`} />
            <span className={`block h-[48px] w-full ${SKELETON}`} />
          </div>
          <div aria-hidden className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
            <div className="grid gap-[12px]">
              <div data-outline="names" className={CARD}>
                <span className={`block h-[44px] w-full ${SKELETON}`} />
                <span className={`block h-[44px] w-full ${SKELETON}`} />
              </div>
              <div data-outline="chart" className={CARD}>
                <span className={`block h-[16px] w-1/2 ${SKELETON}`} />
                <span className={`block h-[40px] w-3/5 ${SKELETON}`} />
                <span className={`block h-[176px] w-full ${SKELETON}`} />
              </div>
            </div>
            <div data-outline="table" className={CARD}>
              {[0, 1, 2, 3].map((row) => (
                <span key={row} className={`block h-[24px] w-full ${SKELETON}`} />
              ))}
            </div>
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
