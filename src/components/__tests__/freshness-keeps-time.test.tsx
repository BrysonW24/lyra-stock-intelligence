// @vitest-environment jsdom
/** A page left open, or brought back from the background, says the scan's age as it is now and asks for the newest scan. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refresh = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

import { ASK_AGAIN_MS, FreshScan } from '@/components/FreshScan';
import { ScanAgeStrip } from '@/components/ScanAgeStrip';
import { ScanWords } from '@/components/ScanWords';

const NOW = Date.parse('2026-12-24T03:00:00Z');
const MINUTE = 60_000;
const run = { status: 'success', finishedAt: new Date(NOW - 10 * MINUTE).toISOString() };
const line = () => document.querySelector<HTMLElement>('[data-scan-words]')!;
let seen: DocumentVisibilityState = 'visible';

/** The page is in the background: its timers do not run, and only the clock moves. */
const away = (ms: number) => {
  seen = 'hidden';
  vi.setSystemTime(Date.now() + ms);
};
const back = () =>
  act(() => {
    seen = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  seen = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => seen);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  refresh.mockClear();
});

describe('the scan line on a page left open', () => {
  it('counts on, and turns amber at the two-hour line with nobody touching the page', () => {
    render(<><ScanWords run={run} /><ScanAgeStrip run={run} /></>);
    expect(line().textContent).toBe('Scanned 10 min ago');
    expect(screen.queryByTestId('scan-age')).toBeNull();
    wait(5 * MINUTE);
    expect(line().textContent).toBe('Scanned 15 min ago');
    wait(106 * MINUTE);
    expect(line().textContent).toBe('Data is 2 hours old');
    expect(line().className).toMatch(/text-accent/);
    expect(screen.getByTestId('scan-age')).toBeTruthy();
  });

  it('is right the moment the page is brought back, before any timer runs', () => {
    render(<ScanWords run={run} />);
    away(5 * 60 * MINUTE);
    back();
    expect(line().textContent).toBe('Data is 5 hours old');
  });

  it('leaves no timer behind when the last one goes', () => {
    render(<><ScanWords run={run} /><ScanAgeStrip run={run} /></>);
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('asking for the newest scan', () => {
  it('reads the page again when it comes back with an old scan, once', () => {
    render(<FreshScan run={run} />);
    away(5 * 60 * MINUTE);
    expect(refresh).not.toHaveBeenCalled();
    back();
    expect(refresh).toHaveBeenCalledTimes(1);
    wait(MINUTE);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not ask while the scan is fresh, or on a page just opened during an outage', () => {
    const { unmount } = render(<FreshScan run={run} />);
    wait(60 * MINUTE);
    unmount();
    render(<FreshScan run={{ status: 'success', finishedAt: new Date(NOW - 9 * 60 * MINUTE).toISOString() }} />);
    expect(refresh).not.toHaveBeenCalled();
    wait(ASK_AGAIN_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('never asks from the background', () => {
    render(<FreshScan run={run} />);
    seen = 'hidden';
    wait(5 * 60 * MINUTE);
    expect(refresh).not.toHaveBeenCalled();
  });
});
