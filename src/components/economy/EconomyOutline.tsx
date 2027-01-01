import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

/** A card of grey shapes. */
export const OUTLINE_CARD = 'terminal-panel grid min-w-0 gap-[12px] rounded-panel p-[16px]';

/**
 * An economy screen while it loads: its name is said from the first moment, over grey outlines of its cards. The page
 * draws the app's header, so this keeps only its height and the logo, as src/app/loading.tsx does. Two columns from 1280,
 * the wide one first.
 */
export function EconomyOutline({ testId, title, sub, backHref, children }: { testId: string; title: string; sub: string; backHref: string; children: ReactNode }) {
  return (
    <RailRoom testId={testId} className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden className={`block h-11 flex-1 ${SKELETON}`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">
        <div data-follows-text className="mx-auto max-w-[1160px] space-y-[12px]">
          <PageHeader title={title} sub={sub} backHref={backHref} />
          <p role="status" className="sr-only">Loading the page</p>
          <div aria-hidden className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
            {children}
          </div>
          <LoadingWatchdog />
        </div>
      </main>
    </RailRoom>
  );
}
