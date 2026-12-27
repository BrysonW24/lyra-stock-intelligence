// @vitest-environment jsdom
/** A what-if test opened from Ask: on the company it named, with a price only where it is in the reader's own currency. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SimulationLab } from '@/components/simulation/SimulationLab';
import { demoDashboardData } from '@/lib/demo-data';
import type { SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/lib/use-solo-quotes', () => {
  const quotes = {};
  return { useSoloQuotes: () => quotes };
});

beforeEach(installMemoryStorage);
afterEach(cleanup);

const scan: SignalRow = { ...demoDashboardData.signals[0]!, symbol: 'JVKQ', companyName: 'Javlok Quarries', close: 388, sample: undefined };
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value.replace(/,/g, '');
const start = { symbol: 'JVKQ', fromAsk: true as const };

it('opens on that company at its price, and says Ask filled it in until another is typed', () => {
  render(<SimulationLab portfolio={[]} signals={[scan]} baseCurrency="USD" start={start} />);
  expect(value('Ticker')).toBe('JVKQ');
  expect(Number(value('Entry price'))).toBe(388);
  expect(screen.getByText('From Ask')).toBeTruthy();
  const ticker = screen.getByLabelText('Ticker');
  fireEvent.change(ticker, { target: { value: 'AMD' } });
  fireEvent.blur(ticker);
  expect(screen.queryByText('From Ask')).toBeNull();
});

it('leaves the price out for a reader who keeps another currency', () => {
  render(<SimulationLab portfolio={[]} signals={[scan]} baseCurrency="AUD" start={start} />);
  expect(value('Ticker')).toBe('JVKQ');
  expect(Number(value('Entry price'))).toBe(0);
});

it('opens on it on this device too, and never at a sample price', () => {
  render(<SimulationLab portfolio={[]} signals={[{ ...scan, sample: true }]} soloMode start={start} />);
  expect(value('Ticker')).toBe('JVKQ');
  expect(Number(value('Entry price'))).toBe(0);
});

it('is as it was with no company in its address', () => {
  render(<SimulationLab portfolio={[]} signals={[scan]} baseCurrency="USD" />);
  expect(value('Ticker')).toBe('AMD');
  expect(screen.queryByText('From Ask')).toBeNull();
});
