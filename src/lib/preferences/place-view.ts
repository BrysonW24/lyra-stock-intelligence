/**
 * Which of the ranking's three horizons a reader sees places for, on Signal Radar, Ones to watch and Compare names. Kept
 * inside their preference profile (preference_profiles). It changes which place is shown and no score, order or message. Pure.
 */
import { HORIZONS, type Horizon } from '@/lib/research/horizons';

/** Where a reader who has not chosen starts, as the stock page does. */
export const FIRST_VIEW: Horizon = 'six-month';

/** The choice kept in a profile, or null when none is. */
export function placeViewOf(profile: unknown): Horizon | null {
  const kept: unknown = profile && typeof profile === 'object' ? (profile as { placeView?: unknown }).placeView : null;
  return HORIZONS.find((horizon) => horizon === kept) ?? null;
}
