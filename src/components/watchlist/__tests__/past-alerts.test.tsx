// @vitest-environment jsdom
/** What Lyra already sent about one name: read only when opened, and never "none" when the read failed. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { alertsOn, PastAlerts } from '@/components/watchlist/PastAlerts';
import type { SentMessage } from '@/lib/messaging/centre';

const sent = (id: string, over: Partial<SentMessage> = {}): SentMessage => ({
  id, at: '2026-12-30T17:30:00Z', title: `Alert ${id}`, body: '', why: 'rule - a price crossed a level you set', detail: null, outcome: 'sent', channels: ['push'], symbol: 'NVDA', opened: false, ...over,
});
const answer = (body: object, status = 200) => vi.fn(async (_url: string) => Response.json(body, { status }));
function open(fetch: ReturnType<typeof answer>) {
  vi.stubGlobal('fetch', fetch);
  const { container } = render(<PastAlerts symbol="NVDA" />);
  const fold = container.querySelector('details')!;
  expect(fetch).not.toHaveBeenCalled();
  fold.open = true;
  fireEvent(fold, new Event('toggle'));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps to alerts on that name', () => {
  const rows = [sent('a'), sent('b', { symbol: 'AMD' }), sent('c', { why: 'schedule - your daily summary' }), sent('d', { symbol: undefined }), sent('e', { symbol: 'nvda' })];
  expect(alertsOn('NVDA', rows).map((row) => row.id)).toEqual(['a', 'e']);
});

it('shows the newest three, when each went, and never puts the name in the address', async () => {
  const fetch = answer({ ok: true, messages: [sent('1', { heldTo: '2026-12-30T21:00:00Z' }), sent('2'), sent('3'), sent('4')] });
  open(fetch);
  await screen.findByText('Alert 1');
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(document.querySelector('time')!.getAttribute('datetime')).toBe('2026-12-30T21:00:00Z');
  expect(screen.getByRole('link', { name: 'All messages' }).getAttribute('href')).toBe('/account/messages');
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/messages']);
});

it('says which did not arrive or have not gone', async () => {
  open(answer({ ok: true, messages: [sent('1', { outcome: 'failed' }), sent('2', { outcome: 'waiting', channels: [] }), sent('3', { outcome: 'unconfirmed', doubt: 'no_answer' })] }));
  await screen.findByText('Not delivered');
  expect(screen.getByText('Not sent yet')).toBeTruthy();
  expect(screen.getByText('May not have arrived')).toBeTruthy();
});

it('says none, and only as far back as the list goes', async () => {
  open(answer({ ok: true, messages: [] }));
  await screen.findByText('None on NVDA yet');
  cleanup();
  open(answer({ ok: true, messages: [sent('1', { symbol: 'AMD' })], oldest: '2026-12-01T00:00:00Z' }));
  const none = await screen.findByText(/^None on NVDA since/);
  expect(none.querySelector('time')!.getAttribute('datetime')).toBe('2026-12-01T00:00:00Z');
  expect(none.textContent).toMatch(/^None on NVDA since \d+ \w+, \d+:\d\d [ap]m \w+/);
});

it('never says none when the read failed, and reads again when asked', async () => {
  open(answer({ ok: false }, 500));
  await screen.findByText(/could not be read/);
  expect(screen.queryByText(/None on/)).toBeNull();
  vi.stubGlobal('fetch', answer({ ok: true, messages: [sent('1')] }));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.getByText('Alert 1')).toBeTruthy());
});

it('gives a signed-out reader the way in, and claims no alerts either way', async () => {
  open(answer({ ok: false, error: 'Sign in first.' }, 401));
  expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe('/auth/login');
  expect(screen.queryByText(/None on/)).toBeNull();
});

it('holds the room of the three alerts it may show while they are read', () => {
  open(vi.fn(() => new Promise<Response>(() => undefined)) as unknown as ReturnType<typeof answer>);
  expect(screen.getByRole('status', { name: 'Loading past alerts' }).children).toHaveLength(3);
});
