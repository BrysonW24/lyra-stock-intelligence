// @vitest-environment jsdom
/** Supplier, company, customer: each step has its own record, and two records are never told as one supply. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({}) }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import LinkPage from '@/app/supply-chain/[link]/page';
import TwoStepsPage, { generateMetadata } from '@/app/supply-chain/[link]/two-steps/page';
import StepPage from '@/app/supply-chain/[link]/two-steps/[step]/page';
import { getThemes, getNodesForTheme } from '@/lib/world-radar';
import { supplyRecords, twoStepsThrough } from '@/lib/findings/supply-records';
import { datedRecord, namesOf, shortStage } from '../two-step-words';
import { knownIn, pathThrough } from '../two-steps';

afterEach(cleanup);

const DAY = '2026-12-31';
const names = (link: string) => namesOf(pathThrough(link, DAY)!);
const open = async (link: string) => render(await TwoStepsPage({ params: Promise.resolve({ link }) }));
const openStep = async (link: string, step: string) => render(await StepPage({ params: Promise.resolve({ link, step }) }));
const everyLink = getThemes().flatMap((theme) => getNodesForTheme(theme.slug).map((node) => node.id));

describe('the path a link shows', () => {
  it('is what reached a company there, then what it supplies', () => {
    expect(names('space-launch-providers')).toEqual(['Blue Origin', 'United Launch Alliance', 'Amazon']);
    // Two paths touch this link. The one shown meets here.
    expect(names('min-processing-refining')).toEqual(['Viscaria', 'Aurubis', 'Prysmian']);
  });

  it('is what leaves the link where nothing is known to reach it', () => {
    expect(names('space-rocket-engines')).toEqual(['Blue Origin', 'United Launch Alliance', 'Amazon']);
  });

  it('is one record where only one is held, and nothing where none names both sides', () => {
    expect(pathThrough('nuc-uranium-miners', DAY)).toMatchObject({ supplier: 'Cameco', company: 'Bruce Power', customer: null, second: null });
    expect(pathThrough('no-such-link', DAY)).toBeUndefined();
  });

  it('meets at one company on every link that has two', () => {
    const two = everyLink.map((link) => pathThrough(link, DAY)).filter((path) => path?.first && path.second);
    expect(two.length).toBeGreaterThan(5);
    for (const path of two) expect(path!.first!.customer).toBe(path!.second!.supplier);
  });

  it('meets at the link itself wherever any path does, whatever order the paths come in', () => {
    const meetsHere = (link: string) => twoStepsThrough(link, DAY).some(({ first, second }) => first && second?.link === link);
    const links = everyLink.filter(meetsHere);
    expect(links.length).toBeGreaterThan(1);
    for (const link of links) expect(pathThrough(link, DAY)!.second!.link).toBe(link);
  });

  it('gives a part of a company its parent\'s logo, and not the words on what the parent does', () => {
    const known = knownIn(pathThrough('agi-hyperscalers', DAY)!);
    expect(known['Amazon Web Services']).toEqual({ symbol: 'AMZN' });
    expect(known.Anthropic).toEqual({});
  });
});

describe('the two steps', () => {
  it('draws three companies with a record between each, and says they are two links', async () => {
    await open('space-launch-providers');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Two steps');
    const picture = screen.getByRole('list', { name: 'Who supplies whom' });
    const steps = within(picture).getAllByRole('link');
    expect(steps.map((step) => step.getAttribute('href'))).toEqual(['/supply-chain/space-launch-providers/two-steps/1', '/supply-chain/space-launch-providers/two-steps/2']);
    expect(steps[0]!.textContent).toContain('Delivered');
    expect(steps[1]!.textContent).toContain('Agreed');
    expect(picture.textContent).toMatch(/Blue Origin.*United Launch Alliance.*Amazon/);
    expect(screen.getByRole('status').textContent).toMatch(/Two links, not one\..*Neither record says the first supply went into the second\./);
  });

  it('says the same in words, each with its source and its day, and a deal is never told as a supply', async () => {
    await open('space-launch-providers');
    fireEvent.click(screen.getByRole('radio', { name: 'Words' }));
    const said = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(said[0]).toMatch(/^Blue Origin has supplied United Launch Alliance.*Delivered.*31 Oct 2022/);
    expect(said[1]).toMatch(/^United Launch Alliance agreed to supply Amazon.*Agreed.*5 Apr 2022/);
  });

  it('with one record, is called one step and says who buys next is not known', async () => {
    await open('nuc-uranium-miners');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('One step');
    expect(screen.getByText('Who buys next is not known')).toBeTruthy();
    // No record held, never no customer: another name of the same company can have one.
    expect(screen.getByText('Lyra holds no record under the name Bruce Power')).toBeTruthy();
    expect(screen.queryByText(/Two links, not one/)).toBeNull();
  });

  it('never draws a maker whose part is inside as a seller: the step is unverified and opens no record', async () => {
    await open('agi-neoclouds');
    const picture = screen.getByRole('list', { name: 'Who supplies whom' });
    expect(picture.textContent).toMatch(/NVIDIA.*No sale record.*Unverified.*Dell.*Delivered.*CoreWeave/);
    expect(within(picture).getAllByRole('link').map((step) => step.getAttribute('href'))).toEqual(['/supply-chain/agi-neoclouds/two-steps/2']);
    expect(screen.getByRole('status').textContent).toMatch(/One link is unverified\..*Lyra has no record of who sold Dell the NVIDIA parts\./);
    fireEvent.click(screen.getByRole('radio', { name: 'Words' }));
    expect(screen.getByText('Unverified: Lyra has no record of a sale by NVIDIA to Dell.')).toBeTruthy();
    expect(screen.queryByText(/NVIDIA (supplies|has supplied|agreed to supply)/)).toBeNull();
    await expect(openStep('agi-neoclouds', '1')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('opens the record behind a step, with what it does not show and the way to the source', async () => {
    const first = pathThrough('space-launch-providers', DAY)!.first!;
    await openStep('space-launch-providers', '1');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Blue Origin to United Launch Alliance');
    expect(screen.getByText(first.finding)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What it does not show' }).nextElementSibling!.textContent).toBe(first.limit);
    expect(screen.getByRole('link', { name: /^Read it at / }).getAttribute('href')).toBe(first.url);
  });

  it('has a page for every record it links to, and for nothing else', async () => {
    await expect(open('no-such-link')).rejects.toThrow('NEXT_NOT_FOUND');
    for (const step of ['0', '3', 'x', '01']) await expect(openStep('space-launch-providers', step)).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(openStep('nuc-uranium-miners', '2')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('names its tab for the link', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ link: 'space-launch-providers' }) })).toEqual({ title: 'Two steps through Launch providers' });
  });

  it('says what a bare year is, so it never reads as a second date', () => {
    const day = (supplier: string, customer: string) => datedRecord(supplyRecords(DAY).find((record) => record.supplier === supplier && record.customer === customer)!);
    expect(day('NKT Photonics', 'IonQ')).toBe('7 Nov 2024, due 2025');
    expect(day('GE Vernova T&D India', 'POWERGRID')).toBe('1 May 2025, due 2026 and 2027');
    expect(day('Figure AI', 'BMW')).toBe('27 Feb 2026, period 2025');
    // These already say what they are.
    expect(day('Marvell', 'Amazon Web Services')).toBe('2 Dec 2024, over five years');
  });

  it('never reads a record with no stage as a delivery', () => {
    expect(shortStage(undefined)).toBe('Stage not stated');
  });
});

describe('the way in, on a link\'s own screen', () => {
  const link = async (id: string) => render(await LinkPage({ params: Promise.resolve({ link: id }) }));

  it('names the companies and counts the links with a record', async () => {
    await link('space-launch-providers');
    const way = within(screen.getByRole('region', { name: 'Two steps through this link' })).getByRole('link');
    expect(way.getAttribute('href')).toBe('/supply-chain/space-launch-providers/two-steps');
    expect(way.textContent).toContain('Blue Origin, United Launch Alliance, Amazon');
    expect(way.textContent).toContain('2 of 2 links have a record');
  });

  it('breaks the arrow only between two companies no record joins', async () => {
    const broken = () => screen.getByRole('region', { name: 'Two steps through this link' }).querySelectorAll('[stroke-dasharray]').length;
    await link('agi-neoclouds');
    expect(broken()).toBe(1);
    cleanup();
    await link('space-launch-providers');
    expect(broken()).toBe(0);
  });

  it('is left out where no record names both sides', async () => {
    const bare = everyLink.find((id) => !pathThrough(id, DAY))!;
    await link(bare);
    expect(screen.queryByText('Two steps through this link')).toBeNull();
  });
});
