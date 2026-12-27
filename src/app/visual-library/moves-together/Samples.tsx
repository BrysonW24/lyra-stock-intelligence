'use client';

import { useState } from 'react';
import { TogetherView } from '@/components/portfolio/TogetherCards';
import { made, STATES } from './sample';

const SAMPLES = STATES.map(({ name, names, read, index, limitPct }) => ({ name, ...made(names, index), start: read, limitPct: limitPct ?? null }));

/** One state of the cards. `failed` starts as a read that failed, and Try again draws the cards, as a read that works does. */
function Sample({ name, holdings, read, start, limitPct }: (typeof SAMPLES)[number]) {
  const [failed, setFailed] = useState(start === 'failed');
  return (
    <div data-state={name}>
      <TogetherView holdings={holdings} read={start === 'loading' ? undefined : failed ? null : read} limitPct={limitPct} onAgain={() => setFailed(false)} />
    </div>
  );
}

/** Every state of the cards, one under another. */
export function MovesTogetherSamples() {
  return SAMPLES.map((sample) => <Sample key={sample.name} {...sample} />);
}
