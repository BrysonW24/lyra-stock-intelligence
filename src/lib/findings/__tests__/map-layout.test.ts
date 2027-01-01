/**
 * The connections map's layout: every tag keeps its own space at any width, the map that fits never moves
 * when a name is tapped, and one that does not fit is the chosen name and the names it links to.
 */
import { describe, expect, it } from 'vitest';
import { buildInvestigationGraph, type GraphEdge, type GraphNode } from '../graph';
import { LINE_PX, layoutMap, linkedTo, nameOnMap, wrapLabel, type PlacedName } from '../map-layout';

const example = buildInvestigationGraph();

/** 48 made-up names in one web, the first few much more linked than the rest. */
const edges: GraphEdge[] = Array.from({ length: 47 }, (_, i) => ({ from: `n${i + 1}`, to: `n${((i + 1) * 7) % Math.min(i + 1, 9)}`, relationshipType: 'exposed_to', confidence: 1, evidenceIds: [] }));
const many: GraphNode[] = Array.from({ length: 48 }, (_, i) => ({
  id: `n${i}`,
  type: i % 4 ? 'company' : 'theme',
  name: ['Advanced packaging supply', 'Harbour Holdings', 'Rare earth separation and magnets', 'Grid'][i % 4],
  degree: edges.filter((edge) => edge.from === `n${i}` || edge.to === `n${i}`).length,
}));

/** What a name takes up: its tag. */
const boxes = (name: PlacedName) => ({ left: name.x - name.width / 2, right: name.x + name.width / 2, top: name.y - name.height / 2, bottom: name.y + name.height / 2 });
const overlap = (a: PlacedName, b: PlacedName) => {
  const [p, q] = [boxes(a), boxes(b)];
  return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
};

describe('layoutMap', () => {
  it.each([
    ['the example on a 320 phone', example.nodes, example.edges, 256],
    ['the example on a 375 phone', example.nodes, example.edges, 311],
    ['the example at 1280', example.nodes, example.edges, 654],
    ['48 names on a 375 phone', many, edges, 311],
    ['48 names at 1280', many, edges, 654],
  ])('keeps every name inside the drawing and clear of the others: %s', (_, nodes, links, width) => {
    const map = layoutMap(nodes, links, null, width);
    expect(map.names.length).toBeGreaterThan(1);
    for (const name of map.names) {
      const box = boxes(name);
      // The whole name, inside its tag. 6.2px a letter is about the average at 12px.
      expect(name.lines.join(' ')).toBe(nameOnMap(name.node));
      for (const line of name.lines) expect(name.width, line).toBeGreaterThan(line.length * 6.2);
      expect(name.height).toBeGreaterThanOrEqual(name.lines.length * LINE_PX);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(map.height);
      for (const other of map.names) if (other !== name) expect(overlap(name, other), `${name.node.id} over ${other.node.id}`).toBe(false);
      // Its space is its tap area.
      expect(map.cell.width - 4).toBeGreaterThanOrEqual(44);
      expect(map.cell.height).toBeGreaterThanOrEqual(44);
    }
  });

  it('opens a map with few names up to the drawn height, and leaves a tall one as tall as it needs', () => {
    // explore-graph-v3.html draws the seven names 220px high, on a phone and on a laptop.
    for (const width of [311, 654]) {
      const { height } = layoutMap(example.nodes, example.edges, null, width);
      expect(height, String(width)).toBeGreaterThan(180);
      expect(height, String(width)).toBeLessThanOrEqual(221);
    }
    expect(layoutMap(many, edges, null, 1100).height).toBeGreaterThan(221);
  });

  it('writes a company as its ticker and anything else by its name', () => {
    expect(nameOnMap({ id: 'AAA', type: 'company', name: 'Alpha Co', ref: 'AAA', degree: 0 })).toBe('AAA');
    expect(nameOnMap({ id: 'BBB', type: 'company', name: 'Beta Co', degree: 0 })).toBe('Beta Co');
    expect(nameOnMap({ id: 'theme:x', type: 'theme', name: 'Theme X', ref: 'x', degree: 0 })).toBe('Theme X');
  });

  it('gives the same map for the same names, and does not move it when a name is chosen', () => {
    const map = layoutMap(example.nodes, example.edges, null, 311);
    expect(map.whole).toBe(true);
    expect(map.names).toHaveLength(example.nodes.length);
    expect(layoutMap(example.nodes, example.edges, example.nodes[3].id, 311)).toEqual(map);
  });

  it('draws the chosen name and its links where they do not all fit', () => {
    const chosen = many[2];
    const map = layoutMap(many, edges, chosen.id, 311);
    expect(map.whole).toBe(false);
    const links = linkedTo(chosen.id, many, edges).map((node) => node.id);
    expect(map.names.map((name) => name.node.id)).toContain(chosen.id);
    for (const name of map.names) if (name.node.id !== chosen.id) expect(links).toContain(name.node.id);
    expect(map.names.length).toBeLessThanOrEqual(15);
  });

  it('is empty, not broken, with no names', () => {
    expect(layoutMap([], [], null, 311)).toMatchObject({ names: [], edges: [], height: 0 });
  });
});

describe('wrapLabel', () => {
  it('wraps a long name onto short lines without dropping a word', () => {
    const name = 'Earth observation satellite imaging capacity';
    const lines = wrapLabel(name);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe(name);
    for (const line of lines) expect(line.length <= 18 || !line.includes(' ')).toBe(true);
    expect(wrapLabel('NVDA')).toEqual(['NVDA']);
  });
});
