/** The parts of the walk that run inside the page. Each is sent there whole, so none may use anything outside itself. */

export type Seen = {
  /** Its number in this reading; the element carries it as data-walk. */
  id: number;
  name: string;
  role: string;
  /** Identifies the open detail column, and prevents a repaint from redirecting a press to a different row. */
  beside?: string;
  /** A holding in the phone list. Two holdings may have the same ticker but different IDs. */
  holding?: string;
  /** Failure context only. Never use this to identify or redirect a press. */
  detailSurface?: 'sheet' | 'holding opener' | 'list row' | 'outside list';
  /** A browser can scroll overflow:hidden to click a moving item that a reader could never reach. */
  clippedMotion?: boolean;
  href?: string;
  newTab: boolean;
  disabled: boolean;
  /** Already the chosen tab, filter or option: pressing it again is meant to change nothing. */
  chosen: boolean;
  /** In the header, the menus or the footer, which every page shares. */
  shared: boolean;
  /** Rows of one list that look alike have the same row kind. Empty when it is not in a row. */
  row: string;
  /** Closes the sheet or dialog it is in. */
  closes: boolean;
  /** A point a reader can press outside a sheet whose middle covers the backdrop button. */
  backdrop?: { x: number; y: number };
};

export type Reading = { controls: Seen[]; dialog: string | null };

/** Every control a reader can see and press now. With a dialog open, only the ones in the dialog. */
export function readControls(phone = false): Reading | null {
  // The list may first appear between two Playwright calls. Check its readiness in the very
  // same DOM snapshot we mark. An empty Portfolio or a different view needs no list.
  if (phone && location.pathname === '/portfolio') {
    for (const list of document.querySelectorAll('[data-holdings-list] [data-view="list"]')) {
      if (!list.getClientRects().length) continue;
      for (const row of list.querySelectorAll(':scope > li')) {
        // The wide RowOpener has its own check-in and sale controls inside it.
        // Those carry holding keys even while hidden. Wait for the phone row,
        // including when the old inline detail was expanded before the redraw.
        if (row.querySelector(':scope > button[aria-expanded][aria-controls]')) return null;
        const opener = row.querySelector('button[data-open-holding]');
        if (!opener?.getAttribute('data-open-holding') || !opener.getClientRects().length) return null;
      }
    }
  }
  const PRESSABLE =
    'a[href],button,summary,select,[role=button],[role=tab],[role=switch],[role=menuitem],[role=menuitemradio],[role=link],[role=option],[role=radio],[role=checkbox],input[type=checkbox],input[type=radio],input[type=button],input[type=submit]';
  const shown = (element: Element) => {
    const box = element.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return false;
    if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    // Off to the side, such as a closed drawer or "skip to content" before it has focus.
    if (box.right <= 0 || box.bottom + window.scrollY <= 0) return false;
    return !element.closest('[inert],[aria-hidden=true]');
  };
  const words = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (element: Element): string => {
    const by = element.getAttribute('aria-labelledby');
    const named = by && words(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
    const label = element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? words(element.labels?.[0]?.textContent) : '';
    return (
      words(element.getAttribute('aria-label')) || named || label || words((element as HTMLElement).innerText) || words(element.getAttribute('title')) ||
      words(element.querySelector('img[alt]')?.getAttribute('alt')) ||
      // Safari's innerText leaves out words that are clipped away, such as "Skip to content" before it has the keyboard.
      words(element.textContent) || '(no name)'
    ).slice(0, 90);
  };
  document.querySelectorAll('[data-walk]').forEach((element) => element.removeAttribute('data-walk'));
  const dialogs = [...document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog]')].filter(shown);
  const dialog = dialogs.at(-1) ?? null;
  // Pressing outside a sheet is often a button the size of the screen, behind it. On a phone the sheet can cover the whole
  // screen, and then there is no outside: nobody can see that button or touch it. One spot of it showing is enough to count.
  // null only when the sheet covers the whole control. Undefined takes the normal press, including any obstruction.
  const exposed = (element: Element): Seen['backdrop'] | null => {
    const box = element.getBoundingClientRect();
    if (!dialog || box.left > 1 || box.top > 1 || box.right < window.innerWidth - 1 || box.bottom < window.innerHeight - 1) return undefined;
    const spots = Array.from({ length: 20 }, (_, i) => (i + 0.5) / 20);
    let covered = true;
    for (const across of spots) {
      for (const down of spots) {
        const x = across * window.innerWidth;
        const y = down * window.innerHeight;
        const top = document.elementFromPoint(x, y);
        if (top === element || element.contains(top)) {
          // Only a full-screen click-away button gets an edge press. Playwright still checks the hit target.
          if (!(element instanceof HTMLButtonElement) || element.tabIndex !== -1) return undefined;
          return { x: x - box.left - element.clientLeft, y: y - box.top - element.clientTop };
        }
        if (!top || !dialog.contains(top)) covered = false;
      }
    }
    return covered ? null : undefined;
  };
  const motions = document.getAnimations().map((a) => (a.effect as KeyframeEffect | null)?.target).filter(Boolean);
  const clippedMotion = (element: Element) => {
    if (!motions.some((moving) => moving?.contains(element))) return false;
    const rect = element.getBoundingClientRect();
    for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
      if (!/^(hidden|clip)$/.test(getComputedStyle(at).overflowX)) continue;
      const clip = at.getBoundingClientRect();
      if (rect.right <= clip.left || rect.left >= clip.right || at.scrollLeft !== 0) return true;
    }
    return false;
  };
  const controls: Seen[] = [];
  for (const element of (dialog ?? document).querySelectorAll(PRESSABLE)) {
    if (!shown(element)) continue;
    const backdrop = exposed(element);
    if (backdrop === null) continue;
    // A control inside another (an icon button in a row link) is its own control; a wrapper's label is not.
    const tag = element.tagName.toLowerCase();
    const role = element.getAttribute('role') ?? (tag === 'a' ? 'link' : tag === 'input' ? (element as HTMLInputElement).type : tag === 'select' ? 'combobox' : tag === 'summary' ? 'summary' : 'button');
    const name = nameOf(element);
    const column = !dialog && element.closest('[data-beside] > :last-child');
    const row = element.closest('li,tr,[role=row],[role=listitem],article');
    const id = controls.length + 1;
    element.setAttribute('data-walk', String(id));
    const href = tag === 'a' ? element.getAttribute('href')! : undefined;
    controls.push({
      id, name, role, href, backdrop, clippedMotion: clippedMotion(element),
      newTab: element.getAttribute('target') === '_blank',
      disabled: element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true',
      chosen:
        ['aria-selected', 'aria-checked', 'aria-pressed'].some((state) => element.getAttribute(state) === 'true') && role !== 'switch' && role !== 'checkbox' ||
        Boolean(element.getAttribute('aria-current') && element.getAttribute('aria-current') !== 'false') ||
        (element instanceof HTMLInputElement && element.type === 'radio' && element.checked),
      holding: !dialog && element.matches('[data-holdings-list] [data-view="list"] button[data-open-holding]')
        ? JSON.stringify([location.href, element.getAttribute('data-open-holding')]) : undefined,
      detailSurface: location.pathname === '/portfolio' && role === 'button' && / details$/i.test(name)
        ? dialog ? 'sheet' : element.hasAttribute('data-open-holding') ? 'holding opener'
          : element.closest('[data-holdings-list]') ? 'list row' : 'outside list'
        : undefined,
      beside: column ? JSON.stringify([location.href, column.getAttribute('aria-label'), [...column.querySelectorAll(PRESSABLE)].indexOf(element)]) : undefined,
      shared: !dialog && !element.closest('main') && Boolean(element.closest('header,nav,footer,aside')),
      row: row ? `${row.parentElement?.className ?? ''}|${String(element.className)}` : '',
      closes: Boolean(dialog) && /^(close|back|go back|done|cancel|not now|dismiss|skip|got it|maybe later|no thanks|x)\b/i.test(name),
    });
  }
  return { controls, dialog: dialog ? words(dialog.getAttribute('aria-label')) || words(dialog.querySelector('h1,h2,h3')?.textContent) || 'a sheet' : null };
}

/**
 * Starts watching for anything a press could do on the page itself. What moves with nobody touching it (a tape, a
 * clock) is learned first, for `learnMs`, and does not count. With null it learns until stopLearning is called: whatever
 * happens before that, however late, is not the press.
 */
export async function startWatching(learnMs: number | null): Promise<void> {
  const w = window as unknown as { walk?: { stop: () => void; seen: string[] } };
  w.walk?.stop();
  const restless = new Set<Node>();
  let learning = true;
  const seen: string[] = [];
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      const target = change.target;
      const element = target instanceof Element ? target : target.parentElement;
      if (change.attributeName === 'data-walk' || element?.closest('next-route-announcer,[data-nextjs-toast],head')) continue;
      if (learning) {
        restless.add(target);
        if (element) restless.add(element);
        continue;
      }
      if (restless.has(target) || (element && restless.has(element))) continue;
      if (seen.length < 5) seen.push(`${change.type} ${element?.tagName.toLowerCase() ?? ''}${change.attributeName ? ` ${change.attributeName}` : ''}`);
    }
  });
  observer.observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
  const stores = (): Record<string, string | undefined> => Object.fromEntries([
    ...Object.entries(localStorage).map(([key, value]) => [`local ${key}`, value]), ...Object.entries(sessionStorage).map(([key, value]) => [`session ${key}`, value]), ['cookie', document.cookie],
  ]);
  type Field = HTMLInputElement;
  // A tick box or a list changes its own value when it is pressed, whether or not anything listens to it. That counts
  // only when something does: a handler on it or around it (React keeps them on the element), or a form that sends it.
  const listens = (field: Field) => {
    if (field.form && field.name) return true;
    for (let at: Element | null = field; at; at = at.parentElement) {
      const props = (at as unknown as Record<string, Record<string, unknown> | undefined>)[Object.keys(at).find((key) => key.startsWith('__reactProps')) ?? ''];
      if ((at as HTMLElement).onchange || (at as HTMLElement).oninput || props?.onChange || props?.onInput) return true;
      if (at === field && ((at as HTMLElement).onclick || props?.onClick)) return true;
    }
    return false;
  };
  const typed = (pressed: Element | null) =>
    [...document.querySelectorAll<Field>('input,textarea,select')]
      .filter((field) => field !== pressed || listens(field))
      .map((field) => `${field.value}${field.checked ?? ''}`).join('|');
  const open = () => document.querySelectorAll('details[open]').length;
  const reading = () => ({
    focused: document.activeElement, x: window.scrollX, y: window.scrollY, stored: stores(), all: typed(null), opened: open(),
    values: new Map([...document.querySelectorAll<Field>('input,textarea,select')].map((field) => [field as Element, typed(field)])),
  });
  // Before a touch, and with stopLearning during it. A thing counts when it is unlike both: a touch can change it, and
  // letting go can change it back, and neither is the press.
  const before = [reading()];
  Object.assign(window, {
    walk: {
      seen,
      stop: () => observer.disconnect(),
      learned: () => {
        before.push(reading());
        learning = false;
      },
      also: (pressed: Element | null) => {
        const more: string[] = [];
        const now = document.activeElement;
        // Pressing a button gives it the focus. That is the browser, not the button, doing something.
        if (before.every(({ focused }) => now !== focused) && now !== document.body && now !== pressed && !pressed?.contains(now)) more.push('focus moved');
        if (before.every(({ x, y }) => Math.abs(window.scrollX - x) + Math.abs(window.scrollY - y) > 4)) more.push('scrolled');
        const kept = stores();
        const keys = new Set([kept, ...before.map(({ stored }) => stored)].flatMap(Object.keys));
        if ([...keys].some((key) => before.every(({ stored }) => kept[key] !== stored[key]))) more.push('stored something');
        if (before.every(({ values, all }) => typed(pressed) !== ((pressed && values.get(pressed)) ?? all))) more.push('a field changed');
        if (before.every(({ opened }) => open() !== opened)) more.push('opened or closed');
        return more;
      },
    },
  });
  if (learnMs === null) return;
  await new Promise((resolve) => setTimeout(resolve, learnMs));
  learning = false;
}

/** Ends the learning that startWatching(null) began. From here on, what happens is the press. */
export function stopLearning(): void {
  (window as unknown as { walk?: { learned: () => void } }).walk?.learned();
}

/**
 * For a control that moves: the first spot of it that a person could touch, with nothing over it, and with `finger` the
 * touch itself. Null when no such moment comes. Waiting for a tape to come round takes minutes, so its own clock is moved
 * on instead, a quarter of a second at a time and for one lap at most.
 */
export function touchAsItPasses({ id, finger }: { id: number; finger: boolean }): { x: number; y: number; left: number; top: number } | null {
  const element = document.querySelector<HTMLElement>(`[data-walk="${id}"]`);
  if (!element) return null;
  element.scrollIntoView({ block: 'center', behavior: 'instant' });
  // A browser can be told to scroll a row that is cut off at its edges, and has been by now. A person cannot, so it goes back.
  for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) if (/hidden|clip/.test(getComputedStyle(at).overflowX)) at.scrollLeft = 0;
  const spot = () => {
    const box = element.getBoundingClientRect();
    for (const across of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
      const [left, top] = [box.left + box.width * across, box.top + box.height / 2];
      const there = document.elementFromPoint(left, top);
      if (there && element.contains(there)) return { there, left, top, x: left - box.left - element.clientLeft, y: top - box.top - element.clientTop };
    }
    return null;
  };
  const clocks = document.getAnimations().filter((one) => typeof one.currentTime === 'number' && (one.effect as KeyframeEffect | null)?.target?.contains(element));
  const lap = Math.max(0, ...clocks.map((one) => Number(one.effect?.getComputedTiming().duration)).filter(Number.isFinite));
  let found = spot();
  for (let gone = 0; !found && gone < lap; gone += 250) {
    for (const clock of clocks) clock.currentTime = Number(clock.currentTime) + 250;
    found = spot();
  }
  if (!found) return null;
  const { there, left, top, x, y } = found;
  if (finger) there.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, pointerType: 'touch', isPrimary: true, clientX: left, clientY: top }));
  return { x, y, left, top };
}

/** What has happened on the page since startWatching. */
export function whatHappened(id: number): string[] {
  const { walk } = window as unknown as { walk?: { seen: string[]; also: (pressed: Element | null) => string[] } };
  if (!walk) return ['a new page']; // The page the watcher was on is gone.
  return [...walk.seen, ...walk.also(document.querySelector(`[data-walk="${id}"]`))];
}

/** The page as a reader finds it, line by line: its words, what is chosen or open, what is typed, and where it is scrolled to. */
export function pageAsRead(): string[] {
  const lines = document.body.innerText.split('\n').map((line) => line.trim()).filter(Boolean);
  for (const element of document.querySelectorAll('[aria-selected],[aria-checked],[aria-pressed],[aria-current],[aria-expanded],details,option')) {
    const state = ['aria-selected', 'aria-checked', 'aria-pressed', 'aria-current', 'aria-expanded'].map((name) => element.getAttribute(name) ?? '').join(',');
    const chosen = element instanceof HTMLOptionElement ? element.selected : element instanceof HTMLDetailsElement ? element.open : '';
    lines.push(`[${element.tagName} ${(element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}] ${state} ${chosen}`);
  }
  for (const field of document.querySelectorAll('input,textarea')) lines.push(`[field ${field.getAttribute('name') ?? field.getAttribute('aria-label') ?? field.id}] ${(field as HTMLInputElement).value}`);
  // Only which part is on screen, in tenths of the page, so a pixel of movement is not a difference.
  lines.push(`[scrolled] ${Math.round((window.scrollY / Math.max(1, document.documentElement.scrollHeight)) * 10)}`);
  return lines;
}
