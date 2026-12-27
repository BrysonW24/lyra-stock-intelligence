import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { kitChipClass, kitChipOnClass } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { RELEASES } from '@/lib/version';

const CARD = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';
const CHIP = 'inline-flex min-h-11 items-center rounded-full px-4 text-sm';
const bar = (size: string) => <span className={`block ${size} ${SKELETON}`} />;

/**
 * What's New while it loads, as learn-whats-new-v3.html draws it: its name, the count and the three chips from the first
 * moment, over grey outlines of the newest update and of updates a week, side by side on a laptop as the page has them.
 * The chips cannot be pressed yet, so they are drawn and not read out. The page draws the app's header, so this keeps
 * only its height and the logo, as src/app/loading.tsx does.
 */
export default function WhatsNewLoading() {
  return (
    <RailRoom testId="whats-new-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div className="mx-auto w-full max-w-2xl space-y-3 xl:max-w-[1160px]">
          <PageHeader title="What's New" sub={`${RELEASES.length.toLocaleString('en-AU')} updates so far`} backHref="/education" />
          <p role="status" className="sr-only">Loading the page</p>
          <div aria-hidden className="flex flex-wrap gap-2">
            <span className={`${CHIP} ${kitChipOnClass}`}>Updates</span>
            <span className={`${CHIP} ${kitChipClass}`}>Ideas</span>
            <span className={`${CHIP} ${kitChipClass}`}>Scout</span>
          </div>
          <LoadingWatchdog />
          <div aria-hidden className="grid grid-cols-[minmax(0,1fr)] gap-[12px] xl:grid-cols-2 xl:items-start">
            <div className={CARD}>
              {bar('h-[12px] w-2/5')}
              {bar('h-[50px] w-[90%]')}
              {bar('h-[20px] w-full')}
              {bar('h-[20px] w-full')}
              {bar('h-[20px] w-4/5')}
            </div>
            <div className={CARD}>
              {bar('h-[20px] w-2/5')}
              {bar('h-[96px] w-full')}
            </div>
          </div>
        </div>
      </main>
    </RailRoom>
  );
}
