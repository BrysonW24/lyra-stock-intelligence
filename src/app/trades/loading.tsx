import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { TradesWaiting } from '@/components/trades/TradesCard';

/**
 * The Trade log while it loads, as trades-log-v3.html draws it: its name is said from the first moment, over the
 * chart card's outline and three rows'. The page draws the app's header, so this keeps only its height and the logo,
 * as src/app/loading.tsx does.
 */
export default function TradesLoading() {
  return (
    <RailRoom testId="trades-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-2xl space-y-3 lg:max-w-[1160px]">
          <PageHeader title="Trade log" backHref="/portfolio" />
          <TradesWaiting />
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
