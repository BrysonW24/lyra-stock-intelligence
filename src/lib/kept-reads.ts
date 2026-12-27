/**
 * Reads that are THE SAME FOR EVERYONE, kept ready between visits in the site's own cache, so a page finds them done
 * and does not wait for ninety-nine prices again. That cache is part of the host and works while the shared store does not.
 *
 * Never anything of one person's: holdings, a watchlist, levels, a goal, alerts, a name, or a company someone added by
 * hand (lib/added-names.ts). `read` is handed no reader, and asks the database with createSupabasePublicClient, which
 * carries no sign-in. Whatever it returns is given to every reader.
 *
 * Every copy says when its read began. Within `fresh` seconds it is given as it is. After that it is still given at
 * once, and read again behind the page. Past `most` seconds the page waits for the new read. A read that fails, or one
 * `worthKeeping` turns down, never takes a good copy's place. Prices, dates and stories carry their own read times inside.
 */
import { unstable_cache } from 'next/cache';
import { after } from 'next/server';

export interface KeepRules<T> {
  /** Seconds a copy is given without being read again. */
  fresh: number;
  /** Seconds after which a copy is too old to give: the page waits for a new read. */
  most: number;
  /** False for a read that came back with too little: it is given to this page and not kept. */
  worthKeeping?: (value: T) => boolean;
  /** What to do when the cache itself cannot be asked (a script, a test). Never kept. Default: `read`. */
  instead?: () => Promise<T>;
}

interface Copy {
  /** When the read began, in milliseconds. */
  at: number;
  text: string;
}

/**
 * A read that worked and is not to be kept. Thrown, because the cache keeps whatever is returned. The read itself is
 * private, so a log line about this error never prints it.
 */
class NotKept extends Error {
  readonly #copy: Copy;
  constructor(copy: Copy) {
    super('read, and not worth keeping');
    this.#copy = copy;
  }
  get text(): string {
    return this.#copy.text;
  }
}

/** The host's cache outlives a deploy, so a copy in an older version's shape is never read by a newer one. */
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA ?? 'local';

/** The cache writes its copy just after the read ends, and gives no way to wait for that. */
const SAVE_MS = 1_000;

/** The reads this server is running now. Pages that ask for the same one share it. */
const running = new Map<string, Promise<Copy>>();

/** "Not known" is NaN in a signal row, and plain JSON turns NaN into null, which other code reads as 0. */
const pack = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) => (typeof part === 'number' && !Number.isFinite(part) ? { $number: String(part) } : part));
const unpack = (text: string): unknown =>
  JSON.parse(text, (_key, part: unknown) =>
    part !== null && typeof part === 'object' && typeof (part as { $number?: unknown }).$number === 'string' ? Number((part as { $number: string }).$number) : part);

function runOnce<T>(name: string, read: () => Promise<T>, worthKeeping: (value: T) => boolean): Promise<Copy> {
  const underWay = running.get(name);
  if (underWay) return underWay;
  const at = Date.now();
  const started = (async () => {
    const value = await read();
    const copy = { at, text: pack(value) };
    if (!worthKeeping(value)) throw new NotKept(copy);
    return copy;
  })().finally(() => running.delete(name));
  running.set(name, started);
  return started;
}

/** Keeps the server up until a read has ended and its copy is written, when the page is sent first or stops waiting. */
function finishAfterReply(work: () => Promise<unknown>): void {
  try {
    after(async () => {
      await work().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, SAVE_MS));
    });
  } catch {
    // Not in a request: there is no reply to outlive.
  }
}

export async function keptForEveryone<T>(name: string, read: () => Promise<T>, { fresh, most, worthKeeping = () => true, instead = read }: KeepRules<T>): Promise<T> {
  let asked = false;
  const ask = () => {
    asked = true;
    const work = runOnce(name, read, worthKeeping);
    finishAfterReply(() => work);
    return work;
  };
  try {
    const kept = await unstable_cache(ask, ['kept-for-everyone', VERSION, name], { revalidate: fresh })();
    // Too old to give: join the new read, which has just been started.
    return unpack((Date.now() - kept.at > most * 1000 ? await ask() : kept).text) as T;
  } catch (error) {
    if (error instanceof NotKept) return unpack(error.text) as T;
    // The read itself failed, which is the caller's to say. When it was never asked for, the cache is what failed.
    if (asked) throw error;
    return instead();
  }
}
