// @vitest-environment jsdom
/**
 * The stock page's row of jumps (v4-13): which jumps a name has, and where each lands. That the row stays in view while
 * the page scrolls is a browser's to show; here, that it is built so it can.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/tickers/NVDA', useSearchParams: () => new URLSearchParams() }));

import { TickerDetail } from '@/components/TickerDetail';
import { PriceChart } from '@/components/ScreenKitPrice';
import { JumpRow } from '@/components/tickers/JumpRow';
import { TalkBars } from '@/components/tickers/TalkBars';
import { demoDashboardData } from '@/lib/demo-data';

const signal = { ...demoDashboardData.signals[0]!, sample: false };
const names = (extra: Partial<React.ComponentProps<typeof TickerDetail>> = {}) => {
  const html = renderToStaticMarkup(<TickerDetail signal={signal} intel={{ news: [], newsSource: 'live', pageMode: 'supabase' }} now={new Date('2026-12-14T10:41:00Z')} {...extra} />);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { doc, words: [...doc.querySelectorAll('[data-testid="ticker-jumps"] button')].map((button) => button.textContent) };
};

const landed: string[] = [];
beforeEach(() => {
  landed.length = 0;
  Element.prototype.scrollIntoView = function land(this: Element) { landed.push(this.id); };
  // jsdom draws nothing, so a place says its own height.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function size(this: Element) {
    return { height: Number(this.getAttribute('data-height') ?? 0) } as DOMRect;
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

it('names only the parts a company has, in the page order', () => {
  expect(names({ whatItDoes: <p>Does</p>, money: <p>Money</p>, yours: true }).words).toEqual(['Price', 'Why', 'Business', 'Money', 'News', 'Yours']);
  expect(names().words).toEqual(['Price', 'Why', 'News']);
});

it('has a place on the page for every jump it can offer', () => {
  const { doc } = names({ whatItDoes: <p>Does</p>, whoRunsIt: <p>Runs</p>, money: <p>Money</p>, whatIsNew: <p>New</p>, position: <p>Yours</p>, yours: true });
  for (const mark of ['price', 'why', 'business', 'who-runs', 'money', 'news', 'new', 'position', 'yours', 'more']) expect(doc.querySelector(`[data-jump="${mark}"]`), mark).not.toBeNull();
});

it('is under the name, in a column it can stay in view down', () => {
  const row = names().doc.querySelector('[data-testid="ticker-jumps"]')!;
  expect(row.className.split(' ')).toContain('sticky');
  expect(row.previousElementSibling!.getAttribute('data-testid')).toBe('ticker-who');
  expect(row.parentElement!.className.split(' ')).toContain('flex-col');
});

it('lands on the copy that is drawn, moves the keyboard there, and adds no step for Back', () => {
  const steps = window.history.length;
  render(<><JumpRow jumps={[{ name: 'Money', to: ['money', 'more'] }]} /><div id="phone" data-jump="money" data-height="0" /><div id="laptop" data-jump="money" data-height="90" /></>);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'On this page' })).getByRole('button', { name: 'Money' }));
  expect(landed).toEqual(['laptop']);
  expect(document.activeElement!.id).toBe('laptop');
  expect(window.history.length).toBe(steps);
  expect(window.location.hash).toBe('');
});

it('goes to the next best place when a part drew nothing', () => {
  render(<><JumpRow jumps={[{ name: 'News', to: ['news', 'new', 'more'] }]} /><div id="news" data-jump="news" data-height="0" /><div id="more" data-jump="more" data-height="60" /></>);
  fireEvent.click(screen.getByRole('button', { name: 'News' }));
  expect(landed).toEqual(['more']);
});

it('takes a phone to Your position under the price, and a laptop, where that copy is hidden, to the right column', () => {
  const row = <JumpRow jumps={[{ name: 'Yours', to: ['position', 'yours', 'more'] }]} />;
  const { unmount } = render(<>{row}<div id="under-price" data-jump="position" data-height="120" /><div id="book" data-jump="yours" data-height="90" /></>);
  fireEvent.click(screen.getByRole('button', { name: 'Yours' }));
  unmount();
  render(<>{row}<div id="under-price" data-jump="position" data-height="0" /><div id="book" data-jump="yours" data-height="90" /></>);
  fireEvent.click(screen.getByRole('button', { name: 'Yours' }));
  expect(landed).toEqual(['under-price', 'book']);
});

it('stays over the words a chart opens: each plot keeps its own layers', () => {
  const day = (from: string, stories: number, loud: boolean) => ({ from, to: from, stories, loud });
  const { container } = render(
    <>
      <PriceChart points={[1, 2, 3]} marks={[3, 1]} markWords={String} label="Price" event={{ at: 1, title: '2 Dec', detail: 'Contract' }} />
      <TalkBars bars={[day('2026-12-01', 3, true), day('2026-12-02', 1, false)]} stops={[0]} at={0} onChoose={() => {}} usual={null} label="Stories" />
    </>,
  );
  expect(container.querySelector('[data-pin-label]')!.closest('.isolate')).not.toBeNull();
  expect(container.querySelector('[data-picked]')!.closest('.isolate')).not.toBeNull();
});

it('says there are more words to the right, until the last one is in view', () => {
  const wide = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(617);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(320);
  const jumps = ['Price', 'Why', 'Business', 'Money', 'News'].map((name) => ({ name, to: [name] }));
  const { container, unmount } = render(<JumpRow jumps={jumps} />);
  const sign = () => container.querySelector('[data-more-words]');
  const words = container.querySelector('ul')!;
  expect(sign()).not.toBeNull();
  expect(sign()!.getAttribute('aria-hidden')).toBe('true');
  words.scrollLeft = 120;
  fireEvent.scroll(words);
  expect(sign()).not.toBeNull();
  words.scrollLeft = 297;
  fireEvent.scroll(words);
  expect(sign()).toBeNull();
  unmount();
  // Words that fit have nothing to say.
  wide.mockReturnValue(320);
  expect(render(<JumpRow jumps={jumps} />).container.querySelector('[data-more-words]')).toBeNull();
});
