import { describe, it, expect } from 'vitest';
import { buildInvestigationGraph, supplyLinks } from '../graph';
import type { Entity, EvidenceItem, Finding, Relationship } from '../types';

/**
 * Behavioral pin for the deterministic investigation-graph builder (2026-07-27 audit V10 P2: graph.ts
 * owned dedup and degree unpinned; the layout is pinned in map-layout.test.ts). Invariants: entities dedup by id, directed edges
 * dedup by from|to|type (merging evidence, keeping the strongest confidence), edges to a missing
 * entity are dropped, and degree counts incident edges.
 */
function mkFinding(id: string, entities: Entity[], relationships: Relationship[] = []): Finding {
  return {
    id,
    type: 'scanner_signal',
    title: id,
    summary: id,
    state: 'Monitor',
    scores: { total: 50 },
    whySurfaced: [id],
    evidence: [],
    entities,
    relationships,
    risks: [],
    timeline: [],
    actions: [],
    createdAt: '2026-07-20T00:00:00Z',
  };
}

const NVDA: Entity = { id: 'NVDA', type: 'company', name: 'NVDA' };
const THEME: Entity = { id: 'theme:ai', type: 'theme', name: 'AI' };

describe('buildInvestigationGraph', () => {
  it('dedups entities by id across findings', () => {
    const g = buildInvestigationGraph([mkFinding('a', [NVDA, THEME]), mkFinding('b', [NVDA])]);
    expect(g.nodes.filter((n) => n.id === 'NVDA')).toHaveLength(1);
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['NVDA', 'theme:ai']);
  });

  it('dedups directed edges by from|to|type, merging evidence and keeping the strongest confidence', () => {
    const rel = (confidence: number, evidenceIds: string[]): Relationship => ({
      fromEntityId: 'NVDA',
      toEntityId: 'theme:ai',
      relationshipType: 'exposed_to',
      confidence,
      evidenceIds,
    });
    const evidence = (id: string): EvidenceItem => ({ id, sourceType: 'filing', sourceName: 'fixture', eventDate: '2026-07-20', freshness: 'recent', confidence: 'medium', summary: id, whyItMatters: id, whatItDoesNotProve: 'Commercial direction', linkedEntityIds: ['NVDA', 'theme:ai'] });
    const first = mkFinding('a', [NVDA, THEME], [rel(0.6, ['e1'])]);
    const second = mkFinding('b', [NVDA, THEME], [rel(0.9, ['e2'])]);
    first.evidence = [evidence('e1')];
    second.evidence = [evidence('e2')];
    const g = buildInvestigationGraph([first, second]);
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].confidence).toBe(0.9);
    expect([...g.edges[0].evidenceIds].sort()).toEqual(['e1', 'e2']);
  });

  it('does not raise confidence from a missing cited record in either input order', () => {
    const rel = (confidence: number, id: string): Relationship => ({ fromEntityId: 'NVDA', toEntityId: 'theme:ai', relationshipType: 'exposed_to', confidence, evidenceIds: [id] });
    const supported = mkFinding('supported', [NVDA, THEME], [rel(0.4, 'e1')]);
    supported.evidence = [{ id: 'e1', sourceType: 'filing', sourceName: 'fixture', eventDate: '2026-07-20', freshness: 'recent', confidence: 'medium', summary: 'supported', whyItMatters: 'supported', whatItDoesNotProve: 'Current supply', linkedEntityIds: ['NVDA', 'theme:ai'] }];
    const missing = mkFinding('missing', [NVDA, THEME], [rel(0.95, 'gone')]);
    for (const rows of [[supported, missing], [missing, supported]]) {
      const edge = buildInvestigationGraph(rows).edges[0];
      expect(edge.evidenceIds).toEqual(['e1']);
      expect(edge.confidence).toBe(0.4);
    }
  });

  it('does not raise confidence from a claim that cites no record, in either input order', () => {
    const rel = (confidence: number, evidenceIds: string[]): Relationship => ({ fromEntityId: 'NVDA', toEntityId: 'theme:ai', relationshipType: 'supplies', confidence, evidenceIds });
    const supported = mkFinding('supported', [NVDA, THEME], [rel(0.4, ['e1'])]);
    supported.evidence = [{ id: 'e1', sourceType: 'filing', sourceName: 'fixture', eventDate: '2026-07-20', freshness: 'recent', confidence: 'medium', summary: 'supported', whyItMatters: 'supported', whatItDoesNotProve: 'Current supply', linkedEntityIds: ['NVDA', 'theme:ai'] }];
    const bare = mkFinding('bare', [NVDA, THEME], [rel(0.95, [])]);
    for (const rows of [[supported, bare], [bare, supported]]) {
      const { edges } = buildInvestigationGraph(rows);
      expect(edges.map((edge) => [edge.confidence, edge.evidenceIds])).toEqual([[0.4, ['e1']]]);
      expect(supplyLinks('NVDA', edges)).toEqual([{ id: 'theme:ai', way: 'supplies', sourced: true }]);
      expect(supplyLinks('theme:ai', edges)).toEqual([{ id: 'NVDA', way: 'supplied-by', sourced: true }]);
    }
    expect(supplyLinks('NVDA', buildInvestigationGraph([bare]).edges)).toEqual([{ id: 'theme:ai', way: 'supplies', sourced: false }]);
  });

  it('drops a relationship that points at an entity not present in any finding', () => {
    const g = buildInvestigationGraph([
      mkFinding('a', [NVDA], [{ fromEntityId: 'NVDA', toEntityId: 'ghost:x', relationshipType: 'supplies', confidence: 0.5, evidenceIds: [] }]),
    ]);
    expect(g.edges).toHaveLength(0);
  });

  it('counts node degree from incident edges', () => {
    const g = buildInvestigationGraph([
      mkFinding('a', [NVDA, THEME], [{ fromEntityId: 'NVDA', toEntityId: 'theme:ai', relationshipType: 'exposed_to', confidence: 0.7, evidenceIds: [] }]),
    ]);
    const nvda = g.nodes.find((n) => n.id === 'NVDA')!;
    const theme = g.nodes.find((n) => n.id === 'theme:ai')!;
    expect(nvda.degree).toBe(1);
    expect(theme.degree).toBe(1);
  });

  it('merges every entity + unique evidence into the synthetic merged finding', () => {
    const g = buildInvestigationGraph([mkFinding('a', [NVDA, THEME]), mkFinding('b', [{ id: 'AMD', type: 'company', name: 'AMD' }])]);
    expect(g.merged.entities.map((e) => e.id).sort()).toEqual(['AMD', 'NVDA', 'theme:ai']);
  });
});
