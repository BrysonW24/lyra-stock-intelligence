/**
 * Whether a model may put companies in order. The record says a failed reading takes that away until the owner decides
 * (lyra-evals/MODEL-REGISTRY.md); contracts/model-standing.json holds the answer, and every place that lists or orders
 * companies by one of these models asks here first.
 */
import contract from '../../../contracts/model-standing.json';

export type OrderingModel = keyof typeof contract.models;
export interface Stopped {
  /** The day the reading failed, YYYY-MM-DD. */
  on: string;
}

/** When the model was stopped, or null while it may order companies. */
export function stoppedModel(model: OrderingModel): Stopped | null {
  return contract.models[model].stopped as Stopped | null;
}
