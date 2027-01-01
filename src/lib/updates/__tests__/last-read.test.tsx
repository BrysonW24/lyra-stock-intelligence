// @vitest-environment jsdom
/**
 * Updates when the published read cannot be loaded (updates.html revision 3, "The read did not load"):
 * the last good read stays, dated, under a red notice. With none kept the page says the load failed,
 * never that no read has been published.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ loadLatestRead: vi.fn(), loadFacts: vi.fn() }));
const database = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: database }));
vi.mock('@/lib/updates/store', () => store);
vi.mock('@/lib/updates/session-view', () => ({ sessionView: (facts: { session: string }) => ({ drawnFrom: facts.session }), stillListed: (facts: unknown) => facts }));

import { MarketReadView } from '@/components/updates/MarketReadView';
import { forgetLastReadForTests, latestReadForPage } from '@/lib/updates/last-read';
import { COPY_LIMIT_MS } from '@/lib/updates/saved-read';
import type { PublishedRead } from '@/lib/updates/store';

const friday: PublishedRead = {
  kind: 'market_read', session: '2026-12-11', factsHash: 'fri', publishedAt: '2026-12-11T22:10:00Z',
  figures: [{ title: 'The session', lines: ['41 closed higher, 20 lower, 3 flat.'] }], prose: null, proseNote: null, writer: null,
};
const down = new Error('upstash 503');
/** 10:03pm on Sunday 13 Dec in Sydney. */
const SUNDAY = new Date('2026-12-13T11:03:00Z');
/** Tue 15 Dec, 8am Sydney: Monday's session has closed in New York. */
const TUESDAY = new Date('2026-12-14T21:00:00Z');
const words = (element: HTMLElement) => element.textContent?.replace(/\u00a0/g, ' ');

beforeEach(() => {
  forgetLastReadForTests();
  database.mockReset().mockReturnValue(null);
  store.loadLatestRead.mockReset().mockResolvedValue(friday);
  store.loadFacts.mockReset().mockResolvedValue({ session: '2026-12-11', hash: 'fri', computedAt: '2026-12-11T21:40:00Z' });
});
afterEach(cleanup);

describe('the last good read', () => {
  it('is kept with its own figures and the time it was loaded, and given back when the store does not answer', async () => {
    const good = await latestReadForPage(SUNDAY);
    expect(good.failed).toBeUndefined();
    store.loadLatestRead.mockRejectedValue(down);
    const later = await latestReadForPage(TUESDAY);
    expect(later).toEqual({ ...good, failed: { lastGoodAt: SUNDAY.toISOString() } });
    expect(later.figures).toEqual({ view: { drawnFrom: '2026-12-11' }, computedAt: '2026-12-11T21:40:00Z' });
  });

  it('is replaced by the next read that loads', async () => {
    await latestReadForPage(SUNDAY);
    store.loadLatestRead.mockResolvedValue({ ...friday, session: '2026-12-14', factsHash: 'mon' });
    await latestReadForPage(TUESDAY);
    store.loadLatestRead.mockRejectedValue(down);
    const later = await latestReadForPage(TUESDAY);
    expect(later.read?.session).toBe('2026-12-14');
    // Friday's facts answered for Monday's read: another read's figures are never put under its words.
    expect(later.figures).toBeNull();
  });

  it('is not used when the store answers that nothing is published', async () => {
    await latestReadForPage(SUNDAY);
    store.loadLatestRead.mockResolvedValue(null);
    expect(await latestReadForPage(TUESDAY)).toEqual({ read: null, figures: null });
  });

  it('is null on a server that has loaded none', async () => {
    store.loadLatestRead.mockRejectedValue(down);
    expect(await latestReadForPage(TUESDAY)).toEqual({ read: null, figures: null, failed: { lastGoodAt: null } });
  });
});

describe('the last saved read, from the database', () => {
  it('is shown, marked as saved, when the store does not answer and this server has loaded none', async () => {
    store.loadLatestRead.mockRejectedValue(down);
    const saved = vi.fn().mockResolvedValue(friday);
    // The figures drawn from the facts live in the store that failed, so the copy carries only its own blocks.
    expect(await latestReadForPage(TUESDAY, saved)).toEqual({ read: friday, figures: null, failed: { lastGoodAt: null, saved: true } });
  });

  it('is never asked for while the store answers', async () => {
    const saved = vi.fn().mockResolvedValue({ ...friday, session: '2026-12-10' });
    await latestReadForPage(SUNDAY, saved);
    store.loadLatestRead.mockResolvedValue(null);
    await latestReadForPage(SUNDAY, saved);
    store.loadLatestRead.mockResolvedValue(friday);
    await latestReadForPage(SUNDAY, saved);
    expect(saved).not.toHaveBeenCalled();
  });

  it('shares a cold timeout on an empty pointer, shows a retry instead of no publication and recovers immediately', async () => {
    store.loadLatestRead.mockResolvedValue(null);
    const limit = vi.fn().mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValue({ data: [{ session_day: friday.session, read: friday }], error: null });
    database.mockReturnValue({ from: () => ({ select: () => ({ order: () => ({ limit }) }) }) });
    const load = () => latestReadForPage(TUESDAY, undefined, '2026-12-14');
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers();
    try {
      const loads = Promise.all([load(), load()]);
      await vi.advanceTimersByTimeAsync(COPY_LIMIT_MS);
      const [first, second] = await loads;
      expect(limit).toHaveBeenCalledTimes(1);
      expect(warned).toHaveBeenCalledWith(expect.stringContaining('timed_out'));
      expect(first).toEqual({ read: null, figures: null, failed: { lastGoodAt: null } });
      expect(second).toEqual(first);
      render(<MarketReadView read={first.read} failed={first.failed} available now={TUESDAY} />);
      expect(words(screen.getByRole('alert'))).toContain('The last published read could not be loaded.');
      expect(document.body.textContent).not.toContain('No read has been published');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      expect(await load()).toEqual({ read: friday, figures: null, saved: true });
      expect(limit).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      warned.mockRestore();
    }
  });

  it('distinguishes a confirmed empty result from a rejected lookup when the shared pointer is empty', async () => {
    store.loadLatestRead.mockResolvedValue(null);
    const now = '2026-12-14';
    const failed = async () => { throw new Error('database away'); };
    expect(await latestReadForPage(TUESDAY, failed, now)).toEqual({ read: null, figures: null, failed: { lastGoodAt: null } });
    database.mockReturnValue({ from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) });
    expect(await latestReadForPage(TUESDAY, undefined, now)).toEqual({ read: null, figures: null });
  });

  it('leaves the page saying the load failed when there is no copy or it cannot be read', async () => {
    store.loadLatestRead.mockRejectedValue(down);
    const none = { read: null, figures: null, failed: { lastGoodAt: null } };
    expect(await latestReadForPage(TUESDAY, async () => null)).toEqual(none);
    expect(await latestReadForPage(TUESDAY, async () => { throw new Error('database away'); })).toEqual(none);
  });

  it('keeps the last completed session readable on Sunday and discloses the failed refresh quietly', () => {
    render(<MarketReadView read={friday} failed={{ lastGoodAt: null, saved: true }} available now={SUNDAY} />);
    expect(screen.queryByRole('alert')).toBeNull();
    const note = screen.getAllByRole('status').find((item) => words(item)?.includes('Saved read for Fri 11 Dec, the latest completed US session.'));
    expect(note).toBeDefined();
    expect(words(note!)).toContain('Lyra could not check for revisions.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('is drawn with its date and one line saying it is the last saved read', () => {
    render(<MarketReadView read={friday} failed={{ lastGoodAt: null, saved: true }} available now={TUESDAY} />);
    expect(words(screen.getByRole('alert'))).toBe('Lyra could not check for a newer read. This is the last saved read, from Fri 11 Dec.');
    expect(screen.getByText('41 closed higher, 20 lower, 3 flat.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('could not be loaded');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('the newer of the read this server holds and the database copy', () => {
  const monday: PublishedRead = { ...friday, session: '2026-12-14', factsHash: 'mon', publishedAt: '2026-12-14T22:10:00Z' };
  const minutesOn = (minutes: number) => new Date(TUESDAY.getTime() + minutes * 60_000);
  const heldThenDown = async () => {
    await latestReadForPage(SUNDAY, async () => null);
    store.loadLatestRead.mockRejectedValue(down);
  };

  it('shows the copy, marked as saved, when it is from a later session than the read held', async () => {
    await heldThenDown();
    expect(await latestReadForPage(TUESDAY, async () => monday)).toEqual({ read: monday, figures: null, failed: { lastGoodAt: null, saved: true } });
  });

  it('shows the copy when it is the same session written again later', async () => {
    await heldThenDown();
    const again: PublishedRead = { ...friday, factsHash: 'fri-final', updatedAt: '2026-12-12T02:00:00Z' };
    expect((await latestReadForPage(TUESDAY, async () => again)).read).toBe(again);
  });

  it('keeps the read held, with its figures, when the copy is older or the same, or there is none', async () => {
    await heldThenDown();
    const held = { read: friday, figures: { view: { drawnFrom: '2026-12-11' }, computedAt: '2026-12-11T21:40:00Z' }, failed: { lastGoodAt: SUNDAY.toISOString() } };
    expect(await latestReadForPage(TUESDAY, async () => ({ ...friday, session: '2026-12-10' }))).toEqual(held);
    expect(await latestReadForPage(minutesOn(1), async () => friday)).toEqual(held);
    expect(await latestReadForPage(minutesOn(2), async () => null)).toEqual(held);
    expect(await latestReadForPage(minutesOn(3), async () => { throw new Error('database away'); })).toEqual(held);
  });

  it('keeps showing the copy when a later ask brings nothing or fails', async () => {
    await heldThenDown();
    const shown = { read: monday, figures: null, failed: { lastGoodAt: null, saved: true } };
    expect(await latestReadForPage(TUESDAY, async () => monday)).toEqual(shown);
    const nothing = vi.fn().mockResolvedValue(null);
    expect(await latestReadForPage(minutesOn(1), nothing)).toEqual(shown);
    const fails = vi.fn().mockRejectedValue(new Error('database away'));
    expect(await latestReadForPage(minutesOn(2), fails)).toEqual(shown);
    // Each of those was a real ask, and each still counts its minute.
    expect(nothing).toHaveBeenCalledTimes(1);
    expect(fails).toHaveBeenCalledTimes(1);
    await latestReadForPage(new Date(minutesOn(2).getTime() + 30_000), fails);
    expect(fails).toHaveBeenCalledTimes(1);
  });

  it('shares one cold lookup and keeps a saved edition until the shared read catches up', async () => {
    store.loadLatestRead.mockRejectedValue(down);
    const saved = vi.fn().mockResolvedValue(monday);
    const check = () => latestReadForPage(minutesOn(120), saved, monday.session);
    const shown = { read: monday, figures: null, failed: { lastGoodAt: null, saved: true } };
    expect(await Promise.all([check(), check()])).toEqual([shown, shown]);
    // The store answers again, behind the database: the copy stays, and nothing is failing any more.
    const latest = { read: monday, figures: null, saved: true };
    store.loadLatestRead.mockResolvedValue(friday);
    expect(await check()).toEqual(latest);
    store.loadLatestRead.mockResolvedValue(null);
    expect(await check()).toEqual(latest);
    store.loadLatestRead.mockResolvedValue(monday);
    store.loadFacts.mockResolvedValue({ session: monday.session, hash: monday.factsHash, computedAt: monday.publishedAt });
    const current = await check();
    expect(current.failed).toBeUndefined();
    expect(current.figures?.view).toEqual({ drawnFrom: monday.session });
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('on a fresh server checks a lagging pointer, never a current one, and rejects facts for another day even with a matching hash', async () => {
    const saved = vi.fn().mockResolvedValue(monday);
    store.loadFacts.mockResolvedValue({ session: monday.session, hash: friday.factsHash, computedAt: monday.publishedAt });
    expect((await latestReadForPage(SUNDAY, saved, friday.session)).figures).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    expect((await latestReadForPage(minutesOn(120), saved, monday.session)).read).toBe(monday);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('keeps a lagging read retryable when the backup fails, including during the one-minute wait', async () => {
    const saved = vi.fn().mockRejectedValueOnce(new Error('database away')).mockResolvedValue(monday);
    // Sydney midnight falls between these attempts, while Monday remains the last US close.
    const at = (seconds: number) => new Date(Date.parse('2026-12-15T12:59:55Z') + seconds * 1000);
    const load = (seconds: number) => latestReadForPage(at(seconds), saved, monday.session);
    for (const seconds of [0, 59]) {
      const result = await load(seconds);
      expect(result.read).toBe(friday);
      expect(result.figures?.computedAt).toBe('2026-12-11T21:40:00Z');
      render(<MarketReadView read={result.read} failed={result.failed} available now={at(seconds)} />);
      expect(document.body.textContent).not.toContain('No checked read');
      expect(words(screen.getByRole('alert'))).toContain('Lyra could not check for a newer read.');
      expect(words(screen.getByRole('alert'))).toContain('Fri 11 Dec');
      expect(document.body.textContent).not.toContain('Last good read');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      cleanup();
    }
    expect(saved).toHaveBeenCalledTimes(1);
    expect(await load(60)).toEqual({ read: monday, figures: null, saved: true });
    expect(saved).toHaveBeenCalledTimes(2);
    store.loadLatestRead.mockResolvedValue(monday);
    expect((await load(61)).failed).toBeUndefined();
    expect(saved).toHaveBeenCalledTimes(2);
  });

  it('keeps the last verified time and matching figures when a later backup and facts read both fail', async () => {
    const good = await latestReadForPage(SUNDAY, undefined, friday.session);
    store.loadFacts.mockRejectedValue(down);
    const later = await latestReadForPage(TUESDAY, async () => 'unreadable', monday.session);
    expect(later.failed?.lastGoodAt).toBe(SUNDAY.toISOString());
    expect(later.figures).toEqual(good.figures);
    render(<MarketReadView read={later.read} failed={later.failed} available now={TUESDAY} />);
    expect(screen.getByRole('alert').querySelector('time')?.getAttribute('datetime')).toBe(SUNDAY.toISOString());
    store.loadLatestRead.mockRejectedValue(down);
    const unavailable = await latestReadForPage(minutesOn(1), async () => 'unreadable', monday.session);
    expect(unavailable.failed?.lastGoodAt).toBe(SUNDAY.toISOString());
    expect(unavailable.figures).toEqual(good.figures);
  });

  it('does not carry figures or a confirmation time across revisions after an unreadable lookup', async () => {
    await latestReadForPage(SUNDAY, undefined, friday.session);
    const final = { ...friday, factsHash: 'fri-final', updatedAt: '2026-12-13T11:30:00Z' };
    store.loadLatestRead.mockResolvedValue(final);
    const result = await latestReadForPage(TUESDAY, async () => 'unreadable', monday.session);
    expect(result.read).toBe(final);
    expect(result.failed?.lastGoodAt).toBeNull();
    expect(result.figures).toBeNull();
  });

  it('shows the usual waiting state after a confirmed empty backup lookup, including within the minute', async () => {
    const saved = vi.fn().mockResolvedValue(null);
    for (const now of [TUESDAY, new Date(TUESDAY.getTime() + 59_000)]) {
      const result = await latestReadForPage(now, saved, monday.session);
      expect(result.failed).toBeUndefined();
      render(<MarketReadView read={result.read} failed={result.failed} available now={now} />);
      expect(words(screen.getByRole('status'))).toContain('No checked read for Mon 14 Dec yet.');
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      cleanup();
    }
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('protects Monday across a Story caller without a session and a later outage', async () => {
    store.loadLatestRead.mockResolvedValueOnce(monday).mockResolvedValueOnce(friday).mockRejectedValue(down);
    const saved = async () => null;
    const current = await latestReadForPage(TUESDAY, saved, monday.session);
    const fallback = { ...current, failed: { lastGoodAt: TUESDAY.toISOString() } };
    expect(await latestReadForPage(minutesOn(1), saved)).toEqual(fallback);
    expect(await latestReadForPage(minutesOn(2), saved, monday.session)).toEqual(fallback);
    expect(store.loadFacts).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite Monday when an earlier request for Friday finishes late', async () => {
    let finish!: (value: null) => void;
    const delayed = new Promise<null>((resolve) => { finish = resolve; });
    store.loadFacts.mockResolvedValueOnce(delayed).mockResolvedValueOnce(null);
    store.loadLatestRead.mockResolvedValueOnce(friday).mockResolvedValueOnce(monday).mockRejectedValue(down);
    const slow = latestReadForPage(SUNDAY);
    await vi.waitFor(() => expect(store.loadFacts).toHaveBeenCalledWith(friday.session));
    const current = await latestReadForPage(TUESDAY);
    finish(null);
    expect((await slow).read).toBe(monday);
    expect(await latestReadForPage(minutesOn(1))).toEqual({ ...current, failed: { lastGoodAt: TUESDAY.toISOString() } });
  });

  it('does not roll back the last successful time or lose matching figures on a slow duplicate', async () => {
    let finish!: (value: null) => void;
    store.loadFacts.mockResolvedValueOnce(new Promise<null>((resolve) => { finish = resolve; }));
    const slow = latestReadForPage(SUNDAY, undefined, friday.session);
    await vi.waitFor(() => expect(store.loadFacts).toHaveBeenCalledWith(friday.session));
    const newer = new Date(SUNDAY.getTime() + 2000);
    const current = await latestReadForPage(newer, undefined, friday.session);
    finish(null);
    expect(await slow).toEqual(current);
    store.loadLatestRead.mockRejectedValue(down);
    expect(await latestReadForPage(TUESDAY, async () => null, monday.session)).toEqual({
      ...current, failed: { lastGoodAt: newer.toISOString() },
    });
  });

  it('retains a newer public read when the recovered pointer is missing or older and the saved lookup fails', async () => {
    const saved = vi.fn().mockRejectedValue(new Error('database away'));
    store.loadLatestRead.mockResolvedValue(monday);
    const now = minutesOn(120);
    const current = await latestReadForPage(now, saved, monday.session);
    const kept = { ...current, failed: { lastGoodAt: now.toISOString() } };
    store.loadLatestRead.mockResolvedValue(null);
    expect(await latestReadForPage(now, saved, monday.session)).toEqual(kept);
    store.loadLatestRead.mockResolvedValue(friday);
    expect(await latestReadForPage(now, saved, monday.session)).toEqual(kept);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('asks the database at most once a minute, and starts again once the store has answered', async () => {
    await heldThenDown();
    const saved = vi.fn().mockResolvedValue(monday);
    await latestReadForPage(TUESDAY, saved);
    expect((await latestReadForPage(new Date(TUESDAY.getTime() + 59_000), saved)).read).toBe(monday);
    expect(saved).toHaveBeenCalledTimes(1);
    await latestReadForPage(minutesOn(1), saved);
    expect(saved).toHaveBeenCalledTimes(2);
    store.loadLatestRead.mockResolvedValue(friday);
    await latestReadForPage(minutesOn(1), saved);
    store.loadLatestRead.mockRejectedValue(down);
    await latestReadForPage(minutesOn(1), saved);
    expect(saved).toHaveBeenCalledTimes(3);
  });
});

describe('a store that answers with an older read than the database', () => {
  const thursday: PublishedRead = { ...friday, session: '2026-12-10', factsHash: 'thu', publishedAt: '2026-12-10T22:10:00Z' };
  const draw = (latest: Awaited<ReturnType<typeof latestReadForPage>>) =>
    render(<MarketReadView read={latest.read} failed={latest.failed} available now={SUNDAY} />);
  const load = (saved: () => Promise<PublishedRead | null>, seconds = 0) =>
    latestReadForPage(new Date(SUNDAY.getTime() + seconds * 1000), saved, friday.session);

  it('shows the newer read with no word of a failed check and no Try again', async () => {
    store.loadLatestRead.mockResolvedValue(thursday);
    const latest = await load(async () => friday);
    expect(latest).toEqual({ read: friday, figures: null, saved: true });
    draw(latest);
    expect(document.body.textContent).not.toContain('could not check');
    expect(document.body.textContent).not.toContain('Saved read');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByText('41 closed higher, 20 lower, 3 flat.')).toBeTruthy();
  });

  it('still says so when the database stops answering, and when the store does', async () => {
    store.loadLatestRead.mockResolvedValue(thursday);
    await load(async () => friday);
    const away = async () => { throw new Error('database away'); };
    draw(await load(away, 60));
    expect(document.body.textContent).toContain('Lyra could not check for revisions.');
    cleanup();
    store.loadLatestRead.mockRejectedValue(down);
    draw(await load(async () => friday, 120));
    expect(document.body.textContent).toContain('Lyra could not check for revisions.');
  });

  it("asks the database again when the store holds an earlier version of the same day's read", async () => {
    const final: PublishedRead = { ...friday, factsHash: 'fri-final', updatedAt: '2026-12-12T02:00:00Z' };
    store.loadLatestRead.mockRejectedValueOnce(down).mockResolvedValue(friday);
    const saved = vi.fn(async () => final);
    expect((await load(saved)).failed).toEqual({ lastGoodAt: null, saved: true });
    expect(await load(saved, 60)).toEqual({ read: final, figures: null, saved: true });
    expect(saved).toHaveBeenCalledTimes(2);
  });

  it('keeps the newer read this server holds, with its figures, when the database has none newer', async () => {
    const held = await load(async () => null);
    store.loadLatestRead.mockResolvedValue(thursday);
    expect(await load(async () => thursday, 60)).toEqual(held);
    expect(held.failed).toBeUndefined();
    expect(held.figures?.view).toEqual({ drawnFrom: friday.session });
  });
});

describe('the notice when the read did not load', () => {
  it('keeps the last good figures and says when they were read, in red', () => {
    render(<MarketReadView read={friday} failed={{ lastGoodAt: SUNDAY.toISOString() }} available now={TUESDAY} />);
    const notice = screen.getByRole('alert');
    expect(words(notice)).toMatch(/^Today's read is unavailable right now\. The figures below are still Friday's\. Last good read .+ time$/);
    // The words are in the reader's own zone, so the moment itself is what is checked.
    expect(notice.querySelector('time')!.getAttribute('datetime')).toBe(SUNDAY.toISOString());
    expect(screen.getByText('41 closed higher, 20 lower, 3 flat.')).toBeTruthy();
    // One notice: the amber "No checked read" line would say the same thing twice.
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each(['2026-12-12T12:59:55Z', '2026-12-12T13:00:05Z'])('keeps the market day and last successful read across Sydney midnight at %s', (time) => {
    const lastGoodAt = '2026-12-12T08:30:00Z';
    render(<MarketReadView read={friday} failed={{ lastGoodAt }} available now={new Date(time)} />);
    expect(screen.queryByRole('alert')).toBeNull();
    const note = screen.getAllByRole('status').find((item) => words(item)?.includes('Saved read for Fri 11 Dec'));
    expect(note?.querySelector('time')?.getAttribute('datetime')).toBe(lastGoodAt);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('never says nothing was published when the load failed and none is kept', () => {
    render(<MarketReadView read={null} failed={{ lastGoodAt: null }} available now={TUESDAY} />);
    expect(words(screen.getByRole('alert'))).toBe("Today's read is unavailable right now. The last published read could not be loaded.");
    expect(document.body.textContent).not.toContain('No read has been published');
    expect(document.body.textContent).not.toContain('Last good read');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('still says nothing is published when the store says so', () => {
    render(<MarketReadView read={null} available now={TUESDAY} />);
    expect(words(screen.getByRole('alert'))).toContain('No read has been published yet.');
  });
});
