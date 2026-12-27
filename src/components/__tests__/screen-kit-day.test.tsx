// @vitest-environment jsdom
/**
 * The clock bar (ScreenKitDay.tsx): one day from midnight to midnight, shared by Account, Message times and
 * Notifications. Quiet hours are drawn where they are saved, and each mark is at its own time.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ClockBar, ClockHours, quietParts, throughDay } from '@/components/ScreenKitDay';

afterEach(cleanup);

const places = (container: HTMLElement, selector: string) => [...container.querySelectorAll<HTMLElement>(selector)].map((node) => Number.parseFloat(node.style.left));

describe('where a time is on the day', () => {
  it('places midnight at the start, noon in the middle and 6pm at three quarters', () => {
    expect(['00:00', '12:00', '18:00'].map(throughDay)).toEqual([0, 50, 75]);
  });

  it('draws quiet hours that run past midnight at both ends of the day, and none when they are off or empty', () => {
    expect(quietParts({ from: '18:00', to: '06:00' })).toEqual([{ from: 0, to: 25 }, { from: 75, to: 100 }]);
    expect(quietParts({ from: '12:00', to: '18:00' })).toEqual([{ from: 50, to: 75 }]);
    // Until midnight is one part: the one before it would be empty.
    expect(quietParts({ from: '18:00', to: '00:00' })).toEqual([{ from: 75, to: 100 }]);
    expect(quietParts({ from: '22:00', to: '22:00' })).toEqual([]);
    expect(quietParts(null)).toEqual([]);
  });
});

describe('the bar', () => {
  it('marks each time, twice when two are at one time, and is silent: the page says the times', () => {
    const { container } = render(<ClockBar quiet={{ from: '18:00', to: '06:00' }} sent={['06:00', '18:00', '18:00']} />);
    expect(places(container, '[data-sent]')).toEqual([25, 75, 75]);
    expect(places(container, '[data-quiet]')).toEqual([0, 75]);
    expect(container.querySelector('[data-day-strip]')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('stands with quiet hours alone, and as an empty track with neither', () => {
    const { container } = render(<><ClockBar quiet={{ from: '22:00', to: '07:00' }} /><ClockBar quiet={null} /></>);
    const [alone, empty] = [...container.querySelectorAll<HTMLElement>('[data-day-strip]')];
    expect([alone!, empty!].map((bar) => [bar.querySelectorAll('[data-quiet]').length, bar.querySelectorAll('[data-sent]').length])).toEqual([[2, 0], [0, 0]]);
  });

  it('puts each hour under its own place, with the two midnights at the ends', () => {
    const { container } = render(<ClockHours />);
    const hours = [...container.querySelectorAll<HTMLElement>('[data-day-hours-line] > span')];
    expect(hours.map((hour) => hour.textContent)).toEqual(['12am', '6am', '12pm', '6pm', '12am']);
    expect(hours.slice(1, 4).map((hour) => Number.parseFloat(hour.style.left))).toEqual([25, 50, 75]);
  });
});
