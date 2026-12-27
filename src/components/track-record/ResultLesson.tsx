'use client';

import { GraduationCap } from 'lucide-react';
import { HeadlineRow, ListCard } from '@/components/ScreenKit';
import type { ResultLessons } from '@/lib/loop/result-lesson';
import { lessonFor, type DidItPay } from '@/lib/trading/did-it-pay';
import type { PretendTrade } from '@/lib/trading/pretend-trades';

/** One lesson after a result: the same row for a gain and a loss, and none while the first result is still to come. */
export function ResultLesson({ trade, pay, lessons }: { trade: PretendTrade; pay: DidItPay; lessons: ResultLessons }) {
  const about = lessonFor(trade, pay);
  const lesson = about ? lessons[about] : undefined;
  if (!lesson) return null;
  return (
    <ListCard label="What to learn from it">
      <HeadlineRow title={lesson.line} meta={`Lesson, ${lesson.minutes} min`} icon={GraduationCap} group="learn" href={lesson.href} whole />
    </ListCard>
  );
}
