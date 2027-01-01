import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

const CARD = 'terminal-panel grid min-w-0 gap-[12px] rounded-panel p-[16px]';

/**
 * Stored data while it loads, as explore-data-v3.html draws it: its name, then grey outlines of the four tables to pick
 * from, the line of days and the rows. The page draws the app's header, so this keeps only its height and the logo, as
 * src/app/loading.tsx does.
 */
export default function StoredDataLoading() {
  return (
    <RailRoom testId="stored-data-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-3xl space-y-3 xl:max-w-none">
          <PageHeader title="Stored data" sub="What Lyra keeps, and how fresh" backHref="/" />
          <p role="status" className="sr-only">Loading the page</p>
          <span aria-hidden data-skeleton className={`block h-11 w-full ${SKELETON}`} />
          <div aria-hidden className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
            <div className={`${CARD} xl:col-start-2`}>
              <span data-skeleton className={`block h-[20px] w-[70%] ${SKELETON}`} />
              <span className={`block h-[12px] w-[45%] ${SKELETON}`} />
              <span className={`block h-[28px] w-full ${SKELETON}`} />
              <span className={`block h-[12px] w-[90%] ${SKELETON}`} />
            </div>
            <div className={`${CARD} xl:col-start-1 xl:row-start-1`}>
              {[0, 1, 2, 3].map((row) => (
                <div key={row} data-skeleton className="flex gap-[8px]">
                  <span className={`block h-[36px] w-[36px] shrink-0 ${SKELETON}`} />
                  <span className={`block h-[36px] w-full ${SKELETON}`} />
                </div>
              ))}
            </div>
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
