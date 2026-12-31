import type { ReactNode } from 'react';
import { ListCard, PlainRow } from '@/components/ScreenKit';

/**
 * Three pages answer "what happened": Updates, Today in the market and the Full read. None said how it differs
 * from the other two (v4-16). Each now says in one line what it is. Updates already leads to both others ("See
 * each source" and "Open the full read"); the other two close with a card that leads back, each row under its line.
 * The lines live here, once, so a page and the row that opens it can never disagree.
 */
export type DayRead = 'updates' | 'story' | 'full';

export const DAY_READS: Record<DayRead, { name: string; href: string; is: string }> = {
  updates: { name: 'Updates', href: '/updates', is: 'The last US session in figures' },
  story: { name: 'Today in the market', href: '/story', is: 'What moved and why, each line with its source' },
  full: { name: 'Full read', href: '/updates/read', is: 'The day in full: news, themes, big moves and what is coming up' },
};

/**
 * The muted lines under the page's name, for `PageHeader`'s `sub`: its day, then what the page is.
 * In the header and not under it, so the line starts where the name does when there is a back arrow.
 */
export function ReadSub({ page, day }: { page: DayRead; day?: ReactNode }) {
  return (
    <>
      {day ? <span className="block">{day}</span> : null}
      <span data-what-this-is className="block">{DAY_READS[page].is}.</span>
    </>
  );
}

/** The other two, each with its line. `without` leaves one out where Updates does not offer it either (the Full read on Solo). */
export function OtherReads({ page, without = [] }: { page: DayRead; without?: DayRead[] }) {
  const others = (Object.keys(DAY_READS) as DayRead[]).filter((each) => each !== page && !without.includes(each));
  if (others.length === 0) return null;
  return (
    <ListCard title="More on the day" titleLook="label">
      {others.map((each) => (
        <PlainRow key={each} tall chevron name={DAY_READS[each].name} second={DAY_READS[each].is} href={DAY_READS[each].href} />
      ))}
    </ListCard>
  );
}
