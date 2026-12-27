import { detectInjectionAttempt } from '@/lib/ai/guardrails/injection';
import { corroboratedEvents, type WorldEvent } from './world-events';

/**
 * Outside events as they come in: a headline that tries to give a model orders drops its event. Only the server loads
 * this. The screen uses a pattern an older iPhone can't read, and one of them stops the whole page.
 */
export function ingestWorldEvents(candidates: unknown, now: Date): WorldEvent[] {
  return corroboratedEvents(candidates, now, detectInjectionAttempt);
}
