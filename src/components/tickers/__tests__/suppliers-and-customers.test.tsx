// @vitest-environment jsdom
/** A company's own suppliers and customers on its page: real records, and what each state says. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompanySupplyRecord, SuppliersAndCustomers } from '@/components/tickers/SuppliersAndCustomers';
import { companyRecord, companySides, nameInRecords } from '@/lib/findings/company-supply';
import { recordSlug } from '@/lib/findings/holding-links';
import { supplyRecords } from '@/lib/findings/supply-records';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: () => {}, push: () => {}, refresh: () => {} }) }));
afterEach(cleanup);

const DAY = '2026-12-31';
const card = (symbol: string, companyName: string) => render(<SuppliersAndCustomers symbol={symbol} companyName={companyName} day={DAY} />);
const rows = (name: string) => within(screen.getByRole('list', { name })).queryAllByRole('link');
const open = (symbol: string, slug: string) => render(<CompanySupplyRecord symbol={symbol} found={companyRecord(symbol, slug, DAY)!} />);

describe('the card', () => {
  it('puts the suppliers over the company and its customers under it, newest first, each opening its record', () => {
    card('AMZN', 'Amazon.com, Inc.');
    expect(rows('Suppliers of Amazon').map((row) => row.getAttribute('href'))).toEqual([
      '/tickers/AMZN/supply/synopsys-to-amazon', '/tickers/AMZN/supply/marvell-to-amazon-web-services',
      expect.stringMatching(/(united-launch-alliance|blue-origin)-to-amazon$/), expect.stringMatching(/(united-launch-alliance|blue-origin)-to-amazon$/),
    ]);
    expect(rows('Suppliers of Amazon')[0]!.textContent).toBe('SynopsysChip designsAgreed Sep 2026');
    expect(rows('Customers of Amazon').map((row) => row.textContent)).toEqual(['AnthropicAWS technologiesAgreed Apr 2026']);
    expect(screen.getByText('From 5 checked records')).toBeTruthy();
  });

  it('says a side has no record, never that there is nobody there, and opens nothing for it', () => {
    card('AAPL', 'Apple Inc.');
    expect(rows('Suppliers of Apple')).toHaveLength(3);
    expect(rows('Customers of Apple')).toHaveLength(0);
    expect(screen.getByRole('list', { name: 'Customers of Apple' }).textContent).toBe('?No customer on recordThere may be some');
    cleanup();
    card('CCJ', 'Cameco Corporation');
    expect(screen.getByRole('list', { name: 'Suppliers of Cameco' }).textContent).toContain('No supplier on record');
    expect(rows('Customers of Cameco')).toHaveLength(2);
  });

  it('says in one line that no record was found, with no count and no line to follow', () => {
    card('ABNB', 'Airbnb, Inc.');
    const region = screen.getByRole('region', { name: 'Its suppliers and customers' });
    expect(region.textContent).toContain('No record found');
    expect(region.textContent).toContain('That does not prove there are none.');
    expect(screen.queryByText(/checked record/)).toBeNull();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('is left out for a fund that follows an index', () => {
    expect(card('SPY', 'State Street SPDR S&P 500 ETF Trust').container.innerHTML).toBe('');
  });
});

describe('the records behind it', () => {
  it('has a page for every row on every company, and none for a record of two others', () => {
    const symbols = [...new Set(supplyRecords(DAY).flatMap(({ supplierSymbol, customerSymbol }) => [supplierSymbol, customerSymbol]))].filter((symbol) => symbol !== null);
    expect(symbols.length).toBeGreaterThan(30);
    for (const symbol of symbols) {
      const { suppliers, customers } = companySides(symbol, DAY);
      const slugs = [...suppliers, ...customers].map(recordSlug);
      expect(slugs.length, symbol).toBeGreaterThan(0);
      expect(new Set(slugs).size, symbol).toBe(slugs.length);
      for (const slug of slugs) expect(companyRecord(symbol, slug, DAY), `${symbol} ${slug}`).toBeDefined();
    }
    expect(companyRecord('NVDA', 'synopsys-to-amazon', DAY)).toBeUndefined();
  });

  it('goes on to the company at the other end', () => {
    open('AMZN', 'synopsys-to-amazon');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Synopsys to Amazon');
    expect(within(screen.getByRole('region', { name: 'Open Synopsys' })).getByRole('link').getAttribute('href')).toBe('/tickers/SNPS');
    cleanup();
    open('SNPS', 'synopsys-to-amazon');
    expect(within(screen.getByRole('region', { name: 'Open Amazon' })).getByRole('link').getAttribute('href')).toBe('/tickers/AMZN');
  });

  it('says when a record names part of a company, and offers no page for one with no ticker', () => {
    open('AMZN', 'amazon-web-services-to-anthropic');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Amazon to Anthropic');
    expect(screen.getByText('The record names Amazon Web Services.')).toBeTruthy();
    expect(screen.getByText('It is part of Amazon.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /^Open / })).toBeNull();
  });

  it('warns of a record over three years old, and not of a newer one', () => {
    open('AMZN', 'united-launch-alliance-to-amazon');
    expect(screen.getByText('This record is over three years old.')).toBeTruthy();
    cleanup();
    open('AMZN', 'synopsys-to-amazon');
    expect(screen.queryByText('This record is over three years old.')).toBeNull();
  });

  it('names a company as its records do, and never by one of its parts', () => {
    expect(nameInRecords(companySides('AMZN', DAY))).toBe('Amazon');
    expect(nameInRecords(companySides('RTX', DAY))).toBe('RTX');
    expect(nameInRecords(companySides('GOOG', DAY))).toBe('Alphabet');
    expect(nameInRecords(companySides('ABNB', DAY))).toBeUndefined();
  });
});
