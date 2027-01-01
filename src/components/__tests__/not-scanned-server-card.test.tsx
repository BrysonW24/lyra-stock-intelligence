// @vitest-environment jsdom
/**
 * The stock page draws TickerNotScanned on the server, and a server file can use only the components of a file marked
 * 'use client'. So the browser file is stood in for here by its component alone: a helper called from it throws, as it
 * does on the site. With the real file both run in one place, and that fault passes.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TickerNotScanned } from '@/components/TickerNotScanned';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/NotScannedPrice', () => ({ NotScannedPrice: () => <p>the browser card</p> }));

afterEach(cleanup);

it('works out the price and its move with nothing but the component from the browser file', () => {
  render(<TickerNotScanned symbol="NVX" examples={[]} priceRead={{
    valid: true, name: 'NOVONIX', price: 0.62, currency: 'USD', changePercent: -31.24, asOf: '2026-12-30T21:00:00Z', source: 'Yahoo Finance',
  }} />);
  const text = screen.getByTestId('ticker-price').textContent ?? '';
  expect(text).toContain('US$0.62');
  expect(text).toContain('-31.2% from the close before');
});
