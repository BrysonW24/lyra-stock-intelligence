'use client';

import { Play } from 'lucide-react';
import { PlainRow } from '@/components/ScreenKit';
import { StepStrip } from '@/components/ScreenKitForms';
import { useLearnProgress } from '@/components/education/LearnProgressViews';
import { useProgressUnread } from '@/components/education/LessonsLine';
import { LessonOutline, LessonUnread } from '@/components/simple/SimpleLesson';
import { SimpleTip } from '@/components/simple/SimpleTip';
import { todaysLesson, type TodaysLesson } from '@/lib/learn-progress';
import { lessonHref } from '@/lib/lessons';

/** The topic of the lessons on how much to put in one name: the only ones with a reason in the reader's own figures. */
const SIZE_TOPIC = 'position-sizing';

/** "3 minutes · one holding is 41% of your portfolio", the reason where there is one, else the lesson's track. */
export function lessonLine({ lesson, track, of, first }: TodaysLesson, largest: number | null): string {
  const why = first
    ? `the first of ${of} short lessons`
    : lesson.topic === SIZE_TOPIC && largest !== null
      ? `one holding is ${Math.round(largest)}% of your portfolio`
      : track.title;
  return `${lesson.minutes} minutes · ${why}`;
}

/**
 * The inside of Home's lesson card: today's lesson with one step for each lesson in its track, "Start here" for a
 * reader who has finished none, and the fact of the day once a lesson is finished today. What is finished is kept on
 * this device alone, so an outline stands until it has been read.
 */
export function TodayNudge({ largest = null }: { largest?: number | null }) {
  const progress = useLearnProgress();
  const unread = useProgressUnread();
  if (unread) return <LessonUnread />;
  if (!progress) return <LessonOutline />;
  const today = todaysLesson(progress);
  if (!today) return <SimpleTip />;
  const title = today.first ? 'Start here' : "Today's lesson";
  return (
    <section aria-label={title} className="terminal-panel rounded-panel">
      <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">{title}</h2>
      <ul className="px-[16px]">
        <PlainRow icon={Play} group="learn" chevron name={today.lesson.title} second={lessonLine(today, largest)} href={lessonHref(today.track.id, today.n)} />
      </ul>
      <div className="px-[16px] pb-[16px] pt-[4px]">
        <StepStrip bare done={today.done} of={today.of} label={`Lessons done in ${today.track.title}`} />
      </div>
    </section>
  );
}
