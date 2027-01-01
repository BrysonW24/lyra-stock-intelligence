import { createClient } from '@supabase/supabase-js';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { daysBefore } from '@/lib/news/talk';
import { groupShares, talkedAbout } from '@/lib/news/talk-days';
import { countsBySymbol, type SavedDay } from '@/lib/news/usual-days';
// @ts-expect-error a plain Node module, run as it is by the picture job
import { startStandIn } from './stand-in.mjs';
// @ts-expect-error a plain Node module, run as it is by the picture job
import { TALK_NAME, talkRows } from './talk-rows.mjs';

type Rows = { company_story_days: SavedDay[]; ticker_news_map: Array<{ published_at: string }>; news_items: unknown[] };

/** The pictures show what the drawing shows only while the made-up counts hold it. */
describe('the made-up counts behind the news pictures', () => {
  const now = Date.parse('2026-12-27T09:00:00Z');
  const rows = talkRows(now) as Rows;
  const counts = countsBySymbol(rows.company_story_days);
  const last = rows.company_story_days[0]!.day;

  it('has two names far above their usual on the last day, and the rest near theirs', () => {
    expect(last).toBe('2026-12-26');
    expect(talkedAbout(counts, last).map(({ symbol, stories }) => [symbol, stories])).toEqual([[TALK_NAME, 14], ['TSM', 26]]);
  });

  it('holds as many headlines for the last day as it counts', () => {
    expect(rows.ticker_news_map.filter(({ published_at }) => published_at.startsWith(last))).toHaveLength(14);
    expect(rows.news_items).toHaveLength(rows.ticker_news_map.length);
  });

  it('covers enough of one theme to compare', () => {
    const theme = new Map([...counts].filter(([symbol]) => !['JPM', 'COST'].includes(symbol)));
    expect(groupShares(theme, daysBefore(last, 89), last)!.all.rows).toHaveLength(8);
  });

  it("counts no name of the other news page's pictures, in the database the pictures run on", async () => {
    const server = (await startStandIn({ port: 0 })) as Server;
    try {
      const db = createClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 'sample-anon-key', { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: saved } = await db.from('company_story_days').select('symbol, day');
      const { data: tagged } = await db.from('ticker_news_map').select('ticker');
      const days = saved!.map(({ symbol, day }) => `${symbol} ${day}`);
      expect(days.length, 'both pages have counts').toBeGreaterThan(rows.company_story_days.length);
      expect(new Set(days).size, 'a company is counted twice on one day').toBe(days.length);
      const theirs = new Set(tagged!.map(({ ticker }) => ticker as string).filter((name) => name !== TALK_NAME));
      expect(theirs.size, 'the other page has headlines').toBeGreaterThan(0);
      expect([...counts.keys()].filter((symbol) => theirs.has(symbol))).toEqual([]);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });
});
