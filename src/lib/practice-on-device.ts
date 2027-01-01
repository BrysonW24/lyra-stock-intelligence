/**
 * Practice trades on a site with no accounts: kept in this browser, like the holdings and the watchlist there. Each
 * practice request takes the book with it, and the answer brings back what changed (src/lib/trading/device-book.ts).
 * On a site with accounts no answer carries a book, so nothing is kept here and every request goes as it was written.
 */
const KEY = 'lyra.practice.book';
/** Set on an answer that carries a changed book. */
export const DEVICE_BOOK_HEADER = 'x-lyra-practice-book';

interface KeptBook {
  fills: number;
}

function stored(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** The book kept here, or undefined when there is none. One that cannot be read throws: it is not the same as none. */
function keptBook(): KeptBook | undefined {
  const raw = stored();
  return raw === null ? undefined : (JSON.parse(raw) as KeptBook);
}

/** Whether this browser holds any practice trades or alerts. */
export const hasPracticeOnDevice = () => stored() !== null;

/** Keeps the book, unless a trade was made in another tab since `fills` was sent. Writing over that would lose it. */
function keep(book: KeptBook, fills: number): boolean {
  try {
    if ((keptBook()?.fills ?? 0) !== fills) return false;
    window.localStorage.setItem(KEY, JSON.stringify(book));
    return true;
  } catch {
    return false;
  }
}

/**
 * `fetch` for the practice routes. It throws, as a lost connection does, when a trade was made and could not be kept:
 * no screen may say a trade was made that this device does not hold.
 */
export async function practiceFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const sent = keptBook();
  const response = await fetch(url, sent === undefined ? init : {
    ...init,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...(typeof init.body === 'string' ? (JSON.parse(init.body) as object) : {}), book: sent }),
  });
  if (!response.headers?.get(DEVICE_BOOK_HEADER)) return response;
  const { book, ...answer } = (await response.json()) as { book: KeptBook };
  const fills = sent?.fills ?? 0;
  if (!keep(book, fills) && book.fills !== fills) throw new Error('The practice trade could not be kept on this device.');
  return new Response(JSON.stringify(answer), { status: response.status, headers: { 'content-type': 'application/json' } });
}
