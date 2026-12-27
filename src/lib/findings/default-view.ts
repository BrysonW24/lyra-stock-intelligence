/**
 * The view an opened finding draws with no AI: the blocks, and the figures Lyra already computed.
 *
 * The drawer loads this in the browser. The model's prompt and the checks on its reply are in ./genui, which only
 * the server loads: those checks use a pattern an older iPhone can't read, and one of them stops the whole page.
 */
import type { Finding } from './types';

export type GenUIBlock =
  | { kind: 'metric_grid'; title?: string; metrics: { key: string }[] }
  | { kind: 'bullets'; title?: string; items: string[] }
  | { kind: 'timeline'; title?: string }
  | { kind: 'risk_list'; title?: string }
  | { kind: 'evidence_list'; title?: string }
  | { kind: 'note'; text: string };

export interface GenUIView {
  title: string;
  subtitle?: string;
  blocks: GenUIBlock[];
  source: 'ai' | 'default';
}

/** A resolved, render-ready metric: a key the AI may reference and the deterministic value behind it. */
export interface AllowedMetric {
  key: string;
  label: string;
  value: string;
}

const METRIC_DEFS: { key: string; label: string; get: (f: Finding) => number | undefined }[] = [
  { key: 'total', label: 'Setup score', get: (f) => f.scores.total },
  { key: 'government', label: 'Government', get: (f) => f.scores.government },
  { key: 'technical', label: 'Technical', get: (f) => f.scores.technical },
  { key: 'volume', label: 'Volume', get: (f) => f.scores.volume },
  { key: 'themeFit', label: 'Theme fit', get: (f) => f.scores.themeFit },
  { key: 'riskPenalty', label: 'Risk penalty', get: (f) => f.scores.riskPenalty },
  { key: 'confidence', label: 'Confidence', get: (f) => f.scores.confidence },
  { key: 'evidenceCount', label: 'Evidence items', get: (f) => f.evidence.length },
  { key: 'entityCount', label: 'Connected entities', get: (f) => f.entities.length },
  { key: 'riskCount', label: 'Risk flags', get: (f) => f.risks.length },
];

/** The metrics the AI is allowed to reference - deterministic, formatted from the finding. */
export function buildAllowedMetrics(finding: Finding): AllowedMetric[] {
  return METRIC_DEFS.map((d) => {
    const v = d.get(finding);
    return v === undefined ? null : { key: d.key, label: d.label, value: String(v) };
  }).filter((m): m is AllowedMetric => m !== null);
}

/** Every number legitimately present in the finding - the allow-set for the prose fabrication guard. */
export function collectAllowedNumbers(finding: Finding): string[] {
  const out = new Set<string>();
  for (const m of buildAllowedMetrics(finding)) out.add(m.value);
  for (const ev of finding.evidence) {
    if (ev.eventDate) out.add(ev.eventDate);
    for (const v of Object.values(ev.rawPayload ?? {})) if (typeof v === 'number') out.add(String(v));
  }
  for (const t of finding.timeline) out.add(t.date);
  return Array.from(out);
}

/** The deterministic default view - works with no AI. Honest, never blank. */
export function buildDefaultGenUIView(finding: Finding): GenUIView {
  const blocks: GenUIBlock[] = [{ kind: 'metric_grid', title: 'Score breakdown', metrics: buildAllowedMetrics(finding).map((m) => ({ key: m.key })) }];
  if (finding.evidence.length) blocks.push({ kind: 'evidence_list', title: 'Evidence' });
  if (finding.timeline.length) blocks.push({ kind: 'timeline', title: 'How it built' });
  if (finding.risks.length) blocks.push({ kind: 'risk_list', title: 'Risks' });
  return {
    title: finding.symbol ? `${finding.symbol} - at a glance` : finding.title,
    subtitle: "Every number here comes from Lyra's own maths.",
    blocks,
    source: 'default',
  };
}
