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
    expect(outletWords(before)).toBe('Publisher unknown, by way of Yahoo');
    expect([item().sourceName, item().id]).toEqual([before.sourceName, before.id]);
  });

  it.each([null, '', 'finnhub.io'])('keeps Yahoo as distributor for a legacy host %s', (source_domain) => {
    const old = item({ source_domain });
    expect(outletWords(old)).toBe('Publisher unknown, by way of Yahoo');
    expect(old.sourceUrl).toBe(LINK);
    expect(old.opensAt).toBeUndefined();
    expect(buildLiveWire([], [old], [], false, false, false, false, '2026-12-08')[0]?.source).toBe(outletWords(old));
  });

  it('withholds a legacy non-Yahoo publisher when a Finnhub redirect has no destination', () => {
    const unresolved = item({ source: 'CNBC', source_domain: 'finnhub.io' });
    expect(outletWords(unresolved)).toBe('Publisher unknown, by way of CNBC');
    expect(unresolved.sourceName).toBe('CNBC');
    expect(unresolved.sourceUrl).toBe(LINK);
    expect(outletWords(item({ source: 'CNBC', source_domain: 'cnbc.com' }))).toBe('CNBC');
    expect(outletWords(item({ source: 'CNBC', source_domain: 'tikr.com' }))).toBe('TIKR, by way of CNBC');
  });

  it('keeps verified Yahoo destinations and avoids claiming a lookalike host', () => {
    expect(outletWords(item({ source_domain: 'finance.yahoo.com' }))).toBe('Yahoo');
    expect(outletWords(item({ source_domain: null, url: 'https://finance.yahoo.com/story' }))).toBe('Yahoo');
    expect(outletWords(item({ source_domain: null, url: 'https://yahoo.com.invalid/story' }))).toBe('Publisher unknown, by way of Yahoo');
  });

  it('names verified direct outlets without changing the publication or read time', () => {
    const url = 'https://www.tikr.com/story';
    const direct = item({ url, source_domain: null, updated_at: '2026-12-09T08:00:00Z' });
    expect(outletWords(direct)).toBe('TIKR, by way of Yahoo');
    expect(direct).toMatchObject({ sourceUrl: url, publishedAt: '2026-12-08T10:00:00Z', sourceReadAt: '2026-12-09T08:00:00Z' });
    expect(outletWords(item({ url: 'https://tikr.com.invalid/story', source_domain: null }))).toBe('Publisher unknown, by way of Yahoo');
    expect(outletWords(item({ source: 'Yahoo Finance', source_domain: 'finance.yahoo.com' }))).toBe('Yahoo Finance');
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

it('uses the actual direct address even when cached destination metadata disagrees', () => {
  const stale = { source_domain: 'finance.yahoo.com' };
  expect(outletWords(item({ ...stale, url: 'https://tikr.com.invalid/story' }))).toBe('Publisher unknown, by way of Yahoo');
  expect(outletWords(item({ ...stale, source: 'Wire', url: 'https://www.cnbc.com/story' }))).toBe('CNBC, by way of Wire');
  expect(outletWords(item({ ...stale, source: 'CNBC', url: 'https://www.cnbc.com/story' }))).toBe('CNBC');
  expect(outletWords(item(stale))).toBe('Yahoo');
});
