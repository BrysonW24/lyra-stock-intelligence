// @vitest-environment jsdom
/** The Chart Pack while it loads, as economy-chart-pack-v3.html frame 4 draws it. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import ChartPackLoading from '@/app/economy/chart-pack/loading';

afterEach(cleanup);

it('names the page and its edition from the first moment, over silent outlines of the count and four tiles', () => {
  const { container } = render(<ChartPackLoading />);
  expect(screen.getByRole('heading', { level: 1, name: 'Chart Pack' })).toBeTruthy();
  expect(screen.getByText('RBA · released 9 Dec 2026')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/economy');
  expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
  const outlines = [...container.querySelectorAll('[data-skeleton]')];
  expect(outlines).toHaveLength(4);
  for (const outline of outlines) expect(outline.closest('[aria-hidden="true"]')).not.toBeNull();
});
