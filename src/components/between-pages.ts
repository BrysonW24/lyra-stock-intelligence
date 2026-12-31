import type { LucideIcon } from 'lucide-react';

/**
 * The phone's bottom bar, kept on screen between two pages. Each page draws its own frame, so while the next one is on
 * its way there would be no bar at all, on every tap. The shell leaves here what its bar held; FrameBar draws that same
 * bar while a loading screen is up and no page's own is. In this browser's memory only, and nothing before the first page.
 */
export interface PhoneBarContents {
  items: { href: string; short: string; icon: LucideIcon }[];
  exploreName: string;
  /** The pages Explore lists, for lighting it. */
  explorePages: string[];
  /** The everyday view, whose bar gives way to the top menu at 1024 and not at 1280. */
  daily: boolean;
}

let last: PhoneBarContents | null = null;
const onScreen = { bars: 0, waits: 0 };
const watching = new Set<() => void>();
function shown(what: keyof typeof onScreen): () => void {
  onScreen[what] += 1;
  for (const tell of watching) tell();
  return () => {
    onScreen[what] -= 1;
    for (const tell of watching) tell();
  };
}

/** What the bar on screen holds, for the wait after it. */
export function leaveBar(contents: PhoneBarContents): void {
  last = contents;
}

/** A page's own bar is on screen until the returned function is called. */
export const barIsUp = (): (() => void) => shown('bars');

/** A loading screen is on screen until the returned function is called. An error page is not one, so it gets no bar. */
export const pageIsWaiting = (): (() => void) => shown('waits');

export function onBarChange(tell: () => void): () => void {
  watching.add(tell);
  return () => void watching.delete(tell);
}

/** The bar to draw now: the last page's, while a page is on its way and none has a bar of its own. */
export const barBetweenPages = (): PhoneBarContents | null => (onScreen.waits > 0 && onScreen.bars === 0 ? last : null);

/** Pages drawn without the app's frame. Between here and one of them there is no bar to keep. */
const NO_FRAME = [
  '/auth', '/welcome', '/onboarding', '/subscribe', '/support', '/privacy', '/terms', '/disclaimer',
  '/transparency/helpers', '/transparency/measures', '/transparency/rules', '/visual-library',
];
export const hasFrame = (pathname: string): boolean => !NO_FRAME.some((page) => pathname === page || pathname.startsWith(`${page}/`));
