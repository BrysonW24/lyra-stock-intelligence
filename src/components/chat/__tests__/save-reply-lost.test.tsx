// @vitest-environment jsdom
/**
 * A holding or a trade confirmed in Ask whose answer never came may have been saved. The card says so and opens the
 * page to check. It never says nothing changed, and it has no button that would send the same one again.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const save = vi.hoisted(() => vi.fn<() => Promise<Response>>());
vi.mock('@/lib/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/account')>()),
  loadAi: () => ({ provider: 'openai', apiKey: 'test-key', model: 'test-model' }),
}));
vi.mock('@/lib/account-save', () => ({ accountSave: save }));

import { ChatWidget } from '@/components/chat/ChatWidget';

let offered: Record<string, unknown> = {};

beforeEach(() => {
  save.mockReset();
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: false, authenticated: false });
    if (url === '/api/ticker-lookup') return Response.json({ valid: true, price: 180, currency: 'USD' });
    if (url === '/api/ai/chat') return Response.json({ ok: true, text: 'Check the card.', action: offered });
    return Response.json({ ok: false });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function confirm(type: 'add_portfolio' | 'log_trade' | 'add_watchlist') {
  offered = type === 'log_trade' ? { type, symbol: 'NVDA', side: 'buy', notional: 1800 } : { type, symbol: 'NVDA' };
  render(<ChatWidget open onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText(/Ask a /), { target: { value: 'Save NVDA for me' } });
  fireEvent.click(screen.getByLabelText('Send'));
  const button = await screen.findByText('Confirm', { selector: 'button' });
  const boxes = type === 'add_portfolio' ? ['Quantity', 'Buy price'] : type === 'log_trade' ? ['Shares', 'Price per share'] : [];
  boxes.forEach((label, at) => fireEvent.change(screen.getByLabelText(label), { target: { value: at ? '180' : '10' } }));
  fireEvent.click(button);
}

const dropped = () => Promise.reject(new TypeError('Failed to fetch'));
const cutOff = async () => new Response('<html>Gateway timeout</html>', { status: 504 });
const unsure = async () => Response.json({ ok: false, unsure: true, error: 'server words' }, { status: 502 });
const unknown = async () => Response.json({ ok: false, error: 'server words' }, { status: 503 });

it.each([
  ['a holding, the line dropped', 'add_portfolio', dropped],
  ['a holding, no readable answer', 'add_portfolio', cutOff],
  ['a holding the server could not confirm', 'add_portfolio', unsure],
  ['a trade, the line dropped', 'log_trade', dropped],
  ['a trade the server could not confirm', 'log_trade', unknown],
] as const)('%s: asks the reader to check, and cannot be sent again', async (_name, type, answer) => {
  save.mockImplementation(answer);
  await confirm(type);
  const trade = type === 'log_trade';
  expect(await screen.findByText(trade ? 'Lyra could not confirm the NVDA trade was logged.' : 'Lyra could not confirm NVDA was added.')).toBeTruthy();
  expect(screen.getByText(trade ? 'Check your trade log' : 'Check your portfolio').closest('a')!.getAttribute('href')).toBe(trade ? '/trades' : '/portfolio');
  expect(document.body.textContent).not.toContain('Nothing changed.');
  expect(screen.queryByText('Try again', { selector: 'button' })).toBeNull();
  expect(screen.queryByText('Confirm', { selector: 'button' })).toBeNull();
  expect(save).toHaveBeenCalledTimes(1);
});

it.each([
  ['a holding the server refused', 'add_portfolio', async () => Response.json({ ok: false, error: 'no' }, { status: 400 })],
  ['a holding that failed before it was sent on', 'add_portfolio', async () => Response.json({ ok: false, error: 'no' }, { status: 500 })],
  ['a trade the server refused', 'log_trade', async () => Response.json({ ok: false, error: 'no' }, { status: 400 })],
  ['a watched name, which is one name however often it is sent', 'add_watchlist', dropped],
] as const)('%s: can be tried again', async (_name, type, answer) => {
  save.mockImplementation(answer);
  await confirm(type);
  fireEvent.click(await screen.findByText('Try again', { selector: 'button' }));
  expect(screen.queryByText('It may have been saved.')).toBeNull();
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
});
