// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TogetherCards } from '@/components/portfolio/TogetherCards';
import { made, STATES } from '@/app/visual-library/moves-together/sample';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('makes a stalled frame read recoverable after ten seconds and returns keyboard focus after retry', async () => {
  vi.useFakeTimers();
  const sample = STATES.find(({ name }) => name === 'drawn')!;
  const { holdings, read } = made(sample.names, sample.index);
  let frames = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/holdings/closes') return { ok: true, json: async () => ({ closes: read.closes }) };
    if (url === '/api/portfolio/frame') {
      frames++;
      if (frames === 1) return new Promise<never>(() => {});
      return { ok: true, json: async () => read.market };
    }
    throw new Error(`Unexpected synthetic request: ${url}`);
  }));
  const { container } = render(<TogetherCards holdings={holdings} account={false} currency="AUD" />);
  await act(async () => { await vi.advanceTimersByTimeAsync(10_001); });
  const retry = screen.getByRole('button', { name: 'Try again' });
  expect(container.querySelector('[data-together]')?.textContent).toContain('Prices could not be read just now');
  retry.focus();
  fireEvent.click(retry, { detail: 0 });
  await act(async () => { await vi.runOnlyPendingTimersAsync(); });
  expect(screen.getByText('4 of 4 fell')).toBeTruthy();
  expect(document.activeElement).toBe(container.querySelector('[data-together]'));
  expect(frames).toBe(2);
});
