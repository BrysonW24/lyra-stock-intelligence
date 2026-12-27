'use client';
import { ViewModeToggle } from '@/components/simple/ViewModeToggle';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { AlertsPanel } from '@/components/AlertsPanel';
import { BarPanel, MenuLine, MenuRow, useClosesOutside, useOnPhone } from '@/components/BarMenu';
import { Action, IconTile } from '@/components/ScreenKit';
import { Sheet } from '@/components/ScreenKitForms';
import { usePathname, useRouter } from 'next/navigation';
import { Activity, Bell, BrainCircuit, ChevronRight, Compass, LogOut, Play, Rss, Sparkles, Target, User, Wand2 } from 'lucide-react';
import { loadProfile } from '@/lib/account';
import { useAlertPrefs } from '@/lib/alert-prefs';
import { alertsHead } from '@/lib/alerts-head';
import { forgetCardChats } from '@/components/chat/card-answers';
import { OPEN_TOUR_EVENT, TOUR_REPLAY_KEY } from '@/components/ProductTour';
import { CHANGE_SETUP_HREF } from '@/lib/onboarding-beat';
import { signOutOfThisDevice } from '@/lib/auth/sign-out';
import { forgetAccount } from '@/lib/feedback/own';
import { createSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { useAccountAlerts } from '@/lib/use-account-alerts';
import { APP_VERSION, APP_VERSION_DATE, formatVersionDate } from '@/lib/version';
import { DEFAULT_VIEW_MODE, type ViewMode } from '@/lib/view-mode';

/**
 * The account picture in the top bar, and what it opens (mockups/top-bar-v3.html): the reader and their settings, in
 * three small groups. From 640px what reaches the reader is under the bell beside it (AlertsBell). A phone has no bell,
 * so there this menu is a sheet with Alerts and Latest news in it, and Alerts opens the bell's own panel one step in.
 *
 * `unseenRelease`: this version's notes have not been opened. The dot is on this button and on the What's new row.
 */
export function AccountMenu({ unseenRelease = false, viewMode = DEFAULT_VIEW_MODE }: { unseenRelease?: boolean; viewMode?: ViewMode } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const phone = useOnPhone();
  const [open, setOpen] = useState(false);
  const [inAlerts, setInAlerts] = useState(false);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('🦎');
  const ref = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  // Whether a real session exists. The demo tour on a configured deploy has none ('out'), so the
  // menu then claims no sign-in and drops the account controls. 'unknown' (before the read lands, or
  // with no client) keeps the account controls but states nothing, so a signed-in reader never sees
  // them flicker and nobody is told "Not signed in" before it is known.
  const [session, setSession] = useState<'unknown' | 'in' | 'out'>('unknown');

  const soloMode = !isSupabaseConfigured();
  const demoTour = !soloMode && session === 'out';
  // The bell reads the account from 640px. A phone has no bell, so there this does: as the page opens, and as the menu does.
  const { read, retry, refresh } = useAccountAlerts(phone === true && !demoTour);
  const { prefs, now } = useAlertPrefs();
  const close = useCallback(() => {
    setOpen(false);
    setInAlerts(false);
  }, []);
  useClosesOutside(open && !demoTour && !phone, ref, close);

  // One step in, the sheet puts the focus on its way back. Coming out of it, the focus goes to the row that led there.
  useEffect(() => {
    if (!inAlerts) sheet.current?.querySelector<HTMLElement>('[data-testid="menu-alerts"]')?.focus();
  }, [inAlerts]);

  useEffect(() => {
    const supabase = isSupabaseConfigured() ? createSupabaseBrowserClient() : null;
    if (!supabase) return;
    let live = true;
    supabase.auth
      .getSession()
      .then(({ data }) => live && setSession(data.session ? 'in' : 'out'))
      .catch(() => live && setSession('out'));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const readProfile = () => {
      const profile = loadProfile();
      setName(profile.displayName);
      setAvatar(profile.avatarEmoji || '🦎');
    };
    readProfile();
    // Reflect edits made on the settings page (incl. other tabs).
    window.addEventListener('storage', readProfile);
    return () => window.removeEventListener('storage', readProfile);
  }, []);

  function openMenu() {
    setOpen(true);
    // Another device may have changed the alerts since the page opened, and the menu says what they are.
    if (phone && !demoTour) refresh();
  }

  function signOut() {
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      signOutOfThisDevice(supabase.auth);
      forgetAccount();
      forgetCardChats();
      router.push('/welcome');
      router.refresh();
    }
    close();
  }

  function takeTour() {
    close();
    if (pathname === '/') {
      ref.current?.querySelector('button')?.focus();
      window.dispatchEvent(new Event(OPEN_TOUR_EVENT));
      return;
    }
    try {
      window.localStorage.setItem(TOUR_REPLAY_KEY, 'true');
    } catch {
      // The app still takes the reader Home if this device blocks storage.
    }
    router.push('/');
  }

  const releaseDescription = useId();
  const status = soloMode ? 'Solo · Settings' : session === 'in' ? 'Signed in · Account settings' : 'Account settings';
  // The Alerts row's own state, without the word it sits beside. None until the account answers: this device's copy may be another account's.
  const alerts = soloMode ? 'Solo' : read === 'ok' ? alertsHead({ solo: false, read, prefs, now }).word.replace(/^Alerts o/, 'O') : undefined;

  const menu = (
    <>
      <MenuRow
        lead={<span aria-hidden className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-title leading-none">{avatar}</span>}
        name={name.trim() || (soloMode ? 'This device' : 'Your account')} second={status} href="/account" onClick={close}
      />
      <MenuLine />
      {phone ? (
        <>
          <MenuRow icon={Bell} name="Alerts" testId="menu-alerts" value={alerts} onClick={() => setInAlerts(true)} />
          <MenuRow icon={Rss} name="Latest news" href="/wire" onClick={close} />
          <MenuLine />
        </>
      ) : null}
      <div className="px-[12px] pb-[8px] pt-[4px]"><ViewModeToggle mode={viewMode} /></div>
      <MenuRow icon={Wand2} name="Change my setup" href={CHANGE_SETUP_HREF} onClick={close} />
      <MenuRow icon={BrainCircuit} name="AI" href="/account/ai" onClick={close} />
      <MenuRow icon={Activity} name="Your activity" href="/usage" onClick={close} />
      <MenuLine />
      <MenuRow icon={Compass} name="Take the tour" testId="take-the-tour" onClick={takeTour} />
      <MenuRow icon={Sparkles} name="What's new" second={formatVersionDate(APP_VERSION_DATE)} value={`v${APP_VERSION}`} dot={unseenRelease} href="/whats-new" onClick={close} />
      {soloMode ? null : (
        <>
          <MenuLine />
          <MenuRow icon={LogOut} name="Sign out" arrow={false} onClick={signOut} />
        </>
      )}
    </>
  );

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => (open ? close() : openMenu())}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Account menu"
        aria-describedby={unseenRelease ? releaseDescription : undefined}
        className="relative grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-panel text-title leading-none transition hover:border-ink-3 aria-expanded:ring-2 aria-expanded:ring-blue"
      >
        <User aria-hidden size={20} strokeWidth={1.75} className="text-ink-2 sm:hidden" />
        <span aria-hidden className="hidden sm:inline">{avatar}</span>
        {unseenRelease && (
          <span data-testid="unseen-release-dot" className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-panel">
            <span id={releaseDescription} className="sr-only">New release notes are available in What’s new.</span>
          </span>
        )}
      </button>

      {/* On the page itself, not in the bar: the bar's glass would hold a fixed sheet inside it. */}
      {open && demoTour && createPortal(<GuestMenu viewMode={viewMode} onClose={close} onTour={takeTour} unseenRelease={unseenRelease} />, document.body)}
      {open && !demoTour && phone && createPortal(
        <Sheet open title={inAlerts ? 'Alerts' : 'Menu'} onClose={close} onBack={inAlerts ? () => setInAlerts(false) : undefined}>
          {/* The rows have 12px at each side of their own, so they line up with the sheet's title. */}
          <div ref={sheet} className="-mx-[12px]">
            {inAlerts ? <AlertsPanel read={read} onRetry={retry} onLeave={close} /> : menu}
          </div>
        </Sheet>,
        document.body,
      )}
      {open && !demoTour && !phone && <BarPanel label="Account menu">{menu}</BarPanel>}
    </div>
  );
}

/** The accountless tour gets one way to replay and both account doors. Account holds the
 * other settings. Keep Activity reachable while it has no row in the account hub. */
function GuestMenu({ viewMode, onClose, onTour, unseenRelease }: {
  viewMode: ViewMode;
  onClose: () => void;
  onTour: () => void;
  unseenRelease: boolean;
}) {
  const row = 'flex min-h-[56px] w-full items-center gap-[12px] border-b border-line py-[6px] text-left text-body font-medium text-ink last:border-0';
  const pages = [
    { label: 'Change my setup', icon: Target, href: CHANGE_SETUP_HREF, group: 'research' },
    { label: 'Account', icon: User, href: '/account', group: 'desk' },
    { label: 'Your activity', icon: Activity, href: '/usage', group: 'discover' },
    { label: "What's new", icon: Sparkles, href: '/whats-new', group: 'learn' },
  ] as const;
  return (
    <Sheet open title="Not signed in" onClose={onClose}>
      <div className="mb-[4px]"><ViewModeToggle mode={viewMode} /></div>
      <div role="menu" aria-label="Account menu">
        <button type="button" className={row} role="menuitem" data-testid="take-the-tour" onClick={onTour}>
          <IconTile icon={Play} group="learn" row />
          <span className="flex-1">Take the tour</span>
          <ChevronRight size={16} aria-hidden className="text-ink-3" />
        </button>
        {pages.map(({ label, icon, href, group }) => (
          <Link href={href} key={href} role="menuitem" className={row} onClick={onClose}>
            <IconTile icon={icon} group={group} row />
            <span className="flex-1">{label}</span>
            {unseenRelease && href === '/whats-new' && (
              <span data-testid="unseen-release-row-dot" className="h-2 w-2 rounded-full bg-accent" aria-hidden />
            )}
            <ChevronRight size={16} aria-hidden className="text-ink-3" />
          </Link>
        ))}
      </div>
      <div className="mt-[12px] grid gap-[8px]">
        <Action block href="/auth/signup">Create account</Action>
        <Action block quiet href="/auth/login">Sign in</Action>
      </div>
    </Sheet>
  );
}
