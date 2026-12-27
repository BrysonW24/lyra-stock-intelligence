import { Moon, Sun } from "lucide-react";
import { ICON } from "@/components/ScreenKit";
import {
  wallClock,
  type ScheduleForm,
} from "@/lib/preferences/schedule-settings";
import type { Slot } from "@/lib/preferences/schedule";

const DAY = 24 * 60;
/** How far along the day a saved "HH:MM" is, in percent. */
const along = (time: string) =>
  ((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) / DAY) * 100;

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
    const at = along(time);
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

/** The quiet hours as parts of one day, in percent. Hours that run past midnight are two parts, at each end. */
export function quietParts(
  form: Pick<ScheduleForm, "quietHoursEnabled" | "quietStart" | "quietEnd">,
): { from: number; to: number }[] {
  if (!form.quietHoursEnabled) return [];
  const from = along(form.quietStart);
  const to = along(form.quietEnd);
  // From and Until the same is no quiet hours at all, as the schedule itself reads it.
  if (from === to) return [];
  const parts =
    from < to
      ? [{ from, to }]
      : [
          { from: 0, to },
          { from, to: 100 },
        ];
  return parts.filter((part) => part.to > part.from);
}

const PICTURE = { morning: Sun, evening: Moon } as const;
const HOURS = ["12am", "6am", "12pm", "6pm", "12am"];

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
  const quiet = quietParts(form);
  const said = [
    marks.length === 0
      ? "No reads chosen."
      : `Reads: ${marks.map((mark) => `${mark.slot} at ${wallClock(mark.time)}`).join(", ")}.`,
    quiet.length > 0
      ? `Quiet from ${wallClock(form.quietStart)} to ${wallClock(form.quietEnd)}.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section
      aria-label="Your day"
      data-day-strip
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
        <div className="relative mt-[8px] h-[8px] rounded-full bg-track">
          <span className="absolute inset-0 overflow-hidden rounded-full">
            {quiet.map((part) => (
              <span
                key={part.from}
                data-day-quiet
                className="absolute inset-y-0 bg-ink-3"
                style={{ left: `${part.from}%`, width: `${part.to - part.from}%` }}
              />
            ))}
          </span>
          {marks.map(({ slot, at }) => (
            <span
              key={slot}
              data-day-mark={slot}
              className="absolute bottom-[-4px] top-[-4px] ml-[-1px] w-[2px] bg-ink"
              style={{ left: `${at}%` }}
            />
          ))}
        </div>
        {/* Each hour stands under its own place on the strip; the two ends keep to the card's sides. */}
        <div className="relative mt-[8px] h-[18px] text-small text-ink-3">
          {HOURS.map((hour, place) => (
            <span
              key={place}
              className={`absolute top-0 ${place === 0 ? "left-0" : place === HOURS.length - 1 ? "right-0" : "-translate-x-1/2"}`}
              style={
                place > 0 && place < HOURS.length - 1
                  ? { left: `${place * 25}%` }
                  : undefined
              }
            >
              {hour}
            </span>
          ))}
        </div>
      </div>
      {quiet.length > 0 ? (
        <p
          data-day-key
          className="mt-[8px] flex min-h-[24px] items-center gap-[6px] text-small text-ink-2"
        >
          <span aria-hidden className="h-[8px] w-[8px] rounded-full bg-ink-3" />
          Quiet, alerts wait
        </p>
      ) : null}
    </section>
  );
}
