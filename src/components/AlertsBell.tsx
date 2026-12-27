'use client';

import { Bell, BellOff } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { AlertsPanel } from '@/components/AlertsPanel';
import { BarPanel, useClosesOutside, useOnPhone } from '@/components/BarMenu';
import { ICON } from '@/components/ScreenKit';
import { useAlertPrefs } from '@/lib/alert-prefs';
import { alertsHead } from '@/lib/alerts-head';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { useAccountAlerts } from '@/lib/use-account-alerts';

/**
 * The bell in the top bar: what reaches the reader (mockups/top-bar-v3.html). It carries no word or colour of its
 * own. It is crossed out while alerts are muted or off, and says its state to a screen reader; pressing it says it
 * to everyone. Until the account answers it is a plain bell, since this device's copy may be another account's.
 */
export function AlertsBell() {
  const [open, setOpen] = useState(false);
  const around = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClosesOutside(open, around, close);
  // A phone does not show the bell: there the account menu reads the account.
  const { read, retry, refresh } = useAccountAlerts(useOnPhone() === false);
  const { prefs, now } = useAlertPrefs();
  const solo = !isSupabaseConfigured();
  const { word, crossed } = alertsHead({ solo, read, prefs, now });
  const name = solo || read !== 'ok' ? 'Alerts' : word.startsWith('Alerts') ? word : `Alerts: ${word}`;
  const Icon = crossed ? BellOff : Bell;
  const press = () => {
    // Another device may have changed the alerts since the page opened, and the panel says what they are.
    if (!open) refresh();
    setOpen(!open);
  };
  return (
    <div className="relative" ref={around}>
      <button
        type="button" aria-label={name} title={name} aria-haspopup="dialog" aria-expanded={open} onClick={press}
        className="grid h-11 w-11 place-items-center rounded-control text-ink-2 transition hover:bg-well hover:text-ink aria-expanded:bg-blue-tint"
      >
        <Icon aria-hidden size={ICON.body} strokeWidth={ICON.stroke} />
      </button>
      {open ? <BarPanel label="Alerts"><AlertsPanel read={read} onRetry={retry} onLeave={close} news /></BarPanel> : null}
    </div>
  );
}
