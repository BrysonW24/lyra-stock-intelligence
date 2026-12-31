'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Building2, Landmark, Package, ScrollText, TrendingUp, Users, Zap, type LucideIcon } from 'lucide-react';
import { NODE_COLOR, nodeTag, type GraphNode, type InvestigationGraph } from '@/lib/findings/graph';
import { LABEL_PX, LINE_PX, layoutMap, nameOnMap } from '@/lib/findings/map-layout';
import type { Entity } from '@/lib/findings/types';

/** What each kind of name is called, one and several, and its tile. */
export const KIND: Record<Entity['type'], { one: string; many: string; icon: LucideIcon }> = {
  company: { one: 'Company', many: 'Companies', icon: Building2 },
  theme: { one: 'Theme', many: 'Themes', icon: TrendingUp },
  supply_chain_node: { one: 'Bottleneck', many: 'Bottlenecks', icon: Zap },
  government_agency: { one: 'Agency', many: 'Agencies', icon: Landmark },
  investor: { one: 'Investor', many: 'Investors', icon: Users },
  commodity: { one: 'Commodity', many: 'Commodities', icon: Package },
  contract: { one: 'Contract', many: 'Contracts', icon: ScrollText },
  patent: { one: 'Patent', many: 'Patents', icon: ScrollText },
  filing: { one: 'Filing', many: 'Filings', icon: ScrollText },
};

/** The order of the kinds in the chips, the key and a sentence. */
export const KIND_ORDER = Object.keys(KIND) as Entity['type'][];

/** A kind's dot, in the key and at the start of a row: filled for a tag with a colour, a ring for a plain one. */
export function KindDot({ type }: { type: Entity['type'] }) {
  const color = NODE_COLOR[type];
  return <span aria-hidden data-kind-dot={type} className="inline-block h-[10px] w-[10px] shrink-0 rounded-full" style={nodeTag(type).plain ? { boxShadow: `inset 0 0 0 2px ${color}` } : { background: color }} />;
}

/**
 * The map, as explore-graph-v3.html draws it: each name a tag in its kind's colour, joined by lines, the chosen one
 * ringed in blue, and a key under it. Every name is a button, as large as its own space.
 */
export function NameMap({ graph, kind, selected, onSelect }: { graph: InvestigationGraph; /** The chip's kind, or 'all'. */ kind: string; selected: GraphNode; onSelect: (node: GraphNode) => void }) {
  // One unit of the drawing is one pixel, so it is laid out for the width it is given. 311 is a 375 phone's.
  const drawing = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(311);
  useEffect(() => {
    const svg = drawing.current;
    if (!svg) return;
    const measure = () => setWidth(Math.round(svg.getBoundingClientRect().width) || 311);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const map = useMemo(() => layoutMap(graph.nodes, graph.edges, selected.id, width), [graph, selected.id, width]);
  const at = new Map(map.names.map((name) => [name.node.id, name]));
  const press = (event: KeyboardEvent, node: GraphNode) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect(node);
  };

  return (
    <>
      <svg ref={drawing} viewBox={`0 0 ${map.width} ${map.height}`} className="block h-auto w-full overflow-visible" role="group" aria-label="Map of how the names connect">
        {map.edges.map((edge) => {
          const from = at.get(edge.from);
          const to = at.get(edge.to);
          return from && to ? (
            <line key={`${edge.from}-${edge.to}-${edge.relationshipType}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} className="stroke-line-strong" strokeWidth={1.5} />
          ) : null;
        })}
        {map.names.map(({ node, x, y, width: wide, height: high, lines }) => {
          const tag = nodeTag(node.type);
          const label = nameOnMap(node);
          const chosen = node.id === selected.id;
          // A kind that is not the chip's fades its tag only: its name can still be read, and tapped.
          const faded = kind !== 'all' && node.type !== kind;
          const box = { x: -wide / 2, y: -high / 2, width: wide, height: high, rx: 11 };
          return (
            <g
              key={node.id}
              data-node={node.id}
              transform={`translate(${x} ${y})`}
              role="button"
              tabIndex={0}
              aria-pressed={chosen}
              aria-label={`${label}, ${label === node.name ? '' : `${node.name}, `}${KIND[node.type].one.toLowerCase()}`}
              onClick={() => onSelect(node)}
              onKeyDown={(event) => press(event, node)}
              className="group cursor-pointer outline-none"
              data-faded={faded || undefined}
            >
              <rect
                x={-map.cell.width / 2 + 2}
                y={-map.cell.height / 2}
                width={map.cell.width - 4}
                height={map.cell.height}
                rx={8}
                className="fill-transparent stroke-transparent group-focus-visible:stroke-blue-focus"
                strokeWidth={2}
              />
              {/* The card's own colour first and never faded, so a line does not show through the tag. */}
              <rect {...box} className="fill-panel" />
              <g data-tag opacity={faded ? 0.35 : 1}>
                <rect {...box} style={{ fill: tag.ground }} />
                {tag.plain ? <rect x={box.x + 0.5} y={box.y + 0.5} width={wide - 1} height={high - 1} rx={10.5} fill="none" style={{ stroke: NODE_COLOR[node.type] }} /> : null}
              </g>
              {chosen ? <rect data-chosen x={box.x - 1} y={box.y - 1} width={wide + 2} height={high + 2} rx={12} fill="none" className="stroke-blue" strokeWidth={2} /> : null}
              <text textAnchor="middle" y={4 - ((lines.length - 1) * LINE_PX) / 2} className="font-semibold" style={{ fontSize: LABEL_PX, fill: faded ? 'var(--lyra-ink-3)' : tag.words }}>
                {lines.map((line, index) => (
                  <tspan key={index} x={0} dy={index ? LINE_PX : 0}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
      <ul aria-label="What the colours mean" className="mt-[12px] flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
        {KIND_ORDER.filter((type) => map.names.some(({ node }) => node.type === type)).map((type) => (
          <li key={type} className="inline-flex min-h-[24px] items-center gap-[6px]">
            <KindDot type={type} />
            {KIND[type].one}
          </li>
        ))}
      </ul>
      {map.whole ? null : <p className="mt-[8px] text-small text-ink-3">{`Only ${nameOnMap(selected)} and its links are drawn; the list has every name`}</p>}
    </>
  );
}
