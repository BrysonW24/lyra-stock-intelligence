'use client';

import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import { LocalTime } from '@/components/LocalTime';
import { Notice } from '@/components/ScreenKit';
import { SKELETON } from '@/components/phone/Figure';

/** The card before this device has been read (learn-nudges-v3.html, frame 7). */
export function LessonOutline() {
  return (
    <section aria-label="Today's lesson" aria-busy="true" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      <p role="status" className="sr-only">Reading your lessons on this device</p>
      {['h-[20px] w-[45%]', 'h-[44px]', 'h-[8px]'].map((bar) => (
        <span key={bar} aria-hidden data-skeleton className={`block ${SKELETON} ${bar}`} />
      ))}
    </section>
  );
}

/** The lesson could not be read (frame 8): what is wrong, when Lyra tried, and Learn, where every lesson still opens. */
export function LessonUnread() {
  const [tried, setTried] = useState<string | null>(null);
  useEffect(() => setTried(new Date().toISOString()), []);
  return (
    <Notice
      kind="caution"
      headline="Today's lesson could not be read just now"
      facts={tried ? [<span key="tried">Tried <LocalTime iso={tried} /></span>] : undefined}
      link={{ label: 'Open Learn', href: '/education' }}
    />
  );
}

type Props = {
  /** The reader's largest holding in percent, when it is past the most to hold in one name. Null says nothing of it. */
  largest?: number | null;
};

/**
 * Every lesson's words come with this card, so they load with it and not with Home. A load that fails (offline, or an
 * old tab after a release) says the lesson could not be read.
 */
const TodayNudge = lazy(async (): Promise<{ default: ComponentType<Props> }> => {
  try {
    return { default: (await import('@/components/education/TodayNudge')).TodayNudge };
  } catch {
    return { default: LessonUnread };
  }
});

/** Home's one card from Learn (learn-nudges-v3.html): today's lesson until it is done, then the fact of the day. */
export function SimpleLesson({ largest = null }: Props) {
  return (
    <Suspense fallback={<LessonOutline />}>
      <TodayNudge largest={largest} />
    </Suspense>
  );
}
