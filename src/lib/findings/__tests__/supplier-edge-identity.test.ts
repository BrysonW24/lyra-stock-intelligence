import assert from 'node:assert/strict';
import { it } from 'vitest';
import { buildInvestigationGraph } from '../graph';
import type { Finding } from '../types';

function shipment(from: string, to: string, proof: string, confidence: number): Finding {
  return {
    id: proof, type: 'small_cap_discovery', title: proof, summary: proof, createdAt: '2026-10-10T00:00:00Z',
    state: 'Monitor', scores: { total: 0 }, whySurfaced: [], actions: [], risks: [], timeline: [],
    entities: [from, to].map(id => ({ id, name: id, type: 'company' as const })),
    evidence: [{
      id: proof, sourceType: 'filing', sourceName: 'Fixture', confidence: 'medium', freshness: 'recent',
      eventDate: '2026-10-10', linkedEntityIds: [from, to], summary: proof,
      whyItMatters: 'A dated shipment', whatItDoesNotProve: 'Future delivery',
    }],
    relationships: [{ fromEntityId: from, toEntityId: to, relationshipType: 'supplies', evidenceIds: [proof], confidence }],
  };
}

it('keeps distinct supplier pairs separate even if a company ID contains a pipe', () => {
  const one = shipment('AC|UK', 'TX', 'invoice-a', 0.4);
  const two = shipment('AC', 'UK|TX', 'invoice-b', 0.9);
  for (const inputs of [[one, two], [two, one]]) {
    const graph = buildInvestigationGraph(inputs);
    assert.equal(graph.edges.length, 2);
    assert.ok(graph.nodes.every(node => node.degree === 1));
    assert.deepEqual(graph.merged.relationships, inputs.flatMap(f => f.relationships));
  }
});

it('still merges the same directed pair and keeps the reverse shipment separate', () => {
  const graph = buildInvestigationGraph([
    shipment('AC|UK', 'TX', 'invoice-a', 0.4), shipment('AC|UK', 'TX', 'invoice-b', 0.9),
    shipment('TX', 'AC|UK', 'invoice-c', 0.7),
  ]);
  assert.deepEqual(graph.edges.map(e => [e.from, e.to, e.confidence, e.evidenceIds]), [
    ['AC|UK', 'TX', 0.9, ['invoice-a', 'invoice-b']], ['TX', 'AC|UK', 0.7, ['invoice-c']],
  ]);
});

it('preserves the source and relationship type without inferring a supplier from an award', () => {
  const award = shipment('AC', 'agency:demo', 'award', 0.7);
  award.entities[1]!.type = 'government_agency';
  award.evidence[0]!.sourceType = 'government_contract';
  award.relationships[0]!.relationshipType = 'won_contract_from';
  const graph = buildInvestigationGraph([award]);
  assert.deepEqual(graph.merged.evidence, award.evidence);
  assert.deepEqual(graph.edges.map(e => [e.from, e.relationshipType, e.to]), [['AC', 'won_contract_from', 'agency:demo']]);
});
