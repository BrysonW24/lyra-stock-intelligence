// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getThemes, getNodesForTheme } from '@/lib/world-radar';
import checks from '@/lib/generated/theme-checks.json';
import chainReports from '@/lib/generated/chain-reports.json';
import moreReports from '@/lib/generated/chain-more-reports.json';
import { isSupplyStage } from '@/lib/findings/supply-stage';
import { MoreRelationships, ResearchCheck, RelationshipCheck } from '../ResearchCheck';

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
  it('names this week’s new company sources, and the newest one when there are none', () => {
    vi.setSystemTime(new Date('2026-12-28T08:00:00Z'));
    const quiet = render(<ResearchCheck slug="cybersecurity" />).container.textContent;
    expect(quiet).toContain('No new company source in the last 7 days.');
    expect(quiet).toContain('Newest: SentinelOne · 3 Dec 2026');
    expect(quiet).toContain('Open questions');
    expect(quiet).toContain('CrowdStrike has agreed to buy Zscaler.');
  });
  it('says which places in the theme are Lyra’s own view', () => {
    expect(render(<ResearchCheck slug="quantum-computing" />).container.textContent).toContain('Lyra’s own view, no source: Bruker');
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
        // Closed, it says who, as every other supply does.
        expect(view.container.querySelector('summary')!.textContent).toMatch(node.id === 'semi-foundries' ? /^TSMC for NVIDIA/ : /^Amkor for NVIDIA/);
        expect(view.getByText('Customer · NVIDIA')).toBeTruthy();
        expect(view.getByText(node.id === 'semi-foundries' ? 'Supplier · TSMC' : 'Supplier · Amkor')).toBeTruthy();
        expect(new URL(view.getByRole('link').getAttribute('href')!).hostname).toBe('nvidianews.nvidia.com');
      } else if (chainReports.some((item) => item.id === node.id)) {
        const report = chainReports.find((item) => item.id === node.id)!;
        view.container.querySelector('summary')!.click();
        expect(view.getByRole('link').getAttribute('href')).toBe(report.url);
        expect(view.container.textContent).toContain(report.finding);
        expect(view.container.textContent).toContain(report.limit);
        expect(view.container.textContent).not.toContain('Customer ·');
      } else {
        expect(view.container.textContent).toContain('Who buys from whom is unverified');
        expect(view.queryByRole('link')).toBeNull();
      }
      view.unmount();
    }
    expect(examples).toBe(3);
    expect(new Set(chainReports.map(({ id }) => id)).size).toBe(chainReports.length);
    for (const report of chainReports) expect(nodes.some((node) => node.id === report.id)).toBe(true);
  });

  it.each([
    ['agi-semicap-equipment', 'Purchase order · 19 Jan 2022', /Intel placed an order with ASML/, /cannot confirm when the machine arrived/, 'investor.asml.com'],
    ['space-rocket-engines', 'Delivery · 31 Oct 2022', /Blue Origin delivered BE-4 engines to United Launch Alliance/, /first flight only/, 'www.blueorigin.com'],
    ['q-hardware', 'Prototype agreement · 7 Nov 2024', /NKT Photonics agreed to develop .* for IonQ/, /completion unconfirmed/, 'investors.ionq.com'],
    ['q-enablers', 'Integration partnership · 30 Sep 2025', /Delft Circuits and Bluefors/, /sales to customers unconfirmed/, 'bluefors.com'],
    ['rob-humanoids-platforms', 'Deployment began · 27 Jun 2024', /GXO Logistics began deploying Digit robots from Agility Robotics/, /no current fleet size/, 'investors.gxo.com'],
  ] as const)('keeps the roles and limits on %s', (id, label, finding, limit, host) => {
    render(<RelationshipCheck id={id} inputs={[]} />);
    screen.getByText(label).click();
    expect(screen.getByText(finding)).toBeTruthy();
    expect(screen.getByText(limit)).toBeTruthy();
    expect(new URL(screen.getByRole('link').getAttribute('href')!).hostname).toBe(host);
  });

  it('tells a deal from a delivery before the row is opened', () => {
    const closed = (id: string) => {
      const view = render(<RelationshipCheck id={id} inputs={[]} />);
      const words = view.container.querySelector('summary')!.textContent;
      view.unmount();
      return words;
    };
    expect(closed('space-rocket-engines')).toMatch(/Delivered$/);
    expect(closed('rob-surgical-medical')).toMatch(/In use$/);
    expect(closed('agi-semicap-equipment')).toMatch(/Agreed, delivery not shown$/);
    expect(closed('grid-transmission-equipment')).toMatch(/Agreed, delivery not shown · due 2026 and 2027$/);
    expect(closed('semi-packaging-test')).toMatch(/Agreed, delivery not shown$/);
    // A partnership with no sale in it has no stage of supply.
    expect(closed('q-enablers')).toBe('Integration partnership · 30 Sep 2025');
  });

  it('says a period is not stated only where the source was read for one, and only of a supply still to come', () => {
    const all = [...chainReports, ...moreReports];
    const said = all.filter((report) => 'noPeriod' in report && report.noPeriod);
    expect(said.map(({ supplier }) => supplier).sort()).toEqual(['AeroVironment', 'Apptronik', 'Aurubis', 'BAE Systems', 'Boeing', 'Commonwealth Fusion Systems', 'Fujikura', 'GE Vernova', 'HENSOLDT', 'Hitachi Energy India', 'IonQ', 'KSAT', 'Landis+Gyr', 'MDA Space', 'Ouster', 'Pratt & Whitney', 'Raytheon', 'Systematic']);
    for (const report of said) {
      expect(report.stage).toBe('agreed');
      expect(report.period).toBeUndefined();
    }
    const words = (id: string) => render(<RelationshipCheck id={id} inputs={[]} />).container.querySelector('summary')!.textContent;
    expect(words('def-primes')).toMatch(/Agreed, delivery not shown · period not stated$/);
    expect(words('nuc-reactors-smr')).toMatch(/Agreed, delivery not shown · due over six years$/);
    expect(words('agi-hyperscalers')).toMatch(/Agreed, delivery not shown · due over five years$/);
    // ASML's page could not be opened, so nothing is said of its period either way.
    expect(words('agi-semicap-equipment')).toMatch(/Agreed, delivery not shown$/);
  });

  it('adds further named supplies under a stage that already has a record, the newest first', () => {
    const nodes = getThemes().flatMap((theme) => getNodesForTheme(theme.slug));
    expect(new Set(moreReports.map(({ url }) => url)).size).toBe(moreReports.length);
    for (const report of moreReports) {
      const node = nodes.find((each) => each.id === report.id);
      expect(node).toBeTruthy();
      expect(new URL(report.url).protocol).toBe('https:');
      expect(isSupplyStage(report.stage)).toBe(true);
      expect(report.limit).toBeTruthy();
      // Its stage has a lead record, so this one never sits under "Who buys from whom is unverified."
      const lead = render(<RelationshipCheck id={report.id} inputs={[]} />);
      expect(lead.container.textContent).not.toContain('unverified');
      lead.unmount();
    }
    const view = render(<MoreRelationships id="space-launch-providers" />);
    expect([...view.container.querySelectorAll('summary')].map((row) => row.textContent)).toEqual([
      'United Launch Alliance for AmazonLaunch agreement · 5 Apr 2022Agreed, delivery not shown · due over five years',
      'Blue Origin for AmazonLaunch agreement · 5 Apr 2022Agreed, delivery not shown · due over five years',
      'SpaceX for PlanetLaunch · 13 Jan 2022Delivered',
    ]);
    expect(view.getByText(/Those are options, not orders/)).toBeTruthy();
    view.unmount();
    expect(render(<MoreRelationships id="cyber-platforms" />).container.textContent).toBe('');
  });

  it('says who on every closed row of a supply, and no two rows of one stage read the same', () => {
    for (const { id } of chainReports) {
      const view = render(<><RelationshipCheck id={id} inputs={[]} /><MoreRelationships id={id} /></>);
      const rows = [...view.container.querySelectorAll('summary')].map((row) => row.textContent);
      expect(new Set(rows).size).toBe(rows.length);
      view.unmount();
    }
    // Only a partnership with no sale in it has no supplier to name.
    expect(chainReports.filter((report) => !report.supplier).map(({ id }) => id)).toEqual(['q-enablers']);
    expect(moreReports.every((report) => report.supplier)).toBe(true);
    const view = render(<MoreRelationships id="def-primes" />);
    // The F135 contract's source names no buyer, so none is said.
    expect(view.container.querySelector('summary')!.textContent).toBe('Pratt & WhitneyEngine contract · 31 Mar 2026Agreed, delivery not shown · period not stated');
  });

  it('holds at least 50 dated records, each from its own page', () => {
    const all = [...chainReports, ...moreReports];
    expect(all.length).toBeGreaterThanOrEqual(50);
    expect(new Set(all.map(({ url }) => url)).size).toBe(all.length);
  });

  it('leaves a further record out before the day it was published', () => {
    vi.setSystemTime(new Date('2026-02-20T00:00:00Z'));
    render(<MoreRelationships id="rob-humanoids-platforms" />);
    expect(screen.queryByText(/Figure 02/)).toBeNull();
    expect(screen.getByText(/Apollo robot/)).toBeTruthy();
  });

  it.each([
    ['nuc-uranium-miners', /Agreed, delivery not shown · due through 2040$/],
    ['nuc-enrichment-fuel', /Delivered$/],
    ['nuc-reactors-smr', /Agreed, delivery not shown · due over six years$/],
    ['min-rare-earth-producers', /Delivered$/],
    ['space-satellites', /Agreed, delivery not shown · period not stated$/],
    ['q-helium-isotopes', /Agreed, delivery not shown · due from 2028 to 2037$/],
  ] as const)('gives %s its first named supply', (id, stage) => {
    expect(render(<RelationshipCheck id={id} inputs={[]} />).container.querySelector('summary')!.textContent).toMatch(stage);
  });

  it('keeps a future announcement and an unnamed buyer out of the chain', () => {
    vi.setSystemTime(new Date('2026-09-29T00:00:00Z'));
    for (const id of ['space-launch-providers', 'agi-cooling-thermal', 'cyber-platforms']) {
      const view = render(<RelationshipCheck id={id} inputs={[]} />);
      expect(view.getByText('Who buys from whom is unverified.')).toBeTruthy();
      expect(view.container.querySelector('a')).toBeNull();
      view.unmount();
    }
  });
});
