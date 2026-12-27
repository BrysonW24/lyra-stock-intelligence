import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

const ROW = 'row';

/** A test DOM without scrolling skips it. */
const scrollPage = (top: number) => document.documentElement.scrollTo?.({ top, behavior: 'instant' });
/** True for a history entry this page pushed when a row was opened: Back from it lands on the list. */
const pushedHere = (state: unknown) => typeof (state as { storedRow?: unknown } | null)?.storedRow === 'string';

/**
 * The stored row that is open, kept in the address (/data?row=...), so a reload shows it again and Back (the button or
 * the phone's own) returns to the list where the reader left it, with the cursor on that row. On a phone the row is a
 * view of its own; `beside` is a laptop, where it sits next to the list and the page does not move. Put `list` on what
 * holds the rows and `view` on what opened, with a tabIndex of -1. `rows` names the rows on screen, in order.
 */
export function useOpenedRow(beside: boolean, rows: string[]) {
  const params = useSearchParams();
  const [opened, setOpened] = useState<string | null>(() => params.get(ROW));
  const list = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const from = useRef<{ id: string; top: number } | null>(null);
  const now = useRef({ beside, rows });
  now.current = { beside, rows };

  useEffect(() => {
    const read = () => setOpened(new URLSearchParams(window.location.search).get(ROW));
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, [params]);

  useEffect(() => {
    if (opened) {
      if (!now.current.beside) scrollPage(0);
      if (view.current) view.current.scrollTop = 0;
      view.current?.focus({ preventScroll: true });
      return;
    }
    const left = from.current;
    if (!left) return;
    from.current = null;
    if (!now.current.beside) scrollPage(left.top);
    list.current?.querySelectorAll<HTMLButtonElement>('li > button')[now.current.rows.indexOf(left.id)]?.focus({ preventScroll: true });
  }, [opened]);

  const open = useCallback((id: string) => {
    from.current = { id, top: document.documentElement.scrollTop };
    const address = new URL(window.location.href);
    const already = address.searchParams.has(ROW);
    address.searchParams.set(ROW, id);
    // Another row picked beside the list takes the open one's entry, so Back still lands on the list.
    if (already) window.history.replaceState(pushedHere(window.history.state) ? { storedRow: id } : null, '', address);
    else window.history.pushState({ storedRow: id }, '', address);
    setOpened(id);
  }, []);

  const close = useCallback(() => {
    if (pushedHere(window.history.state)) {
      window.history.back();
      return;
    }
    // A row reached by its address has no list behind it, so the list takes this entry's place.
    const address = new URL(window.location.href);
    address.searchParams.delete(ROW);
    window.history.replaceState(null, '', address);
    setOpened(null);
  }, []);

  return { opened, open, close, list, view };
}
