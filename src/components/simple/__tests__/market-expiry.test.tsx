// @vitest-environment jsdom
// These cases deliberately mount HomeMarkets once: advancing Date alone must update visible words.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeMarkets } from '@/components/simple/SimpleMarkets';
import type { WorldCard, WorldCardRow } from '@/lib/world/text';

const START = Date.parse('2026-12-18T04:59:00.000Z');
const row = (region: WorldCardRow['region'], label: string, symbol: string, trading: boolean): WorldCardRow => ({
  region, label, index: label, symbol, change: '+1.0%', tone: 'up', trading,
  day: trading ? 'Fri 18 Dec session' : 'Thu 17 Dec close',
  session: trading ? '2026-12-18' : '2026-12-17', since: null,
});
const AU = row('australia', 'Australia', '^AXJO', true);
const ASIA = row('asia', 'Asia', '^N225', false);
const EUROPE = row('europe', 'Europe', '^STOXX', false);
const US = row('us', 'United States', '^GSPC', false);
const body = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });

function mount(rows: WorldCardRow[], ttlSeconds: number) {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  const card: WorldCard = {
    asOf: new Date(START).toISOString(),
    freshUntil: new Date(START + ttlSeconds * 1000).toISOString(),
    rows,
  };
  const fetchMock = vi.fn((url: string) => Promise.resolve(
    String(url).startsWith('/api/updates/world/lines')
      ? body({ ok: true, status: 'ok', lines: {} })
      : body({ ok: true, status: 'stored', card }),
  ));
  vi.stubGlobal('fetch', fetchMock);
  const { unmount } = render(<HomeMarkets />);
  const requests = () => fetchMock.mock.calls.map(([url]) => String(url));
  const foot = () => document.querySelector('[data-markets-foot]')?.textContent ?? '';
  return { requests, foot, unmount };
}

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([60, 600])('changes a mixed board from Open now to Was open at %is without fetching again', async (ttl) => {
  const { requests, foot } = mount([AU, ASIA, EUROPE, US], ttl);
  await advance(0);
  expect(foot()).toContain('Open now: Australia');
  expect(requests()).toHaveLength(2);
  await advance(ttl * 1000 - 1);
  expect(foot()).toContain('Open now: Australia');
  await advance(1);
  expect(foot()).toContain('Was open: Australia');
  expect(foot()).not.toContain('Open now');
  expect(requests()).toHaveLength(2);
});

it('changes an all-trading board subheading and foot at expiry while mounted once', async () => {
  const { requests, foot } = mount([AU], 60);
  await advance(0);
  expect(screen.getByText('Trading now')).toBeTruthy();
  expect(foot()).toContain('Open now: Australia');
  await advance(60_000);
  expect(screen.queryByText('Trading now')).toBeNull();
  expect(screen.getByText('Fri 18 Dec, while trading')).toBeTruthy();
  expect(foot()).toContain('Was open: Australia');
  expect(requests()).toHaveLength(2);
});

it('catches up after a backgrounded tab returns past expiry without a board request', async () => {
  const { requests, foot } = mount([AU, ASIA], 600);
  await advance(0);
  expect(foot()).toContain('Open now: Australia');
  // Jump the wall clock without running queued timers, as a suspended tab would.
  vi.setSystemTime(START + 601_000);
  expect(foot()).toContain('Open now: Australia');
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(foot()).toContain('Was open: Australia');
  expect(requests()).toHaveLength(2);
});

it('keeps the failure and recovery path separate from expiry', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(body({ ok: false, reason: 'store_unavailable' }))
    .mockResolvedValueOnce(body({ ok: true, status: 'stored', card: {
      asOf: new Date(START).toISOString(), freshUntil: new Date(START + 60_000).toISOString(), rows: [AU],
    } }))
    .mockResolvedValueOnce(body({ ok: true, status: 'ok', lines: {} }));
  vi.stubGlobal('fetch', fetchMock);
  render(<HomeMarkets />);
  await advance(0);
  expect(screen.getByRole('alert').textContent).toContain('could not be read');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await advance(0);
  expect(document.querySelector('[data-markets-foot]')?.textContent).toContain('Open now: Australia');
  await advance(60_000);
  expect(document.querySelector('[data-markets-foot]')?.textContent).toContain('Was open: Australia');
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('removes the pending deadline and wake handlers when leaving Home', async () => {
  const doc = vi.spyOn(document, 'removeEventListener');
  const win = vi.spyOn(window, 'removeEventListener');
  const { unmount, foot, requests } = mount([AU], 60);
  await advance(0);
  expect(foot()).toContain('Open now: Australia');
  const before = vi.getTimerCount();
  expect(before).toBeGreaterThan(0);
  unmount();
  expect(vi.getTimerCount()).toBeLessThan(before);
  expect(doc).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  expect(win).toHaveBeenCalledWith('pageshow', expect.any(Function));
  await advance(60_000);
  expect(requests()).toHaveLength(2);
});

it('keeps the date of a recorded close when the clock moves on', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-12-30T04:59:00.000Z'));
  const request = vi.fn()
    .mockResolvedValueOnce(body({ ok: true, status: 'recorded', card: { rows: [AU] } }))
    .mockResolvedValueOnce(body({ ok: true, status: 'ok', lines: {} }));
  vi.stubGlobal('fetch', request);
  const { container } = render(<HomeMarkets />);
  await advance(0);
  expect(container.textContent).toContain('Fri 18 Dec close');
  expect(container.textContent).not.toMatch(/Trading now|Open now/);
  await advance(600_000);
  expect(container.textContent).toContain('Fri 18 Dec close');
  expect(request).toHaveBeenCalledTimes(2);
});
