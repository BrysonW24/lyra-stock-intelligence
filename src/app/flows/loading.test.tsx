// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {} }),
  usePathname: () => '/flows',
  useSearchParams: () => new URLSearchParams(),
}));

import FlowsLoading from './loading';

it('says its name from the first moment, over outlines of the chips, the 30 days and the trades', () => {
  const { container } = render(<FlowsLoading />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Insiders and expansion');
  expect(screen.getByText('Who is buying, and who is building')).toBeTruthy();
  expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  expect([...container.querySelectorAll('[data-outline]')].map((outline) => outline.getAttribute('data-outline'))).toEqual(['chips', 'card', 'card']);
  // Outlines hold a place and never a figure.
  expect(container.querySelector('main')!.textContent).not.toMatch(/\d/);
});
