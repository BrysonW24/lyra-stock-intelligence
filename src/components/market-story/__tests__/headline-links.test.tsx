// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FactRow } from '../StoryCards';
import { WireRow } from '@/components/wire/WireRow';
import type { Fact } from '@/lib/market-story/types';

afterEach(cleanup);
const source = { name: 'First', url: 'https://example.com/news/first', publishedAt: '2026-12-17T18:30:00Z' };
const other = { name: 'Other', url: 'https://other.example/article/1', publishedAt: '2026-12-17T18:00:00Z' };
const headlineLinks = [other, { ...other, url: 'javascript:void(0)' }, { ...other, url: 'https://user@other.example/article' }];
const text = 'Factory opens today';
const fact: Fact = { id: '1', text, beat: 'why', kind: 'headline', values: {}, symbols: [], source, headlineLinks, observedAt: '' };
const zone = 'Australia/Sydney';

it.each(['Wire', 'Story', 'Story with more sources'])('%s keeps the headline and reading links separate', (kind) => {
  render(<ul>{kind === 'Wire' ? (
    <WireRow item={{ id: '1', text, kind: 'news', time: source.publishedAt, tone: 'neutral', source: source.name, url: source.url, headlineLinks }} zone={zone} onOpen={() => {}} />
  ) : (
    <FactRow fact={kind === 'Story' ? fact : { ...fact, moreSources: [{ name: 'Third', url: 'https://third.example/a' }] }} timeZone={zone} />
  )}</ul>);
  const summary = screen.getByText('Same headline elsewhere');
  expect(summary.closest('a')).toBeNull();
  const details = summary.closest('details')!;
  expect(details.open).toBe(false);
  summary.click();
  expect(details.open).toBe(true);
  const links = details.querySelectorAll('a');
  expect(links).toHaveLength(1);
  expect(links[0]?.getAttribute('href')).toBe(other.url);
  expect(links[0]?.textContent).toContain('Other');
  expect(links[0]?.textContent).toContain('18 Dec');
  expect(document.querySelector('a')?.getAttribute('href')).toBe(source.url);
});
