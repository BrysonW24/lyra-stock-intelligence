import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { PickCardWaiting } from '@/components/plan/PickList';

/**
 * Plan a trade while it loads, as desk-plan-b-v3.html draws it: its name is said from the first moment, over the
 * ticker box, the reader's own names as three grey outlines and the row for the rest. The page draws the app's
 * header, so this keeps only its height and the logo, as src/app/loading.tsx does.
 */
export default function PlanLoading() {
  return (
    <RailRoom testId="plan-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-2xl space-y-3">
          <PageHeader title="Plan a trade" sub="Sizing from your own numbers" backHref="/" />
          <p role="status" className="sr-only">Loading the page</p>
          <span aria-hidden className={`block h-[46px] w-full ${SKELETON}`} />
          <PickCardWaiting title="Your names" />
          <div aria-hidden className="terminal-panel flex min-h-[52px] items-center rounded-panel px-[16px]">
            <span className={`block h-[16px] w-[60%] ${SKELETON}`} />
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
