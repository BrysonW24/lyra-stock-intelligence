// @vitest-environment jsdom
/** Adding a name when the account does not answer: the button comes back, the words are plain and nothing typed is lost. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddWatchRuleForm } from '@/components/watchlist/AddWatchRuleForm';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const calls = vi.hoisted(() => ({ lookup: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/request-quote', () => ({ requestTickerLookup: calls.lookup }));
vi.mock('@/lib/account-save', () => ({ accountSave: calls.save, onDemoTour: () => false }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true }));

/** A request that ends only when it is told to stop. */
const stuck = (signal?: AbortSignal | null) => new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(new Error('stopped'))));
const NOT_CONFIRMED = 'Lyra could not confirm this was saved, so check your connection and your list before trying again.';
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  installMemoryStorage();
  vi.useFakeTimers();
  calls.lookup.mockReset().mockImplementation((_symbol: string, _account: boolean, signal?: AbortSignal) => stuck(signal));
  calls.save.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function typed() {
  const { container } = render(<AddWatchRuleForm />);
  const box = (name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  fireEvent.change(box('symbol'), { target: { value: 'NVDA' } });
  fireEvent.change(box('targetPrice'), { target: { value: '120' } });
  return { box, submit: () => fireEvent.submit(container.querySelector('form')!) };
}

it('stops a save that never answers, and keeps what was typed', async () => {
  calls.save.mockImplementation((_url: string, init: RequestInit) => stuck(init.signal));
  const { box, submit } = typed();
  submit();
  await pass(19_900);
  expect(screen.queryByText(NOT_CONFIRMED)).toBeNull();
  await pass(200);
  expect(screen.getByText(NOT_CONFIRMED)).toBeTruthy();
  expect([box('symbol').value, box('targetPrice').value]).toEqual(['NVDA', '120']);
});

it('says the same plain words offline, never the browser\'s own error', async () => {
  calls.save.mockRejectedValue(new TypeError('Failed to fetch'));
  const { submit } = typed();
  submit();
  await pass(0);
  expect(screen.getByText(NOT_CONFIRMED)).toBeTruthy();
  expect(document.body.textContent).not.toContain('Failed to fetch');
});

it('stops the price lookup for a name when another is typed, and one that never answers', async () => {
  const { box } = typed();
  await pass(500);
  const signalOf = (call: number) => calls.lookup.mock.calls[call]![2] as AbortSignal;
  expect(signalOf(0).aborted).toBe(false);
  fireEvent.change(box('symbol'), { target: { value: 'AMD' } });
  expect(signalOf(0).aborted).toBe(true);
  await pass(500);
  expect(signalOf(1).aborted).toBe(false);
  await pass(12_000);
  expect(signalOf(1).aborted).toBe(true);
  expect(document.body.textContent).toContain('No price available for AMD right now.');
});
