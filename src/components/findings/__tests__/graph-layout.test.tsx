// @vitest-environment jsdom
/**
 * The connections map as explore-graph-v3.html draws it: the map with the selected name under it, a name opened
 * on its own screen with its price and a row for each link, and the evidence behind a link in the drawer.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildInvestigationGraph, NODE_COLOR, nodeTag } from '@/lib/findings/graph';
import { nameOnMap } from '@/lib/findings/map-layout';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import type { Entity, Finding } from '@/lib/findings/types';

let inv: string | null = null;
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/graph',
  useSearchParams: () => new URLSearchParams(inv ? { inv } : {}),
}));
// The rest of the module stays real: the kit's LogoTile reads logoLetters from it.
vi.mock('@/lib/ticker-logos', async (original) => ({ ...(await original<typeof import('@/lib/ticker-logos')>()), tickerLogoSources: () => [] }));
/** The closes Yahoo Finance gives for the names asked about; null when it does not answer. */
const closes = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closes }));

import { InvestigationGraph, newestFindingDay } from '@/components/findings/InvestigationGraph';

beforeEach(() => { closes.mockResolvedValue({}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); closes.mockReset(); inv = null; push.mockClear(); window.history.replaceState(null, '', '/graph'); });

/** The page's words: a line's last words are kept together with a no-break space. */
const words = (node: Element) => (node.textContent ?? '').replace(/\u00a0/g, ' ');
const graph = buildInvestigationGraph();
const selected = () => screen.getByRole('region', { name: 'Selected name' });
const onMap = (id: string) => document.querySelector(`svg g[data-node="${id}"]`)!;
/** The page's name with the tag after it. */
const heading = () => words(screen.getByRole('heading', { level: 1 }).parentElement!);
const everyName = () => [...document.querySelectorAll('ul[aria-label="Every name on the map"] > li')];
/** What a tap put in the address. It is there at once: the router, which would ask the server first, is never used. */
const opens = () => {
  expect(push).not.toHaveBeenCalled();
  return decodeURIComponent(window.location.pathname + window.location.search);
};

/** One live finding: two companies on the same bottleneck. */
const company = (id: string, name: string): Entity => ({ id, type: 'company', name, ref: id });
const live: Finding = {
  id: 'f1', type: 'scanner_signal', title: 'f1', summary: '', state: 'Monitor', scores: { total: 50 }, whySurfaced: [],
  evidence: [{ id: 'e1', sourceType: 'filing', sourceName: 'SEC filing', eventDate: '2026-12-01', freshness: 'fresh', confidence: 'high', summary: 's', whyItMatters: 'w', whatItDoesNotProve: 'n', linkedEntityIds: ['AAA'] }],
  entities: [company('AAA', 'Alpha Co'), company('BBB', 'Beta Co'), { id: 'node:x', type: 'supply_chain_node', name: 'Bottleneck X' }],
  relationships: [
    { fromEntityId: 'AAA', toEntityId: 'node:x', relationshipType: 'supplies', confidence: 0.5, evidenceIds: ['e1'] },
    { fromEntityId: 'BBB', toEntityId: 'node:x', relationshipType: 'supplies', confidence: 0.5, evidenceIds: [] },
  ],
  risks: [], timeline: [], actions: [], createdAt: '2026-12-01T00:00:00Z',
};

describe('the map', () => {
  it('says it is an example, draws every name whole, and selects the most linked one', () => {
    render(<InvestigationGraph />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Connections map']);
    expect(heading()).toContain('Connections mapExample');
    expect(words(document.body)).toContain('Drawn from example findings, with made-up prices');
    expect(words(document.body)).toContain('7 names, 5 links');
    expect(document.querySelectorAll('svg g[data-node]')).toHaveLength(graph.nodes.length);
    for (const node of graph.nodes) {
      const label = onMap(node.id).querySelector('text')!;
      expect([...label.querySelectorAll('tspan')].map((line) => line.textContent).join(' ')).toBe(nameOnMap(node));
      // A company is its ticker, as in every list; the full name is what a screen reader hears after it.
      expect(onMap(node.id).getAttribute('aria-label')).toContain(node.name);
    }
    // XORB1 has three links in the example, more than any other name.
    expect(onMap('XORB1').getAttribute('aria-pressed')).toBe('true');
    expect(words(selected())).toContain('XORB1 touches 3A theme, a bottleneck and an agency');
    expect(words(selected())).toContain('Example Orbital Co');
  });

  it('keeps the chips over the map and the chosen name under it, so the chips never move when the map is drawn again', () => {
    render(<InvestigationGraph />);
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const map = document.querySelector('svg g[data-node]')!;
    expect(before(screen.getByRole('group', { name: 'Show names by kind' }), map)).toBe(true);
    expect(before(map, selected())).toBe(true);
  });

  it('gives the chosen company and the others on the map their prices, made up and with no day in the example', () => {
    render(<InvestigationGraph />);
    expect(words(within(selected()).getByRole('button'))).toMatch(/US\$[\d.]+[+-][\d.]+%/);
    const others = within(screen.getByRole('region', { name: 'Also on this map' })).getAllByRole('button').map(words);
    expect(others.map((row) => row.match(/X[A-Z]+1/)?.[0]).sort()).toEqual(['XIMG1', 'XVOX1']);
    for (const row of others) expect(row).toMatch(/US\$[\d.]+[+-][\d.]+%$/);
    expect(closes).not.toHaveBeenCalled();
    expect(words(document.body)).not.toContain('Yahoo Finance');
  });

  // What each of these colours is, in both themes: graph-colours-576.test.ts.
  it("draws each name as a tag in its kind's own colour, with a key for the kinds on the map", () => {
    render(<InvestigationGraph />);
    for (const node of graph.nodes) {
      const [ground, ring] = onMap(node.id).querySelectorAll<SVGRectElement>('[data-tag] rect');
      const tag = nodeTag(node.type);
      expect([ground.style.fill, onMap(node.id).querySelector('text')!.style.fill], node.name).toEqual([tag.ground, tag.words]);
      expect(ring?.style.stroke, node.name).toBe(tag.plain ? NODE_COLOR[node.type] : undefined);
    }
    const key = [...document.querySelectorAll('ul[aria-label="What the colours mean"] li')];
    expect(key.map((item) => item.textContent)).toEqual(['Company', 'Theme', 'Bottleneck', 'Agency']);
    // One name is ringed: the chosen one.
    expect([...document.querySelectorAll('[data-chosen]')].map((ring) => ring.closest('[data-node]')!.getAttribute('data-node'))).toEqual(['XORB1']);
  });

  it('puts a tapped name under the map, by touch or by keyboard, and its row opens it', () => {
    render(<InvestigationGraph />);
    fireEvent.click(onMap('theme:ai-voice'));
    expect(words(selected())).toContain('AI voice infrastructure touches 1A company');
    expect(opens()).toBe('/graph');
    fireEvent.keyDown(onMap('XVOX1'), { key: 'Enter' });
    expect(words(selected())).toContain('XVOX1 touches 1A theme');
    expect(words(selected())).toContain('Example Voice Systems');
    fireEvent.click(within(selected()).getByRole('button'));
    expect(opens()).toBe('/graph?inv=company:XVOX1');
  });

  it.each([
    { target: 'AAA', key: 'Enter', reversed: false },
    { target: 'BBB', key: ' ', reversed: true },
  ])('identifies and opens $target by keyboard when two companies share a name and have no ticker', ({ target, key, reversed }) => {
    const entities = live.entities.map((e): Entity => e.type === 'company'
      ? { type: 'company', id: e.id, name: 'Arc', summary: `Details for ${e.id}` }
      : e);
    const finding = { ...live, entities: reversed ? entities.reverse() : entities };
    const page = render(<InvestigationGraph findings={[finding]} />);
    const chips = within(screen.getByRole('group', { name: 'Show names by kind' }));
    fireEvent.click(chips.getByText('Bottlenecks'));
    fireEvent.click(chips.getByText('Companies'));
    const map = within(screen.getByRole('group', { name: 'Map of how the names connect' }));
    const tag = map.getByRole('button', { name: `Arc (${target}), company` });
    expect(tag).toBe(onMap(target));
    expect(map.getByRole('button', { name: `Arc (${target === 'AAA' ? 'BBB' : 'AAA'}), company` })).not.toBe(tag);
    fireEvent.keyDown(tag, { key });
    expect(tag.getAttribute('aria-pressed')).toBe('true');
    const row = within(selected()).getByRole('button');
    expect(words(row)).toContain(`Arc (${target})`);
    fireEvent.click(row);
    expect(opens()).toBe(`/graph?inv=company:${target}`);
    inv = new URLSearchParams(window.location.search).get('inv');
    page.rerender(<InvestigationGraph findings={[finding]} />);
    expect(heading()).toContain(`Arc (${target})`);
    expect(words(screen.getByRole('region', { name: `More about Arc (${target})` }))).toContain(`Details for ${target}`);
    // The inner detail is reached through the real link and drawer stack, not just the outer page title.
    fireEvent.click(within(screen.getByRole('region', { name: `What Arc (${target}) links to` })).getByRole('button'));
    inv = new URLSearchParams(window.location.search).get('inv');
    page.rerender(<InvestigationGraph findings={[finding]} />);
    const drawer = screen.getByRole('dialog', { name: 'Investigation detail' });
    expect(within(drawer).getByRole('heading', { level: 2 }).textContent).toBe('Bottleneck X');
    fireEvent.click(within(drawer).getByRole('button', { name: (name) => name.includes(`Arc (${target})`) }));
    inv = new URLSearchParams(window.location.search).get('inv');
    page.rerender(<InvestigationGraph findings={[finding]} />);
    expect(within(drawer).getByRole('heading', { level: 2 }).textContent).toBe(`Arc (${target})`);
    expect(words(drawer)).toContain(`Details for ${target}`);
    expect(closes).not.toHaveBeenCalled();
  });

  it('has a chip for each kind, which fades the others and selects within it', () => {
    render(<InvestigationGraph />);
    const chips = within(screen.getByRole('group', { name: 'Show names by kind' }));
    expect(chips.getAllByRole('button').map((chip) => chip.textContent)).toEqual([`All ${graph.nodes.length}`, 'Companies', 'Themes', 'Bottlenecks', 'Agencies']);
    fireEvent.click(chips.getByText('Agencies'));
    // Only the tag fades: the card's colour under it stays solid, so no line shows through, and the name can be read.
    const under = onMap('XORB1').querySelector('rect.fill-panel')!;
    expect(under.closest('[opacity]')).toBeNull();
    expect(onMap('XORB1').querySelector('[data-tag]')!.getAttribute('opacity')).toBe('0.35');
    expect(onMap('XORB1').getAttribute('opacity')).toBeNull();
    expect(onMap('XORB1').querySelector('text')!.closest('[opacity]')).toBeNull();
    expect(onMap('XORB1').querySelector('text')!.style.fill).toBe('var(--lyra-ink-3)');
    expect(onMap('agency:example-defence').querySelector('[data-tag]')!.getAttribute('opacity')).toBe('1');
    expect(words(selected())).toContain('Agency');
    expect(everyName()).toHaveLength(1);
    fireEvent.click(chips.getByText('Bottlenecks'));
    expect(words(selected())).toContain('Earth observation analytics touches 22 companies');
  });

  it('keeps every name in words, one tap deeper, and shows no id', () => {
    render(<InvestigationGraph />);
    expect(everyName()).toHaveLength(graph.nodes.length);
    const text = everyName().map(words);
    for (const node of graph.nodes) expect(text.some((row) => row.startsWith(node.name))).toBe(true);
    expect(text[0]).toContain('Example Orbital Co (XORB1)Company. Linked to ');
    for (const node of graph.nodes) if (node.type !== 'company') expect(document.body.textContent).not.toContain(node.id);
    fireEvent.click(everyName()[0].querySelector('button')!);
    expect(opens()).toBe('/graph?inv=company:XORB1');
  });
});

describe('a supply link', () => {
  it('says which way it runs, and that no record stands behind it, in the list and on the opened name', async () => {
    render(<InvestigationGraph findings={[live]} />);
    await act(async () => {});
    const text = everyName().map(words);
    expect(text.find((row) => row.startsWith('Alpha Co'))).toContain('Company. Supplies Bottleneck X.');
    expect(text.find((row) => row.startsWith('Beta Co'))).toContain('Company. Supplies Bottleneck X (no source, unverified).');
    expect(text.find((row) => row.startsWith('Bottleneck X'))).toContain('Supplied by Alpha Co and Beta Co (no source, unverified).');
    cleanup();
    inv = 'supply_chain_node:node:x';
    render(<InvestigationGraph findings={[live]} />);
    await act(async () => {});
    const rows = within(screen.getByRole('region', { name: 'What Bottleneck X links to' })).getAllByRole('button').map(words);
    expect(rows.find((row) => row.startsWith('Alpha Co'))).toMatch(/supplies Bottleneck X$/);
    expect(rows.find((row) => row.startsWith('Beta Co'))).toMatch(/supplies Bottleneck X · no source, unverified$/);
  });
});

describe('a name opened', () => {
  it('heads the page with the name, counts its links by kind, and says who shares each', () => {
    inv = 'company:XORB1';
    render(<InvestigationGraph />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Example Orbital Co']);
    expect(heading()).toContain('Example Orbital CoExample');
    expect(document.body.textContent).toContain('XORB1 · Company');
    expect(document.querySelector('svg g[data-node]')).toBeNull();
    // Its price line is made up, and says so.
    expect(words(screen.getByRole('region', { name: 'Price' }))).toContain('Made-up closes, for the example');
    expect(closes).not.toHaveBeenCalled();
    const card = screen.getByRole('region', { name: 'What Example Orbital Co links to' });
    expect(words(card)).toContain('3 linksEach comes from a finding; open one for its evidence');
    const rows = within(card).getAllByRole('button');
    expect([...card.querySelectorAll('[data-kind-dot]')].map((dot) => dot.getAttribute('data-kind-dot'))).toEqual(['theme', 'supply_chain_node', 'government_agency']);
    // The rows come in the order the map's card says them.
    expect(rows.map((row) => words(row).match(/Theme|Bottleneck|Agency/)?.[0])).toEqual(['Theme', 'Bottleneck', 'Agency']);
    expect(words(rows[1])).toContain('Bottleneck · shared with Example Imaging Co');
    // Its ticker is made up, so there is no page to open.
    expect(screen.queryByText('Open XORB1')).toBeNull();
    fireEvent.click(rows[0]);
    expect(opens()).toMatch(/^\/graph\?inv=company:XORB1~/);
    fireEvent.click(screen.getByLabelText('Back'));
    expect(opens()).toBe('/graph');
  });

  it('keeps what Lyra holds on the name, and its evidence, in closed rows', () => {
    inv = 'company:XORB1';
    render(<InvestigationGraph />);
    const more = screen.getByRole('region', { name: 'More about Example Orbital Co' });
    const folds = [...more.querySelectorAll('details')];
    expect(folds.map((fold) => fold.open)).toEqual([false, false]);
    expect(more.textContent).toContain('A made-up small-cap earth-observation');
    fireEvent.click(within(more).getByText('Example federal award record'));
    expect(opens()).toBe('/graph?inv=company:XORB1~evidence:ev-xorb1-contract');
  });

  it('opens a link in the drawer over the name, and closing it returns to the name', () => {
    inv = 'company:XORB1~supply_chain_node:node:earth-observation';
    render(<InvestigationGraph />);
    const drawer = document.querySelector('[role=dialog]')!;
    expect(drawer.textContent).toContain('Earth observation analytics');
    // A shared link can open both at once: the focus is in the drawer, not on the page behind it.
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(drawer.textContent).toContain('Example federal award record');
    fireEvent.click([...drawer.querySelectorAll('button')].find((button) => button.textContent === 'Close')!);
    expect(opens()).toBe('/graph?inv=company:XORB1');
  });
});

describe('the top of the page', () => {
  it('is where a name opens and where its Back returns, and a link opened over it moves nothing', () => {
    const scrolled = vi.fn();
    document.documentElement.scrollTo = scrolled;
    const page = render(<InvestigationGraph />);
    const follow = () => {
      inv = new URLSearchParams(window.location.search).get('inv');
      page.rerender(<InvestigationGraph />);
    };
    fireEvent.click(within(selected()).getByRole('button'));
    expect(scrolled).not.toHaveBeenCalled();
    follow();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Example Orbital Co');
    // At once, not sliding: the page's own scrolling is smooth.
    expect(scrolled.mock.calls).toEqual([[{ top: 0, behavior: 'instant' }]]);

    fireEvent.click(within(screen.getByRole('region', { name: 'What Example Orbital Co links to' })).getAllByRole('button')[0]);
    follow();
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(1);
    fireEvent.click([...document.querySelectorAll('[role=dialog] button')].find((button) => button.textContent === 'Close')!);
    follow();
    fireEvent.click(screen.getByLabelText('Back'));
    follow();
    expect(document.querySelector('svg g[data-node]')).not.toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(2);
  });
});

describe('live findings', () => {
  const day = (closesOf: number[]): NonNullable<ClosesBySymbol[string]> => ({ dates: closesOf.map((_, at) => `2026-11-${String(at + 2).padStart(2, '0')}`), closes: closesOf });
  const settled = () => act(async () => {});

  it('draws them without the example tag, with each company\u2019s industry, and opens its page on a tap', async () => {
    const page = render(<InvestigationGraph findings={[live]} industries={{ AAA: 'Semiconductors' }} />);
    await settled();
    expect(heading()).not.toContain('Example');
    expect(words(document.body)).toContain('3 names, 2 links');
    expect(words(document.body)).toContain('Drawn from your findings · Newest finding 1 Dec');
    page.unmount();
    inv = 'company:AAA';
    render(<InvestigationGraph findings={[live]} industries={{ AAA: 'Semiconductors' }} />);
    await settled();
    expect(document.body.textContent).toContain('AAA · Semiconductors');
    expect(screen.getByRole('region', { name: 'Price' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open AAA' }));
    expect(push.mock.calls).toEqual([['/tickers/AAA']]);
  });

  it('asks once for every company on the map, shows what came back, and names where from', async () => {
    closes.mockResolvedValue({ AAA: day([10, 11]), BBB: null });
    render(<InvestigationGraph findings={[live]} />);
    await settled();
    expect(closes.mock.calls.map(([asked]) => asked)).toEqual(['AAA,BBB']);
    fireEvent.click(onMap('AAA'));
    expect(words(selected())).toContain('US$11.00+10.0% 3 Nov');
    // No closes came back for BBB: its row has no figure, not a made-up one.
    expect(words(screen.getByRole('region', { name: 'Also on this map' }))).not.toContain('$');
    expect(words(document.body)).toContain('Prices: Yahoo Finance');
    expect(closes).toHaveBeenCalledTimes(1);
  });

  it('says so when the prices cannot be read, and names no source for them', async () => {
    closes.mockResolvedValue(null);
    render(<InvestigationGraph findings={[live]} />);
    await settled();
    expect(words(screen.getByRole('status'))).toBe('Prices could not be read just now.');
    expect(words(document.body)).not.toContain('Yahoo Finance');
    expect(document.querySelectorAll('svg g[data-node]')).toHaveLength(3);
  });

  it('says only some prices could not be read when another name on the map has its price', async () => {
    closes.mockResolvedValue({ AAA: day([10, 11]), BBB: day([20, 21]) });
    const page = render(<InvestigationGraph findings={[live]} />);
    await settled();
    expect(screen.queryByText(/could not be read just now/)).toBeNull();
    // A newer finding brings a third company, and the read for its price fails.
    closes.mockResolvedValue(null);
    const newer: Finding = {
      ...live, id: 'f2', entities: [company('CCC', 'Gamma Co'), live.entities[2]],
      relationships: [{ ...live.relationships[1], fromEntityId: 'CCC' }],
    };
    page.rerender(<InvestigationGraph findings={[live, newer]} />);
    await settled();
    expect(closes.mock.calls.map(([asked]) => asked)).toEqual(['AAA,BBB', 'CCC']);
    expect(words(screen.getByRole('status'))).toBe('Some prices could not be read just now.');
    expect(words(document.body)).toContain('Prices: Yahoo Finance');
  });

  it('counts two reasons between the same two names as one link', async () => {
    const twice: Finding = { ...live, relationships: [...live.relationships, { ...live.relationships[0], relationshipType: 'exposed_to' }] };
    render(<InvestigationGraph findings={[twice]} />);
    await settled();
    expect(words(document.body)).toContain('3 names, 2 links');
    fireEvent.click(onMap('AAA'));
    expect(words(selected())).toContain('AAA touches 1');
  });

  it('says no links were found, not the example, when no two names in the findings are linked', async () => {
    render(<InvestigationGraph findings={[{ ...live, relationships: [] }]} />);
    await settled();
    expect(words(document.body)).toContain('No links found yet');
    expect(screen.getByRole('link', { name: 'Open Findings' }).getAttribute('href')).toBe('/findings');
    expect(document.querySelector('svg g[data-node]')).toBeNull();
    expect(words(document.body)).not.toContain('Example');
  });

  it('lists five other companies by a large map, the most linked first, and every name one tap deeper', async () => {
    const names = Array.from({ length: 9 }, (_, at) => company(`C${at}`, `Company ${at}`));
    const large: Finding = { ...live, entities: [...names, live.entities[2]], relationships: names.map(({ id }) => ({ ...live.relationships[0], fromEntityId: id })) };
    render(<InvestigationGraph findings={[large]} />);
    await settled();
    // The bottleneck they share is chosen, so all nine are "also on this map".
    const also = screen.getByRole('region', { name: 'Also on this map' });
    expect(words(also)).toContain('5 of 9 companies, the most linked first');
    expect(within(also).getAllByRole('button')).toHaveLength(5);
    expect(everyName()).toHaveLength(10);
    expect(words(document.body)).not.toContain('are drawn; the list has every name');
  });

  it('says so where a map is too large to draw whole, and keeps every name in the list', async () => {
    const names = Array.from({ length: 40 }, (_, at) => company(`C${at}`, `Company ${at}`));
    const hubs: Entity[] = [0, 1].map((at) => ({ id: `theme:${at}`, type: 'theme', name: `Theme ${at}` }));
    const huge: Finding = { ...live, entities: [...names, ...hubs], relationships: names.map(({ id }, at) => ({ ...live.relationships[0], fromEntityId: id, toEntityId: `theme:${at < 30 ? 0 : 1}` })) };
    render(<InvestigationGraph findings={[huge]} />);
    await settled();
    expect(words(document.body)).toContain('Only Theme 0 and its links are drawn; the list has every name');
    expect(document.querySelectorAll('svg g[data-node]').length).toBeLessThan(42);
    expect(everyName()).toHaveLength(42);
  });
});

describe('the newest finding\u2019s day', () => {
  it('is on the reader\u2019s Sydney day, and is left out with no usable time', () => {
    const at = (createdAt: string) => ({ createdAt }) as Finding;
    // 2pm UTC on the 11th is the 12th in Sydney, whatever zone the machine keeps.
    expect(newestFindingDay([at('2026-12-09T02:00:00Z'), at('2026-12-11T14:00:00Z')])).toBe('12 Dec');
    expect(newestFindingDay([])).toBeNull();
    expect(newestFindingDay([at('not a time')])).toBeNull();
  });
});
