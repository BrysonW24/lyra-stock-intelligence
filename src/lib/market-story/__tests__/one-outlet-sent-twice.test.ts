/** One story an outlet sent twice in the same second, its headline reworded. All names are made up. */
import { describe, expect, it } from 'vitest';
import type { IntelligenceItem } from '@/lib/intelligence';
import { groupReports } from '@/lib/market-story/distinct-reports';
import { companyStoriesOnce, storiesOnce } from '@/lib/news/one-story-once';

const SUMMARY = 'The head of Azure Zenith faces more calls to go after a week of public apologies.';
const base = {
  title: 'Two investors want Azure Zenith chief Mara Lind out, and a third says she should stop talking',
  publisher: 'North', url: 'https://finnhub.io/api/news?id=a1f0', publishedAt: '2026-12-08T10:00:07Z', symbols: ['AZTH'], summary: SUMMARY,
};
const again = { ...base, title: 'Two investors want Mara Lind out, and a third says the Azure Zenith chief should stop talking', url: 'https://finnhub.io/api/news?id=b2e9' };

/** How many rows a reader sees, whichever arrives first. */
function rows(a: typeof base, b: typeof base): number {
  const [one, other] = [[a, b], [b, a]].map((items) => groupReports(items, (item) => item).length);
  expect(other).toBe(one);
  return one!;
}

const item = ({ title, publisher, url, publishedAt, symbols, summary }: typeof base) =>
  ({ id: url, headline: title, sourceName: publisher, sourceUrl: url, publishedAt, tickers: symbols, summary }) as unknown as IntelligenceItem;

describe('one story an outlet sent twice in the same second', () => {
  it('shows once, and is not listed as another outlet', () => {
    expect(rows(base, again)).toBe(1);
    expect(groupReports([base, again], (item) => item)[0]!.headlineLinks).toEqual([]);
  });

  it.each([
    ['another second', { publishedAt: '2026-12-08T10:00:08Z' }],
    ['another company, as one summary can serve a run of stories', { symbols: ['OTHR'] }],
    ['one more company', { symbols: ['AZTH', 'OTHR'] }],
    ['another outlet', { publisher: 'South' }],
    ['no outlet named', { publisher: '' }],
    ['another summary', { summary: `${SUMMARY} A vote is due in March.` }],
    ['another figure in the headline', { title: again.title.replace('Two', '3') }],
    ['a headline about something else', { title: 'Azure Zenith opens a launch site in Norway' }],
    ['a headline marked as a correction', { title: `Correction: ${again.title}` }],
  ])('stays apart with %s', (_why, change) => {
    expect(rows(base, { ...again, ...change })).toBe(2);
  });

  it.each([
    ['is missing', undefined as unknown as string],
    ['is only a link', 'https://north.example/world/azure-zenith-chief-faces-calls-to-go-2026-12-08'],
    ['is a few words', "Today's big story: the space race."],
  ])('stays apart when the summary %s', (_why, summary) => {
    expect(rows({ ...base, summary }, { ...again, summary })).toBe(2);
  });

  it('reaches the news pages with the summary', () => {
    const stories = [item(base), item(again)];
    expect(companyStoriesOnce('AZTH', stories, 10).groups).toHaveLength(1);
    expect(storiesOnce(stories).groups).toHaveLength(1);
  });

  it.each([
    ['another person', 'Azure Zenith director Ann Smith sells more shares after the March results', 'Azure Zenith director Bob Jones sells more shares after the March results'],
    ['another direction', 'Azure Zenith shares climb 5% in early trade after the March launch report', 'Azure Zenith shares drop 5% in early trade after the March launch report'],
    ['a short word that turns it round', 'Azure Zenith shares are up 5% in early trade after the March report', 'Azure Zenith shares are off 5% in early trade after the March report'],
    ['a sign on the figure', 'Azure Zenith shares move +5% in early trade after the March launch report', 'Azure Zenith shares move -5% in early trade after the March launch report'],
    ['a short headline, where the order is the news', 'Azure Zenith buys Boreal Lantern', 'Boreal Lantern buys Azure Zenith'],
  ])('stays apart with %s, under one standard summary', (_why, one, other) => {
    expect(rows({ ...base, title: one }, { ...again, title: other })).toBe(2);
  });

  it('stays apart when the links open different parts of one page', () => {
    const url = 'https://north.example/news/91';
    expect(rows({ ...base, url: `${url}#safety` }, { ...again, url: `${url}#legal` })).toBe(2);
    expect(groupReports([{ ...base, url }, { ...again, url: `${url}#safety` }, { ...base, url: `${url}#legal` }], (report) => report)).toHaveLength(3);
  });

  it('leaves two stories under the very same headline to the other rules', () => {
    expect(rows(base, { ...again, title: base.title })).toBe(2);
  });

  it('looks at every company a story names, on one company\u2019s page too', () => {
    const stories = [item({ ...base, symbols: ['AZTH', 'BORL'] }), item({ ...again, symbols: ['AZTH', 'LNTN'] })];
    expect(companyStoriesOnce('AZTH', stories, 10).groups).toHaveLength(2);
    expect(storiesOnce(stories).groups).toHaveLength(2);
  });
});
