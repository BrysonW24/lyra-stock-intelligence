'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { PhoneBar } from '@/components/PhoneBar';
import { barBetweenPages, hasFrame, onBarChange, pageIsWaiting } from '@/components/between-pages';

/** The bottom bar while the next page is on its way: the same bar in the same place, with the tapped tab already lit. */
export function FrameBar() {
  const pathname = usePathname();
  const bar = useSyncExternalStore(onBarChange, barBetweenPages, () => null);
  return bar && hasFrame(pathname) ? <PhoneBar bar={bar} pathname={pathname} /> : null;
}

/** In a loading screen: keeps the bar up while it shows. Before paint, so the bar never blinks. */
export function KeepBar() {
  useLayoutEffect(() => pageIsWaiting(), []);
  return null;
}
