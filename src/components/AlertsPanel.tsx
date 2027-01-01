'use client';

import { BellOff, Moon, Rss, Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MenuLine, MenuRow } from '@/components/BarMenu';
import { Action } from '@/components/ScreenKit';
import { Chips, SwitchRow } from '@/components/ScreenKitForms';
import { useAlertPrefs } from '@/lib/alert-prefs';
import { alertsHead, mutedUntilWords, type AlertsDoes, type AlertsRead } from '@/lib/alerts-head';
import { alertsChoicePatch } from '@/lib/alerts-control';
import { isSupabaseConfigured } from '@/lib/supabase/client';

const MINUTE = 60_000;
const MUTES = [
  { value: '15', label: '15 minutes' },
  { value: '60', label: '1 hour' },
  { value: '240', label: '4 hours' },
  { value: 'on', label: 'Until I turn it back on' },
] as const;

const DOES: Record<AlertsDoes, string> = {
  'sign-in': 'Sign in',
  retry: 'Try again',
  unmute: 'Unmute',
  'turn-on': 'Turn on',
  'turn-back-on': 'Turn back on',
  settings: 'Notification settings',
};

/**
 * What reaches the reader, and the ways to hold it back: under the bell, and one step into a phone's menu
 * (mockups/top-bar-v3.html). It says the state first. Quiet hours is a switch and the mutes fold into one row.
 *
 * Every press saves the setting its old button did. The switch saves quiet hours alone, so it never starts alerts
 * about a stock, and a timed mute keeps running. While alerts are muted with no end, Mute is not a row: the button at
 * the top is the one way out of it.
 */
export function AlertsPanel({ read, onRetry, onLeave, news = false }: {
  read: AlertsRead;
  onRetry: () => void;
  /** A row that opens a page closes the panel. */
  onLeave: () => void;
  /** Latest news sits here under the bell. A phone has it in the menu, one step back. */
  news?: boolean;
}) {
  const { prefs, update, muteFor, now, tempMuted } = useAlertPrefs();
  const [choosing, setChoosing] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const mutes = useRef<HTMLDivElement>(null);
  const justMuted = useRef(false);
  const solo = !isSupabaseConfigured();
  const head = alertsHead({ solo, read, prefs, now });
  // Quiet hours and mutes are the account's, so they wait for its answer. Solo sends nothing to hold back.
  const settings = !solo && read === 'ok';
  const muted = prefs.mode === 'muted';
  // A visitor signs in first, and Solo has no alerts to set. The button above is this row when alerts are switched off.
  const toSettings = !solo && read !== 'signed-out' && head.does !== 'settings';

  // Quiet hours have their own switch here, so turning alerts on leaves them as they were.
  const turnOn = () => update({ mode: alertsChoicePatch('on', prefs).mode });
  const does: Record<AlertsDoes, { href: string } | { onClick: () => void }> = {
    'sign-in': { href: '/auth/login' },
    settings: { href: '/account/notifications' },
    retry: { onClick: onRetry },
    unmute: { onClick: () => update({ mutedUntil: null }) },
    'turn-on': { onClick: turnOn },
    'turn-back-on': { onClick: turnOn },
  };
  const next = head.does ? does[head.does] : null;

  // Muted with no end takes the Mute row away with it, so the focus goes to the button that undoes it.
  useEffect(() => {
    if (muted && justMuted.current) top.current?.querySelector('button')?.focus();
    justMuted.current = false;
  }, [muted]);

  const mute = (choice: (typeof MUTES)[number]['value']) => {
    setChoosing(false);
    if (choice === 'on') {
      justMuted.current = true;
      update(alertsChoicePatch('muted', prefs));
      return;
    }
    muteFor(Number(choice) * MINUTE);
    // The choices are gone, so the focus goes back to the row they came from.
    mutes.current?.querySelector('button')?.focus();
  };

  return (
    <div data-alerts-panel>
      {/* Two lines of room, so a state with one line does not move the rows under it. */}
      <div ref={top} className="min-h-[72px] px-[12px] pb-[12px] pt-[8px]">
        <p role="status" className="text-sub text-ink-2">
          <b className="block text-title font-bold tracking-[-0.01em] text-ink">{head.word}</b>
          {head.lines.map((line) => <span key={line} className="block">{line}</span>)}
        </p>
        {head.does && next ? (
          <div className="mt-[8px]" onClick={'href' in next ? onLeave : undefined}>
            {'href' in next ? <Action quiet href={next.href}>{DOES[head.does]}</Action> : <Action quiet onClick={next.onClick}>{DOES[head.does]}</Action>}
          </div>
        ) : null}
      </div>
      {settings ? (
        <>
          <MenuLine />
          <ul className="px-[12px]">
            <SwitchRow
              name="Quiet hours" second={`${prefs.quietStart} to ${prefs.quietEnd}`} quiet={muted}
              mark={<Moon aria-hidden size={20} strokeWidth={1.75} className="shrink-0 text-ink-3" />}
              checked={prefs.quietHoursEnabled} onChange={(on) => update({ quietHoursEnabled: on })}
            />
          </ul>
          {muted ? null : (
            <div ref={mutes}>
              <MenuRow
                icon={BellOff} name={choosing ? 'Mute for' : 'Mute'} open={choosing} onClick={() => setChoosing((was) => !was)}
                value={choosing ? undefined : tempMuted ? `Until ${mutedUntilWords(prefs.mutedUntil!, now)}` : 'Off'}
              />
              {choosing ? (
                <div className="px-[12px] pb-[12px] pt-[4px]">
                  <Chips label="Mute for" value={null} onChange={mute} options={[...MUTES]} />
                </div>
              ) : null}
            </div>
          )}
        </>
      ) : null}
      {news || toSettings ? <MenuLine /> : null}
      {news ? <MenuRow icon={Rss} name="Latest news" href="/wire" onClick={onLeave} /> : null}
      {toSettings ? <MenuRow icon={Settings} name="Notification settings" href="/account/notifications" onClick={onLeave} /> : null}
    </div>
  );
}
