import { useEffect, useRef, useState, type ReactNode } from 'react';

/** From this width what a row opens sits beside the list, as the version 3 drawings' laptop frames have it. */
const BESIDE = 1280;

/** Whether the screen is wide enough for that. Narrow on the first paint and where the browser cannot say. */
export function useBeside(mode: 'css' | 'sheet' = 'css'): boolean {
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.(`(min-width: ${BESIDE}px)`);
    if (!query) return undefined;
    // WebKit can leave the scroll bar out of the query width. At 1280 a sheet then hides the bar,
    // becomes a column and releases the bar, which makes it a sheet again. Count the whole viewport
    // as room for the column. A real resize can cross 1280 while the query itself stays narrow.
    // Other layouts rely on xl: classes. Their choice must always agree with the CSS query.
    const read = () => setBeside(query.matches || (mode === 'sheet' && window.innerWidth >= BESIDE));
    read();
    query.addEventListener('change', read);
    if (mode === 'sheet') window.addEventListener('resize', read);
    return () => {
      query.removeEventListener('change', read);
      if (mode === 'sheet') window.removeEventListener('resize', read);
    };
  }, [mode]);
  return beside;
}

/** The opened column: under the app's bar as the list scrolls, and a long one scrolls inside itself. */
export const OPENED_COLUMN = 'sticky top-[76px] max-h-[calc(100dvh-88px)] min-w-0 overflow-y-auto outline-none';

/**
 * Where the cursor is as rows open beside their list. What a row opens starts at its top with the cursor in it, and
 * closing it puts the cursor back on that row, wherever a filter or a new sort has left it. `rows` names the rows on
 * screen, in order, and `open` the one that is open. Put `list` on what holds the rows, and `column` with a tabIndex of
 * -1 on what opened, unless it takes the cursor itself.
 */
export function useCursorBeside(beside: boolean, open: string | undefined, rows: string[]) {
  const list = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLElement>(null);
  const last = useRef<string | null>(null);
  const shown = useRef(rows);
  shown.current = rows;
  useEffect(() => {
    if (open) {
      last.current = open;
      if (!beside || !column.current) return;
      column.current.scrollTop = 0;
      column.current.focus({ preventScroll: true });
      return;
    }
    const at = beside && last.current ? shown.current.indexOf(last.current) : -1;
    last.current = null;
    if (at >= 0) list.current?.querySelectorAll<HTMLButtonElement>('li > button')[at]?.focus({ preventScroll: true });
  }, [beside, open]);
  return { list, column };
}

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
