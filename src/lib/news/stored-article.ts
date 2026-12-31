type StoredArticle = {
  headline?: string | null;
  title?: string | null;
  source?: string | null;
  published_at?: string | null;
  url?: string | null;
  summary?: string | null;
};

/** Both tables return the same timestamptz representation. Keep its full precision. */
export function storedArticleKey(row: StoredArticle): string {
  return JSON.stringify([row.headline ?? row.title, row.source, row.published_at]);
}

/** A legacy tag has no article id or URL. Never choose between conflicting rows by read order. */
export function indexStoredArticles<T extends StoredArticle>(rows: readonly T[]): Map<string, T> {
  const found = new Map<string, T>();
  const ambiguous = new Set<string>();
  for (const row of rows) {
    if (!(row.headline ?? row.title) || !row.source || !row.published_at) continue;
    const key = storedArticleKey(row);
    if (ambiguous.has(key)) continue;
    const previous = found.get(key);
    if (!previous) found.set(key, row);
    else if (previous.url !== row.url || previous.summary !== row.summary) {
      found.delete(key);
      ambiguous.add(key);
    }
  }
  return found;
}
