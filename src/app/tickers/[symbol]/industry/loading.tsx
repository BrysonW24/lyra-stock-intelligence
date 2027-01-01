import { BrandLogo } from '@/components/BrandLogo';
import { DemoConversionCta } from '@/components/DemoConversionCta';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { SKELETON } from '@/components/phone/Figure';
import { AgainstIndustryPageLoading } from '@/components/tickers/AgainstIndustry';
import { AgainstIndustryHead } from '@/components/tickers/AgainstIndustryHead';
import { lookingAroundNow } from '@/lib/looking-around-server';

/** The comparison while it loads: its head and its first card where the page puts them, in place of the stock page's own frame. */
export default async function IndustryLoadingPage() {
  return (
    <RailRoom testId="industry-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <DemoConversionCta start={await lookingAroundNow()} />
        <div data-follows-text className="mx-auto grid w-full max-w-3xl gap-[12px] xl:max-w-[1160px]">
          <AgainstIndustryHead />
          <AgainstIndustryPageLoading />
          <p role="status" className="sr-only">Loading the comparison</p>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
