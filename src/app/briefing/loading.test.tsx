// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {} }),
  usePathname: () => '/briefing',
  useSearchParams: () => new URLSearchParams(),
}));

import BriefingLoading from './loading';

it('says its name from the first moment, over outlines of the chips, the items and the week', () => {
  const { container } = render(<BriefingLoading />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AI Briefing');
  expect(screen.getByText('The evening edition')).toBeTruthy();
  expect(screen.getByText('Loading the page').getAttribute('role')).toBe('status');
  expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  expect(container.querySelectorAll('.terminal-panel')).toHaveLength(2);
  // Outlines hold a place and never a figure.
  expect(container.querySelector('main')!.textContent).not.toMatch(/\d/);
});
