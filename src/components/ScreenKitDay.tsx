/**
 * One day from midnight to midnight, as account-hub-v3.html and account-schedule-v3.html draw it: an 8px track with the
 * quiet hours in grey and an ink mark at each time something is sent. One bar for both, so the same settings look the
 * same on every page. Notifications says the hours in words and opens Message times, where the bar is. The bar is silent: the page says the same thing in words.
 */

/** Quiet hours as they are saved, "22:00" to "07:00". */
export type QuietSpan = { from: string; to: string };

/** How far through the day a saved "HH:MM" falls, in percent. */
export const throughDay = (time: string) => ((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) / 1440) * 100;

/**
 * Quiet hours as parts of one day, in percent. Hours that run past midnight are both ends of the day. From and Until
 * the same is no quiet hours at all, as the schedule itself reads it (`inQuietHours`).
 */
export function quietParts(quiet: QuietSpan | null): Array<{ from: number; to: number }> {
  if (!quiet) return [];
  const from = throughDay(quiet.from);
  const to = throughDay(quiet.to);
  const parts = from <= to ? [{ from, to }] : [{ from: 0, to }, { from, to: 100 }];
  return parts.filter((part) => part.to > part.from);
}

/** The bar. `sent` is each time something is sent ("09:00"); leave it out where the page is about quiet hours alone. */
export function ClockBar({ quiet, sent = [] }: { quiet: QuietSpan | null; sent?: string[] }) {
  return (
    <span aria-hidden data-day-strip className="relative block h-[8px] rounded-full bg-track">
      <span className="absolute inset-0 overflow-hidden rounded-full">
        {quietParts(quiet).map(({ from, to }) => (
          <span key={from} data-quiet className="absolute inset-y-0 bg-ink-3" style={{ left: `${from}%`, width: `${to - from}%` }} />
        ))}
      </span>
      {sent.map((time, place) => (
        <span key={`${time}-${place}`} data-sent={time} className="absolute -inset-y-[4px] -ml-px w-[2px] bg-ink" style={{ left: `${throughDay(time)}%` }} />
      ))}
    </span>
  );
}

const HOURS = ['12am', '6am', '12pm', '6pm', '12am'];

/** The hours under the bar. Each stands under its own place on it; the two ends keep to the card's sides. */
export function ClockHours() {
  return (
    <span aria-hidden data-day-hours-line className="relative block h-[18px] text-small text-ink-3">
      {HOURS.map((hour, place) => (
        <span
          key={place}
          className={`absolute top-0 ${place === 0 ? 'left-0' : place === HOURS.length - 1 ? 'right-0' : '-translate-x-1/2'}`}
          style={place > 0 && place < HOURS.length - 1 ? { left: `${place * 25}%` } : undefined}
        >
          {hour}
        </span>
      ))}
    </span>
  );
}

/** The grey dot that names the quiet band, for the start of the line that says when it is. */
export function QuietDot() {
  return <span aria-hidden data-quiet-dot className="h-[10px] w-[10px] shrink-0 rounded-full bg-ink-3" />;
}
