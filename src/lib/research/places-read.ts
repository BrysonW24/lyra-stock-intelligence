import { placeViewOf } from '@/lib/preferences/place-view';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { readAssessed } from './evidence-read';
import type { Horizon } from './horizons';
import { placesOf, type Places } from './places';

/** The horizon kept in the reader's account. One that cannot be read counts as none kept: it changes no figure. */
async function keptView(): Promise<Horizon | null> {
  try {
    const db = await createSupabaseServerClient();
    const user = (await db?.auth.getUser())?.data.user;
    if (!db || !user) return null;
    const { data } = await db.from('preference_profiles').select('profile').eq('user_id', user.id).maybeSingle();
    return placeViewOf(data?.profile);
  } catch {
    return null;
  }
}

/**
 * Every company's place, with the horizon this reader chose. Null when the evidence did not load in full. It never throws,
 * and no page waits for it: the lists are drawn at once and the places join them. The assessment is the one kept for
 * everyone for twelve hours, so a list asks the store for nothing a stock's page would not.
 */
export async function readPlaces(): Promise<Places | null> {
  const [assessed, view] = await Promise.all([readAssessed().catch(() => null), keptView()]);
  return assessed ? placesOf(assessed, view) : null;
}
