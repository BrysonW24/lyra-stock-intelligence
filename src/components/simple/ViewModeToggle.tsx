'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { PicturePair, ViewPicture } from '@/components/account/PicturePair';
import { Segmented } from '@/components/ScreenKitForms';
import { VIEW_MODE_COOKIE, VIEW_MODE_MAX_AGE, type ViewMode } from '@/lib/view-mode';

/**
 * The one switch between the calm front door and the full desk: a row in the account menu, with a line saying what
 * Full adds (mockups/top-bar-v3.html). `pictures` draws two small pictures in its place for Account > Appearance.
 *
 * Writes a cookie (not localStorage) so the SERVER renders the right shell next paint -
 * no flash of the dense app before the simple one arrives. router.refresh() re-runs the
 * server components in place, so the swap costs no full page load.
 */
export function ViewModeToggle({ mode, pictures = false }: { mode: ViewMode; pictures?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useState<ViewMode>(mode);
  // The menu and the settings page each draw one; follow the server's answer after a refresh.
  useEffect(() => setOptimistic(mode), [mode]);

  function set(next: ViewMode) {
    if (next === optimistic) return;
    setOptimistic(next);
    // SameSite=Lax so the choice survives a normal navigation back into the app.
    document.cookie = `${VIEW_MODE_COOKIE}=${next}; path=/; max-age=${VIEW_MODE_MAX_AGE}; SameSite=Lax`;
    startTransition(() => router.refresh());
  }

  if (pictures) {
    return (
      <div className={pending ? 'opacity-70' : undefined}>
        <PicturePair
          label="View"
          value={optimistic}
          onChange={set}
          options={[
            { value: 'simple', label: 'Simple', picture: <ViewPicture view="simple" /> },
            { value: 'full', label: 'Full', picture: <ViewPicture view="full" /> },
          ]}
        />
      </div>
    );
  }

  return (
    <div className={pending ? 'opacity-70' : undefined}>
      <div className="flex items-center justify-between gap-[12px]">
        <span aria-hidden className="text-body text-ink">View</span>
        <div className="w-[172px]">
          <Segmented label="View" value={optimistic} onChange={set} options={[{ value: 'simple', label: 'Simple' }, { value: 'full', label: 'Full' }]} />
        </div>
      </div>
      <p className="mt-[4px] text-xs text-ink-3">Full adds every research page and the detailed tables.</p>
    </div>
  );
}
