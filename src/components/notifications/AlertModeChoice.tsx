'use client';

import { snoozeEndLabel } from '@/lib/alert-prefs';
import { ONLY_IMPORTANT, type AlertsChoice, type OnOrMuted } from '@/lib/alerts-control';
import { shortClock, type QuietHours } from '@/lib/preferences/schedule-settings';

import type { AlertStatus } from '@/lib/alert-status';
import { ListCard } from '@/components/ScreenKit';
import { Sentences } from '@/components/Sentences';
import { SwitchRow } from '@/components/ScreenKitForms';
import { SettingRow } from '@/components/notifications/SettingRow';

/**
 * Quiet hours in words, said once on this page. `sending` is whether anything can arrive at all: while it
 * cannot, the row says the hours and claims nothing about an alert. From and Until at the same time hold
 * nothing back (inQuietHours), so that reads as off.
 */
export function quietWords(quiet: QuietHours, sending: 'alerts' | 'briefs' | null): { value: string; second?: string } {
  if (!quiet.quietHoursEnabled || quiet.quietStart === quiet.quietEnd) return { value: 'Off' };
  const value = `${shortClock(quiet.quietStart)} to ${shortClock(quiet.quietEnd)}`;
  if (sending === 'briefs') return { value, second: 'Briefs are skipped in these hours' };
  if (sending === null) return { value };
  // "Until morning" only when that is when they end.
  const morning = quiet.quietEnd >= '04:00' && quiet.quietEnd < '12:00';
  return { value, second: `Alerts wait until ${morning ? 'morning' : shortClock(quiet.quietEnd)}` };
}

/** The Stock alerts switch: what is picked, what is saved, and what the reader is told about it. */
export interface StockAlertsChoice {
  /** On is ordinary alerts, off is briefs only. As picked, saved or not. */
  on: boolean;
  /** As saved, which is what is sent now. */
  saved: boolean;
  /** Briefs go to Telegram alone, so with none connected they have not started. */
  telegram: boolean;
  /** Off can be chosen again after On is saved. */
  canReturn: boolean;
  onChange: (on: boolean) => void;
}

/** Why the alert switches are grey, said beside them: Stock alerts is far above on a phone, and behind the More alerts sheet. */
export const NOTHING_SENT = 'Nothing here is sent while Stock alerts is off';

/**
 * The one line under Stock alerts, and the one place that says it is off. Until it is saved it says what Save does.
 * It never says a brief comes while the briefs are stopped. "Up to": the noon one is not sent at a weekend.
 */
export function stockAlertsLine({ on, saved, telegram, canReturn }: Omit<StockAlertsChoice, 'onChange'>, stopped: 'muted' | 'snoozed' | null, needsOptIn = false) {
  if (on !== saved) {
    // Save stops the alerts at once, so a reader with nowhere for a brief to go is told that first.
    if (!on) return telegram ? 'Press Save to get briefs in place of stock alerts' : 'Press Save to stop stock alerts, but briefs wait until Telegram is connected';
    // Changing the delivery frequency cannot give consent for automatic alerts or lift a mute.
    if (stopped || needsOptIn) {
      const next = stopped === 'muted' ? 'Alerts will stay muted' : stopped === 'snoozed' ? 'Your snooze will continue' : 'Then turn on Alerts for stock alerts';
      return <Sentences plain headline="Press Save to stop your briefs." lines={canReturn ? [next] : [next + '.', 'You cannot turn briefs back on here yet']} />;
    }
    if (canReturn) return 'Press Save to get stock alerts in place of briefs';
    return <Sentences plain headline="Press Save to stop your briefs and get stock alerts." lines={['You cannot turn briefs back on here yet']} />;
  }
  if (on) return 'Turn off for up to three briefs a day instead';
  if (stopped) return stopped === 'muted' ? 'Briefs only, once Alerts is on' : 'Briefs only, once the snooze ends';
  return telegram ? 'You get up to three briefs a day instead' : 'Your briefs start once Telegram is connected';
}

/**
 * Two rows, as account-notifications-b-v3.html draws them: Alerts with its switch, and Quiet hours, which opens Message
 * times. Off is the account's Muted. The switch preserves a timed snooze and never changes the hours. Stock alerts is the
 * third (account-notifications-briefs-only.html), where the account has that choice. It waits for Save; Alerts does not.
 */
export function AlertModeChoice({
  choice,
  snoozedUntil,
  busy,
  onChoose,
  status,
  quiet,
  stock,
}: {
  /** What the account holds. Quiet hours is on here: alerts are on, and the row under it says when they wait. */
  choice: AlertsChoice | null;
  /** The saved quiet hours. Left out, their row is not drawn. */
  quiet?: QuietHours;
  /** Left out, the account has no such choice and no row is drawn. */
  stock?: StockAlertsChoice;
  /**
   * The shared word (src/lib/alert-status.ts). An account whose alerts switch is off sends no stock alert whatever the
   * choice, so the switch is grey and its line says where they are turned on again. Under briefs only the choice still
   * applies to the briefs (send-edition reads the mute and quiet hours), and Stock alerts says what comes.
   */
  status?: AlertStatus;
  /** When a running snooze ends. A choice leaves it running. */
  snoozedUntil?: string | null;
  busy: boolean;
  onChoose: (choice: OnOrMuted) => void;
}) {
  const snoozeEnds = snoozedUntil ? snoozeEndLabel(snoozedUntil) : null;
  const muted = choice === 'muted';
  const briefsOnly = status?.briefsOnly === true;
  const held = !briefsOnly && status?.word === 'Alerts off' && !muted && !snoozeEnds;
  // Briefs come to an account that never chose, so there the switch is on until it is muted.
  const on = !muted && (choice !== null || briefsOnly);
  const sending = !on || held || snoozeEnds ? null : briefsOnly ? 'briefs' : 'alerts';
  const second = muted
    ? briefsOnly ? 'Muted, and your briefs are stopped too' : 'Muted until you turn them on'
    : snoozeEnds
      ? `Snoozed until ${snoozeEnds}${briefsOnly ? ', with no briefs until then' : ''}`
      : briefsOnly
        ? 'Scheduled briefs, no stock alerts'
        : held
        // Beside a Stock alerts switch that is on, the one that is off goes by its own name.
        ? stock ? 'Instant alerts are off in More alerts' : 'Stock alerts are off in More alerts'
        : on ? undefined : 'Levels you set still arrive';
  return (
    <ListCard label="Alerts">
      <SwitchRow name="Alerts" second={second} checked={on} quiet={sending === null} disabled={busy} onChange={(next) => onChoose(next ? 'on' : 'muted')} />
      {quiet ? <SettingRow name="Quiet hours" {...quietWords(quiet, sending)} href="/account/schedule" /> : null}
      {stock ? (
        <SwitchRow name="Stock alerts" second={stockAlertsLine(stock, muted ? 'muted' : snoozeEnds ? 'snoozed' : null, choice === null)} checked={stock.on}
          quiet={muted || Boolean(snoozeEnds) || held} disabled={busy} onChange={stock.onChange} />
      ) : null}
    </ListCard>
  );
}

/** The first switch in the More alerts sheet. It waits while alerts are muted. */
export function ImportantAlerts({ important, muted, quiet, busy, onImportant }: {
  important: boolean;
  muted: boolean;
  /** Stock alerts is off, so it changes nothing just now. */
  quiet?: boolean;
  busy: boolean;
  onImportant: (on: boolean) => void;
}) {
  return <SwitchRow name={ONLY_IMPORTANT.label} second={ONLY_IMPORTANT.line} checked={important} onChange={onImportant} quiet={quiet} disabled={busy || muted} />;
}
