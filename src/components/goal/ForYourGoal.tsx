import type { ReactNode } from 'react';
import { CURRENCY_SETUP_HREF } from '@/components/CurrencyNotSet';
import { SKELETON } from '@/components/phone/Figure';
import { GoalBars, LimitsRow } from '@/components/goal/GoalBars';
import { Notice, PlainRow, kitLabelClass } from '@/components/ScreenKit';
import { TryAgain } from '@/components/TryAgain';
import type { GoalSize, NoGoalSize } from '@/lib/goal-size';

const TITLE = 'For your goal';

const WHY_NOT: Record<NoGoalSize, { headline: string; line: string; link: { label: string; href: string } }> = {
  no_cash: { headline: 'No cash is saved.', line: 'With it, Lyra shows how big this would be for you.', link: { label: 'Your money, in setup', href: CURRENCY_SETUP_HREF } },
  no_currency: { headline: 'No currency is saved.', line: 'With it, Lyra adds up what you have.', link: { label: 'Your money, in setup', href: CURRENCY_SETUP_HREF } },
  not_whole: { headline: 'One of your holdings has no value yet.', line: 'Any share of the whole would be wrong, so none is shown.', link: { label: 'Open your holdings', href: '/holdings' } },
};

function Card({ children, busy = false }: { children: ReactNode; busy?: boolean }) {
  return (
    <section aria-label={TITLE} aria-busy={busy || undefined} data-for-your-goal className="terminal-panel rounded-panel px-[16px] pb-[4px] pt-[16px]">
      <h2 className={`mb-[12px] ${kitLabelClass}`}>{TITLE}</h2>
      {children}
    </section>
  );
}

/** The card on the stock page. */
export function ForYourGoal({ size }: { size: GoalSize | NoGoalSize | 'unread' }) {
  if (size === 'unread') return <GoalNotRead what="Your cash and limits" />;
  if (typeof size === 'string') {
    const { headline, line, link } = WHY_NOT[size];
    return <Card><div className="pb-[12px]"><Notice headline={headline} lines={[line]} link={link} /></div></Card>;
  }
  return (
    <Card>
      <GoalBars size={size} />
      <ul className="mt-[8px] border-t border-line"><LimitsRow /></ul>
    </Card>
  );
}

/** While it is read: the two bars as grey outlines, and what is being read (frame 7). */
export function ForYourGoalLoading() {
  return (
    <Card busy>
      <div className="grid gap-[12px] pb-[12px]">
        {[0, 1].map((bar) => (
          <div key={bar} aria-hidden className="grid gap-[8px]">
            <span className={`block h-[16px] w-4/5 rounded-[6px] ${SKELETON}`} />
            <span className={`block h-[8px] rounded-full ${SKELETON}`} />
          </div>
        ))}
        <p role="status" className="text-sub text-ink-2">Reading your goal and limits</p>
      </div>
    </Card>
  );
}

/** The goal could not be read. The rest of the page did not need it, and that is said (frame 8). */
export function GoalNotRead({ what = 'Your goal' }: { what?: string }) {
  return (
    <Card>
      <div className="grid gap-[8px] pb-[12px]">
        <Notice kind="caution" headline={`${what} could not be read just now.`} lines={['The rest of this page is still right.']} />
        <TryAgain />
      </div>
    </Card>
  );
}

/** No goal yet: the page as it was, and one quiet row (frame 6). */
export function SetAGoalRow() {
  return (
    <section aria-label={TITLE} data-for-your-goal className="terminal-panel rounded-panel px-[16px]">
      <ul><PlainRow tall chevron name="Set a goal" second="See what an idea means for you" href="/goal/set" /></ul>
    </section>
  );
}
