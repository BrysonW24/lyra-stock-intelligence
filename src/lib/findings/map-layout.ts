/**
 * Where each name sits on the connections map, as explore-graph-v3.html draws it: the most linked name near the
 * middle, the names it links to around it, each a tag with its name inside. One unit is one pixel, so a name
 * is drawn at the size it is read at.
 *
 * The names sit on a staggered grid as wide as the screen allows (three across at 375). Each tag stays inside
 * its own cell, so no two can cover each other however many there are. Where the names do not all fit, the map
 * is one name and the names it links to. The same data always gives the same map.
 */
import type { GraphEdge, GraphNode } from './graph';

/** The smallest a label is drawn, and the space between its lines. */
export const LABEL_PX = 12;
export const LINE_PX = 16;
/** Three names across on a 375 phone. A longer word than this has room for takes a wider cell. */
const CELL_MIN = 100;
const MOST_ROWS = 5;
/** Between one row of tags and the next, and between two side by side. */
const GAP = 14;
const APART = 2;
/** The drawing's height. A map with few rows opens up towards it, and no row takes more than ROW_MOST. */
const DRAWN_HIGH = 220;
const ROW_MOST = 120;
/** A tag's own space: at each end of its words, and above and below them together. */
const TAG_END = 8;
const TAG_LIDS = 6;

export interface PlacedName {
  node: GraphNode;
  /** The middle of its tag, and the tag's size. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The whole name, on as many lines as it needs. */
  lines: string[];
}

export interface NameMap {
  names: PlacedName[];
  edges: GraphEdge[];
  width: number;
  height: number;
  /** One name's own space, which is also its tap area. */
  cell: { width: number; height: number };
  /** False when only the chosen name and the names it links to are drawn. */
  whole: boolean;
}

/** What a name's tag says: a company by its ticker, as every list has it, and anything else by its name. */
export const nameOnMap = (node: GraphNode): string => (node.type === 'company' && node.ref ? node.ref : node.name);

/**
 * About how wide words are at 12px semibold, erring wide: the map is laid out before a browser can measure them, and
 * each phone has its own font.
 */
function wordsWidth(words: string): number {
  let width = 0;
  for (const letter of words) width += /[ijl.,'\s]/.test(letter) ? 3.4 : /[frtI/()-]/.test(letter) ? 4.8 : /[mwMW&]/.test(letter) ? 10.8 : /[A-Z0-9]/.test(letter) ? 8.6 : 7.3;
  return width;
}

/** A whole name on as many short lines as it needs; a name is never cut. `size` measures a line: its letters, unless told otherwise. */
export function wrapLabel(name: string, max = 18, size: (line: string) => number = (line) => line.length): string[] {
  const lines: string[] = [];
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && size(`${last} ${word}`) <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length ? lines : [name];
}

/** The most linked first, then by name. */
export const byLinks = (a: GraphNode, b: GraphNode) => b.degree - a.degree || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** The names one name links to, either way round, the most linked first. */
export function linkedTo(id: string, nodes: GraphNode[], edges: GraphEdge[]): GraphNode[] {
  const ids = new Set(edges.flatMap((edge) => (edge.from === id ? [edge.to] : edge.to === id ? [edge.from] : [])));
  ids.delete(id);
  return nodes.filter((node) => ids.has(node.id)).sort(byLinks);
}

/** `chosen` leads the map only where the names do not all fit: a map that fits never moves when a name is tapped. */
export function layoutMap(nodes: GraphNode[], edges: GraphEdge[], chosen: string | null, width: number): NameMap {
  // No word is broken, so the longest one sets how narrow a cell can be.
  const longest = Math.max(0, ...nodes.flatMap((node) => nameOnMap(node).split(/\s+/).map(wordsWidth)));
  const most = Math.max(1, Math.floor(width / Math.max(CELL_MIN, longest + TAG_END * 2 + APART)));
  const ranked = [...nodes].sort(byLinks);
  const whole = nodes.length <= most * MOST_ROWS;
  const lead = nodes.find((node) => node.id === chosen) ?? ranked[0];
  if (!lead) return { names: [], edges: [], width, height: 0, cell: { width, height: 0 }, whole: true };
  const shown = whole ? ranked : [lead, ...linkedTo(lead.id, nodes, edges)].slice(0, most * MOST_ROWS);
  const ids = new Set(shown.map((node) => node.id));
  const drawn = edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));

  // Each group of linked names in turn, spreading out from its most linked one.
  const order: GraphNode[] = [];
  const met = new Set<string>();
  for (const start of shown) {
    const next = met.has(start.id) ? [] : [start];
    met.add(start.id);
    for (let node = next.shift(); node; node = next.shift()) {
      order.push(node);
      for (const other of linkedTo(node.id, shown, drawn)) {
        if (met.has(other.id)) continue;
        met.add(other.id);
        next.push(other);
      }
    }
  }

  const across = Math.min(most, shown.length, Math.ceil(Math.sqrt(shown.length * 1.4)));
  const cellWidth = width / across;
  const tags = new Map(
    shown.map((node) => {
      const lines = wrapLabel(nameOnMap(node), cellWidth - APART - TAG_END * 2, wordsWidth);
      return [node.id, { lines, width: Math.max(...lines.map(wordsWidth)) + TAG_END * 2, height: lines.length * LINE_PX + TAG_LIDS }];
    }),
  );
  const tallest = Math.max(...[...tags.values()].map((tag) => tag.height));
  // Rows below the first, with the half a cell its lower columns take.
  const below = Math.ceil(shown.length / across) - 1 + (across > 1 ? 0.5 : 0);
  // At least 44px, since a name's cell is what a finger has to hit.
  const cellHeight = Math.max(44, tallest + GAP, below ? Math.min(ROW_MOST, (DRAWN_HIGH - tallest - 4) / below) : 0);

  // Every other column sits half a cell lower, as the drawing's middle one does.
  const free = Array.from({ length: Math.ceil(shown.length / across) * across }, (_, index) => {
    const column = index % across;
    return { x: (column + 0.5) * cellWidth, y: Math.floor(index / across) * cellHeight + (column % 2 ? cellHeight / 2 : 0) };
  });
  const middle = { x: width / 2, y: free.reduce((sum, cell) => sum + cell.y, 0) / free.length };
  // Up and down counts for more, so links run beside a tag where they can and not behind it.
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - b.x) ** 2 + ((a.y - b.y) * 1.6) ** 2;

  const names: PlacedName[] = [];
  for (const node of order) {
    const near = linkedTo(node.id, shown, drawn).flatMap((other) => names.filter((name) => name.node.id === other.id));
    // The first goes in the middle, a linked name beside its links, and a new group as far off as there is room.
    const cost = (cell: { x: number; y: number }) =>
      !names.length ? apart(cell, middle) : near.length ? near.reduce((sum, name) => sum + apart(cell, name), 0) : -Math.min(...names.map((name) => apart(cell, name)));
    const best = free.reduce((least, cell, index) => (cost(cell) < cost(free[least]) - 0.001 ? index : least), 0);
    const [cell] = free.splice(best, 1);
    names.push({ node, x: cell.x, y: cell.y, ...tags.get(node.id)! });
  }

  // The drawing starts at the first tag and ends at the last, with room for the ring round a chosen one.
  const top = Math.min(...names.map((name) => name.y - name.height / 2)) - 2;
  for (const name of names) name.y -= top;
  const height = Math.max(...names.map((name) => name.y + name.height / 2)) + 2;
  return { names, edges: drawn, width, height, cell: { width: cellWidth, height: cellHeight }, whole };
}
