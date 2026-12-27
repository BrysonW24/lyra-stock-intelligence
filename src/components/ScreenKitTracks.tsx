/**
 * The kit's 8px tracks. Two as mockups/practice-track-record-did-it-pay-v3.html draws them (the founder's yes, 25 Dec
 * 2026): a finished trade between its stop and its target, and how far along something is. One is a price against the
 * reader's own level (portfolio-holding-v3.html). One as desk-twin-b-v3.html draws it: a scale of named steps with
 * what was said and what is done marked on it. The caller formats every
 * figure and says every day: these pieces place and colour. Each track is one image to a screen reader (`label`);
 * the words over and under it are plain text.
 */
import type { PlanPrice } from '@/components/ScreenKitPlan';

/** Room kept past the outermost price at each end, so a mark there is whole and the track shows on both sides. */
const PAST = 0.1;

const usable = (price: number | null | undefined): price is number => typeof price === 'number' && Number.isFinite(price) && price > 0;
/** A share of the track as CSS, to a tenth of a percent. */
const percent = (share: number) => `${Number((Math.min(1, Math.max(0, share)) * 100).toFixed(1))}%`;
const TRACK = 'relative h-[8px] rounded-full bg-track';

/**
 * What the lines on a track stand for ("Days 5, 20"): one key for the bars over it, however many there are. `quiet`
 * is the key of a grey mark, where a track has two ("You said:"), and `figure` is what that mark stands at, bold
 * after the words ("Balanced").
 */
export function TrackKey({ children, quiet = false, figure }: { children: string; quiet?: boolean; figure?: string }) {
  return (
    <span data-track-key className="inline-flex min-h-[24px] items-center gap-[6px] text-small text-ink-2">
      <span aria-hidden className={`h-[14px] w-[2px] shrink-0 ${quiet ? 'bg-ink-3' : 'bg-ink'}`} />
      {children}
      {figure ? <>{' '}<b className="font-semibold text-ink">{figure}</b></> : null}
    </span>
  );
}

/**
 * A scale of named steps with two marks, as desk-twin-b-v3.html draws what a reader said against what they do: the
 * steps' names over the track, the first at the left end and the last at the right, a grey mark at `said`, an ink
 * mark at `does`, and the space between them filled. Amber when `does` is past `said`, blue when it stops short of
 * it; on one step nothing is filled and the ink mark stands on the grey one. Each is a step's place in `steps` (0 is
 * the first) or null when it is not known: that mark is left out, and nothing is filled. `fill={false}` keeps both
 * marks and fills nothing, for a read too early to call. Colour is never the only sign: `TrackKey`s under it name
 * each mark and its step. `label` is what a screen reader hears.
 */
export function StepScale({ steps, said, does, fill = true, label }: { steps: string[]; said: number | null; does: number | null; fill?: boolean; label: string }) {
  const last = steps.length - 1;
  const known = (step: number | null): step is number => step !== null && Number.isInteger(step) && step >= 0 && step <= last;
  const at = (step: number) => (last > 0 ? step / last : 0.5);
  // A mark at an end is kept whole, as the drawing has it.
  const place = (step: number) => `${Math.min(99.5, Math.max(0.5, Number((at(step) * 100).toFixed(1))))}%`;
  const gap = fill && known(said) && known(does) && said !== does ? { from: Math.min(said, does), to: Math.max(said, does), past: does > said } : null;
  return (
    <div data-step-scale>
      <p className="mb-[8px] flex justify-between gap-[8px] text-sub text-ink-2">
        {steps.map((step) => <span key={step}>{step}</span>)}
      </p>
      <div role="img" aria-label={label} className={TRACK}>
        {gap ? <span data-step-gap={gap.past ? 'past' : 'short'} className={`absolute inset-y-0 rounded-full ${gap.past ? 'bg-accent' : 'bg-blue'}`} style={{ left: percent(at(gap.from)), width: percent(at(gap.to) - at(gap.from)) }} /> : null}
        {known(said) ? <span data-step-mark="said" className="absolute bottom-[-5px] top-[-5px] ml-[-1px] w-[2px] bg-ink-3" style={{ left: place(said) }} /> : null}
        {known(does) ? <span data-step-mark="does" className="absolute bottom-[-5px] top-[-5px] ml-[-1px] w-[2px] bg-ink" style={{ left: place(does) }} /> : null}
      </div>
    </div>
  );
}

/**
 * What a trade risked and aimed for, and where its price went: red from the stop to the price paid, green from the
 * price paid to the target, and an ink line at `mark` (the price now, or the sale). Every price is in its true place,
 * so a price past the target is seen past it. `PlanLine` is the same trade before it is bought.
 *
 * It stands with only a stop or only a target, and with no `mark`. A stop at or over the price paid, or a target at or
 * under it, keeps its words and has no fill. With neither, or no price paid, it draws nothing.
 *
 * `mark.name` ("Price on 22 Dec", "Sold") and `notes` ("Target reached 8 Dec") are the key under it. Colour is never
 * the only sign: the stop and the target are named with their prices over the ends. `label` carries the price paid.
 */
export function TradeBar({ paid, stop, target, mark, notes = [], label }: {
  paid: number;
  stop?: PlanPrice | null;
  target?: PlanPrice | null;
  mark?: { price: number; name: string } | null;
  notes?: string[];
  label: string;
}) {
  const low = stop && usable(stop.price) ? stop : null;
  const high = target && usable(target.price) ? target : null;
  if (!usable(paid) || (!low && !high)) return null;
  const marked = mark && usable(mark.price) ? mark : null;
  const prices = [paid, low?.price, high?.price, marked?.price].filter(usable);
  const least = Math.min(...prices);
  // Every price the same still has a place: the middle.
  const span = Math.max(...prices) - least;
  const at = (price: number) => (span > 0 ? PAST + ((price - least) / span) * (1 - 2 * PAST) : 0.5);
  const fill = (name: 'stop' | 'target', from: number, to: number) => (
    <span
      data-trade-fill={name}
      className={`absolute inset-y-0 min-w-[2px] rounded-full ${name === 'stop' ? 'bg-negative' : 'bg-positive'}`}
      style={{ left: percent(at(from)), width: percent(at(to) - at(from)) }}
    />
  );
  return (
    <div data-trade-bar>
      <p className="flex flex-wrap justify-between gap-x-[8px] text-sub tabular-nums text-ink-2">
        {low ? <span className="whitespace-nowrap">Stop {low.text}</span> : null}
        {high ? <span className="ml-auto whitespace-nowrap font-semibold text-ink">Target {high.text}</span> : null}
      </p>
      <div role="img" aria-label={label} className={`mt-[10px] ${TRACK}`}>
        {low && low.price < paid ? fill('stop', low.price, paid) : null}
        {high && high.price > paid ? fill('target', paid, high.price) : null}
        {marked ? <span data-trade-mark className="absolute bottom-[-5px] top-[-5px] ml-[-1px] w-[2px] bg-ink" style={{ left: percent(at(marked.price)) }} /> : null}
      </div>
      {marked || notes.length > 0 ? (
        <p className="mt-[10px] flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
          {marked ? (
            <span data-trade-key>
              <TrackKey>{marked.name}</TrackKey>
            </span>
          ) : null}
          {notes.map((note) => <span key={note} data-trade-key className="inline-flex min-h-[24px] items-center">{note}</span>)}
        </p>
      ) : null}
    </div>
  );
}

/**
 * How far a price is from the reader's own level, as portfolio-holding-v3.html draws a plan that is set: a fill in the
 * first series colour between the two, a 2px ink line at the level, and both prices named under their own ends, each
 * in the caller's words ("US$110 level", "US$182.40 now"). `head` is the distance over it ("Now, above your level by",
 * "US$72.40"). Above a level is not good and below it is not bad, so the fill is never green or red: the words say
 * which side. The two the same draw the line alone, in the middle. `label` is what a screen reader hears of the track.
 * It draws nothing without both prices.
 */
export function LevelGap({ level, now, head, label }: {
  level: PlanPrice;
  now: PlanPrice;
  head: { name: string; figure: string };
  label: string;
}) {
  if (!usable(level.price) || !usable(now.price)) return null;
  const least = Math.min(level.price, now.price);
  const span = Math.abs(now.price - level.price);
  const at = (price: number) => (span > 0 ? PAST + ((price - least) / span) * (1 - 2 * PAST) : 0.5);
  const ends = now.price < level.price ? [now, level] : [level, now];
  return (
    <div data-level-gap>
      <p className="flex flex-wrap items-baseline justify-between gap-x-[8px] text-sub text-ink-2">
        {head.name} <b className="whitespace-nowrap font-semibold tabular-nums text-ink">{head.figure}</b>
      </p>
      <div role="img" aria-label={label} className={`mt-[10px] ${TRACK}`}>
        {span > 0 ? <span data-level-fill className="absolute inset-y-0 min-w-[2px] rounded-full bg-series-1" style={{ left: percent(PAST), width: percent(1 - 2 * PAST) }} /> : null}
        <span data-level-mark className="absolute bottom-[-5px] top-[-5px] ml-[-1px] w-[2px] bg-ink" style={{ left: percent(at(level.price)) }} />
      </div>
      <p className="mt-[10px] flex flex-wrap justify-between gap-x-[8px] text-sub tabular-nums text-ink-2">
        <span className="whitespace-nowrap">{ends[0]!.text}</span>
        <span className="ml-auto whitespace-nowrap">{ends[1]!.text}</span>
      </p>
    </div>
  );
}

/**
 * How far along something is ("Day 2 of 60"): filled up to `share` (0 to 1), and a 2px tick at each of `ticks` for a day
 * that matters on the way. `null` is not known, and draws the empty track. Print the figure beside it: the track has no
 * words of its own, and `TrackKey` names the ticks. Blue, or `accent` in a Practice card, as goal-test-loop-b-v3.html
 * draws it. A score takes `ScoreMeter`, and steps that are done one by one take `StepStrip`.
 */
export function ProgressTrack({ share, ticks = [], tone = 'blue', label }: { share: number | null; ticks?: number[]; tone?: 'blue' | 'accent'; label: string }) {
  const filled = share !== null && Number.isFinite(share) && share > 0;
  return (
    <div data-progress-track role="img" aria-label={label} className={TRACK}>
      {filled ? <span data-progress-fill className={`absolute inset-y-0 left-0 min-w-[2px] rounded-full ${tone === 'accent' ? 'bg-accent' : 'bg-blue'}`} style={{ width: percent(share) }} /> : null}
      {ticks.filter((tick) => tick > 0 && tick < 1).map((tick) => (
        <span key={tick} data-progress-tick className="absolute bottom-[-4px] top-[-4px] ml-[-1px] w-[2px] bg-ink-2" style={{ left: percent(tick) }} />
      ))}
    </div>
  );
}
