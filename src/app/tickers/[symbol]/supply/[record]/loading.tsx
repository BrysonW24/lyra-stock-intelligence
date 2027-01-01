import { BrandLogo } from '@/components/BrandLogo';
import { DemoConversionCta } from '@/components/DemoConversionCta';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { SKELETON } from '@/components/phone/Figure';
import { SupplyRecordHead } from '@/components/tickers/SupplyRecordHead';
import { lookingAroundNow } from '@/lib/looking-around-server';

/** A supply record while it loads: its head and its card's shape, in place of the stock page's own frame. */
export default async function SupplyRecordLoading() {
  return (
    <RailRoom testId="supply-record-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <DemoConversionCta start={await lookingAroundNow()} />
        <div data-follows-text className="mx-auto max-w-3xl space-y-3">
          <SupplyRecordHead />
          <div aria-hidden className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
            <span className={`block h-[20px] w-1/3 ${SKELETON}`} />
            <span className={`block h-[64px] ${SKELETON}`} />
            <span className={`block h-[44px] ${SKELETON}`} />
          </div>
          <p role="status" className="sr-only">Loading the record</p>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
