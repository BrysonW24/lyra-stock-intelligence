// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TogetherCards } from '@/components/portfolio/TogetherCards';
import { made, STATES } from '@/app/visual-library/moves-together/sample';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

it('mounts the real cards through two failed frame reads and a successful retry', async () => {
  const sample = STATES.find(({ name }) => name === 'drawn')!;
  const { holdings, read } = made(sample.names, sample.index);
  let frameReads = 0;
  let closesReads = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/holdings/closes') {
      closesReads += 1;
      return { ok: true, json: async () => ({ closes: read.closes }) };
    }
    if (url === '/api/portfolio/frame') {
      frameReads += 1;
      return frameReads < 3
        ? { ok: false, json: async () => ({}) }
        : { ok: true, json: async () => read.market };
    }
    throw new Error(`Unexpected synthetic request: ${url}`);
  }));

  const { container } = render(<TogetherCards holdings={holdings} account={false} currency="AUD" />);
  const retry = async () => screen.findByRole('button', { name: 'Try again' });
  const first = await retry();
  first.focus();
  expect(container.querySelector('[data-together]')?.textContent).toContain('Prices could not be read just now');
  expect(container.querySelector('[data-together]')?.textContent).not.toContain('4 of 4 fell');

  fireEvent.click(await retry(), { detail: 0 });
  await waitFor(() => expect(frameReads).toBe(2));
  const second = await retry();
  expect(document.activeElement).toBe(second);
  expect(container.querySelector('[data-together]')?.textContent).not.toContain('4 of 4 fell');

  fireEvent.click(await retry(), { detail: 0 });
  expect(await screen.findByText('4 of 4 fell')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(document.activeElement).toBe(container.querySelector('[data-together]'));
  expect(frameReads).toBe(3);
  expect(closesReads).toBe(1); // successful closes are cached; retry refreshes failed frame
});
