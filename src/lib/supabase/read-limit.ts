/**
 * How long a page waits for the database to answer one read. By Supabase's defaults it ends a reader's query itself at
 * 8 seconds and says so, so this only ends a wait for an answer that is not coming.
 */
export const READ_LIMIT_MS = 10_000;

/**
 * `fetch` for a database client, with the limit on reads. A save is never cut off: it may have been made, and the
 * reader would be told it was not.
 *
 * The wait is ended, not the request: a signal would stop the page sharing one answer between two parts that ask the
 * same thing. The error is named AbortError because the database library asks three more times after any other.
 */
export const fetchWithReadLimit: typeof fetch = async (input, init) => {
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  if (method !== 'GET' && method !== 'HEAD') return fetch(input, init);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException('The database did not answer in time.', 'AbortError')), READ_LIMIT_MS);
  });
  try {
    return await Promise.race([fetch(input, init), limit]);
  } finally {
    clearTimeout(timer);
  }
};
