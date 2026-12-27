// @vitest-environment jsdom
/**
 * The kit pieces portfolio-holding-v3.html adds to: a price line in a holding's own colour against the price paid,
 * the bar from a price to the reader's own level, and a row that tells what is under it whether it is open.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RowOpener, useRowOpen } from '@/components/ScreenKitOpen';
import { PriceChart } from '@/components/ScreenKitPrice';
import { LevelGap } from '@/components/ScreenKitTracks';

afterEach(cleanup);

describe('PriceChart against one price', () => {
  const chart = { marks: [26, 24, 22, 20], markWords: (mark: number) => String(mark), label: 'Example price' };

  it('draws the line and its end in the colour the name keeps, not green or red', () => {
    const { container } = render(<PriceChart {...chart} points={[21, 25]} slot={1} />);
    const line = container.querySelector('[data-line]')!.getAttribute('class')!;
    expect(line).toContain('stroke-series-2');
    expect(line).not.toMatch(/stroke-(positive|negative)/);
    expect(container.querySelector('.bg-series-2')).toBeTruthy();
    // The line takes no side, so nothing is washed under it.
    expect(container.querySelectorAll('[data-wash]')).toHaveLength(0);
  });

  it('washes the space between the line and the price, crossing where the line crosses', () => {
    const { container } = render(<PriceChart {...chart} points={[21, 25]} slot={1} against={23} />);
    const washes = [...container.querySelectorAll('[data-wash]')];
    expect(washes.map((wash) => [wash.getAttribute('data-wash'), wash.getAttribute('class')])).toEqual([['ahead', 'fill-positive'], ['behind', 'fill-negative']]);
    // 23 is half way down the scale, and the line passes it half way along.
    expect(washes[0]!.getAttribute('d')).toBe('M0.00 50.00 L50.00 50.00 L100.00 16.67 L100.00 50.00 L0.00 50.00 Z');
    expect(washes[1]!.getAttribute('d')).toBe('M0.00 83.33 L50.00 50.00 L100.00 50.00 L100.00 50.00 L0.00 50.00 Z');
    // It draws the price's own dashed line: the page does not pass it as a level as well.
    expect([...container.querySelectorAll('[data-level]')].map((dash) => dash.getAttribute('data-level'))).toEqual(['23']);
  });

  it('draws and washes nothing against a price that is off the scale', () => {
    const { container } = render(<PriceChart {...chart} points={[21, 25]} slot={1} against={40} />);
    expect(container.querySelectorAll('[data-wash]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-level]')).toHaveLength(0);
  });

  it('draws a line that is no one name in ink, over the kit’s one neutral wash', () => {
    const { container } = render(<PriceChart {...chart} points={[25, 21]} slot="own" />);
    expect(container.querySelector('[data-line]')!.getAttribute('class')).toBe('stroke-ink');
    expect(container.querySelector('.bg-ink')).toBeTruthy();
    const washes = [...container.querySelectorAll('[data-wash]')];
    expect(washes.map((wash) => [wash.getAttribute('class'), wash.getAttribute('opacity')])).toEqual([['fill-ink-3', '0.1']]);
  });

  it('washes nothing under a line whose alerts are shaded, whatever its colour', () => {
    const { container } = render(<PriceChart {...chart} points={[21, 25]} slot="own" against={23} alerts={[{ side: 'above', price: 24 }]} />);
    expect(container.querySelectorAll('[data-wash]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-alert-area]')).toHaveLength(1);
  });

  it('keeps the wash under the line where nothing new is asked for', () => {
    const { container } = render(<PriceChart {...chart} points={[21, 25]} />);
    expect(container.querySelectorAll('[data-wash]')).toHaveLength(1);
    expect(container.querySelector('[data-price-chart]')!.className).toContain('h-[200px]');
  });

  it('puts each mark on the line by its shape, and leaves out one with no place', () => {
    const { container } = render(<PriceChart {...chart} points={[21, 25]} pins={[{ at: 0, kind: 'buy' }, { at: 1, kind: 'dividend' }, { at: 5, kind: 'dividend' }]} />);
    const pins = [...container.querySelectorAll('[data-pin]')];
    expect(pins.map((pin) => pin.getAttribute('data-pin'))).toEqual(['buy', 'dividend']);
    expect(pins.map((pin) => pin.querySelector('[data-shape]')!.getAttribute('data-shape'))).toEqual(['buy', 'dividend']);
    expect(pins.every((pin) => pin.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('keeps a mark on its own day when a close before it is missing, and leaves out one whose own close is', () => {
    const points = [21, Number.NaN, 22, 25];
    const { container } = render(<PriceChart {...chart} points={points} pins={[{ at: 1, kind: 'buy' }, { at: 2, kind: 'dividend' }, { at: 3, kind: 'sell' }]} />);
    // Three closes are drawn, so 22 is half way along and 25 is at the end. Nothing is put on the missing day.
    const pins = [...container.querySelectorAll<HTMLElement>('[data-pin]')];
    expect(pins.map((pin) => [pin.getAttribute('data-pin'), pin.style.left, pin.style.top])).toEqual([['dividend', '50%', '66.67%'], ['sell', '100%', '16.67%']]);
  });

  it('is 112 or 176px high where the page asks for it', () => {
    const height = (tall: 112 | 176) => {
      const { container } = render(<PriceChart {...chart} points={[21, 25]} tall={tall} />);
      return container.querySelector('[data-price-chart]')!.className;
    };
    expect(height(112)).toContain('h-[112px]');
    expect(height(176)).toContain('h-[176px]');
  });
});

describe('LevelGap', () => {
  const fill = () => document.querySelector<HTMLElement>('[data-level-fill]');
  const mark = () => document.querySelector<HTMLElement>('[data-level-mark]')!.style.left;
  const gap = (level: number, now: number) => (
    <LevelGap level={{ price: level, text: `${level} level` }} now={{ price: now, text: `${now} now` }} head={{ name: 'Now, above your level by', figure: '70' }} label="Example gap" />
  );

  it('fills between the level and the price, with the line at the level and each price under its own end', () => {
    render(gap(110, 180));
    expect([fill()!.style.left, fill()!.style.width]).toEqual(['10%', '80%']);
    expect(mark()).toBe('10%');
    const words = document.querySelector('[data-level-gap]')!.textContent!;
    expect(words).toContain('Now, above your level by');
    expect(words.indexOf('110 level')).toBeLessThan(words.indexOf('180 now'));
    expect(screen.getByRole('img', { name: 'Example gap' })).toBeTruthy();
  });

  it('puts the level at the right when the price is under it', () => {
    render(gap(110, 95));
    expect(mark()).toBe('90%');
    const words = document.querySelector('[data-level-gap]')!.textContent!;
    expect(words.indexOf('95 now')).toBeLessThan(words.indexOf('110 level'));
  });

  it('is never green or red: above a level is not good and below it is not bad', () => {
    render(gap(110, 95));
    expect(fill()!.className).toContain('bg-series-1');
    expect(fill()!.className).not.toMatch(/positive|negative/);
  });

  it('draws the line alone when the two are the same, and nothing without a price', () => {
    render(gap(110, 110));
    expect(fill()).toBeNull();
    expect(mark()).toBe('50%');
    cleanup();
    const { container } = render(gap(110, Number.NaN));
    expect(container.firstChild).toBeNull();
  });
});

describe('a row that opens', () => {
  function Says() {
    return <span data-says>{useRowOpen() ? 'open' : 'closed'}</span>;
  }
  const says = () => document.querySelector('[data-says]')!.textContent;

  it('tells what is under it whether it is open', () => {
    render(<ul><li className="relative"><RowOpener label="NVDA details"><Says /></RowOpener></li></ul>);
    expect(says()).toBe('closed');
    fireEvent.click(screen.getByRole('button', { name: 'NVDA details' }));
    expect(says()).toBe('open');
  });

  it('reads as open where there is no row around it', () => {
    render(<Says />);
    expect(says()).toBe('open');
  });
});
