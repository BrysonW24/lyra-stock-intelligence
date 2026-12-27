import { useEffect, useState, type ReactNode } from 'react';

/** From this width what a row opens sits beside the list, as the version 3 drawings' laptop frames have it. */
const BESIDE = '(min-width: 1280px)';

/** Whether the screen is wide enough for that. Narrow on the first paint and where the browser cannot say. */
export function useBeside(): boolean {
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.(BESIDE);
    if (!query) return undefined;
    const read = () => setBeside(query.matches);
    read();
    query.addEventListener('change', read);
    return () => query.removeEventListener('change', read);
  }, []);
  return beside;
}

/** The opened column: under the app's bar as the list scrolls, and a long one scrolls inside itself. */
export const OPENED_COLUMN = 'sticky top-[76px] max-h-[calc(100dvh-88px)] min-w-0 overflow-y-auto outline-none';

/**
 * The list with what a row opened beside it, three parts to two. With nothing open the list has the whole width. The
 * list stays the same elements either way, so opening a row never loses the reader's place or the keyboard's.
 */
export function Beside({ opened, children }: { opened?: ReactNode; children: ReactNode }) {
  return (
    <div data-beside={opened ? true : undefined} className={opened ? 'grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-[16px]' : undefined}>
      <div className="min-w-0 space-y-3">{children}</div>
      {opened}
    </div>
  );
}
