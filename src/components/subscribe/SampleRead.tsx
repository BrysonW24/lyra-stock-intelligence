import { TickerRow, kitLabelClass } from '@/components/ScreenKit';
import { MoveBars, Spark, type MoveBar } from '@/components/ScreenKitCharts';

/** Made up, and the card says so in its first line. */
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
        <h2 id="subscribe-sample" className={kitLabelClass}>
          {"Tonight's read, a sample"}
        </h2>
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
