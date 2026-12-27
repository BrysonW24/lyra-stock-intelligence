'use client';

import { RotateCw, WifiOff } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { LocalTime } from '@/components/LocalTime';
import { Action, ICON, Notice } from '@/components/ScreenKit';

/**
 * The notice at the top of the page while the device has no connection. Without it nothing said so:
 * a figure that never arrived just stayed blank (audit V5-064). It makes no claim about the figures
 * themselves beyond that they cannot be refreshed.
 *
 * When the connection drops while the page is open, it also says since when, so a reader coming
 * back to the page later knows how old its prices are at the least. A page that opened already offline
 * does not know when the connection went, so it prints no time.
 */
export function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  /** The moment the connection dropped, when this page saw it drop. */
  const [since, setSince] = useState<string | null>(null);

  useEffect(() => {
    const read = (event?: Event) => {
      const off = navigator.onLine === false;
      setOffline(off);
      // Kept from the first drop: a second offline event in the same spell must not move the time later.
      setSince((was) => (!off ? null : was ?? (event?.type === 'offline' ? new Date().toISOString() : null)));
    };
    read();
    window.addEventListener('online', read);
    window.addEventListener('offline', read);
    return () => {
      window.removeEventListener('online', read);
      window.removeEventListener('offline', read);
    };
  }, []);

  if (!offline) return null;
  // As system-states-v3.html: the kit's amber notice at the top of the page, then Try again, which re-reads the page.
  // The page under it is left as it was. The notice still goes by itself when the connection returns.
  return (
    <div className="mx-auto grid w-full max-w-[592px] gap-[12px] px-[16px] pt-[12px]">
      <Notice
        kind="caution"
        icon={WifiOff}
        headline="You are offline."
        lines={['Prices and scores will not update until you are back.']}
        facts={since ? [<Fragment key="since">Offline since <LocalTime iso={since} />.</Fragment>] : []}
      />
      <Action quiet wide onClick={() => window.location.reload()}>
        <RotateCw aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
        Try again
      </Action>
    </div>
  );
}
