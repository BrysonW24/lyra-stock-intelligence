// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getThemes, getNodesForTheme } from '@/lib/world-radar';
import checks from '@/lib/generated/theme-checks.json';
import { ResearchCheck, RelationshipCheck } from '../ResearchCheck';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T08:00:00Z'));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('dated evidence, separately from the research scores', () => {
  it('links one dated source and a challenge for each theme', () => {
    expect(checks.map(item => item.slug).sort()).toEqual(getThemes().map(theme => theme.slug).sort());
    for (const check of checks) {
      expect(new URL(check.url).protocol).toBe('https:');
      expect(check.published <= check.checked && check.checked < check.due).toBe(true);
      expect(check.limit).toBeTruthy();
      const view = render(<ResearchCheck slug={check.slug} />);
      view.getByText('Evidence for this idea').click();
      expect(view.getByRole('link').getAttribute('href')).toBe(check.url);
      expect(view.container.textContent).toContain(check.finding);
      expect(view.container.textContent).toContain(check.limit);
      view.unmount();
    }
  });
  it('marks a late review even if the chart has just refreshed', () => {
    vi.setSystemTime(new Date('2027-01-24T13:01:00Z'));
    render(<ResearchCheck slug="robotics-automation" />);
    expect(screen.getByText('Evidence for this idea · Review overdue')).toBeTruthy();
    expect(screen.getByText(/Review overdue since 24 Jan 2027/)).toBeTruthy();
  });
  it('does not put findings into a snapshot before the check', () => {
    vi.setSystemTime(new Date('2026-08-20T00:00:00Z'));
    expect(render(<ResearchCheck slug="space-economy" />).container.textContent).toBe('');
  });
  it('shows the supplier and customer in the recorded direction only', () => {
    const nodes = getThemes().flatMap(theme => getNodesForTheme(theme.slug));
    let examples = 0;
    for (const node of nodes) {
      const view = render(<RelationshipCheck id={node.id} inputs={node.commodities} />);
      if (['agi-advanced-packaging', 'semi-packaging-test', 'semi-foundries'].includes(node.id)) {
        examples++;
        view.getByText('Reported relationship').click();
        expect(view.getByText('Customer · NVIDIA')).toBeTruthy();
        expect(view.getByText(node.id === 'semi-foundries' ? 'Supplier · TSMC' : 'Supplier · Amkor')).toBeTruthy();
        expect(new URL(view.getByRole('link').getAttribute('href')!).hostname).toBe('nvidianews.nvidia.com');
      } else {
        expect(view.container.textContent).toContain('Who buys from whom is unverified');
        expect(view.queryByRole('link')).toBeNull();
      }
      view.unmount();
    }
    expect(examples).toBe(3);
  });
});
