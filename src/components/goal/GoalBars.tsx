import { PlainRow } from '@/components/ScreenKit';
import { Sentences } from '@/components/Sentences';
import { RangeBar, RangeKey } from '@/components/ScreenKitPlan';
import { alongBar, LIMIT_AT, NO_PAST_FALL, overLimit, sizePct, sizeWords, type GoalSize } from '@/lib/goal-size';

/** Past a limit the bar is amber, as a passed limit is on Portfolio. Inside it, it is plain. */
const toneOf = (past: boolean) => (past ? 'accent' : 'quiet') as 'accent' | 'quiet';

/**
 * Two bars, each with the reader's limit marked half way along: their cash in this share, and a fall that has happened
 * taken off everything they have. Then where that fall leaves them on their own path. Drawn on the stock page and in
 * Ask's answer, so the two say the same (mockups/goal-everything-v3.html, frames 2b and 4b).
 */
export function GoalBars({ size }: { size: GoalSize }) {
  const { limit, fall, holds } = size;
  const { share, drop } = sizeWords(size);
  const both = fall !== null && fall.limitPct !== null;
  return (
    <div data-goal-bars className="grid gap-[12px]">
      <div>
        <RangeBar
          bare
          head={{ name: share.name, figure: share.figure }}
          fills={[{ name: 'In this share', share: alongBar(size.sharePct, limit.pct), tone: toneOf(overLimit(size.sharePct, limit.pct)) }]}
          mark={{ at: LIMIT_AT }}
          label={share.said}
        />
        {holds ? <p className="mt-[8px] text-small text-ink-2">This counts what you hold of it now.</p> : null}
      </div>
      {fall && drop ? (
        <div>
          <RangeBar
            bare
            head={{ name: drop.name, figure: drop.figure }}
            fills={[{ name: 'Off everything you have', share: alongBar(fall.dropPct, fall.limitPct ?? limit.pct), tone: toneOf(fall.limitPct !== null && overLimit(fall.dropPct, fall.limitPct)) }]}
            mark={fall.limitPct === null ? null : { at: LIMIT_AT }}
            label={drop.said}
          />
          <div className="mt-[8px] text-small text-ink-2">
            <p>{fall.source}</p>
            {/* The two are not the same measure, so a bar inside its limit is not "safe". */}
            {fall.limitPct === null ? null : <Sentences plain headline="This counts from today." lines={['Your limit counts from your high.']} />}
          </div>
        </div>
      ) : <p className="text-sub text-ink-2">{NO_PAST_FALL}</p>}
      <RangeKey mark={limit.own ? 'Your limit' : both ? `Lyra's ${sizePct(limit.pct)} for one share, your own for a fall` : `Lyra's ${sizePct(limit.pct)}, until you set yours`} />
      {fall?.limitUnread ? <p className="text-small text-ink-2">Your limit on a fall could not be read just now.</p> : null}
      {fall?.path ? <p className="text-sub text-ink">{fall.path}</p> : null}
      {fall ? <p className="text-small text-ink-3">Past results do not predict the next one.</p> : null}
    </div>
  );
}

/** The way to both limits, as a row of its own under the bars. */
export const LimitsRow = () => <PlainRow tall chevron name="Your limits" href="/goal/limits" />;
