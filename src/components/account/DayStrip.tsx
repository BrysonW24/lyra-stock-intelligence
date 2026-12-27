import { Moon, Sun } from "lucide-react";
import { ICON } from "@/components/ScreenKit";
import {
  ClockBar,
  ClockHours,
  QuietDot,
  quietParts,
  throughDay,
} from "@/components/ScreenKitDay";
import {
  wallClock,
  type ScheduleForm,
} from "@/lib/preferences/schedule-settings";
import type { Slot } from "@/lib/preferences/schedule";

/** The room a time's words need, in percent of the strip on the smallest phone. */
const WORDS = 20;
const within = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));

export interface ReadMark {
  slot: Slot;
  time: string;
  /** Where the mark is on the strip: the time itself, in percent of the day. */
  at: number;
  /** Where its words are centred: over the mark, moved only to stay on the card and clear of the other's. */
  words: number;
}

/** The reads on the day, in the order they come. A read that is off, or that has no days, is not on it. */
export function dayMarks(
  form: Pick<ScheduleForm, "morning" | "evening" | "morningDays" | "days">,
): ReadMark[] {
  const marks: ReadMark[] = [];
  for (const [slot, time, days] of [
    ["morning", form.morning, form.morningDays],
    ["evening", form.evening, form.days],
  ] as const) {
    if (!time || days.length === 0) continue;
    const at = throughDay(time);
    marks.push({ slot, time, at, words: within(at, WORDS / 2, 100 - WORDS / 2) });
  }
  marks.sort((a, b) => a.at - b.at);
  const [first, second] = marks;
  if (first && second && second.words - first.words < WORDS) {
    const middle = within((first.words + second.words) / 2, WORDS, 100 - WORDS);
    first.words = middle - WORDS / 2;
    second.words = middle + WORDS / 2;
  }
  return marks;
}

const PICTURE = { morning: Sun, evening: Moon } as const;

/**
 * The reader's day with Lyra, as account-schedule-v3.html draws it: one strip of 24 hours, with a sun at the morning
 * read, a moon at the evening read and the quiet hours in grey. It is drawn from the fields under it, so it moves as
 * they change, and it asks for nothing. `faded` is for a visitor with no account, whose fields are switched off too.
 */
export function DayStrip({
  form,
  faded = false,
}: {
  form: ScheduleForm;
  faded?: boolean;
}) {
  const marks = dayMarks(form);
  // From and Until the same holds nothing back, so it is drawn and said as no quiet hours.
  const saved = form.quietHoursEnabled
    ? { from: form.quietStart, to: form.quietEnd }
    : null;
  const quiet = quietParts(saved).length > 0 ? saved : null;
  const said = [
    marks.length === 0
      ? "No reads chosen."
      : `Reads: ${marks.map((mark) => `${mark.slot} at ${wallClock(mark.time)}`).join(", ")}.`,
    quiet
      ? `Quiet from ${wallClock(quiet.from)} to ${wallClock(quiet.to)}.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section
      aria-label="Your day"
      data-your-day
      className={`terminal-panel rounded-panel p-4${faded ? " opacity-50" : ""}`}
    >
      <h2 className="text-body font-[650] text-ink">Your day</h2>
      <div role="img" aria-label={said} className="mt-[8px]">
        <div className="relative h-[44px]">
          {marks.length === 0 ? (
            <span className="absolute bottom-0 left-0 text-sub text-ink-3">
              No reads chosen
            </span>
          ) : (
            marks.map(({ slot, time, words }) => {
              const Picture = PICTURE[slot];
              return (
                <span
                  key={slot}
                  data-day-time={slot}
                  className="absolute bottom-0 grid -translate-x-1/2 justify-items-center gap-[2px] whitespace-nowrap text-small font-semibold tabular-nums text-ink"
                  style={{ left: `${words}%` }}
                >
                  <Picture
                    aria-hidden
                    size={ICON.small}
                    strokeWidth={ICON.stroke}
                  />
                  {wallClock(time)}
                </span>
              );
            })
          )}
        </div>
        <div className="mt-[8px]">
          <ClockBar quiet={quiet} sent={marks.map((mark) => mark.time)} />
        </div>
        <div className="mt-[8px]">
          <ClockHours />
        </div>
      </div>
      {quiet ? (
        <p
          data-day-key
          className="mt-[8px] flex min-h-[24px] items-center gap-[6px] text-small text-ink-2"
        >
          <QuietDot />
          Quiet, alerts wait
        </p>
      ) : null}
    </section>
  );
}
