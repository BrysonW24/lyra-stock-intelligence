'use client';

import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { ICON } from '@/components/ScreenKit';
import { AddWatchRuleForm } from '@/components/watchlist/AddWatchRuleForm';
import { loadLocalWatchlist, WATCHLIST_CHANGED_EVENT } from '@/lib/local-watchlist';

const HERE = '#watch-rule';

/**
 * The add form under the list (v4-11). A reader with names finds one "Add a name" row there, and the form opens from
 * it, from Add in the head, from a link to the form, and from Edit level. With no names the form is open: adding one
 * is all the page is for. It is decided as the page opens, and again only when the list empties, so a first name never shuts the form on its own message.
 *
 * `names` is how many the list has, where the page knows it. Without it the list is this device's, read here.
 */
export function AddName({ names, ...form }: { names?: number } & Omit<ComponentProps<typeof AddWatchRuleForm>, 'onOpen' | 'folded'>) {
  // Null until this device's list has been read: the row holds the place.
  const [folds, setFolds] = useState<boolean | null>(names === undefined ? null : names > 0);
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);

  useEffect(() => {
    // An emptied list opens the form, and the next first name must not shut it on its own message.
    if (names === 0) setFolds(false);
    if (names !== undefined) return;
    setFolds((current) => current ?? loadLocalWatchlist().length > 0);
    const emptied = () => {
      if (loadLocalWatchlist().length === 0) setFolds(false);
    };
    window.addEventListener(WATCHLIST_CHANGED_EVENT, emptied);
    return () => window.removeEventListener(WATCHLIST_CHANGED_EVENT, emptied);
  }, [names]);

  useEffect(() => {
    const arrived = () => {
      if (window.location.hash === HERE) show();
    };
    // A link pressed on this page may not change the address, so the press is listened for as well.
    const pressed = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(`a[href$="${HERE}"]`)) show();
    };
    arrived();
    window.addEventListener('hashchange', arrived);
    document.addEventListener('click', pressed);
    return () => {
      window.removeEventListener('hashchange', arrived);
      document.removeEventListener('click', pressed);
    };
  }, [show]);

  const row = folds !== false && names !== 0;
  const shown = open || !row;
  return (
    <section id="watch-rule" data-holds-place className={`scroll-mt-20 rounded-panel border border-line bg-panel px-[12px] ${shown ? 'pb-[2px]' : ''} ${row ? '' : 'pt-[12px]'}`}>
      {row ? (
        <button
          type="button"
          data-add-name
          aria-expanded={shown}
          aria-controls="watch-rule-form"
          onClick={() => setOpen(!open)}
          className="flex min-h-[52px] w-full items-center justify-between gap-[12px] text-left text-body font-semibold text-ink"
        >
          <span className="min-w-0">Add a name</span>
          <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 text-ink-3 transition-transform ${shown ? 'rotate-180' : ''}`} />
        </button>
      ) : null}
      <div id="watch-rule-form" className={shown ? '' : 'hidden'}>
        <AddWatchRuleForm {...form} onOpen={show} folded={!shown} />
      </div>
    </section>
  );
}
