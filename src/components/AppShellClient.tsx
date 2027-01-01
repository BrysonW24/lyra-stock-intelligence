'use client';
import { Sentences } from '@/components/Sentences';
import { TAP } from '@/lib/tap';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AskTab } from '@/components/AskTab';
import { exploreIsLit, isOnPage, PhoneBar } from '@/components/PhoneBar';
import { barIsUp, leaveBar, type PhoneBarContents } from '@/components/between-pages';
import { ASK_PATH, rememberPage } from '@/components/chat/ask-from';
import { DualLauncher } from '@/components/DualLauncher';
import { RatingPrompt } from '@/components/RatingPrompt';
import { DemoConversionCta } from '@/components/DemoConversionCta';
import { SetupReconfirm } from '@/components/onboarding/SetupReconfirm';
import {
  House,
  Pin,
  LayoutGrid,
  X,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DashboardData } from '@/types/scanner';
import { LegalLinks } from '@/components/LegalLinks';
import type { ScanAge } from '@/lib/scan-freshness';
import { FreshScan } from '@/components/FreshScan';
import { ScanAgeStrip } from '@/components/ScanAgeStrip';
import { ScanWords } from '@/components/ScanWords';
import { APP_VERSION } from '@/lib/version';
import { BrandLogo } from '@/components/BrandLogo';
import { BAR_ROW } from '@/components/bar-row';
import { DataUnavailable, needsLiveData } from '@/components/DataUnavailable';
import { AlertsBell } from '@/components/AlertsBell';
import { OfflineBanner } from '@/components/OfflineBanner';
import { AccountMenu } from '@/components/AccountMenu';
import { useModalDialog } from '@/components/useModalDialog';
import { TickerQuickSearch } from '@/components/TickerQuickSearch';
import { captureInteraction } from '@/lib/twin/capture';
import { SIGN_IN, keepSignInReturn } from '@/lib/auth/sign-in-return';
import { NavCustomizer } from '@/components/NavCustomizer';
import { getPrimaryHrefs, setPrimaryHrefs, clearPrimaryHrefs, sanitizePrimaries } from '@/lib/nav-prefs';
import { ExploreMenu } from '@/components/ExploreMenu';
import { GOAL_PAGE, menuPageAt, menuPages, NAV_BUCKETS, NAV_ITEMS, searchPages, type NavItem } from '@/lib/nav-pages';
import { DEFAULT_VIEW_MODE, SHORT_NAV_HREFS, SHORT_NAV_NAMES, SIMPLE_NAV_HREFS, SIMPLE_NAV_NAMES, type ViewMode } from '@/lib/view-mode';
import type { LookingAround } from '@/lib/looking-around';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { askHere, openLauncher } from '@/lib/launcher-events';
import { briefingNavLabel } from '@/lib/nav-labels';
import { ICON } from '@/components/ScreenKit';
import { dataSourceWords } from '@/lib/data-source-words';

// The daily destinations on the phone bar and the standard Simple desktop header.
function desktopTab(current: boolean) {
  // Closer together under 1180px, so the search keeps room to type in beside them.
  return `inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-[12px] text-sub max-[1179px]:px-[8px] ${current ? 'font-semibold text-blue-info' : 'text-ink-2 hover:bg-well hover:text-ink'}`;
}

const PHONE_NAV_HREFS = ['/', '/watchlist', '/portfolio', '/updates'];

const NAV_BY_HREF = new Map(NAV_ITEMS.map((item) => [item.href, item]));

/**
 * The room Skip to content leaves above the page: the top bar at its tallest (64px and its line), which stays over the
 * page and grows by the phone's safe area. Without it the page's first row stops under the bar.
 */
const MAIN_TOP_ROOM = 'scroll-mt-[calc(65px+env(safe-area-inset-top))]';

// The bottom bar / rail defaults, and how far the user may customise it. Home stays optional now -
// the user owns the bar - but we keep at least one primary so the bar is never empty, and cap the
// count so it stays scannable next to the permanent Explore control.
const DEFAULT_PRIMARY_HREFS = NAV_ITEMS.filter((item) => item.primary).map((item) => item.href);
const MIN_PRIMARIES = 1;
const MAX_PRIMARIES = 5;
// The set of hrefs the primary bar may contain - the live section map keys. Bound once so the pure
// sanitizePrimaries (in nav-prefs, unit-tested) can validate/dedupe/clamp a stored bar.
const VALID_PRIMARY_HREFS: ReadonlySet<string> = new Set(NAV_BY_HREF.keys());
const sanitizePrimaryHrefs = (hrefs: string[]) => sanitizePrimaries(hrefs, VALID_PRIMARY_HREFS, MAX_PRIMARIES);

// Lyra colour ramp - nav icons ascend through the brand palette and descend back
// (ping-pong), so the rail reads as one continuous Lyra gradient wave. Token vars,
// mapped to the nearest TOKENS.md entry (cyan -> blue-info, violet -> pending).
const LYRA_RAMP = [
  'var(--lyra-blue-deep)',
  'var(--lyra-blue-info)',
  'var(--lyra-positive)',
  'var(--lyra-accent)',
  'var(--lyra-negative-soft)',
  'var(--lyra-pending)',
];
function rampColor(index: number): string {
  const period = LYRA_RAMP.length * 2 - 2;
  const pos = index % period;
  return LYRA_RAMP[pos < LYRA_RAMP.length ? pos : period - pos];
}

/** All the frame says about the page's data. It is sent to the browser with every page, so the scan's rows are not in it. */
export type ShellData = Pick<DashboardData, 'generatedFrom' | 'latestRun' | 'unavailable'>;

export interface AppShellProps {
  showBriefingInExplore?: boolean;
  /** Feedback becomes a GitHub issue here, so Explore has "Your feedback" beside Send feedback. */
  showYourFeedback?: boolean;
  data: ShellData;
  children: ReactNode;
  /**
   * Which shell to draw. Pages do not pass this - the server `AppShell` wrapper reads the
   * visitor's cookie and hands it down, so the first byte of HTML already carries the right nav.
   */
  viewMode?: ViewMode;
  /** The reader's "Short navigation" setting. Off unless they turned it on; Simple view only. */
  shortNav?: boolean;
  /** A visitor with no account on a public page (/updates, /whats-new): no scan line, bell or account picture - a Sign in link instead. */
  signedOut?: boolean;
  /** This page's own figures are among what Ask answers from (the economy pages), so Ask's source line names them. */
  pageFigures?: boolean;
  /** Whether this request is a visitor looking around, from the server, so the note is in the first HTML. */
  lookingAround?: LookingAround;
  /** What to say about the scan behind the page, from the server, so a phone's strip is in the first HTML. */
  scanAgeAtStart?: ScanAge | null;
}

/**
 * The interactive shell. Render it through `AppShell` (the server wrapper in ./AppShell), which
 * resolves the view mode; import this directly only where there is no request to read (tests).
 */
export function AppShellClient({ data, children, viewMode = DEFAULT_VIEW_MODE, shortNav = false, signedOut = false, showBriefingInExplore = true, showYourFeedback = false, pageFigures = false, lookingAround = null, scanAgeAtStart = null }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  // Any Sign in link in the app, wherever it is drawn: the page it was pressed on is kept, to come back to.
  useEffect(() => {
    const pressed = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('a')?.getAttribute('href') === SIGN_IN) keepSignInReturn();
    };
    document.addEventListener('click', pressed, true);
    return () => document.removeEventListener('click', pressed, true);
  }, []);
  const isSimple = viewMode === 'simple';
  const soloMode = !isSupabaseConfigured();
  const isActive = (href: string) => isOnPage(pathname, href);
  const navScrollRef = useRef<HTMLDivElement>(null);

  // Explore drawer: the ~30 non-daily surfaces live here, grouped by job. Close on navigation and on
  // Escape so it never traps the user. exploreActive lights the Explore control when the current route
  // is one of the drawer's surfaces (not a primary), so you always know you are "inside" Explore.
  const [exploreOpen, setExploreOpen] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const closeExplore = () => {
    setExploreOpen(false);
    setCustomizing(false);
  };

  // The user's own bottom-bar layout. Null until loaded from storage, so SSR and the first client paint
  // both render the built-in defaults (no hydration mismatch); their saved layout swaps in after mount.
  const [customPrimaries, setCustomPrimaries] = useState<string[] | null>(null);
  useEffect(() => {
    const saved = getPrimaryHrefs();
    if (saved) {
      const clean = sanitizePrimaryHrefs(saved);
      if (clean.length >= MIN_PRIMARIES) setCustomPrimaries(clean);
    }
  }, []);

  // Simple view pins its own six (or the short bar, if chosen); a custom bar belongs to Full view.
  const short = isSimple && shortNav;
  // The everyday view has the same six destinations at both sizes. Full view keeps
  // its custom rail, as does the separately chosen short navigation.
  const daily = isSimple && !short;
  const primaryHrefs: string[] = short
    ? [...SHORT_NAV_HREFS]
    : isSimple
      ? [...SIMPLE_NAV_HREFS]
      : (customPrimaries ?? DEFAULT_PRIMARY_HREFS);
  const named = (item: NavItem): NavItem => {
    const name = short ? SHORT_NAV_NAMES[item.href] : isSimple ? SIMPLE_NAV_NAMES[item.href] : undefined;
    if (name) return { ...item, label: name, short: name };
    // The briefing shows in the menu only while it is on (showBriefingInExplore is that switch); a bar
    // that pinned it keeps it, so there its name says paused while the briefing is off.
    return item.href === '/briefing' ? { ...item, label: briefingNavLabel(showBriefingInExplore) } : item;
  };
  const exploreName = short ? 'Research' : 'Explore';
  const exploreItems = NAV_ITEMS.filter(({ href }) => (showBriefingInExplore || href !== '/briefing') && !(soloMode && href === GOAL_PAGE));
  // The menu is the same in Simple and Full view: every page, under its plain name.
  const menuItems = menuPages(showBriefingInExplore, soloMode).map(named);
  // What the box in the top bar can open by name: the menu's pages, and the few kept off it.
  const findablePages = searchPages(showBriefingInExplore, soloMode).map(named);
  const primaryItems = primaryHrefs.map((href) => NAV_BY_HREF.get(href)).filter((i): i is NavItem => Boolean(i)).map(named);

  const phoneHrefs = short ? primaryHrefs : !isSimple && customPrimaries ? customPrimaries : PHONE_NAV_HREFS;
  const phoneItems = phoneHrefs.map((href) => NAV_BY_HREF.get(href)).filter((i): i is NavItem => Boolean(i)).map(named).map((item) => ({
    ...item,
    icon: item.href === '/' ? House : item.href === '/updates' ? TrendingUp : item.icon,
  }));

  // Persist an edited bar. Landing exactly on the defaults clears the override, so a future change to the
  // defaults still reaches the user; any other layout is saved as their explicit choice.
  const applyPrimaries = (hrefs: string[]) => {
    const clean = sanitizePrimaryHrefs(hrefs);
    if (clean.length < MIN_PRIMARIES) return;
    const isDefault =
      clean.length === DEFAULT_PRIMARY_HREFS.length && clean.every((h, i) => h === DEFAULT_PRIMARY_HREFS[i]);
    if (isDefault) {
      clearPrimaryHrefs();
      setCustomPrimaries(null);
    } else {
      setPrimaryHrefs(clean);
      setCustomPrimaries(clean);
    }
  };
  const resetPrimaries = () => {
    clearPrimaryHrefs();
    setCustomPrimaries(null);
  };

  // Explore is lit only on a page its menu lists (a sub-page counts: /themes/power-grid), never on
  // a page reached another way: Account and its pages from the profile button, /settings, a ticker
  // (walk 20 Dec: Explore was lit on every /account page).
  const onMenuPage = menuItems.some((item) => isActive(item.href));
  const exploreActive = onMenuPage && !primaryItems.some((item) => isActive(item.href));
  const bar: PhoneBarContents = { items: phoneItems.map(({ href, short: name, icon }) => ({ href, short: name, icon })), exploreName, explorePages: menuItems.map((item) => item.href), daily };
  // Before paint, so there is never a frame with two bars or with none.
  useLayoutEffect(() => (signedOut ? undefined : barIsUp()), [signedOut]);
  useEffect(() => {
    if (!signedOut) leaveBar(bar);
  });
  useEffect(() => {
    closeExplore();
  }, [pathname]);
  // Keyboard (audit V4-156): focus goes to Close and stays inside the panel, and comes back to the
  // Explore button afterwards. Escape steps back one level: out of customise mode first, then out.
  const explorePanelRef = useRef<HTMLDivElement>(null);
  const exploreCloseRef = useRef<HTMLButtonElement>(null);
  useModalDialog({
    open: exploreOpen,
    container: explorePanelRef,
    initialFocus: exploreCloseRef,
    onEscape: () => (customizing ? setCustomizing(false) : closeExplore()),
  });

  // Trading-twin cadence: one session_open per full load (deduped in the capture helper). Inert until
  // the user opts in - the server enforces the consent gate.
  useEffect(() => {
    captureInteraction({ eventType: 'session_open' });
  }, []);

  // What's New dot: only when THIS version has not been seen. A dot that is always on
  // teaches people to ignore it. Visiting /whats-new
  // stamps the version; state starts false so SSR and first client paint agree.
  const [hasUnseenRelease, setHasUnseenRelease] = useState(false);
  useEffect(() => {
    try {
      if (pathname === '/whats-new') {
        localStorage.setItem('lyra.seenVersion', APP_VERSION);
        setHasUnseenRelease(false);
      } else {
        setHasUnseenRelease(localStorage.getItem('lyra.seenVersion') !== APP_VERSION);
      }
    } catch {
      /* storage unavailable (private mode) - no dot beats a permanent dot */
    }
  }, [pathname]);

  // Each page renders its own AppShell, so the mobile bottom-nav re-mounts on every
  // navigation and its horizontal scroll resets to the start (Command first). Keep the
  // active tab scrolled into view so the user never has to scroll back to find it.
  useEffect(() => {
    const active = navScrollRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [pathname]);

  // Row 487: someone with no account reading /updates or /whats-new gets a plain page - the logo,
  // Create account and Sign in - not the app's rail, search, view switch and bottom bar.
  if (signedOut) {
    return (
      <div className="min-h-screen bg-ground text-ink">
        <a
          href="#main"
          className="sr-only left-3 top-3 z-[100] rounded-cell border border-line-strong bg-panel px-4 py-3 text-sm font-semibold text-ink shadow-xl focus:not-sr-only focus:fixed focus:inline-flex focus:min-h-11 focus:min-w-11 focus:items-center"
        >
          Skip to content
        </a>
        <header className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-3 md:px-5">
            <Link href="/" aria-label="Lyra home" className={`mr-auto flex min-h-11 items-center ${TAP}`}>
              <BrandLogo size={26} showWordmark />
            </Link>
            <Link
              href="/auth/signup"
              className={`inline-flex min-h-11 items-center rounded-cell border border-accent-border bg-accent-tint px-3 text-sm font-medium text-accent transition hover:bg-accent/20 ${TAP}`}
            >
              Create account
            </Link>
            <Link
              href="/auth/login"
              className={`inline-flex min-h-11 items-center rounded-cell border border-line-strong bg-panel px-3 text-sm font-medium text-ink transition hover:text-accent ${TAP}`}
            >
              Sign in
            </Link>
          </div>
        </header>
        <main id="main" tabIndex={-1} className={`${MAIN_TOP_ROOM} mx-auto max-w-5xl px-3 py-2.5 outline-none md:px-5 md:py-4`}>
          {children}
        </main>
        <footer className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-2 border-t border-line px-3 py-2 text-xs text-ink-dim md:px-5">
          <span>Research only - not financial advice. Lyra never trades for you.</span>
          <LegalLinks className="inline-flex min-h-11 items-center px-2 underline underline-offset-2 transition hover:text-ink" />
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ground text-ink">
      {/* First stop on every page (audit V4-154): past the rail and the top bar in one press. */}
      <a
        href="#main"
        className="sr-only left-3 top-3 z-[100] rounded-cell border border-line-strong bg-panel px-4 py-3 text-sm font-semibold text-ink shadow-xl focus:not-sr-only focus:fixed focus:inline-flex focus:min-h-11 focus:min-w-11 focus:items-center"
      >
        Skip to content
      </a>
      {!daily && (
        <aside className="glass-chrome fixed bottom-0 left-0 top-0 z-30 hidden w-[72px] flex-col border-r border-line xl:flex">
          <Link href="/" aria-label="Lyra home" className="grid h-[60px] shrink-0 place-items-center border-b border-line">
            <BrandLogo size={30} />
          </Link>
          {/* Slim rail: the daily-drivers, then one Explore door to everything else. The 30 research
              surfaces used to live here as an icon wall that outran the viewport - they now sit grouped
              in the Explore drawer, so the rail is scannable and the cockpit owns the screen. */}
          <nav
            aria-label="Sections"
            className="mt-2 flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {primaryItems.map((item, i) => (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={isActive(item.href) ? 'page' : undefined}
                className={`group relative flex min-h-11 w-16 flex-col items-center justify-center gap-0.5 rounded-cell py-1 transition ${
                  isActive(item.href) ? 'bg-accent-tint text-accent ring-1 ring-accent/40' : 'hover:bg-panel'
                }`}
              >
                <item.icon aria-hidden size={18} style={isActive(item.href) ? undefined : { color: rampColor(i) }} className={isActive(item.href) ? undefined : 'opacity-75 transition group-hover:opacity-100'} />
                <span data-rail-label className="max-w-full truncate text-xs leading-none">{item.short}</span>
              </Link>
            ))}
            <AskTab
              place="rail"
              pathname={pathname}
              pageFigures={pageFigures}
              look="flex min-h-11 w-16 shrink-0 flex-col items-center justify-center gap-[4px] rounded-cell py-1 transition hover:bg-panel"
              word="max-w-full truncate text-xs leading-none"
            />
            <span aria-hidden className="mb-1 mt-1 h-px w-7 shrink-0 bg-line" />
            <button
              type="button"
              data-tour="explore"
              data-count="explore-open"
              onClick={() => setExploreOpen(true)}
              title={short ? exploreName : 'Explore everything'}
              aria-haspopup="dialog"
              aria-expanded={exploreOpen}
              className={`group relative flex min-h-11 w-16 flex-col items-center justify-center gap-0.5 rounded-cell py-1 transition ${
                exploreActive ? 'bg-accent-tint text-accent ring-1 ring-accent/40' : 'text-ink-2 hover:bg-panel'
              }`}
            >
              <LayoutGrid aria-hidden size={18} className={exploreActive ? undefined : 'opacity-75 transition group-hover:opacity-100'} />
              <span data-rail-label className="max-w-full truncate text-xs leading-none">{short ? exploreName : 'Explore'}</span>
            </button>
          </nav>
        </aside>
      )}

      {/* The daily view has one bar, words and all, from 1024 up; the bottom bar goes there too. Its search box is
          251px wide at 1024 (measured 25 Dec). Full view and the short menu keep theirs until the rail, at 1280.
          Room under the page for the fixed tab bar, so the footer's Disclaimer and Support can be
          reached at full scroll (walk 20 Dec: footer 718-812, bar from 740). The bar is its line (1)
          + 6 above + the 51px tab + max(safe area, 14) below; from there on it is gone. */}
      <div className={`pb-[var(--lyra-bar)] [--lyra-bar:calc(58px+max(env(safe-area-inset-bottom),14px))] ${daily ? 'lg:[--lyra-bar:0px]' : 'xl:pl-[72px] xl:[--lyra-bar:0px]'}`}>
        <header
          // It steps aside while a phone's keyboard is up on the Ask page (ask-page-v3.html, 24): the chat sets the mark.
          className="glass-chrome sticky top-0 z-20 border-b border-line [html[data-asking]_&]:hidden"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          {/* Four things and one line of text (mockups/top-bar-v3.html): logo, search, how fresh the data is, the bell and
              the account's picture. What is set once, or read once, is behind the picture. */}
          <div className={BAR_ROW}>
            {/* From 1280 Full view and the short menu have the logo at the top of the side rail, so the bar does not repeat it. */}
            <Link href="/" aria-label="Lyra home" className={`-mx-[6px] flex min-h-11 min-w-11 shrink-0 items-center justify-center ${daily ? '' : 'xl:hidden'}`}>
              <BrandLogo size={32} />
            </Link>
            {/* One search (v4-03): companies, the pages the words name, and a question handed to Ask. On Ask itself the words go in the page's own box. */}
            <TickerQuickSearch
              daily={daily}
              pages={findablePages}
              onAsk={(words) => (pathname === ASK_PATH ? askHere(words) : openLauncher('chat', { question: words, card: 'Search' }))}
            />
            {daily && (
              <nav aria-label="Sections" className="hidden flex-1 items-center lg:flex min-[1180px]:mx-[4px]">
                {phoneItems.map((item) => (
                  <Link key={item.href} href={item.href} aria-current={isActive(item.href) ? 'page' : undefined} className={desktopTab(isActive(item.href))}>
                    {item.short}
                  </Link>
                ))}
                <AskTab place="menu" pathname={pathname} pageFigures={pageFigures} />
                <button type="button" aria-haspopup="dialog" aria-expanded={exploreOpen} data-tour="explore" data-count="explore-open" onClick={() => setExploreOpen(true)} className={desktopTab(exploreIsLit(bar, pathname))}>
                  Explore
                </button>
              </nav>
            )}

            {/* One group at the right edge: how fresh the data is, then the two buttons. */}
            <div data-bar-end className="ml-auto flex shrink-0 items-center gap-[12px]">
              {/* On demo data Solo says nothing here: the strip under the bar does. */}
              {soloMode && data.generatedFrom === 'demo' ? null : (
                <ScanWords run={data.latestRun} start={scanAgeAtStart} demo={data.generatedFrom === 'demo'} unavailable={Boolean(data.unavailable)} />
              )}
              <div className="flex items-center gap-[4px]">
                {/* A phone's bar is logo, search and account: there the menu carries Alerts and Latest news. */}
                <span className="hidden sm:contents"><AlertsBell /></span>
                <AccountMenu unseenRelease={hasUnseenRelease} viewMode={viewMode} />
              </div>
            </div>
          </div>
        </header>

        {data.generatedFrom === 'demo' && (
          <div className="flex items-center justify-center gap-1.5 border-b border-accent-border/50 bg-accent-tint/60 px-3 py-1.5 text-center text-xs text-accent md:px-5">
            <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            <span className="sm:hidden">
              {dataSourceWords({ soloMode, generatedFrom: data.generatedFrom }).bannerShort}
            </span>
            <span className="hidden sm:inline">
              {dataSourceWords({ soloMode, generatedFrom: data.generatedFrom }).bannerLong}
            </span>
          </div>
        )}

        {data.unavailable && (
          <div className="border-b border-negative/40 bg-negative/10 px-3 py-1.5 text-center text-xs text-negative md:px-5">
            <Sentences headline="Live data is unavailable right now." lines={['Anything missing here is not an empty book.']} />
          </div>
        )}

        {/* The header's scan mark is hidden under 640px: there the same thing is said in words. */}
        {!signedOut && data.generatedFrom !== 'demo' && !data.unavailable ? <><FreshScan run={data.latestRun} /><ScanAgeStrip run={data.latestRun} start={scanAgeAtStart} /></> : null}

        <OfflineBanner />

        {/* One page width for every page (walk 20 Dec: at 1280 the column sat at x 19, 58, 276, 366...):
            the laptop frames' column, 1120px centred with 24px inside, so pages start where Home does. */}
        <main id="main" tabIndex={-1} className={`${MAIN_TOP_ROOM} mx-auto min-h-[calc(100dvh-64px)] w-full max-w-[1120px] px-[16px] py-[12px] outline-none md:px-[24px] md:py-4`}>
          <DemoConversionCta start={lookingAround} />
          {data.unavailable && needsLiveData(pathname) ? <DataUnavailable what="your book and the latest scan" /> : children}
        </main>

        <footer className="flex flex-wrap items-center gap-x-2 border-t border-line px-3 py-2 text-xs text-ink-dim md:px-5">
          <span>Research only - not financial advice. Lyra never trades for you.</span>
          <LegalLinks className="inline-flex min-h-11 items-center px-2 underline underline-offset-2 transition hover:text-ink" />
        </footer>
      </div>

      <PhoneBar bar={bar} pathname={pathname} pageFigures={pageFigures} scrollRef={navScrollRef} exploreOpen={exploreOpen} onExplore={() => setExploreOpen(true)} />

      {/* Explore drawer - every surface behind the daily-drivers, grouped by the job it does. Opens
          from the rail/bottom-bar Explore control; closes on backdrop, X, Escape, or navigation. */}
      {exploreOpen && (
        <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label={short ? exploreName : 'Explore all surfaces'}>
          {/* Click-away only: the panel's own Close is the one close button in the Tab order. */}
          <button type="button" tabIndex={-1} aria-label={`Close ${exploreName}`} className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={closeExplore} />
          <div
            ref={explorePanelRef}
            // A laptop has every group open in two columns (explore-v3.html), so there the menu is as wide as they need.
            className={`relative ml-auto flex h-full w-full max-w-[440px] flex-col border-l border-line-strong bg-ground shadow-2xl ${customizing ? '' : 'lg:mr-auto lg:max-w-[1192px] lg:border-r'}`}
            style={{ paddingBottom: 'env(safe-area-inset-bottom)', paddingRight: 'env(safe-area-inset-right)' }}
          >
            <div
              className="flex items-center gap-[12px] px-[16px] py-[12px]"
              style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
            >
              <h2 className="text-title font-bold tracking-tight text-ink-title">{customizing ? 'Customise your bar' : exploreName}</h2>
              {customizing && <span className="hidden text-xs text-ink-3 sm:inline">Drag to reorder, add or remove</span>}
              <div className="ml-auto flex items-center gap-2">
                {/* Customising the bar is a Full-view power: Simple pins its own bar and has
                    nothing to configure, which is the point of it. */}
                {!isSimple && (
                <button
                  type="button"
                  onClick={() => setCustomizing((c) => !c)}
                  className={`flex min-h-11 items-center gap-1 rounded-cell border px-2 text-xs font-medium transition ${
                    customizing
                      ? 'border-accent-border bg-accent-tint text-accent'
                      : 'border-line-strong bg-panel text-ink-2 hover:text-ink'
                  }`}
                >
                  <Pin aria-hidden size={12} />
                  {customizing ? 'Done' : 'Customise'}
                </button>
                )}
                <button
                  ref={exploreCloseRef}
                  type="button"
                  onClick={closeExplore}
                  aria-label="Close"
                  className="grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-panel text-ink-2 transition hover:text-ink"
                >
                  <X aria-hidden size={ICON.body} />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-[16px] pb-6 pt-0">
              {customizing ? (
                <NavCustomizer
                  items={exploreItems}
                  buckets={NAV_BUCKETS}
                  value={primaryHrefs}
                  min={MIN_PRIMARIES}
                  max={MAX_PRIMARIES}
                  onChange={applyPrimaries}
                  onReset={resetPrimaries}
                  isDefault={customPrimaries === null}
                />
              ) : (
                <ExploreMenu
                  items={menuItems}
                  buckets={NAV_BUCKETS}
                  isActive={(href) => href === menuPageAt(menuItems, pathname)}
                  pinned={isSimple ? [] : primaryHrefs}
                  onNavigate={closeExplore}
                  solo={soloMode}
                  yourFeedback={showYourFeedback}
                  onFeedback={() => {
                    closeExplore();
                    openLauncher('feedback');
                  }}
                  onAsk={() => {
                    closeExplore();
                    // As the bars do: the page on a phone, and beside this page where there is room for both.
                    if (pathname !== ASK_PATH && !window.matchMedia(daily ? '(max-width: 1023px)' : '(max-width: 1279px)').matches) return openLauncher('chat');
                    rememberPage(pathname, pageFigures);
                    router.push(ASK_PATH);
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* No floating button: Ask is in every bar, and Feedback is in Explore, Account and Ask (ask-way-in-v3.html). */}
      <DualLauncher floating={false} pageFigures={pageFigures} />
      <RatingPrompt />
      <SetupReconfirm />
    </div>
  );
}
