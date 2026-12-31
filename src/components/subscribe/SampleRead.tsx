import { SampleTag, TickerRow, kitLabelClass } from '@/components/ScreenKit';
import { MoveBars, Spark, type MoveBar } from '@/components/ScreenKitCharts';

/** Made up, on a page whose first promise is source-checked figures, so the card carries the kit's Sample tag. */
const GROUPS: MoveBar[] = [
  { name: 'Chips', value: 3.4, text: '+3.4%' },
  { name: 'Payments', value: 1.1, text: '+1.1%' },
  { name: 'Software', value: -0.9, text: '-0.9%' },
  { name: 'Cloud', value: -4.3, text: '-4.3%' },
];
const MONTH = [168, 170, 167, 171, 174, 172, 176, 175, 179, 177, 180, 179, 182.4];

/**
 * What arrives in the evening, as a picture (circle-subscribe-v3.html, frame 1): the pulse, a bar for each group, and
 * the reader's own name first.
 */
export function SampleRead() {
  return (
    <section aria-labelledby="subscribe-sample" className="terminal-panel rounded-card">
      <div className="px-[16px] pb-[8px] pt-[16px]">
        <div id="subscribe-sample" className="flex flex-wrap items-center justify-between gap-x-[8px] gap-y-[4px]">
          <h2 className={kitLabelClass}>{"Tonight's read"}</h2>
          <SampleTag />
        </div>
        <p className="mt-[4px] text-body font-semibold text-ink">Pulse: chips led, cloud fell</p>
      </div>
      <div className="px-[16px] pb-[12px]">
        <MoveBars label="Moves by group, a sample" rows={GROUPS} />
      </div>
      <ul className="border-t border-line px-[16px]">
        <TickerRow symbol="NVDA" company="Yours, so it comes first" value="US$182.40" sub="+1.8% today" subTone="up" spark={<Spark values={MONTH} />} />
      </ul>
    </section>
  );
}
