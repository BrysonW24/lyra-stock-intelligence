// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LevelChart, PriceAroundLevel, RsiReading } from '@/components/ScreenKitLevel';

afterEach(cleanup);
const heights = (path: Element) => [...path.getAttribute('d')!.matchAll(/[ML ]*([\d.-]+) ([\d.-]+)/g)].map((spot) => Number(spot[2]));

describe('the level chart', () => {
  it('washes green only above the middle and red only below it, meeting where the line crosses', () => {
    const { container } = render(<LevelChart points={[0, 4, -4, -2]} days={['21 Dec', '24 Dec']} label="NWR is 2% behind." />);
    expect(screen.getByRole('img', { name: 'NWR is 2% behind.' })).toBeTruthy();
    const middle = Number(container.querySelector('[data-level]')!.getAttribute('y1'));
    const ahead = container.querySelector('[data-wash="ahead"]')!;
    const behind = container.querySelector('[data-wash="behind"]')!;
    // Down the page is a bigger number.
    expect(Math.max(...heights(ahead))).toBeCloseTo(middle, 1);
    expect(Math.min(...heights(ahead))).toBeLessThan(middle);
    expect(Math.min(...heights(behind))).toBeCloseTo(middle, 1);
    expect(Math.max(...heights(behind))).toBeGreaterThan(middle);
    // From +4 on the second day to -4 on the third is level halfway between them.
    for (const wash of [ahead, behind]) expect(wash.getAttribute('d')).toContain(`50.00 ${middle.toFixed(2)}`);
  });

  it('names the middle Level, not 0%, and signs the rest', () => {
    render(<LevelChart points={[0, 9, -9]} days={['21 Dec', '23 Dec']} label="x" />);
    expect(screen.getByText('Level')).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.getByText('+5%')).toBeTruthy();
    expect(screen.getByText('-5%')).toBeTruthy();
  });

  it('draws a stock level all the way without breaking, and nothing from one day', () => {
    const { container, rerender } = render(<LevelChart points={[0, 0, 0]} days={['21 Dec', '23 Dec']} label="Level." />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(screen.getByText('Level')).toBeTruthy();
    rerender(<LevelChart points={[0]} days={[]} label="x" />);
    expect(container.innerHTML).toBe('');
  });
});

describe('one RSI reading', () => {
  const dot = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-reading]')!.style.left;

  it.each([[38, '38%'], [140, '100%'], [-3, '0%']])('puts %s on the line at %s', (reading, at) => {
    const { container } = render(<RsiReading reading={reading} name="RSI of LOW" />);
    expect(dot(container)).toBe(at);
    expect([...container.querySelectorAll<HTMLElement>('[data-level]')].map((level) => level.style.left)).toEqual(['30%', '70%']);
  });

  it.each([[24, 'at or below 30, oversold'], [30, 'at or below 30, oversold'], [55, 'between the two levels'], [70, 'at or above 70, overbought']])('says where %s is', (reading, where) => {
    render(<RsiReading reading={reading} name="RSI of LOW" />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(`RSI of LOW: ${reading} on a line from 0 to 100, ${where}. Oversold is 30, overbought is 70.`);
  });

  it('draws nothing for a reading that is not a number', () => {
    const { container } = render(<RsiReading reading={Number.NaN} name="RSI of LOW" />);
    expect(container.innerHTML).toBe('');
  });
});

describe('a price around the reader\'s own level', () => {
  const marks = [120, 110, 100, 90];
  const words = (mark: number) => String(mark);

  it('draws the price in ink with the level dashed across it, green above the level and red below', () => {
    const { container } = render(<PriceAroundLevel points={[100, 110, 90, 95]} level={100} marks={marks} markWords={words} days={['21 Dec', '22 Dec', '24 Dec']} label="NWR closes and your level." />);
    expect(screen.getByRole('img', { name: 'NWR closes and your level.' })).toBeTruthy();
    const level = Number(container.querySelector('[data-level="100"]')!.getAttribute('y1'));
    const above = container.querySelector('[data-wash="above"]')!;
    const below = container.querySelector('[data-wash="below"]')!;
    // Down the page is a bigger number.
    expect(Math.max(...heights(above))).toBeCloseTo(level, 1);
    expect(Math.min(...heights(above))).toBeLessThan(level);
    expect(Math.min(...heights(below))).toBeCloseTo(level, 1);
    expect(Math.max(...heights(below))).toBeGreaterThan(level);
    // From 110 on the second day to 90 on the third crosses the level halfway between them.
    for (const wash of [above, below]) expect(wash.getAttribute('d')).toContain(`50.00 ${level.toFixed(2)}`);
    expect(container.querySelector('[data-line="own"]')!.getAttribute('class')).toContain('stroke-ink');
    expect(container.querySelector('[data-level="100"]')!.getAttribute('stroke-dasharray')).toBe('6 4');
    // The gridline prices are down the right, and the level has no word there: the key under the chart names it.
    expect(marks.every((mark) => screen.getByText(String(mark)))).toBe(true);
    expect([...container.querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['21 Dec', '22 Dec', '24 Dec']);
  });

  it('draws nothing from one close, or for a level off the scale', () => {
    const { container, rerender } = render(<PriceAroundLevel points={[100]} level={100} marks={marks} markWords={words} days={[]} label="x" />);
    expect(container.innerHTML).toBe('');
    rerender(<PriceAroundLevel points={[100, 110]} level={60} marks={marks} markWords={words} days={[]} label="x" />);
    expect(container.innerHTML).toBe('');
    rerender(<PriceAroundLevel points={[100, 100, 100]} level={100} marks={marks} markWords={words} days={[]} label="x" />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });
});
