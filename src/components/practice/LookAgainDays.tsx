'use client';

import { dayInWords } from '@/lib/local-day';
import { RESULT_DAYS, type ResultDays } from '@/lib/trading/pretend-trades';

/**
 * The three days Lyra checks a pretend trade, on a line as long as the 60 trading days it stands for
 * (practice-why-boxes-v3.html). With `onChange` each day is a button and the reader picks when to look again; without
 * it the line is a picture. Nothing is picked for them.
 *
 * For a limit order nobody knows the day it will buy, so the days are named and given no dates until it has
 * (practice-limit-reason-v3.html).
 */
const LAST = 60;
/** How far along the line a day is. */
const along = (days: number) => `${(days / LAST) * 100}%`;
/** "5 Oct". */
export const shortDay = (day: string) => dayInWords(day).replace(/^\S+ /, '');

export function LookAgainDays({ from, days: dated, value, onChange, bought = false }: {
  /** The day the price paid is from, which the days are counted from. Null: it has not been bought. */
  from: string | null;
  /** Not read while `from` is null. */
  days: ReadonlyArray<{ days: ResultDays; on: string }>;
  value: ResultDays | null;
  onChange?: (days: ResultDays) => void;
  /** Says that `from` is the day it was bought. */
  bought?: boolean;
}) {
  const days: ReadonlyArray<{ days: ResultDays; on: string | null }> = from === null ? RESULT_DAYS.map((each) => ({ days: each, on: null })) : dated;
  const picked = days.find((each) => each.days === value) ?? null;
  const last = days.at(-1);
  if (!last) return null;
  const nameOf = ({ days: count, on }: { days: ResultDays; on: string | null }) => (on ? shortDay(on) : `day ${count}`);
  const said = from === null
    ? `Lyra checks 5, 20 and 60 trading days after it buys.${picked ? ` Look again on ${nameOf(picked)}.` : ''}`
    : `Lyra checks on ${days.map(nameOf).join(', ')}.${picked ? ` Look again on ${nameOf(picked)}.` : ''}`;
  return (
    <div {...(onChange ? { role: 'group', 'aria-label': 'When will you look again?' } : { role: 'img', 'aria-label': said })} className={`relative ${from === null ? 'h-[74px]' : 'h-[88px]'}`}>
      <span aria-hidden className="absolute left-[2px] top-[6px] text-xs text-ink-3">{from === null ? 'The day it buys' : bought ? `Bought ${shortDay(from)}` : shortDay(from)}</span>
      {picked ? (
        <span aria-hidden className="absolute right-[2px] top-[6px] text-xs font-semibold text-blue-info">{from === null ? `Look again on ${nameOf(picked)}` : picked === last ? 'Look again' : `Look again ${nameOf(picked)}`}</span>
      ) : null}
      {/* The line runs from 8px in to 26px short of the end, so the first and last days have room for their words. */}
      <div className="absolute inset-y-0 left-[8px] right-[26px]">
        <span aria-hidden className="absolute left-0 top-[39px] h-[2px] bg-line-strong" style={{ width: along(last.days) }} />
        {picked ? <span aria-hidden className="absolute left-0 top-[38.5px] h-[3px] bg-blue" style={{ width: along(picked.days) }} /> : null}
        <span aria-hidden className="absolute left-[-4px] top-[36px] h-[8px] w-[8px] rounded-full bg-ink-2" />
        {days.map((each) => {
          const on = each === picked;
          const inside = (
            <>
              <span className="grid h-[20px] place-items-center">
                <span className={`block rounded-full border-2 ${on ? 'h-[16px] w-[16px] border-blue bg-blue' : 'h-[12px] w-[12px] border-ink-3 bg-panel'}`} />
              </span>
              <span className={`mt-[2px] block text-xs leading-4 ${on ? 'font-semibold text-ink' : 'text-ink-3'}`}>{each.on ? shortDay(each.on) : `Day ${each.days}`}</span>
              {each.on ? <span className="block text-xs leading-4 text-ink-3">Day {each.days}</span> : null}
            </>
          );
          const place = 'absolute top-[30px] w-[46px] -translate-x-1/2 whitespace-nowrap text-center';
          return onChange ? (
            <button key={each.days} type="button" aria-pressed={on} aria-label={each.on ? `Day ${each.days}, ${shortDay(each.on)}` : `Day ${each.days}`} onClick={() => onChange(each.days)} style={{ left: along(each.days) }} className={`${place} ${from === null ? 'min-h-[44px]' : 'min-h-[56px]'}`}>
              {inside}
            </button>
          ) : (
            <span key={each.days} aria-hidden style={{ left: along(each.days) }} className={place}>{inside}</span>
          );
        })}
      </div>
    </div>
  );
}
