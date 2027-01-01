/** Saves the horizon a reader chose: in their account, and on this device, which is where it stays with no account. */
import type { Horizon } from '@/lib/research/horizons';
import { placeViewOf } from './place-view';

/** A key of its own: the device's profile carries a message schedule, and saving this there would write one nobody chose. */
const KEY = 'lyra.places.view';

/** The choice kept on this device. Storage that is full or blocked reads as no choice made. */
export function devicePlaceView(): Horizon | null {
  try {
    return placeViewOf({ placeView: window.localStorage.getItem(KEY) });
  } catch {
    return null;
  }
}

function keepHere(placeView: Horizon): boolean {
  try {
    window.localStorage.setItem(KEY, placeView);
    return true;
  } catch {
    return false;
  }
}

async function save(placeView: Horizon, fetcher: typeof fetch): Promise<boolean> {
  const here = keepHere(placeView);
  try {
    const response = await fetcher('/api/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ placeView }) });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; unavailable?: boolean } | null;
    // Nobody is signed in, or the account has nowhere to keep it yet: this device is where it goes.
    if (response.status === 401 || body?.unavailable) return here;
    return response.ok && body?.ok === true;
  } catch {
    return false;
  }
}

let last: Promise<unknown> = Promise.resolve();

/** One at a time and in the order they were pressed, so the last choice is the one kept. False when it was not kept. */
export function savePlaceView(placeView: Horizon, fetcher: typeof fetch = fetch): Promise<boolean> {
  const saved = last.then(() => save(placeView, fetcher));
  last = saved;
  return saved;
}
