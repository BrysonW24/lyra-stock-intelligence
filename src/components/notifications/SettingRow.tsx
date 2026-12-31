import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { loadsAhead } from '@/components/kitLink';
import { ICON } from '@/components/ScreenKit';

const LOOK = 'flex min-h-[52px] w-full items-center gap-[12px] py-[8px] text-left text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-focus';

/**
 * One line of a settings list, as account-notifications-b-v3.html draws it and a phone's own settings look: the name at
 * the left, what it is set to in quiet words at the right, and an arrow when it opens something. No pill, no box and no
 * button. A setting that is only on or off is the kit's `SwitchRow`, which has the same height and name.
 */
export function SettingRow({ name, second, value, mark, href, onClick }: {
  name: string;
  second?: string;
  /** What it is set to. Leave out where it is not known: "Off" would read as a setting of the reader's. */
  value?: string;
  /** A company's own mark, on a row that is about that company. */
  mark?: ReactNode;
} & ({ href?: string; onClick?: never } | { /** Opens its sheet. */ onClick: () => void; href?: never })) {
  const inside = (
    <>
      {mark}
      <span className="min-w-0 flex-1 font-semibold">
        {name}
        {second ? <span className="block break-words text-xs font-normal text-ink-3">{second}</span> : null}
      </span>
      {value ? <span className="shrink-0 text-right text-sub tabular-nums text-ink-2">{value}</span> : null}
      {href || onClick ? <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" /> : null}
    </>
  );
  return (
    <li className="border-b border-line last:border-b-0">
      {href ? (
        <Link href={href} prefetch={loadsAhead(href)} className={LOOK}>{inside}</Link>
      ) : onClick ? (
        <button type="button" aria-haspopup="dialog" onClick={onClick} className={LOOK}>{inside}</button>
      ) : (
        <div className={LOOK}>{inside}</div>
      )}
    </li>
  );
}
