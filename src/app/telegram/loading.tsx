import { LoadingFrame, OutlineBlock } from '@/components/explore/ExploreLoading';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';

/**
 * Lyra on Telegram on its way, for someone signed in: they open it from inside the app and wait for the app's own read.
 * A visitor with a shared link gets a plain page with no frame, and that page waits for nothing.
 */
export default function TelegramLoading() {
  return (
    <LoadingFrame>
      <div data-follows-text className="pt-1">
        <div className="mx-auto max-w-[30rem] lg:grid lg:max-w-[58rem] lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)] lg:gap-x-10">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Lyra on Telegram</h1>
            <p role="status" className="mt-2 text-sm text-ink-2">Opening setup…</p>
            <div aria-hidden className="mt-4 grid gap-[16px]">
              <OutlineBlock height={76} />
              <OutlineBlock height={54} />
              <OutlineBlock height={96} />
              <OutlineBlock height={96} />
            </div>
            <LoadingWatchdog />
          </div>
        </div>
      </div>
    </LoadingFrame>
  );
}
