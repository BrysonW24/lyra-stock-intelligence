// @vitest-environment jsdom
/**
 * Ask in the phone's bar is a tile, bigger than the icons beside it. It takes only an icon's room, so the bar keeps its
 * height and every word sits on one line, and it stays clear of the bar's top edge. At 34px it sat on that edge.
 */
import { cleanup, render } from '@testing-library/react';
import { House } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));

import { PhoneBar } from '@/components/PhoneBar';
import type { PhoneBarContents } from '@/components/between-pages';

const BAR: PhoneBarContents = { items: [{ href: '/', short: 'Home', icon: House }], exploreName: 'Explore', explorePages: ['/themes'], daily: true };

afterEach(cleanup);

/** The pixels a class such as `h-[28px]` or `-mt-[8px]` sets on what was drawn, and 0 when it sets none. */
const px = (drawn: Element, name: string) => Number(new RegExp(`(?:^|\\s)${name}-\\[(\\d+)px\\]`).exec(drawn.getAttribute('class') ?? '')?.[1] ?? 0);

function bar() {
  render(<PhoneBar bar={BAR} pathname="/" onExplore={() => undefined} />);
  const ask = document.querySelector('[data-count="ask-open"]')!;
  const home = document.querySelector('[data-bar-label="Home"]')!.closest('a')!;
  return { ask, tile: ask.querySelector('span')!, row: ask.parentElement!, icon: Number(home.querySelector('svg')!.getAttribute('height')) };
}

describe('the Ask tile in the phone bar', () => {
  it('is bigger than the icons beside it and takes only the room of one', () => {
    const { tile, icon } = bar();
    expect(icon).toBe(18);
    expect(px(tile, 'h')).toBeGreaterThan(icon);
    expect(px(tile, 'w')).toBe(px(tile, 'h'));
    expect(px(tile, 'h') - px(tile, '-mt') - px(tile, '-mb')).toBe(icon);
  });

  it('leaves at least 4px of the bar showing above it', () => {
    const { ask, tile, row } = bar();
    const above = px(row, 'pt') + px(ask, 'py');
    expect(above).toBeGreaterThan(0);
    expect(above - px(tile, '-mt')).toBeGreaterThanOrEqual(4);
  });
});
