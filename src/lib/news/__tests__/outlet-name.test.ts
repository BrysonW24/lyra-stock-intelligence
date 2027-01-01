/** A story names the outlet its link opens at, and is still matched by the name it was stored under. Made-up headlines. */
import { describe, expect, it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import { storyItem, type NewsRow } from '@/lib/intelligence-live';
import { companyStoriesOnce } from '@/lib/news/one-story-once';
import { openingOutlet, outletWords } from '@/lib/news/outlet-name';

const LINK = 'https://finnhub.io/api/news?id=a1f0';
const row = (change: Partial<NewsRow> = {}): NewsRow => ({
  headline: 'Azure Zenith wins a five year satellite contract', summary: '', source: 'Yahoo', source_domain: 'tikr.com', url: LINK, published_at: '2026-12-08T10:00:00Z', ...change,
});
const item = (change?: Partial<NewsRow>) => storyItem(row(change), ['AZTH'])!;

describe('the outlet a story opens at', () => {
  it.each([
    ['tikr.com', 'TIKR'], ['www.tikr.com', 'TIKR'], ['fool.com', 'The Motley Fool'], ['247wallst.com', '24/7 Wall St.'],
    ['new.example', 'new.example'], ['nottikr.com', 'nottikr.com'],
  ])('reads %s as %s', (host, name) => expect(openingOutlet('Yahoo', host, LINK)).toBe(name));

  it.each([
    ['Yahoo', 'finance.yahoo.com', LINK], ['SeekingAlpha', 'seekingalpha.com', LINK], ['Yahoo', 'finnhub.io', LINK], ['Yahoo', '', LINK], ['Yahoo', null, LINK],
    ['Example Newswire', 'example.org', 'https://example.org/story-1'], ['Yahoo', 'tikr.com', null],
  ])('adds nothing for %s at %s', (source, host, url) => expect(openingOutlet(source, host, url)).toBeNull());

  it('is shown with the name Finnhub gave, and changes neither that name nor the story’s address', () => {
    const before = item({ source_domain: 'finnhub.io' });
    expect(outletWords(item())).toBe('TIKR, by way of Yahoo');
    expect(outletWords(before)).toBe('Yahoo');
    expect([item().sourceName, item().id]).toEqual([before.sourceName, before.id]);
  });

  it('is on the News that matters row', () => {
    const wire = buildLiveWire([], [item()], [], false, false, false, false, '2026-12-08');
    expect(wire.map(({ source }) => source)).toEqual(['TIKR, by way of Yahoo']);
  });

  it('names a joined copy’s link by the outlet it opens, and still joins it by the stored name', () => {
    const copy = item({ source: 'North', source_domain: 'north.example', url: 'https://finnhub.io/api/news?id=b2e9', published_at: '2026-12-08T10:20:00Z' });
    const links = companyStoriesOnce('AZTH', [item(), copy], 5).groups.map(({ headlineLinks }) => headlineLinks.map(({ name }) => name));
    expect(links).toEqual([['TIKR']]);
  });
});
