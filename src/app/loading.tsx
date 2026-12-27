import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';

/**
 * Global streaming fallback. Next renders this instantly (it is a tiny separate chunk)
 * while the requested route's server component + JS load, so navigation always shows an
 * immediate, on-brand response instead of a blank gap. Especially noticeable in dev,
 * where routes compile on demand.
 *
 * As system-states-v3.html draws it: one figure card and one list in grey outlines, under the one line "Loading the
 * page". Nothing moves. After eight seconds the watchdog's blue notice and Reload take the line's place. A page that wants its own shape adds its own
 * loading.tsx beside its page.tsx. Each page draws the app's header and tabs, so this keeps the header's
 * height and the logo, with the search and the account as outlines: a search that worked here would lose what was
 * typed in it when the page arrives.
 */
// Words are generic on purpose: this one screen stands in for every route.
const CARD = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';

function Bar({ className = '' }: { className?: string }) {
  return <span aria-hidden data-skeleton className={`block rounded-control bg-well ${className}`} />;
}

export default function Loading() {
  return (
    // From 1280 up the frame leaves room for the shell's rail where the page will draw it.
    <RailRoom testId="app-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        {/* The daily view (no rail) keeps its 64px header from 1024 up, as the shell does. */}
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <Bar className="h-11 flex-1" />
          <span aria-hidden data-skeleton className="block h-11 w-11 rounded-full bg-well" />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto grid max-w-3xl gap-[12px] px-[16px] py-[12px] md:px-5 md:py-4">
        {/* Three dots alone did not say what was happening, to the eye or to a screen reader (V5-064). When the wait
            runs long, the notice and Reload take the line's place. */}
        <LoadingWatchdog line="Loading the page" />
        <div aria-hidden data-testid="loading-card" className={CARD}>
          <Bar className="h-[12px] w-[30%]" />
          <Bar className="h-[38px] w-[50%]" />
          <Bar className="h-[20px] w-[40%]" />
        </div>
        <div aria-hidden data-testid="loading-list" className={CARD}>
          <Bar className="h-[20px] w-[40%]" />
          <Bar className="h-[52px]" />
          <Bar className="h-[52px]" />
          <Bar className="h-[52px]" />
        </div>
      </main>
    </RailRoom>
  );
}
