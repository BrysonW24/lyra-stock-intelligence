// @vitest-environment jsdom
/** "How you pick a name" as onboarding-strategy-v3.html draws it: its questions, the match, All seven, a laptop, a failed save. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import { StrategyPicker, StrategyReading, type StrategyValue } from '@/components/onboarding/StrategyPicker';
import { SAMPLE_SHAPES } from '@/components/onboarding/StrategyPictures';
import { getStrategyList } from '@/lib/strategy';
import type { HoldTime } from '@/lib/hold-time';
import type { RiskComfort } from '@/lib/onboarding';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The page's part: it holds the answer, and Next saves whatever it holds at that moment. */
type Failed = { headline: string; lines?: string[]; again?: boolean };
function Page({ onNext, onClose = () => {}, riskComfort, hold, beginner, failed }: { onNext: (value: StrategyValue) => void; onClose?: () => void; riskComfort?: RiskComfort; hold?: HoldTime; beginner?: boolean; failed?: Failed }) {
  const [value, setValue] = useState<StrategyValue>({ strategyId: 'momentum-recovery', overrides: {} });
  return <StrategyPicker value={value} onChange={setValue} onNext={() => onNext(value)} onClose={onClose} failed={failed} riskComfort={riskComfort} hold={hold} beginner={beginner} hasSavedStrategy={false} />;
}

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const lines = () => [...document.querySelectorAll('ul button')].map((row) => [...row.querySelectorAll('span.block')].map((line) => line.textContent));
const count = () => screen.getByRole('progressbar', { name: 'How you pick a name' }).getAttribute('aria-valuetext');
/** How far a small line runs from its highest point to its lowest, in percent of its box. */
const travel = (picture: Element) => {
  const heights = [...picture.querySelector('path')!.getAttribute('d')!.matchAll(/[ML]\S+ (\S+)/g)].map(([, height]) => Number(height));
  return Math.max(...heights) - Math.min(...heights);
};
const source = () => document.querySelector('a[href="/account/how-it-works"]')?.parentElement?.textContent?.replace(/\u00a0/g, ' ');

function answerAll() {
  tap(/^A few months/);
  tap('Some');
}

describe('its questions', () => {
  it('asks how long, with a picture on each answer, then how much volatility', () => {
    render(<Page onNext={() => {}} />);
    expect(screen.getByRole('heading', { level: 1, name: 'How long do you hold?' })).toBeTruthy();
    expect(screen.getByText('How you pick a name')).toBeTruthy();
    expect(count()).toBe('1 of 2');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(lines()).toEqual([['Years', 'Buy and leave it'], ['A few months', 'Ride a move'], ['Days', 'In and out'], ['Not sure yet']]);
    expect(document.querySelectorAll('ul button svg[data-hold]')).toHaveLength(3);

    tap(/^A few months/);
    expect(count()).toBe('2 of 2');
    expect(screen.getByRole('heading', { level: 1, name: 'How much volatility?' })).toBeTruthy();
    expect(lines()).toEqual([['A little'], ['Some'], ['A lot']]);
    // One wave at three sizes, calm to wild, and none runs out of its box.
    const [little, some, lot] = [...document.querySelectorAll('ul button svg[data-swing]')].map(travel);
    expect(little! * 3).toBeLessThan(some!);
    expect(some! * 2).toBeLessThan(lot!);
    expect(lot!).toBeLessThan(100);
    expect(screen.getByText('Lines are sample shapes, not real shares')).toBeTruthy();
  });

  it('never asks risk: the first-run answer feeds the match', () => {
    for (const [risk, match] of [[undefined, 'Oversold Recovery'], ['conservative', 'Trend Continuation'], ['experimental', 'Breakout Watch']] as const) {
      render(<Page onNext={() => {}} riskComfort={risk} />);
      expect(screen.queryByRole('button', { name: 'Cautious' })).toBeNull();
      tap(/^A few months/);
      expect(screen.queryByRole('button', { name: 'Cautious' })).toBeNull();
      tap('Some');
      expect(screen.getByRole('heading', { level: 1, name: match })).toBeTruthy();
      cleanup();
    }
  });

  it('asks only the volatility of a reader who has said how long they hold, and that answer feeds the match', () => {
    for (const [hold, beginner, match] of [
      ['years', false, 'Trend Continuation'], ['months', false, 'Oversold Recovery'], ['days', false, 'Breakout Watch'],
      // Someone new is never matched to the set for active traders.
      ['days', true, 'Oversold Recovery'], ['unsure', false, 'Oversold Recovery'],
    ] as const) {
      render(<Page onNext={() => {}} hold={hold} beginner={beginner} />);
      expect(count()).toBe('1 of 1');
      tap('Some');
      expect(screen.getByRole('heading', { level: 1, name: match }), `${hold}, new: ${beginner}`).toBeTruthy();
      cleanup();
    }
  });

  it('marks no picture for an approach saved in the old words', () => {
    render(<StrategyPicker value={{ strategyId: 'trend-continuation', overrides: { approach: 'compound', growth: 'steady' } }}
      onChange={() => {}} onClose={() => {}} onNext={() => {}} hasSavedStrategy />);
    expect(screen.getByRole('heading', { level: 1, name: 'How long do you hold?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Years/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('marks the answer given, in blue, when the reader comes back to it', () => {
    render(<Page onNext={() => {}} />);
    tap(/^A few months/);
    tap('Back');
    expect(screen.getByRole('button', { name: /^A few months/ }).className).toContain('border-blue');
    expect(screen.getByRole('button', { name: /^Years/ }).className).not.toContain('border-blue');
  });
});

describe('the match', () => {
  it('is the shape it looks for, then Fits and Track record, Use this and See all seven', () => {
    render(<Page onNext={() => {}} />);
    answerAll();
    expect(screen.getByText('Your match')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Oversold Recovery' })).toBeTruthy();
    expect(count()).toBe('Done');
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    const card = within(screen.getByRole('region', { name: 'Beaten down, starting to turn' }));
    expect(card.getByRole('img', { name: 'A sample shape over 6 months, not a real share: starts to turn at -29%, ends at -18%' })).toBeTruthy();
    for (const words of ['Starts to turn', 'A sample shape over 6 months', 'Jul', 'Oct', 'Dec', '0%']) expect(card.getByText(words), words).toBeTruthy();
    expect(card.getByText('Fits').parentElement?.textContent).toBe('FitsBalanced');
    expect(card.getByText('Track record').parentElement?.textContent).toBe('Track recordNot measured yet');
    // The line over the shape says what it looks for; the rules in figures are not repeated here.
    expect(screen.queryByText('What it looks for')).toBeNull();
    expect(screen.getByRole('button', { name: 'Use this' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See all seven' })).toBeTruthy();
    expect(source()).toBe('Research, not advice · Change it any time · How it works');
  });

  it('has a shape for each of the seven, with its mark on the line', () => {
    expect(Object.keys(SAMPLE_SHAPES).sort()).toEqual(getStrategyList().map(({ id }) => id).sort());
    for (const [id, { points, mark }] of Object.entries(SAMPLE_SHAPES)) {
      expect(points[0], id).toBe(0);
      expect(points[mark], id).toBeTypeOf('number');
    }
  });

  it('that did not save says so in place of the shape, and Use this becomes Try again', () => {
    const failed = { headline: 'That did not save', lines: ['Nothing changed.', 'Your answers are still here.'], again: true };
    const onNext = vi.fn();
    render(<Page onNext={onNext} failed={failed} />);
    // It is about the match, so no question carries it.
    expect(screen.queryByRole('alert')).toBeNull();
    answerAll();
    expect(screen.getByRole('alert').textContent).toMatch(/That did not save.*Nothing changed\..*Your answers are still here\./);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
    tap('Try again');
    expect(onNext).toHaveBeenCalledWith({ strategyId: 'momentum-recovery', overrides: { approach: 'waves', growth: 'moderate' } });
  });
});

describe('All seven', () => {
  it('opens with Back, its title and "Tap one to use it", and lists each set with a short line', () => {
    render(<Page onNext={() => {}} />);
    answerAll();
    tap('See all seven');
    expect(screen.getByRole('heading', { level: 1, name: 'All seven' })).toBeTruthy();
    expect(screen.getByText('Tap one to use it')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
    expect(lines()).toEqual([
      ['Oversold Recovery', 'Beaten down, starting to turn'],
      ['Oversold Bounce', 'Sold off hard, may snap back'],
      ['Trend Continuation', 'Climbing steadily'],
      ['Breakout Watch', 'Coiling near a key level'],
      ['Overextended Risk', 'Run too hot: a caution flag'],
      ['High score, flat momentum', 'Scores well, but momentum is flat'],
      ['High Hype, Low Confirmation', 'High score, but trend and volume do not back it yet'],
    ]);
    expect([...document.querySelectorAll('ul button svg[data-shape-of]')].map((shape) => shape.getAttribute('data-shape-of'))).toEqual(getStrategyList().map(({ id }) => id));
    const list = within(document.querySelector('ul')!);
    expect(list.getAllByRole('button').filter((row) => row.getAttribute('aria-pressed') === 'true').map((row) => row.textContent)).toEqual(['Oversold RecoveryBeaten down, starting to turnMatch']);
    expect(source()).toBe('Sample shapes · Research, not advice · How it works');
  });

  it('uses a set on one tap, with the answers given', () => {
    const onNext = vi.fn();
    render(<Page onNext={onNext} />);
    answerAll();
    tap('See all seven');
    fireEvent.click(screen.getByRole('button', { name: /^Oversold Bounce/ }));
    // It takes the match's place while it saves, and is not called the match.
    expect(screen.getByRole('heading', { level: 1, name: 'Oversold Bounce' })).toBeTruthy();
    expect(screen.getByText('Your choice')).toBeTruthy();
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledWith({ strategyId: 'oversold-bounce', overrides: { approach: 'waves', growth: 'moderate' } });
  });

  it('Back returns to the match', () => {
    render(<Page onNext={() => {}} />);
    answerAll();
    tap('See all seven');
    tap('Back');
    expect(screen.getByRole('heading', { level: 1, name: 'Oversold Recovery' })).toBeTruthy();
  });
});

describe('High score, flat momentum (ruling, 21 Dec)', () => {
  const LINE = 'Scores well, but momentum is flat.';

  it('says one line on every screen of setup: the full run\'s list, All seven and its own match', () => {
    // The full run's strategy step, where the cards sit under Advanced.
    render(<StrategyPicker value={{ strategyId: 'earnings-caution', overrides: {} }} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /^Advanced/ }));
    expect(screen.getByRole('button', { name: /^High score, flat momentum/ }).textContent).toContain(LINE);
    cleanup();

    // Change my setup, with this set saved: its own match, then All seven.
    function Saved() {
      const [value, setValue] = useState<StrategyValue>({ strategyId: 'earnings-caution', overrides: {} });
      return <StrategyPicker value={value} onChange={setValue} onNext={() => {}} onClose={() => {}} hasSavedStrategy />;
    }
    render(<Saved />);
    fireEvent.click(screen.getByRole('button', { name: /^Current choice/ }));
    expect(screen.getByText('Your choice')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'High score, flat momentum' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: LINE.slice(0, -1) })).toBeTruthy();
    tap('See all seven');
    expect(lines().find(([name]) => name === 'High score, flat momentum')).toEqual(['High score, flat momentum', LINE.slice(0, -1)]);
    expect(document.body.textContent).not.toMatch(/barely moving|gone flat|RSI moving/);
  });
});

describe('on a laptop', () => {
  it('puts All seven beside the match, with Close by Use this, and a tap there uses it', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', media: query, addEventListener() {}, removeEventListener() {} }));
    const onNext = vi.fn();
    const onClose = vi.fn();
    render(<Page onNext={onNext} onClose={onClose} />);
    // A question is one column there too.
    expect(screen.queryByRole('heading', { name: 'All seven' })).toBeNull();
    answerAll();
    expect(screen.getByRole('heading', { level: 1, name: 'Oversold Recovery' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'All seven' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all seven' })).toBeNull();
    expect(source()).toBe('Sample shapes · Research, not advice · Change it any time · How it works');
    tap('Close');
    expect(onClose).toHaveBeenCalledTimes(1);
    tap(/^Trend Continuation/);
    expect(onNext).toHaveBeenCalledWith({ strategyId: 'trend-continuation', overrides: { approach: 'waves', growth: 'moderate' } });
    expect(screen.getByRole('heading', { level: 1, name: 'Trend Continuation' })).toBeTruthy();
    // The answers still led to the first one.
    expect(screen.getByRole('button', { name: /^Oversold Recovery/ }).textContent).toContain('Match');
  });
});

describe('while the saved answers are read', () => {
  it('counts no question and can be closed', () => {
    const onClose = vi.fn();
    render(<StrategyReading onClose={onClose} />);
    expect(screen.getByRole('status').textContent).toBe('Reading your saved answers');
    expect(screen.queryByRole('progressbar')).toBeNull();
    tap('Close');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
