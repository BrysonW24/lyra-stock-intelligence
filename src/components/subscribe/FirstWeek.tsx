import { Fragment } from 'react';
import { PinShape } from '@/components/ScreenKitCharts';
import { BRIEFING_WHEN, nextBriefingEvenings } from '@/lib/briefing-schedule';

/**
 * The next five evenings the briefing is sent, on one line (circle-subscribe-v3.html, frame 8): the first is filled and
 * the rest are rings. Only for a briefing that is being sent now.
 */
export function FirstWeek({ now = new Date() }: { now?: Date }) {
  const evenings = nextBriefingEvenings(now);
  const [first, ...later] = evenings;
  return (
    <section className="terminal-panel rounded-card">
      <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Your first week</h2>
      <div role="img" aria-label={`First on ${first}, then ${later.join(', ')}, ${BRIEFING_WHEN}`} className="relative mx-[24px] mb-[36px] mt-[8px] h-[20px] border-b-2 border-line-strong">
        {evenings.map((evening, place) => {
          const left = `${6 + place * 22}%`;
          return (
            <Fragment key={evening}>
              <span data-evening={place === 0 ? 'first' : 'later'} className="absolute bottom-[-8px] -translate-x-1/2" style={{ left }}>
                <PinShape kind={place === 0 ? 'dividend' : 'insider'} />
              </span>
              <span className="absolute top-full mt-[10px] -translate-x-1/2 whitespace-nowrap text-small text-ink-3" style={{ left }}>
                {place === 0 ? `${evening} 8pm` : evening}
              </span>
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}
