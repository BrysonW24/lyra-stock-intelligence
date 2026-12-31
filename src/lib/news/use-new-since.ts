import { useCallback, useEffect, useState } from 'react';
import { readOwn, writeOwn } from '@/lib/device-owner';
import { keptLooks, lookAgain, NEWS_SEEN, type NewsPage } from './last-look';

/**
 * Whether a story was read by Lyra since the reader last opened this page. `readAt` is when the newest story here was
 * read, or null when the read failed or the stories are examples: then nothing is new and the last visit stays as it was.
 */
export function useNewSince(page: NewsPage, readAt: string | null | undefined): (storyReadAt?: string | null) => boolean {
  const [from, setFrom] = useState<number | null>(null);
  useEffect(() => {
    const read = Date.parse(readAt ?? '');
    if (!Number.isFinite(read)) return;
    const looks = keptLooks(readOwn(NEWS_SEEN));
    const look = lookAgain(looks[page] ?? null, read, Date.now());
    writeOwn(NEWS_SEEN, JSON.stringify({ ...looks, [page]: look }));
    setFrom(look.from);
  }, [page, readAt]);
  return useCallback((storyReadAt) => from !== null && Boolean(readAt) && Date.parse(storyReadAt ?? '') > from, [from, readAt]);
}

/** Over the list: how many of the stories in it are new. Nothing when none is. */
export const newWords = (count: number): string | null => (count > 0 ? `${count} new ${count === 1 ? 'story' : 'stories'} since you last looked` : null);
