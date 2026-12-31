import { filingKind, type FilingKind } from '@/lib/sec/filing-kind';

export interface KindLook {
  kind: FilingKind;
  /** The kind's name under the bar. */
  name: string;
  /** Its place in the kit's series colours, and the same colour for the dot on a row. */
  slot: number;
  dot: string;
  /** What the opened filing's chart says beside the day: "10 Dec" over "Results filed". */
  mark: string;
}

/** The kinds in the order the bar draws them. A row's dot has its kind's colour, so the bar is also the legend. */
export const KINDS: readonly KindLook[] = [
  { kind: 'results', name: 'Results', slot: 0, dot: 'bg-series-1', mark: 'Results filed' },
  { kind: 'quarterly', name: 'Quarterly', slot: 1, dot: 'bg-series-2', mark: 'Report filed' },
  { kind: 'annual', name: 'Annual', slot: 2, dot: 'bg-series-3', mark: 'Report filed' },
  { kind: 'other', name: 'Other', slot: 3, dot: 'bg-series-4', mark: 'Filed' },
];

export function kindOf({ form, covers }: { form: string; covers: string }): KindLook {
  const kind = filingKind(form, covers);
  return KINDS.find((look) => look.kind === kind)!;
}
