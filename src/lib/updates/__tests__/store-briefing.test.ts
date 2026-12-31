/**
 * The briefing's half of the updates store, against an in-memory stand-in for Upstash: a briefing is
 * kept under its date, the date index stays newest first without repeats, "latest" never moves
 * backwards, and a rehearsal never touches what readers see. With no shared store every call throws
 * - a briefing "published" to one instance's memory is published to nobody.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redis = vi.hoisted(() => ({ configured: true, data: new Map<string, string>(), commands: [] as Array<(string | number)[]>, refuse: false, short: false }));

vi.mock('@/lib/cache', () => ({
  sharedStoreConfigured: () => redis.configured,
  storePrefix: () => 'lyra:',
  upstashCommand: async (command: (string | number)[]) => {
    redis.commands.push(command);
    const [verb, key, value] = command;
    if (redis.refuse) throw new Error('store refused');
    if (verb === 'GET') return redis.data.get(String(key)) ?? null;
    if (verb === 'MGET') return command.slice(1, redis.short ? -1 : undefined).map((name) => redis.data.get(String(name)) ?? null);
    if (verb === 'SET') {
      redis.data.set(String(key), String(value));
      return 'OK';
    }
    throw new Error(`unexpected command ${String(verb)}`);
  },
}));

import { listBriefingDates, loadBriefing, loadRecentBriefings, saveBriefing, saveBriefingRehearsal, StoreUnavailableError, type StoredBriefing } from '../store';

const briefing = (date: string, headline = 'Story'): StoredBriefing => ({ kind: 'briefing', date, publishedAt: `${date}T09:40:00.000Z`, payload: { date, items: [{ headline }] } });

describe('the briefing store', () => {
  beforeEach(() => {
    redis.configured = true;
    redis.data.clear();
    redis.commands.length = 0;
    redis.refuse = false;
    redis.short = false;
  });

  it('keeps a briefing under its date for 400 days and reads it back', async () => {
    await saveBriefing(briefing('2026-11-19'));
    expect(await loadBriefing('2026-11-19')).toEqual(briefing('2026-11-19'));
    const set = redis.commands.find((command) => command[0] === 'SET' && command[1] === 'lyra:updates:briefing:2026-11-19')!;
    expect(set.slice(3)).toEqual(['EX', 400 * 86_400]);
  });

  it('indexes dates newest first, once each, and never moves "latest" backwards', async () => {
    await saveBriefing(briefing('2026-11-18'));
    await saveBriefing(briefing('2026-11-19'));
    await saveBriefing(briefing('2026-11-17'));
    await saveBriefing(briefing('2026-11-19', 'Replaced'));
    expect(await listBriefingDates()).toEqual(['2026-11-19', '2026-11-18', '2026-11-17']);
    expect(redis.data.get('lyra:updates:latest-briefing')).toBe('2026-11-19');
    const recent = await loadRecentBriefings(2);
    expect(recent.map((entry) => entry.date)).toEqual(['2026-11-19', '2026-11-18']);
    expect((recent[0]!.payload.items as Array<{ headline: string }>)[0]!.headline).toBe('Replaced');
  });

  it('keeps a rehearsal apart from what readers see', async () => {
    await saveBriefingRehearsal(briefing('2026-11-19'));
    expect(await loadBriefing('2026-11-19')).toBeNull();
    expect(await listBriefingDates()).toEqual([]);
    expect(redis.data.has('lyra:updates:rehearsal:briefing:2026-11-19')).toBe(true);
  });

  it('ignores an index entry that is not a date', async () => {
    redis.data.set('lyra:updates:briefing-dates', JSON.stringify(['2026-11-19', 'junk', 7]));
    expect(await listBriefingDates()).toEqual(['2026-11-19']);
  });

  it('refuses to work without a shared store', async () => {
    redis.configured = false;
    await expect(saveBriefing(briefing('2026-11-19'))).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(listBriefingDates()).rejects.toBeInstanceOf(StoreUnavailableError);
  });

  it('reads bounded ordered dates in two commands, excluding missing, malformed and wrong-date values', async () => {
    const dates = Array.from({ length: 4 }, (_, i) => `2026-11-${String(19 - i).padStart(2, '0')}`);
    redis.data.set('lyra:updates:briefing-dates', JSON.stringify(dates));
    redis.data.set(`lyra:updates:briefing:${dates[0]}`, JSON.stringify(briefing(dates[0])));
    redis.data.set(`lyra:updates:briefing:${dates[2]}`, '{broken');
    redis.data.set(`lyra:updates:briefing:${dates[3]}`, JSON.stringify(briefing(dates[0])));
    expect(await loadRecentBriefings(999)).toEqual([briefing(dates[0])]);
    expect(redis.commands.map(([verb]) => verb)).toEqual(['GET', 'MGET']);
    expect(redis.commands[1]).toHaveLength(5);
    redis.commands.length = 0;
    expect(await loadRecentBriefings(1)).toEqual([briefing(dates[0])]);
    expect(redis.commands.map(([verb]) => verb)).toEqual(['GET', 'GET']);
    redis.commands.length = 0;
    expect(await loadRecentBriefings(0)).toEqual([]);
    expect(redis.commands).toEqual([]);
  });

  it('keeps a single position for each date when the index repeats a day', async () => {
    const days = ['2026-11-19', '2026-11-19', '2026-11-18'];
    redis.data.set('lyra:updates:briefing-dates', JSON.stringify(days));
    for (const day of days) redis.data.set(`lyra:updates:briefing:${day}`, JSON.stringify(briefing(day)));
    expect(await loadRecentBriefings(2)).toEqual([briefing(days[0]), briefing(days[2])]);
    expect(redis.commands[1]).toEqual(['MGET', 'lyra:updates:briefing:2026-11-19', 'lyra:updates:briefing:2026-11-18']);
  });

  it('does not treat a refused or incomplete multi-key read as an empty archive', async () => {
    redis.data.set('lyra:updates:briefing-dates', JSON.stringify(['2026-11-19', '2026-11-18']));
    redis.refuse = true;
    await expect(loadRecentBriefings()).rejects.toThrow('store refused');
    redis.refuse = false;
    redis.short = true;
    await expect(loadRecentBriefings()).rejects.toThrow('incomplete multi-key read');
  });
});
