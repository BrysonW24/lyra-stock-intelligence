// @vitest-environment jsdom
/** Market Story shows neither of two versions with one time, and says so with the way to the publisher. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DisputedReports } from '@/components/market-story/HeadlineLinks';
import type { StoryHeadline } from '@/lib/market-story/build-facts';
import { composeStory } from '@/lib/market-story/compose';

afterEach(cleanup);

const day = '2026-01-15';
const close = `${day}T21:00:00Z`;
const story = (headlines: StoryHeadline[]) => composeStory({
  now: new Date(`${day}T21:15:00Z`), timeZone: 'America/New_York', previousCloseAt: '2026-01-14T21:00:00Z', snapshot: null,
  signals: [{ symbol: 'AZZ', companyName: 'Azure Zenith', priceChange1d: 5, lastUpdated: close,
    move: { day, open: false }, score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
  headlines, watched: ['AZZ'], held: [], official: [], crossovers: [], catalysts: [],
});
const original = { headline: 'AZZ shipment was 80 units as markets rose', source: 'North', url: 'https://north.example/articles/11', at: `${day}T15:00:00Z` };
const left = [{ name: 'North', url: original.url, publishedAt: original.at }];

it.each([
  ['names the company', 'Correction: AZZ shipment was 8 units as markets rose'],
  ['leaves the company out', 'Correction: shipment was 8 units as markets rose'],
])('reports a tied correction that %s, once', (_what, headline) => {
  const fix = { ...original, headline };
  for (const rows of [[original, fix], [fix, original]]) {
    const told = story(rows);
    expect(told.beats.flatMap((beat) => beat.facts).filter((fact) => fact.kind === 'headline')).toEqual([]);
    expect(told.disputed).toEqual(left);
  }
});

it('has nothing to report for a later correction, or for no correction', () => {
  const later = { ...original, headline: 'Correction: AZZ shipment was 8 units as markets rose', at: `${day}T15:10:00Z` };
  expect(story([original, later])).not.toHaveProperty('disputed');
  expect(story([original])).not.toHaveProperty('disputed');
});

it('says it once for each address, and gives no link for one that cannot be opened', () => {
  render(<DisputedReports reports={[...left, ...left]} zone="America/New_York" />);
  expect(screen.getByText(/^A report is left out here:/)).toBeTruthy();
  expect(screen.getAllByRole('link')).toHaveLength(1);
  cleanup();
  render(<DisputedReports reports={[...left, { ...left[0]!, url: 'javascript:void(0)' }]} />);
  expect(screen.getByText(/^2 reports are left out here:/)).toBeTruthy();
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([original.url]);
  cleanup();
  const { container } = render(<DisputedReports />);
  expect(container.innerHTML).toBe('');
});
