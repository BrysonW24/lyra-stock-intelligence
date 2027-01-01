import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface Feed {
  id: string;
  provider: string;
  owner: string;
  covers: string;
  cadence: string;
  expected_delay: string;
  terms: string;
  terms_read_in: string | null;
  terms_read_on: string | null;
  files: string[];
  figures: string[];
}

const ROOT = path.resolve(__dirname, '..');
const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, 'lyra-audits/figure-register', file), 'utf8'));
const { feeds } = read('feeds.json') as { feeds: Feed[] };
const { figures } = read('figures.json') as { figures: { id: string; outside_source: string }[] };
const FIELDS = ['provider', 'owner', 'covers', 'cadence', 'expected_delay', 'terms'] as const;
/** A provider's name in a figure's own source line, and the feeds it may be under. */
const NAMED: [RegExp, string[]][] = [
  [/yahoo|yfinance/i, ['yahoo-hourly', 'yahoo-daily']],
  [/finnhub/i, ['finnhub']],
  [/\bSEC\b/, ['sec-edgar']],
  [/usaspending/i, ['usaspending']],
  [/\bABS\b/, ['abs']],
  [/\bRBA\b/, ['rba']],
  [/coingecko/i, ['coingecko']],
  [/alternative\.me/i, ['fear-greed']],
];

describe('the outside sources behind the figures', () => {
  it.each(feeds.map((feed) => [feed.id, feed] as const))('%s: every field is filled, and its files and figures exist', (_id, feed) => {
    for (const field of FIELDS) expect(feed[field].trim(), field).not.toBe('');
    expect(feed.files.length).toBeGreaterThan(0);
    for (const file of [...feed.files, ...(feed.terms_read_in ? [feed.terms_read_in] : [])]) expect(existsSync(path.join(ROOT, file)), file).toBe(true);
    const known = new Set(figures.map((figure) => figure.id));
    expect(feed.figures.filter((id) => !known.has(id))).toEqual([]);
    // Terms nobody has read are said to be so: a claim about them names the page it was read in.
    // Terms change, so read ones carry the day they were read, and unread ones say what stands in the way.
    if (feed.terms_read_in) {
      expect(feed.terms).not.toMatch(/^Not recorded/);
      expect(feed.terms_read_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    } else {
      expect(feed.terms).toMatch(/^Not recorded\. \S/);
      expect(feed.terms_read_on).toBeNull();
    }
  });

  it('lists each source once', () => {
    expect(new Set(feeds.map((feed) => feed.id)).size).toBe(feeds.length);
  });

  it('has every figure that names a provider under that provider', () => {
    const missing = figures.flatMap((figure) =>
      NAMED.filter(([name, ids]) => name.test(figure.outside_source) && !feeds.some((feed) => ids.includes(feed.id) && feed.figures.includes(figure.id)))
        .map(([, ids]) => `${figure.id}: ${ids.join(' or ')}`),
    );
    expect(missing).toEqual([]);
  });
});
