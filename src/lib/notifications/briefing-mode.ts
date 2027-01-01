/** Explicit opt-in. No change to the delivery defaults for regular accounts. */
export const BRIEFINGS_ONLY = 'briefings_only';
export const SYDNEY = 'Australia/Sydney';

/** Worker publications that compete for the same Telegram slot as the web editions. */
export function usesBriefingSlot(type: unknown): boolean {
  return type === 'ai_briefing' || type === 'daily_digest' || type === 'weekly_report';
}
