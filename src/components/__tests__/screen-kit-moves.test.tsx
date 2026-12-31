// @vitest-environment jsdom
/**
 * The line of moves that send an alert (ScreenKitMoves.tsx). It is drawn from the list the alerts use, so a changed size
 * moves its dot, and falls and rises are told apart by side and by word as well as by colour.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MoveScale, moveSizes } from '@/components/ScreenKitMoves';
import { DEFAULT_WATCHLIST_ALERT_PCTS } from '@/lib/onboarding';

afterEach(cleanup);

const dots = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('[data-move]')].map((dot) => [Number(dot.dataset.move), Number.parseFloat(dot.style.left)]);

describe('the sizes in words', () => {
  it('says each size once, smallest first, whichever way it goes', () => {
    expect(moveSizes(DEFAULT_WATCHLIST_ALERT_PCTS)).toBe('5, 10, 15 and 20%');
    expect(moveSizes([25, -8])).toBe('8 and 25%');
    expect(moveSizes([-10, 10])).toBe('10%');
  });
});

describe('the line', () => {
  it('puts each dot in its true place, falls on the left in red and rises on the right in green', () => {
    const { container } = render(<MoveScale moves={[10, -20, 20, -5]} start="What you paid" />);
    expect(dots(container)).toEqual([[-20, 10], [-5, 40], [10, 70], [20, 90]]);
    const colour = [...container.querySelectorAll('[data-move]')].map((dot) => (dot.className.includes('bg-negative') ? 'red' : dot.className.includes('bg-positive') ? 'green' : 'none'));
    expect(colour).toEqual(['red', 'red', 'green', 'green']);
  });

  it('names the two ends and the start, and says every size aloud', () => {
    const { container } = render(<MoveScale moves={DEFAULT_WATCHLIST_ALERT_PCTS} start="What you paid" />);
    expect(container.textContent).toBe('-20%What you paid+20%');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Down 5, 10, 15 and 20%, up 5, 10, 15 and 20%, counted from what you paid');
  });

  it('stands with moves one way only, and names no end that is not there', () => {
    const { container } = render(<MoveScale moves={[-10, -5]} start="What you paid" />);
    expect(container.textContent).toBe('-10%What you paid');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Down 5 and 10%, counted from what you paid');
  });
});
