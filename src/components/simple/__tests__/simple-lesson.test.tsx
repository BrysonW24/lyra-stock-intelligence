// @vitest-environment jsdom
/** Home's card from Learn (learn-nudges-v3.html): the day's lesson until it is done, then the fact of the day. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SimpleLesson } from '@/components/simple/SimpleLesson';
import { tipFor } from '@/components/simple/SimpleTip';
import { LEARN_PROGRESS_KEY } from '@/lib/learn-progress';
import { TRACKS } from '@/lib/lessons';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const DAY = '2026-12-24';
const finished = (done: Record<string, string>) => window.localStorage.setItem(LEARN_PROGRESS_KEY, JSON.stringify({ v: 1, done }));
/** Every lesson of the first track before "Risk comes first", so that one is next. */
const BEFORE_RISK = Object.fromEntries(TRACKS[0]!.lessons.slice(0, TRACKS[0]!.lessons.findIndex((lesson) => lesson.id === 'risk-comes-first')).map((lesson) => [lesson.id, '2026-12-18']));

beforeEach(() => {
  installMemoryStorage();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('says Start here on a first visit, and opens the first lesson', async () => {
  render(<SimpleLesson />);
  await screen.findByRole('heading', { name: 'Start here' });
  const link = screen.getByRole('link', { name: /What a share is/ });
  expect(link.getAttribute('href')).toMatch(/^\/education\/lesson\/lyra-itself\//);
  expect(link.textContent).toContain(`the first of ${TRACKS[0]!.lessons.length} short lessons`);
  expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe(`0 of ${TRACKS[0]!.lessons.length}`);
});

it("gives the day's lesson with its track, and how many of that track are done", async () => {
  finished({ fear: '2026-12-18' });
  render(<SimpleLesson largest={41.4} />);
  await screen.findByRole('heading', { name: "Today's lesson" });
  expect(screen.getByRole('link', { name: /Greed/ }).textContent).toContain('minutes · Managing emotions');
  expect(screen.getByRole('progressbar', { name: 'Lessons done in Managing emotions' }).getAttribute('aria-valuetext')).toMatch(/^1 of \d+$/);
  // A large holding is a reason for a lesson on size, and for no other.
  expect(screen.queryByText(/of your portfolio/)).toBeNull();
});

it('ties the lesson on risk to a holding past the limit, and says nothing of one that is not', async () => {
  finished(BEFORE_RISK);
  const view = render(<SimpleLesson largest={41.4} />);
  expect((await screen.findByRole('link', { name: /Risk comes first/ })).textContent).toContain('one holding is 41% of your portfolio');
  view.unmount();
  render(<SimpleLesson largest={null} />);
  const link = await screen.findByRole('link', { name: /Risk comes first/ });
  expect(link.textContent).not.toContain('portfolio');
  expect(link.textContent).toContain(TRACKS[0]!.title);
});

it('turns to the fact of the day once a lesson is finished today, never both', async () => {
  finished({ fear: DAY });
  render(<SimpleLesson />);
  await screen.findByRole('heading', { name: 'Fact of the day' });
  expect(screen.queryByText("Today's lesson")).toBeNull();
  expect(screen.getByRole('link').getAttribute('href')).toBe(tipFor(DAY)!.url);
});

it('says the lesson could not be read when the device gives nothing back, with Learn one tap away', async () => {
  window.localStorage.setItem(LEARN_PROGRESS_KEY, '{not json');
  render(<SimpleLesson />);
  await screen.findByText("Today's lesson could not be read just now");
  expect(screen.getByRole('link', { name: /Open Learn/ }).getAttribute('href')).toBe('/education');
  expect(screen.queryByText('Start here')).toBeNull();
});
