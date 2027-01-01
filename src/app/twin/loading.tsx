import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

const CARD = 'terminal-panel rounded-panel p-[16px]';
const bar = (size: string) => <span className={`block ${size} ${SKELETON}`} />;

/**
 * How you trade while it loads, as desk-twin-b-v3.html draws it: its name is said from the first moment, over
 * grey outlines in the page's own shape (the gap and its scale, then attention and signals). The page draws the
 * app's header, so this keeps only its height and the logo, as src/app/loading.tsx does.
 */
export default function TwinLoading() {
  return (
    <RailRoom testId="twin-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] lg:max-w-[1160px]">
          <PageHeader title="How you trade" sub="Learned from what you watch and practise" backHref="/" />
          <p role="status" className="sr-only">Loading the page</p>
          <div aria-hidden className="grid gap-[12px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
            <div className={`${CARD} grid gap-[8px]`}>
              {bar('h-[12px] w-[60%]')}
              {bar('h-[38px] w-[40%]')}
              {bar('h-[16px] w-[30%]')}
              {bar('h-[12px] w-[50%]')}
              {bar('mt-[8px] h-[8px] w-full')}
              {bar('h-[12px] w-[70%]')}
              {bar('mt-[8px] h-[40px] w-full')}
            </div>
            <div className="grid gap-[12px]">
              <div className={`${CARD} grid gap-[8px]`}>
                {bar('h-[20px] w-[60%]')}
                {bar('h-[8px] w-full')}
                {bar('h-[12px] w-[80%]')}
              </div>
              <div className={`${CARD} grid gap-[12px]`}>
                {bar('h-[20px] w-[50%]')}
                {[0, 1].map((row) => <span key={row} className={`block h-[30px] w-full ${SKELETON}`} />)}
              </div>
            </div>
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
