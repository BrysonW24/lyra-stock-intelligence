import { useId } from 'react';
import { GroupLabel, HeadlineFigure } from '@/components/ScreenKit';
import { AgainstIndexChart, ChartKeys } from '@/components/ScreenKitCharts';
import { INDEX, SAMPLE, SAMPLE_DAYS } from '@/components/onboarding/WhatYouGet';

const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
/** Where each made-up line ends. Every figure on the card comes from these two. */
const OWN = SAMPLE[SAMPLE.length - 1]!;
const MARKET = INDEX[INDEX.length - 1]!;

/**
 * Beside the form on a laptop (auth-sign-in-v3.html): what Lyra draws once someone is signed in, with made-up
 * figures, and named a sample twice. It is the example the joining screens show, so the two never differ.
 */
export function SignInSample() {
  const name = useId();
  return (
    <section aria-labelledby={name} className="grid min-w-0 gap-[12px]">
      <GroupLabel id={name}>A sample, until you sign in</GroupLabel>
      <div className="terminal-panel rounded-panel">
        <div className="px-[16px] pb-[8px] pt-[16px]">
          <HeadlineFigure label={'A sample portfolio against the S&P 500'} value={`${signed(OWN - MARKET)} points`} change={`${signed(OWN)}% against ${signed(MARKET)}%`} tone={OWN > MARKET ? 'up' : OWN < MARKET ? 'down' : 'flat'} />
        </div>
        <div className="px-[16px] pb-[12px]">
          <AgainstIndexChart own={SAMPLE} index={INDEX} days={SAMPLE_DAYS} label={`A sample, not a real portfolio: ${signed(OWN)}% since March 2024, against ${signed(MARKET)}% for the S&P 500`} />
          <ChartKeys label="Lines in the sample" keys={[{ name: 'Sample', value: `${signed(OWN)}%`, slot: 'own' }, { name: 'S&P 500', value: `${signed(MARKET)}%`, slot: 'index' }]} />
        </div>
      </div>
    </section>
  );
}
