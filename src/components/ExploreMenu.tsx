'use client';

import Link from 'next/link';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { GitHubMark } from '@/components/GitHubMark';
import { EmptyState, GroupLabel, ICON, IconTile, ListCard, PlainRow, Tag, TextAction, type TagKind } from '@/components/ScreenKit';
import { panelClass } from '@/lib/ui';
import { ChevronDown, Megaphone, Pin, Search, SlidersHorizontal, Sparkles, type LucideIcon } from 'lucide-react';

/**
 * The Explore menu as explore-v3.html draws it: a search box, then every page as a tile, two across, each with its
 * icon tinted by its group. Your desk is open; a phone folds the other four groups into rows with a count, and a
 * group opens to its tiles. A wider screen shows every group open, and a laptop stands them in two columns.
 */
export type ExploreBucketId = 'desk' | 'discover' | 'research' | 'practice' | 'learn';
export type ExploreItem = {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
  bucket: ExploreBucketId;
  /** One line on what the page is for. The menu doesn't show it: a search finds the page by it. */
  gloss?: string;
  /** The name this page had before the plain one, so a search for it still finds the page. */
  was?: string;
  /** Words people type when they are looking for what is on this page. Never shown: a search finds the page by them. */
  find?: string;
};
export type ExploreBucket = { id: ExploreBucketId; label: string; icon: LucideIcon };

/**
 * Solo has no store, so some pages can never show anything real there, and the menu says which before the tap (v4-15).
 * "Not on Solo": the page draws only a notice that it has nothing (its model, its history or its charts live in the
 * store). "Example": the page draws only its own example set, which it marks as one. Read from each page's loader on
 * 1 Jan 2027, and six of the loaders are held by solo-tags.test.tsx. Not here, on purpose: Calendar, Latest news,
 * Smart Money and the briefing, whose answer depends on the copy (the public Solo site borrows two of them from main).
 */
export const ON_SOLO: Readonly<Record<string, 'Not on Solo' | 'Example'>> = {
  '/twin': 'Not on Solo',
  '/emerging-winners': 'Not on Solo',
  '/world': 'Not on Solo',
  '/world/mood': 'Not on Solo',
  '/flows': 'Not on Solo',
  '/track-record': 'Not on Solo',
  '/ipos': 'Example',
  '/findings': 'Example',
  '/intelligence': 'Example',
  '/graph': 'Example',
  '/models': 'Example',
};
/** "Example" in the amber every page marks its example with; "Not on Solo" in the kit's quiet tag for a thing that is off. */
const SOLO_TAG: Record<(typeof ON_SOLO)[string], TagKind> = { Example: 'caution', 'Not on Solo': 'muted' };

/** The laptop's right-hand column, as drawn. The others stand in the wider one at the left. */
const RIGHT: ExploreBucketId[] = ['research', 'learn'];

/** The menu's foot. A search finds these too, so hiding the foot while searching loses nothing. */
// `was` is the name an entry had before, kept so a search for it still finds the entry.
type FootEntry = { label: string; was?: string; icon: LucideIcon; href?: string; /** Opens Ask, not feedback. */ ask?: boolean };
const FOOT: FootEntry[] = [
  // Named as the page it opens is titled (ruled 21 Dec): the name you tap is the name you land on.
  { label: 'Scan list', was: 'Settings', icon: SlidersHorizontal, href: '/settings' },
  { label: "What's new", icon: Sparkles, href: '/whats-new' },
  { label: 'Send feedback', icon: Megaphone },
];
/** Found by a search only: Ask has its own button on the bar, so the menu's foot does not repeat it. */
const ASK: FootEntry = { label: 'Ask Lyra', was: 'AI chat', icon: Sparkles, ask: true };
/** Only where feedback becomes a GitHub issue: anywhere else there is nothing to list. */
const YOUR_FEEDBACK: FootEntry = { label: 'Your feedback', icon: GitHubMark, href: '/feedback' };

/** "4 pages", or "2 results" once Ask Lyra or Send feedback, which are not pages, is among them. */
function countLine(total: number, allPages: boolean): string {
  const word = allPages ? 'page' : 'result';
  return `${total} ${word}${total === 1 ? '' : 's'}`;
}

const PHONE = '(max-width: 639px)';

function usePhone(): boolean {
  // No matchMedia (an old webview, a test without one) reads as a wide screen: every group open.
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(PHONE).matches));
  useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const sync = () => setPhone(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return phone;
}

/** Does this page answer the search? Its plain name, its old name, its bar name, its one-line note or the words people type for it. */
export function matchesPage(item: ExploreItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return [item.label, item.was, item.short, item.gloss, item.find].some((text) => text?.toLowerCase().includes(q));
}

type Props = {
  items: ExploreItem[];
  buckets: ExploreBucket[];
  isActive: (href: string) => boolean;
  /** Pages on the reader's own bar get a pin. Empty where the bar is not theirs to arrange. */
  pinned: string[];
  onNavigate: () => void;
  onFeedback: () => void;
  /** Opens Ask. Left out, a search does not offer it. */
  onAsk?: () => void;
  yourFeedback?: boolean;
  /** A copy with no store: the pages in `ON_SOLO` carry their tag. */
  solo?: boolean;
};

export function ExploreMenu({ items, buckets, isActive, pinned, onNavigate, onFeedback, onAsk, yourFeedback = false, solo = false }: Props) {
  /** What a page's tile or row says about it on this copy, if anything. */
  const markOf = (href: string) => (solo ? ON_SOLO[href] : undefined);
  const foot = yourFeedback ? [...FOOT, YOUR_FEEDBACK] : FOOT;
  const phone = usePhone();
  const [query, setQuery] = useState('');
  // A tap flips a group from how it opened: the group holding the page you are on opens by itself.
  const [flipped, setFlipped] = useState<ExploreBucketId[]>([]);
  const searching = query.trim().length > 0;
  const hits = searching ? items.filter((item) => matchesPage(item, query)) : [];
  const footHits = searching ? [...(onAsk ? [ASK] : []), ...foot].filter((entry) => [entry.label, entry.was].some((name) => name?.toLowerCase().includes(query.trim().toLowerCase()))) : [];
  const total = hits.length + footHits.length;

  /** For the kit's rows and links, which take no tap handler of their own: a tap on a link in them closes the menu. */
  const closeOnLink = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest('a[href]')) onNavigate();
  };

  const tiles = (pages: ExploreItem[]) => (
    // From 375 to 389 wide the sides are 12px, so the longest name ("Commodities") keeps to one line beside its icon.
    <div className="grid grid-cols-2 gap-[8px] px-[16px] pb-[12px] pt-[12px] min-[375px]:max-[389px]:px-[12px]">
      {pages.map((item) => {
        const active = isActive(item.href);
        const mark = markOf(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            // Under 375 wide the icon stands over the name, so a long word has the tile's full width.
            className={`relative flex min-w-0 items-center gap-[8px] rounded-control border p-[8px] transition max-[374px]:flex-col max-[374px]:items-start ${
              active ? 'border-blue ring-[3px] ring-blue-tint' : 'border-line hover:border-line-strong'
            }`}
          >
            {/* The pin sits on the icon's corner at every width, where it takes no room from the name. */}
            <span className="relative flex shrink-0">
              <IconTile icon={item.icon} group={item.bucket} row />
              {pinned.includes(item.href) && !active && (
                <span data-pin className="absolute -right-[5px] -top-[5px] grid h-[16px] w-[16px] place-items-center rounded-full bg-panel text-accent">
                  <Pin size={11} aria-label="On your bar" />
                </span>
              )}
            </span>
            {mark ? (
              // The tag stands under the name, so the name keeps the tile's width. It keeps to one line: at 375 wide
              // "Not on Solo" fits with 4px to spare, and a scrollbar that takes that room left it on two lines.
              <span className="flex min-w-0 max-w-full flex-col items-start gap-[4px]">
                <span className="max-w-full break-words text-sub font-semibold leading-[1.25] text-ink">{item.label}</span>
                <span data-solo-tag className="whitespace-nowrap">
                  <Tag kind={SOLO_TAG[mark]}>{mark}</Tag>
                </span>
              </span>
            ) : (
              <span className="min-w-0 max-w-full break-words text-sub font-semibold leading-[1.25] text-ink">{item.label}</span>
            )}
          </Link>
        );
      })}
    </div>
  );

  const groups = buckets
    .map((bucket) => ({ bucket, pages: items.filter((item) => item.bucket === bucket.id) }))
    .filter(({ pages }) => pages.length > 0);

  /** A group open under its own title, as a wider screen draws all five. */
  const card = ({ bucket, pages }: (typeof groups)[number]): ReactNode => (
    <section key={bucket.id} aria-label={bucket.label} className={panelClass}>
      <h3 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">{bucket.label}</h3>
      {tiles(pages)}
    </section>
  );

  // A phone folds each group. The group holding the page you are on opens by itself, and a tap opens or closes any
  // group, that one included. Closed groups that follow each other share a card; an open one has a card of its own.
  const folds = groups
    .filter(({ bucket }) => bucket.id !== 'desk')
    .map((group) => ({ ...group, open: group.pages.some((item) => isActive(item.href)) !== flipped.includes(group.bucket.id) }));

  return (
    <div>
      <label className="flex h-[44px] items-center gap-[8px] rounded-control border border-line-strong bg-panel px-3 text-ink-3 focus-within:border-blue-focus">
        <Search size={ICON.small} aria-hidden className="shrink-0" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search pages"
          aria-label="Search pages"
          className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
        />
      </label>

      {searching ? (
        <div className="mt-3" role="region" aria-label="Search results" aria-live="polite">
          {total === 0 ? (
            <div className={panelClass}>
              <EmptyState icon={Search} line={`No page matches "${query.trim()}"`} second="Try a shorter word, or the page's old name." />
            </div>
          ) : (
            <>
              <GroupLabel>{countLine(total, footHits.every((entry) => entry.href))}</GroupLabel>
              {/* A tap on a page closes the menu, as a tile does. */}
              <div className="mt-[12px]" onClick={closeOnLink}>
                <ListCard>
                  {hits.map((item) => {
                    const mark = markOf(item.href);
                    return (
                      <PlainRow
                        key={item.href}
                        name={item.label}
                        second={item.was ? `was ${item.was}` : undefined}
                        icon={item.icon}
                        group={item.bucket}
                        href={item.href}
                        picked={isActive(item.href)}
                        chevron
                        tag={mark ? { label: mark, kind: SOLO_TAG[mark] } : undefined}
                      />
                    );
                  })}
                  {footHits.map(({ label, icon, href, ask }) =>
                    href ? (
                      <PlainRow key={label} name={label} icon={icon} href={href} picked={isActive(href)} chevron />
                    ) : (
                      <PlainRow key={label} name={label} icon={icon} onClick={() => (ask ? onAsk?.() : onFeedback())} chevron />
                    ),
                  )}
                </ListCard>
              </div>
            </>
          )}
        </div>
      ) : phone ? (
        <div className="mt-[12px]">
          {groups.filter(({ bucket }) => bucket.id === 'desk').map(({ bucket, pages }) => (
            <section key={bucket.id} aria-label={bucket.label}>
              <GroupLabel>{bucket.label}</GroupLabel>
              <div className={`${panelClass} mt-[12px]`}>{tiles(pages)}</div>
            </section>
          ))}
          {folds.map(({ bucket, pages, open }, index) => {
            const top = open || index === 0 || folds[index - 1]!.open;
            const bottom = open || index === folds.length - 1 || folds[index + 1]!.open;
            return (
              <section
                key={bucket.id}
                aria-label={bucket.label}
                className={`terminal-panel ${top ? 'mt-[12px] rounded-t-panel' : ''} ${bottom ? 'rounded-b-panel' : '!border-b-0'}`}
              >
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setFlipped((now) => (now.includes(bucket.id) ? now.filter((id) => id !== bucket.id) : [...now, bucket.id]))}
                  className="flex min-h-[52px] w-full items-center gap-[12px] px-[16px] text-left"
                >
                  <IconTile icon={bucket.icon} group={bucket.id} row />
                  <span className="min-w-0 flex-1 text-body font-semibold text-ink">{bucket.label}</span>
                  <span className="text-body text-ink-3">{pages.length}</span>
                  <ChevronDown size={ICON.small} strokeWidth={ICON.stroke} aria-hidden className={`shrink-0 text-ink-3 transition ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && tiles(pages)}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="mt-[12px] grid gap-[12px] lg:grid-cols-[3fr_2fr] lg:items-start lg:gap-x-[16px]">
          <div className="grid min-w-0 gap-[12px]">{groups.filter(({ bucket }) => !RIGHT.includes(bucket.id)).map(card)}</div>
          <div className="grid min-w-0 gap-[12px]">{groups.filter(({ bucket }) => RIGHT.includes(bucket.id)).map(card)}</div>
        </div>
      )}

      {/* The foot is not drawn while searching: the search finds its entries instead. */}
      {/* Rows on a phone, where four words in a line wrapped and left the last one alone under the rest. */}
      {!searching && phone && (
        <div className="mt-[12px]" data-menu-foot onClick={closeOnLink}>
          <ListCard>
            {foot.map(({ label, icon, href }) =>
              href ? <PlainRow key={label} name={label} icon={icon} href={href} picked={isActive(href)} chevron /> : <PlainRow key={label} name={label} icon={icon} onClick={onFeedback} chevron />,
            )}
          </ListCard>
        </div>
      )}
      {!searching && !phone && (
        // Wider, the links are words alone, as drawn. A tap on a page closes the menu, as a tile does.
        <div data-menu-foot className="mt-[12px] flex min-h-[44px] flex-wrap items-center justify-around gap-x-[16px]" onClick={closeOnLink}>
          {foot.map(({ label, href }) => (href ? <TextAction key={label} label={label} href={href} /> : <TextAction key={label} label={label} onClick={onFeedback} />))}
        </div>
      )}
    </div>
  );
}
