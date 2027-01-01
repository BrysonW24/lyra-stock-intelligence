/**
 * What the forward test may say, in plain words, from the day before anything is saved to its last reading. A screen
 * prints these and adds nothing: "proven" is never one of them, and a result that could be luck always says so.
 */
import { PERIOD_SESSIONS, READINGS, type ForwardTest } from './forward-test';
import type { RankHorizon } from './assessment-rows';

export interface ForwardTestWords {
  headline: string;
  lines: string[];
}

/** Under every reading, whatever it says. */
export const WHAT_A_CHECK_CAN_SHOW = 'A check can show it failing, but is unlikely to prove it works.';

const SESSIONS_A_YEAR = 252;
const PERIOD_WORDS: Record<RankHorizon, string> = { recovery: '20-day', 'six-month': 'six-month', 'three-year': 'three-year' };

/** How long from the first saved day to the first reading: "about 6 months". */
export function firstCheckWords(horizon: RankHorizon): string {
  // Each period starts the session after its assessment, and the next assessment can be on the day it ends.
  const months = Math.round((READINGS[0].periods * (PERIOD_SESSIONS[horizon] + 1) * 12) / SESSIONS_A_YEAR);
  return months < 24 ? `about ${months} months` : `about ${Math.round(months / 12)} years`;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);
const points = (value: number) => `${Math.abs(value).toFixed(1)} points`;

export function forwardTestWords({ horizon, from, tested }: ForwardTest): ForwardTestWords {
  const { verdict, separate, notCounted, readAt, overAverage, overFund } = tested;
  if (verdict === 'too early' || !overAverage || !overFund) {
    const lines = [
      from === null ? 'No day has been saved yet.' : `${separate.length} of ${READINGS[0].periods} separate ${PERIOD_WORDS[horizon]} periods are over.`,
      `The first check comes ${firstCheckWords(horizon)} after the first saved day.`,
    ];
    const unpriced = notCounted.missingPrices + notCounted.noFundPrice;
    if (unpriced > 0) lines.push(`${plural(unpriced, 'saved day', 'saved days')} could not be counted, because prices are missing.`);
    return { headline: 'It is too early to say it works.', lines: [...lines, WHAT_A_CHECK_CAN_SHOW] };
  }
  const against = (gap: number, name: string) => `${points(gap)} ${gap > 0 ? 'ahead of' : 'behind'} ${name}`;
  // "behind" is behind either one. Ahead of the other is said too, or the headline and the figures under it disagree.
  const behind = overAverage.meanPct > 0 ? 'So far, ahead of the average company but not the index fund.'
    : overFund.meanPct > 0 ? 'So far, ahead of the index fund but not the average company.'
      : 'So far, the highest ranked companies have not done better.';
  const headline = {
    behind,
    'ahead, could be luck': 'Ahead so far, but it could be luck.',
    ahead: 'Ahead so far, by more than luck usually explains.',
  }[verdict];
  return {
    headline,
    lines: [
      `The top fifth were ${against(overAverage.meanPct, 'the average company')} and ${against(overFund.meanPct, 'the index fund')}, after costs and before dividends.`,
      `Read over ${readAt} separate ${PERIOD_WORDS[horizon]} periods.`,
      WHAT_A_CHECK_CAN_SHOW,
    ],
  };
}
