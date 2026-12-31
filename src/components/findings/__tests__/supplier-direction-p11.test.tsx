// @vitest-environment jsdom
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, it, vi } from 'vitest';
import { findingFromEvent, type NotificationEventRow } from '@/lib/findings/from-events';
import { buildInvestigationGraph, supplyLinks } from '@/lib/findings/graph';
import type { SupplyStep } from '@/lib/findings/supply-stage';
import type { Finding } from '@/lib/findings/types';
import { InvestigationDrawerStack } from '../InvestigationDrawerStack';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
afterEach(cleanup);

const now = new Date('2026-10-10T18:00:00Z');
const delivery = 'XMAKE currently supplies coils to XBUY.';
function project(id: string, body: string, changes: Partial<NotificationEventRow> = {}): Finding {
  return findingFromEvent({
    id, body, title: 'Industry update', type: 'small_cap_discovery',
    created_at: '2026-10-10T12:00:00Z', symbol: 'XMAKE', related_entity_type: 'company',
    related_entity_id: 'XBUY', evidence_refs: ['source-' + id], ...changes,
  }, now);
}

// A notification can focus on either party. A named party alone gives no direction.
for (const [focus, related] of [['XBUY', 'XMAKE'], ['XMAKE', 'XBUY']] as const) {
  it('never reverses a delivery when the alert focuses on ' + focus, () => {
    const f = project('delivery', delivery, { symbol: focus, related_entity_id: related });
    const graph = buildInvestigationGraph([f]);
    assert.deepEqual(graph.nodes.map(n => n.id).sort(), ['XBUY', 'XMAKE']);
    assert.deepEqual([...graph.merged.evidence[0]!.linkedEntityIds].sort(), ['XBUY', 'XMAKE']);
    // Abstention is safe if the adapter has no structured evidence for these roles.
    for (const edge of graph.edges.filter(e => e.relationshipType === 'supplies')) {
      assert.deepEqual([edge.from, edge.to], ['XMAKE', 'XBUY']);
    }
  });
}

const unsupported: [string, string, Partial<NotificationEventRow>][] = [
  ['ambiguous', 'XMAKE and XBUY attended a conference together.', { evidence_refs: [] }],
  ['future', 'XMAKE agreed to supply XBUY starting 2027-01-01. No deliveries yet.', {}],
  ['fulfilled', 'XMAKE fulfilled its only XBUY contract on 2026-09-01. All deliveries ended.', {}],
  ['grant', 'Agency X awarded XMAKE a grant.', {
    type: 'gov_award', related_entity_type: 'government_agency', related_entity_id: 'agency:x',
  }],
];
for (const [id, body, overrides] of unsupported) {
  it('keeps the evidence without claiming current supply for ' + id, () => {
    const f = project(id, body, overrides);
    const graph = buildInvestigationGraph([f]);
    const ids = ['XMAKE', overrides.related_entity_id ?? 'XBUY'].sort();
    assert.deepEqual(graph.nodes.map(n => n.id).sort(), ids);
    assert.equal(graph.merged.evidence[0]!.summary, body);
    assert.deepEqual([...graph.merged.evidence[0]!.linkedEntityIds].sort(), ids);
    assert.deepEqual(f.relationships.filter(r => r.relationshipType === 'supplies'), []);
    assert.deepEqual(graph.edges.filter(e => e.relationshipType === 'supplies'), []);
  });
}

// The positive starts at the typed Finding boundary so dropping all graph edges cannot pass.
function confirmed(): Finding {
  const f = project('delivered', delivery);
  return { ...f, relationships: [{
    fromEntityId: 'XMAKE', toEntityId: 'XBUY', relationshipType: 'supplies',
    evidenceIds: [f.evidence[0]!.id], confidence: 1,
  }] };
}

it('preserves a confirmed supplier and its evidence through the merge', () => {
  const f = confirmed();
  const graph = buildInvestigationGraph([f]);
  assert.deepEqual(graph.merged.relationships, f.relationships);
  assert.deepEqual(graph.edges.map(e => [e.from, e.relationshipType, e.to, e.evidenceIds]),
    [['XMAKE', 'supplies', 'XBUY', [f.evidence[0]!.id]]]);
});

it('keeps unrelated reports out of the evidence supporting the confirmed edge', () => {
  const f = confirmed();
  const graph = buildInvestigationGraph([f, ...unsupported.map(args => project(...args))]);
  assert.equal(graph.merged.evidence.length, unsupported.length + 1);
  const edges = graph.edges.filter(e => e.relationshipType === 'supplies');
  assert.deepEqual(edges.map(e => [e.from, e.to, e.evidenceIds]), [['XMAKE', 'XBUY', [f.evidence[0]!.id]]]);
});

it('retains ordinary theme exposure', () => {
  const f = project('grid', 'Grid equipment', { related_entity_type: null, related_entity_id: null, theme: 'grid' });
  assert.deepEqual(buildInvestigationGraph([f]).edges.map(e => [e.from, e.relationshipType, e.to]),
    [['XMAKE', 'exposed_to', 'theme:grid']]);
});

it('says the day of the newest record behind a supply, and says so when there is none', () => {
  const f = confirmed();
  const drawn = (finding: Finding) => {
    render(<InvestigationDrawerStack finding={finding} stack={[{ type: 'company', id: 'XMAKE' }]} onPush={() => {}} onBack={() => {}} onClose={() => {}} />);
    const link = screen.getByRole('button', { name: /^Open XBUY/ });
    const said = [link.getAttribute('aria-label'), link.textContent];
    cleanup();
    return said;
  };
  const dated = { ...f, evidence: f.evidence.map(e => ({ ...e, eventDate: '2026-10-10' })) };
  for (const said of drawn(dated)) assert.match(said ?? '', /Newest record 10 Oct 2026/);
  const undated = { ...f, evidence: f.evidence.map(e => ({ ...e, eventDate: '' })) };
  for (const said of drawn(undated)) assert.match(said ?? '', /Record has no date/);
  const bare = { ...f, relationships: f.relationships.map(r => ({ ...r, evidenceIds: [] })) };
  for (const said of drawn(bare)) assert.match(said ?? '', /No source, unverified/);
});

it('words a plan, a deal and a delivery differently, from both ends', () => {
  const f = confirmed();
  const proof = f.evidence[0]!.id;
  const said = (steps: SupplyStep[] | undefined, focus = 'XMAKE') => {
    const finding = { ...f, relationships: f.relationships.map(r => ({ ...r, ...(steps ? { steps } : {}) })) };
    render(<InvestigationDrawerStack finding={buildInvestigationGraph([finding]).merged} stack={[{ type: 'company', id: focus }]} onPush={() => {}} onBack={() => {}} onClose={() => {}} />);
    const words = screen.getByRole('button', { name: /^Open X/ }).textContent ?? '';
    cleanup();
    return words;
  };
  assert.match(said([{ stage: 'planned', evidenceId: proof }]), /XMAKE plans to supply XBUY.*Planned, not agreed or delivered/);
  assert.match(said([{ stage: 'agreed', period: '2027', evidenceId: proof }]), /XMAKE agreed to supply XBUY.*Agreed, delivery not shown · due 2027/);
  assert.match(said([{ stage: 'agreed', evidenceId: proof }], 'XBUY'), /XBUY is to be supplied by XMAKE/);
  assert.match(said([{ stage: 'delivered', evidenceId: proof }]), /XMAKE has supplied XBUY.*Delivered/);
  assert.match(said([{ stage: 'delivered', evidenceId: proof }], 'XBUY'), /XBUY has been supplied by XMAKE/);
  assert.match(said(undefined), /Planned or delivered: not recorded/);
  // A stage whose record is not here is not claimed.
  assert.match(said([{ stage: 'delivered', evidenceId: 'gone' }]), /not recorded/);
});

it('keeps both stages when a deal is later delivered, and reads as delivered', () => {
  const step = (id: string, stage: SupplyStep['stage']): Finding => {
    const f = project(id, delivery);
    const proof = f.evidence[0]!.id;
    return { ...f, relationships: [{ fromEntityId: 'XMAKE', toEntityId: 'XBUY', relationshipType: 'supplies', evidenceIds: [proof], confidence: 1, steps: [{ stage, evidenceId: proof }] }] };
  };
  for (const findings of [[step('deal', 'agreed'), step('shipped', 'delivered')], [step('shipped', 'delivered'), step('deal', 'agreed')]]) {
    const { edges } = buildInvestigationGraph(findings);
    assert.deepEqual(edges[0]!.steps!.map(each => each.stage).sort(), ['agreed', 'delivered']);
    assert.equal(supplyLinks('XMAKE', edges)[0]!.step!.stage, 'delivered');
  }
});

// Exercise the actual connection button from both the individual finding and the map.
for (const view of ['finding', 'merged graph']) {
  for (const [focus, peer] of [['XMAKE', 'XBUY'], ['XBUY', 'XMAKE']] as const) {
    it(view + ' names the correct role from ' + focus, () => {
      const f = confirmed();
      const finding = view === 'finding' ? f : buildInvestigationGraph([f]).merged;
      render(<InvestigationDrawerStack finding={finding} stack={[{ type: 'company', id: focus }]}
        onPush={() => {}} onBack={() => {}} onClose={() => {}} />);
      const link = screen.getByRole('button', { name: new RegExp(peer) });
      const text = (link.textContent ?? '').replace(/\s+/g, ' ');
      // Accept the full directed sentence or a verb relative to the opened company.
      const verb = focus === 'XMAKE' ? /supplies|supplier of/i : /supplied by|buys from|customer of|receives from/i;
      const ordered = /XMAKE\s*supplies\s*XBUY|XBUY\s*(?:is )?supplied by\s*XMAKE/i;
      assert.ok(text.includes(focus) ? ordered.test(text) : verb.test(text), focus + ' sees ' + text);
    });
  }
}
