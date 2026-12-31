import type { Fact } from './types';

/** Every source behind a fact, once each. */
export const sourceNames = (fact: Fact): string[] => [...new Set([fact.source, ...(fact.moreSources ?? [])].map((source) => source.name).filter(Boolean))];

/**
 * How many sources a fact counts: the figure its own sentence prints, kept with it. A fact's links can be
 * more than that (each news item is a link of its own), so the dots are never counted from the links.
 */
export function sourceCount(fact: Fact): number {
  const stored = fact.kind === 'world_event' ? fact.values.sourceCount : fact.values.count;
  return typeof stored === 'number' && stored > 0 ? stored : sourceNames(fact).length;
}
