// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {} }), usePathname: () => '/fundamentals' }));

import CompanyFiguresLoading from './loading';

it('says its name from the first moment, over outlines of the four chips and four rows', () => {
  const { container } = render(<CompanyFiguresLoading />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Company figures');
  expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
  expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  expect(container.querySelectorAll('[data-outline="chips"] > [data-skeleton]')).toHaveLength(4);
  expect(container.querySelectorAll('[data-outline="card"] > div')).toHaveLength(4);
  // Outlines hold a place and never a figure.
  expect(container.querySelector('main')!.textContent).not.toMatch(/\d/);
});
