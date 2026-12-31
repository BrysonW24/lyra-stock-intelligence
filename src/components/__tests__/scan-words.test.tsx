// @vitest-environment jsdom
/** How fresh the data is, in the top bar (mockups/top-bar-v3.html): grey while all is well, amber only when it is not. */
import { cleanup, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScanWords } from '@/components/ScanWords';
import { scanAge } from '@/lib/scan-freshness';

const NOW = Date.parse('2026-12-24T03:00:00Z');
const run = (minutes: number, status = 'success') => ({ status, finishedAt: new Date(NOW - minutes * 60_000).toISOString() });
const line = () => document.querySelector<HTMLElement>('[data-scan-words]')!;
const amber = () => /text-accent/.test(line().className);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the scan line', () => {
  it.each([
    [11, 'Scanned 11 min ago'],
    [1, 'Scanned 1 min ago'],
    [90, 'Scanned 2 hours ago'],
  ])('a scan %i minutes old is grey text', (minutes, words) => {
    render(<ScanWords run={run(minutes)} />);
    expect(line().textContent).toBe(words);
    expect(amber()).toBe(false);
    expect(line().innerHTML).not.toMatch(/positive/);
  });

  it.each([
    ['old', run(5 * 60 + 10), {}, 'Data is 5 hours old'],
    ['days old', run(50 * 60), {}, 'Data is 2 days old'],
    ['failed', run(10, 'failed'), {}, 'Last scan failed'],
    ['skipped', run(10, 'skipped'), {}, 'No recent scan'],
    ['no run read', { status: 'skipped', finishedAt: '' }, {}, 'Scan time unknown'],
    ['in the future', run(-1), {}, 'Scan time unknown'],
    ['not loaded', run(5), { unavailable: true }, 'Data unavailable'],
    ['made up', run(5), { demo: true }, 'Sample data'],
  ])('is amber when the data is %s', (_name, scan, extra, words) => {
    render(<ScanWords run={scan} {...extra} />);
    expect(line().textContent).toBe(words);
    expect(amber()).toBe(true);
  });

  it('says a late scan in the first HTML, from the server\'s answer, and holds the time\'s room until the browser has it', () => {
    const late = run(5 * 60 + 10);
    expect(renderToStaticMarkup(<ScanWords run={late} start={scanAge(late, NOW)} />)).toContain('Data is 5 hours old');
    const first = renderToStaticMarkup(<ScanWords run={run(11)} start={null} />);
    expect(first).toContain('Scanned ');
    expect(first).toContain('min-w-[78px]');
    expect(first).not.toContain('11 min');
  });

  it('is not drawn on a phone, whose strip says a late scan in words', () => {
    render(<ScanWords run={run(11)} />);
    expect(line().className.split(' ')).toEqual(expect.arrayContaining(['hidden', 'sm:inline-flex']));
  });
});
