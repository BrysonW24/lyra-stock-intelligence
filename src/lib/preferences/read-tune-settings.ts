/**
 * What the "Your read" screen reads and writes: the `readTune` of the preference profile, through
 * /api/preferences for an account and on this device with none. It owns no storage of its own.
 */
import { loadDeviceProfile, saveDeviceProfile } from './device';
import { DEFAULT_READ_TUNE, readTuneOf, type ReadTune } from './read-tune';

export type TuneHome = 'account' | 'device';

export type TuneLoad =
  /** The read failed. Nothing is shown, so a starting value is never saved over the reader's own choice. */
  | { status: 'unavailable' }
  | { status: 'ready'; tune: ReadTune; home: TuneHome; /** An account site with no one signed in: nothing can be kept. */ signedOut: boolean };

export type TuneSave = { ok: true; tune: ReadTune; home: TuneHome } | { ok: false; /** The sign-in ended, so another try cannot work. */ signedOut?: true };

type Fetch = typeof fetch;
interface Reply {
  status: number;
  body: { ok?: boolean; unavailable?: boolean; profile?: unknown } | null;
}

async function call(fetcher: Fetch, init?: RequestInit): Promise<Reply> {
  try {
    const response = await fetcher('/api/preferences', { cache: 'no-store', ...init });
    return { status: response.status, body: (await response.json().catch(() => null)) as Reply['body'] };
  } catch {
    return { status: 0, body: null };
  }
}

const onDevice = (): TuneLoad => ({ status: 'ready', tune: readTuneOf(loadDeviceProfile()), home: 'device', signedOut: false });

export async function loadReadTune(accounts: boolean, fetcher: Fetch = fetch): Promise<TuneLoad> {
  if (!accounts) return onDevice();
  const { status, body } = await call(fetcher);
  if (status === 401) return { status: 'ready', tune: DEFAULT_READ_TUNE, home: 'account', signedOut: true };
  // Nowhere on the account to keep it yet: this device is where it goes.
  if (body?.unavailable) return onDevice();
  if (status !== 200 || !body?.ok) return { status: 'unavailable' };
  return { status: 'ready', tune: readTuneOf(body.profile), home: 'account', signedOut: false };
}

export async function saveReadTune(tune: ReadTune, accounts: boolean, fetcher: Fetch = fetch): Promise<TuneSave> {
  const clean = readTuneOf({ readTune: tune });
  const keepHere = (): TuneSave => (saveDeviceProfile({ readTune: clean }) ? { ok: true, tune: clean, home: 'device' } : { ok: false });
  if (!accounts) return keepHere();
  const { status, body } = await call(fetcher, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ readTune: clean }) });
  if (body?.unavailable) return keepHere();
  if (status === 401) return { ok: false, signedOut: true };
  return status === 200 && body?.ok ? { ok: true, tune: readTuneOf(body.profile), home: 'account' } : { ok: false };
}
