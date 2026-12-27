// @vitest-environment jsdom
/** The Model Lab opens without the run's companies and asks for them when Run is pressed. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelLab } from '../ModelLab';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { demoDashboardData } from '@/lib/demo-data';
import type { EmergingWinnerQueue } from '@/lib/emerging-winner/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/models' }));

const WHOLE: EmergingWinnerQueue = { ...DEMO_QUEUE, demo: false, generated_at: '2026-12-25T22:22:46Z', engine_version: 'ew-v1' };
const SENT: EmergingWinnerQueue = { ...WHOLE, queue: [], waiting: { archetypes: { 'Space / Defence Supplier': 3 } } };
const fetched = vi.fn<typeof fetch>();
let answer: (response: Response) => void;

beforeEach(() => {
  fetched.mockReset().mockImplementation((_, options) => new Promise((resolve, reject) => {
    answer = resolve;
    options?.signal?.addEventListener('abort', () => reject(new DOMException('dropped', 'AbortError')));
  }));
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () => render(<ModelLab data={demoDashboardData} ew={SENT} />);
const runButton = () => screen.getByRole('button', { name: /^Run Emerging Winner/ });
const theRun = () => screen.queryByRole('group', { name: 'The run' });
const reply = (body: unknown, status = 200) => act(async () => answer(new Response(JSON.stringify(body), { status })));

describe('starting a run', () => {
  it('asks for nothing until Run is pressed, then runs over every company of the run', async () => {
    open();
    expect(screen.getByText(/It has scored real/)).toBeTruthy();
    expect(fetched).not.toHaveBeenCalled();
    fireEvent.click(runButton());
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0][0]).toBe('/api/emerging-winners');
    // Pressed again while it is on its way, it does not ask twice.
    const waiting = screen.getByRole('button', { name: 'Getting the latest run' }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    expect(theRun()).toBeNull();
    await reply({ ok: true, ...WHOLE });
    await waitFor(() => expect(theRun()).not.toBeNull());
    expect(theRun()!.textContent).toContain(String(WHOLE.queue.length));
  });

  it('says so when the run could not be loaded, runs nothing, and can be asked again', async () => {
    open();
    fireEvent.click(runButton());
    await reply({ ok: false, queue: [], unavailable: true }, 503);
    expect(screen.getByText(/The latest run could/)).toBeTruthy();
    expect(theRun()).toBeNull();
    fireEvent.click(runButton());
    await reply({ ok: true, ...WHOLE });
    await waitFor(() => expect(theRun()).not.toBeNull());
  });

  it('never opens a run over a page the reader has gone to since', async () => {
    const { unmount } = open();
    const entries = window.history.length;
    fireEvent.click(runButton());
    unmount();
    expect(fetched.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => undefined);
    expect(window.history.length).toBe(entries);
  });

  it('opens on Previous runs when that was pressed while the run was on its way', async () => {
    open();
    fireEvent.click(runButton());
    fireEvent.click(screen.getByRole('button', { name: 'Previous runs' }));
    expect(fetched.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => undefined);
    expect(screen.getByRole('heading', { level: 1, name: 'Previous runs' })).toBeTruthy();
    expect(theRun()).toBeNull();
  });
});
