'use client';

import { useId, useState } from 'react';
import { LOAN_LIMIT, SLIDERS, sliderFigure, type SliderPicture, type WayPicture } from '@/lib/ways-pictures';

const CARD = 'terminal-panel rounded-panel';
const TITLE = 'px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink';
const STEPS = 80;

/** Four small lines: what each side of an option comes to as the share price rises from left to right. */
const SIDES = [
  { name: 'Buy a call', gain: 'no set limit', loss: 'the premium', points: '0,70 50,70 100,8', good: true },
  { name: 'Buy a put', gain: 'until it hits $0', loss: 'the premium', points: '0,8 50,70 100,70', good: true },
  { name: 'Sell a call', gain: 'the premium', loss: 'no limit', points: '0,30 50,30 100,92', good: false },
  { name: 'Sell a put', gain: 'the premium', loss: 'until it hits $0', points: '0,92 50,30 100,30', good: false },
];

function FourSides() {
  return (
    <section aria-label="Four sides of an option" className={CARD}>
      <h2 className={TITLE}>Four sides of an option</h2>
      <ul className="grid grid-cols-2 gap-[8px] px-[16px] pb-[8px] pt-[4px]">
        {SIDES.map((side) => (
          <li key={side.name} className="min-w-0 rounded-control border border-line p-[8px]">
            <span className="block text-sub font-semibold text-ink">{side.name}</span>
            <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="my-[6px] block h-[52px] w-full">
              <line x1="0" x2="100" y1="50" y2="50" className="stroke-line-strong" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              <polyline points={side.points} fill="none" className={side.good ? 'stroke-positive' : 'stroke-negative'} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="block text-small text-ink-3">Gain: {side.gain}</span>
            <span className="block text-small text-ink-3">Loss: {side.loss}</span>
          </li>
        ))}
      </ul>
      <p className="px-[16px] pb-[12px] text-small text-ink-3">Left is a lower share price, and right is a higher one.</p>
    </section>
  );
}

function SliderCard({ picture }: { picture: SliderPicture }) {
  const slider = SLIDERS[picture];
  const [at, setAt] = useState(slider.start);
  const id = useId();
  const worth = slider.worth(at);
  const figures = Array.from({ length: STEPS + 1 }, (_, step) => slider.worth(slider.min + ((slider.max - slider.min) * step) / STEPS));
  const high = Math.max(...figures, slider.kind === 'loan' ? LOAN_LIMIT : 0);
  const low = slider.kind === 'money' ? 25_000 : Math.min(...figures, 0);
  const down = (value: number) => 6 + ((high - value) / (high - low)) * 88;
  const across = ((at - slider.min) / (slider.max - slider.min)) * 100;
  const line = figures.map((value, step) => `${((step / STEPS) * 100).toFixed(2)},${down(value).toFixed(2)}`).join(' ');
  /** Where the wash under the line turns: nought for a gain, the lender's limit for a loan. */
  const turn = slider.kind === 'loan' ? down(LOAN_LIMIT) : slider.kind === 'gain' ? down(0) : 0;
  const foot = slider.kind === 'gain' ? down(0) : 94;
  const area = `0,${foot} ${line} 100,${foot}`;
  const [above, below] = slider.kind === 'gain' ? ['fill-positive', 'fill-negative'] : slider.kind === 'loan' ? ['fill-negative', 'fill-blue'] : ['fill-blue', 'fill-blue'];
  const tone = slider.kind === 'gain' ? (worth > 0 ? 'text-positive' : worth < 0 ? 'text-negative-soft' : 'text-ink') : slider.kind === 'loan' && worth >= LOAN_LIMIT ? 'text-negative-soft' : 'text-ink';
  const figure = sliderFigure(slider, at);
  return (
    <section aria-label={slider.title} className={CARD}>
      <h2 className={TITLE}>{slider.title}</h2>
      <div className="px-[16px] pb-[12px]">
        <p className="text-small text-ink-3">{slider.says(at)}</p>
        <p data-way-figure className={`text-[28px] font-bold leading-[1.15] tracking-[-0.02em] tabular-nums ${tone}`}>{figure}</p>
        <p className="text-small text-ink-3">{slider.note(at)}</p>
        {/* The figure above says what the picture shows, so the picture is not read out. */}
        <div aria-hidden className="relative mt-[8px] h-[132px]">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <clipPath id={`${id}-above`}><rect x="0" y="0" width="100" height={turn} /></clipPath>
            <clipPath id={`${id}-below`}><rect x="0" y={turn} width="100" height={100 - turn} /></clipPath>
            <polygon points={area} clipPath={`url(#${id}-above)`} className={above} opacity={0.16} />
            <polygon points={area} clipPath={`url(#${id}-below)`} className={below} opacity={0.16} />
            {slider.kind === 'money' ? null : <line x1="0" x2="100" y1={turn} y2={turn} className={slider.kind === 'loan' ? 'stroke-negative' : 'stroke-line-strong'} strokeWidth={1} strokeDasharray={slider.kind === 'loan' ? '5 4' : undefined} vectorEffect="non-scaling-stroke" />}
            <polyline points={line} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {slider.kind === 'loan' ? <span className="absolute right-0 -translate-y-full text-small text-ink-2" style={{ top: `${turn}%` }}>{LOAN_LIMIT}% limit</span> : null}
          <span className="absolute inset-y-0 border-l border-dashed border-ink-3" style={{ left: `${across}%` }} />
          <span className="absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-blue" style={{ left: `${across}%`, top: `${down(worth)}%` }} />
        </div>
        <input
          type="range"
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={at}
          onChange={(event) => setAt(Number(event.target.value))}
          aria-label="Move it"
          aria-valuetext={`${slider.says(at)}: ${figure}. ${slider.note(at)}`}
          className="m-0 block h-11 w-full cursor-pointer accent-blue"
        />
        <p aria-hidden className="flex justify-between text-small tabular-nums text-ink-3">
          <span>{slider.ends[0]}</span>
          <span>{slider.ends[1]}</span>
        </p>
      </div>
    </section>
  );
}

/** The guide's picture: a figure the reader can move, or the four sides of an option. */
export function WayPictureCard({ picture }: { picture: WayPicture }) {
  return picture === 'four' ? <FourSides /> : <SliderCard picture={picture} />;
}
