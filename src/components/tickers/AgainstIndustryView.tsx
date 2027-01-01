'use client';

import { LogoTile } from '@/components/LogoTile';
import { HeadlineFigure, ListCard, PlainRow } from '@/components/ScreenKit';
import { ChartKeys, LinesChart, MoveBars, type MoveBar } from '@/components/ScreenKitCharts';
import { Segmented } from '@/components/ScreenKitForms';
import { useKeptChoice } from '@/components/use-kept-choice';
import { compareFootDays } from '@/lib/comparison-lines';
import { withWeekday } from '@/lib/local-day';
import type { IndustrySpan, IndustryView } from '@/lib/market/against-industry';
import { aheadWords, eachTitle, fewWords, leftOutWords, moveText, placeAmong, sinceDay, spanLabel } from './against-industry';
import { IndustryBreadth, IndustryStack } from './IndustryStack';

const CARD = 'terminal-panel grid min-w-0 gap-[8px] rounded-panel p-[16px]';
const TITLE = 'text-body font-[650] text-ink';
const MIDDLE = 'Middle';

/** One stock against the middle of its industry, and against each of the others, over the period chosen. */
export function AgainstIndustryView({ symbol, views, latest }: { symbol: string; views: IndustryView[]; latest: boolean }) {
  // Kept with the page's place in history, so Back from one of the others' pages finds the period as it was left. A
  // kept period counts only while this stock's record covers it.
  const [span, setSpan] = useKeptChoice<IndustrySpan>('industry.span', '3M', (kept) => views.find((view) => view.span === kept)?.span);
  // A stock listed two months ago has no three months, so the longest it has is shown.
  const view = views.find((candidate) => candidate.span === span) ?? views[views.length - 1];
  if (!view) return null;
  const { mine, middle, ahead, others, leftOut, chart, from, to } = view;
  const compared = middle !== null && ahead !== null;
  const bars: MoveBar[] = compared
    ? [
        ...others.map((other) => ({ name: other.symbol, value: other.tenths / 10, text: moveText(other.tenths), lead: <LogoTile symbol={other.symbol} size="small" /> })),
        { name: symbol, value: mine / 10, text: moveText(mine), lead: <LogoTile symbol={symbol} size="small" />, picked: true },
        { name: MIDDLE, value: middle / 10, text: moveText(middle), plain: true },
      ].sort((a, b) => b.value - a.value)
    : [];
  return (
    <div className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
      <div className="grid min-w-0 gap-[12px]">
        {views.length > 1 ? <Segmented label="Compare over" value={view.span} onChange={setSpan} options={views.map((option) => ({ value: option.span, label: option.span === 'close' ? 'Last close' : option.span }))} /> : null}
        <section aria-label={spanLabel(view, latest)} className={CARD}>
          {compared ? (
            <>
              <HeadlineFigure label={spanLabel(view, latest)} value={aheadWords(ahead)} note={`${symbol} ${moveText(mine)}, middle ${moveText(middle)}`} />
              {chart ? (
                <>
                  <LinesChart
                    lines={[{ name: symbol, points: chart.mine, slot: 0 }]}
                    index={chart.middle}
                    days={compareFootDays(chart.days)}
                    label={`${symbol} ${moveText(mine)}, the middle of its industry ${moveText(middle)}, since ${sinceDay(from, to)}`}
                  />
                  <ChartKeys label="Lines in the chart" keys={[{ name: symbol, slot: 0 }, { name: `Middle of the ${others.length} others`, slot: 'index' }]} />
                </>
              ) : <IndustryStack symbol={symbol} mine={mine} middle={middle} others={others} />}
            </>
          ) : (
            <p className="text-sub text-ink-2"><b className="font-semibold text-ink">{fewWords(others.length)}</b> Lyra needs five with a close on both days.</p>
          )}
        </section>
        {compared ? (
          <section aria-label={`The other ${others.length}`} className={CARD}>
            <h2 className={TITLE}>The other {others.length}</h2>
            <IndustryBreadth others={others} />
            <p className="text-sub text-ink-2">{placeAmong(symbol, mine, others)}</p>
          </section>
        ) : null}
      </div>
      <div className="grid min-w-0 gap-[12px]">
        <section aria-label={compared ? eachTitle(view, latest) : 'Compare side by side'} className={`${CARD} ${compared ? '' : 'py-0'}`}>
          {compared ? (
            <>
              <h2 className={TITLE}>{eachTitle(view, latest)}</h2>
              <MoveBars label={eachTitle(view, latest)} rows={bars} />
            </>
          ) : null}
          <ul className={compared ? '-mb-[12px] border-t border-line' : ''}>
            <PlainRow tall chevron name="Compare side by side" second="Choose up to six" href={`/comparison?name=${encodeURIComponent(symbol)}`} />
          </ul>
        </section>
        <ListCard title="Who is counted">
          <PlainRow tall name={`${others.length} of ${others.length + leftOut.length} others`} second="US companies Lyra scans that SEC puts in this industry" />
          {leftOut.map((one) => <PlainRow key={one.symbol} tall lead={<LogoTile symbol={one.symbol} size="small" />} name={one.symbol} second={leftOutWords(one, to)} />)}
        </ListCard>
      </div>
      <p className="text-small text-ink-3 xl:col-span-2">Yahoo Finance, closes to {withWeekday(to)} · Industry named by SEC · Past moves, not a forecast</p>
    </div>
  );
}
