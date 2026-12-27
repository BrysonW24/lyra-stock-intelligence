import { keptForEveryone } from '@/lib/kept-reads';
import type { WorldSnapshot } from './compute';
import { boardIsWhole, FRESH_SECONDS, getWorldSnapshot, KEEP_SECONDS } from './fetch';

/**
 * The board for a page: the last one at once, up to the half hour the store keeps one for, and read again behind the
 * page once its ten minutes are over. A message is sent once and cannot catch up, so it asks getWorldSnapshot itself.
 * In a file of its own because some code of fetch.ts also runs in the browser, and this may not.
 */
export const worldSnapshotForPage = (): Promise<WorldSnapshot> =>
  keptForEveryone('world-board', () => getWorldSnapshot(), { fresh: FRESH_SECONDS, most: KEEP_SECONDS, worthKeeping: boardIsWhole });
