/** Map a sourced event to an explicitly dated close, without inferring a missing price bar. */
export interface ChartEventInput {
  eventDate: string;
  timing: 'before-close' | 'after-close';
  sourceUrl: string;
  /** Required for an after-close event; supplied by the trading calendar, not guessed from bars. */
  nextSession?: string;
}
export interface ChartEventPlacement { session: string; barIndex: number; sourceUrl: string }
const day = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().slice(0, 10) === text;
export function chartEventMap(sessions: readonly string[], event: ChartEventInput): ChartEventPlacement | null {
  if (!day(event.eventDate) || !/^https:\/\/[^\s/]+\/\S+/.test(event.sourceUrl)) return null;
  if (sessions.some((session, i) => !day(session) || (i > 0 && session <= sessions[i - 1]!))) return null;
  const target = event.timing === 'before-close' ? event.eventDate : event.nextSession;
  if (!target || !day(target) || (event.timing === 'after-close' && target <= event.eventDate)) return null;
  const barIndex = sessions.indexOf(target);
  return barIndex < 0 ? null : { session: target, barIndex, sourceUrl: event.sourceUrl };
}
