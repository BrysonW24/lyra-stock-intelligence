/**
 * Investigation graph - the deep-investigation surface.  [Phase 3]
 *
 * Merges every finding's entities, relationships and evidence into ONE deduplicated, explorable
 * relationship map. Shared nodes (a supply-chain bottleneck two companies both touch, a theme several
 * names sit under) collapse to a single node, so the graph reveals the connective tissue the
 * per-finding drawer cannot: "these three names all depend on the same bottleneck."
 *
 * Where each name is drawn is map-layout.ts's job, since it depends on how wide the screen is.
 * The graph owns no numbers it did not receive; it composes existing Finding data into a `merged`
 * synthetic Finding that the existing drawer stack resolves against (connections + linked evidence).
 */
import type { Entity, EvidenceItem, Finding, Relationship } from './types';
import { DEMO_FINDINGS } from './demo-findings';
import { furthest, type SupplyStep } from './supply-stage';

export interface GraphNode extends Entity {
  /** Number of edges touching this node - drives size + ranking. */
  degree: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  relationshipType: Relationship['relationshipType'];
  confidence: number;
  evidenceIds: string[];
  /** A supply only: how far it got, by record. */
  steps?: SupplyStep[];
}

export interface InvestigationGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Synthetic Finding carrying every entity / relationship / evidence so the drawer resolves the whole graph. */
  merged: Finding;
}

/**
 * Build the merged investigation graph from findings (demo by default; pass live findings later).
 * Pure + deterministic.
 */
export function buildInvestigationGraph(findings: Finding[] = DEMO_FINDINGS): InvestigationGraph {
  // 1. Dedup entities by id (first definition wins - they are stable references).
  const entityMap = new Map<string, Entity>();
  for (const f of findings) for (const e of f.entities) if (!entityMap.has(e.id)) entityMap.set(e.id, e);

  const knownEvidence = new Set(findings.flatMap((f) => f.evidence.map((ev) => ev.id)));

  // 2. Dedup directed relationships by from|to|type; merge evidence + keep the strongest confidence.
  const edgeMap = new Map<string, GraphEdge>();
  for (const f of findings) {
    for (const r of f.relationships) {
      if (!entityMap.has(r.fromEntityId) || !entityMap.has(r.toEntityId)) continue;
      const evidenceIds = r.evidenceIds.filter((id) => knownEvidence.has(id));
      if (r.evidenceIds.length > 0 && evidenceIds.length === 0) continue;
      // A stage counts only while the record that says so is here.
      const steps = (r.steps ?? []).filter((step) => evidenceIds.includes(step.evidenceId));
      // IDs may contain delimiters. Keep both endpoints and the declared relationship distinct.
      const key = JSON.stringify([r.fromEntityId, r.toEntityId, r.relationshipType]);
      const existing = edgeMap.get(key);
      if (existing) {
        // A claim with no record behind it never adds confidence to one that has a record.
        const had = existing.evidenceIds.length > 0;
        const has = evidenceIds.length > 0;
        if (had === has) existing.confidence = Math.max(existing.confidence, r.confidence);
        else if (has) existing.confidence = r.confidence;
        existing.evidenceIds = Array.from(new Set([...existing.evidenceIds, ...evidenceIds]));
        const held = existing.steps ?? [];
        const added = steps.filter((step) => !held.some((each) => each.evidenceId === step.evidenceId && each.stage === step.stage));
        if (added.length > 0) existing.steps = [...held, ...added];
      } else {
        edgeMap.set(key, {
          from: r.fromEntityId,
          to: r.toEntityId,
          relationshipType: r.relationshipType,
          confidence: r.confidence,
          evidenceIds: [...evidenceIds],
          ...(steps.length > 0 ? { steps } : {}),
        });
      }
    }
  }
  const edges = Array.from(edgeMap.values());

  // 3. Degree.
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }

  const nodes: GraphNode[] = Array.from(entityMap.values()).map((entity) => ({ ...entity, degree: degree.get(entity.id) ?? 0 }));

  // 4. Merged synthetic finding - every entity, every deduped relationship, every unique evidence
  //    item, so the existing drawer resolves connections + linked evidence across the whole graph.
  const evidenceMap = new Map<string, EvidenceItem>();
  for (const f of findings) for (const ev of f.evidence) if (!evidenceMap.has(ev.id)) evidenceMap.set(ev.id, ev);

  const merged: Finding = {
    id: 'investigation-graph',
    type: 'theme_breakout',
    title: 'Investigation graph',
    summary: 'The connective tissue across every finding - shared themes, bottlenecks, agencies and peers.',
    state: 'Monitor',
    scores: { total: 0 },
    whySurfaced: [],
    evidence: Array.from(evidenceMap.values()),
    entities: Array.from(entityMap.values()),
    relationships: edges.map((e) => ({
      fromEntityId: e.from,
      toEntityId: e.to,
      relationshipType: e.relationshipType,
      confidence: e.confidence,
      evidenceIds: e.evidenceIds,
      ...(e.steps ? { steps: e.steps } : {}),
    })),
    risks: [],
    timeline: [],
    actions: [],
    createdAt: '',
  };

  return { nodes, edges, merged };
}

/** What one name supplies and who supplies it, from the links' own direction. `sourced` is false where no record is linked. */
export interface SupplyLink {
  id: string;
  way: 'supplies' | 'supplied-by';
  sourced: boolean;
  /** How far it got, by the record that shows the most. Absent when no record says. */
  step?: SupplyStep;
}
export function supplyLinks(id: string, edges: GraphEdge[]): SupplyLink[] {
  return edges.flatMap(({ from, to, relationshipType, evidenceIds, steps }): SupplyLink[] => {
    if (relationshipType !== 'supplies' || from === to) return [];
    const furthestStep = furthest(steps);
    const said = { sourced: evidenceIds.length > 0, ...(furthestStep ? { step: furthestStep } : {}) };
    if (from === id) return [{ id: to, way: 'supplies', ...said }];
    return to === id ? [{ id: from, way: 'supplied-by', ...said }] : [];
  });
}

/** Said beside a supply link that no record stands behind. */
export const UNVERIFIED = 'No source, unverified';

/**
 * Each kind's colour on the connections map, for its dot in the key and in a row, from the kit's own values
 * (src/styles/lyra-tokens.css). As explore-graph-v3.html draws them: a company blue, a theme violet, a bottleneck teal
 * and an agency plain, so amber stays a caution and green stays good. The other kinds are not in the drawing: they are
 * plain too, each with a ring of its own colour.
 */
export const NODE_COLOR: Record<Entity['type'], string> = {
  company: 'var(--lyra-blue)',
  theme: 'var(--lyra-pending)',
  supply_chain_node: 'var(--lyra-teal)',
  government_agency: 'var(--lyra-line-strong)',
  commodity: 'var(--lyra-node-commodity)',
  investor: 'var(--lyra-ink)',
  contract: 'var(--lyra-ink-3)',
  patent: 'var(--lyra-ink-3)',
  filing: 'var(--lyra-ink-3)',
};

/** A name's tag on the map: its ground and its words, as the kit's own tags have them. A plain one takes a ring in its kind's colour. */
export interface NodeTag {
  ground: string;
  words: string;
  plain: boolean;
}
const PLAIN: NodeTag = { ground: 'var(--lyra-well)', words: 'var(--lyra-ink-2)', plain: true };
const TINTED: Partial<Record<Entity['type'], NodeTag>> = {
  company: { ground: 'var(--lyra-blue-tint)', words: 'var(--lyra-blue-info)', plain: false },
  theme: { ground: 'var(--lyra-pending-tint)', words: 'var(--lyra-pending)', plain: false },
  supply_chain_node: { ground: 'var(--lyra-teal-tint)', words: 'var(--lyra-teal)', plain: false },
};
export const nodeTag = (type: Entity['type']): NodeTag => TINTED[type] ?? PLAIN;
