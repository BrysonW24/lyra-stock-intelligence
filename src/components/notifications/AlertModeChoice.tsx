'use client';

import { Toggle } from '@/components/Toggle';
import { snoozeEndLabel } from '@/lib/alert-prefs';
import { ALERTS_CHOICES, ONLY_IMPORTANT, type AlertsChoice, type OnOrMuted } from '@/lib/alerts-control';
import { shortClock, type QuietHours } from '@/lib/preferences/schedule-settings';

import type { AlertStatus } from '@/lib/alert-status';
import { HeadlineFigure, PlainRow } from '@/components/ScreenKit';
import { ClockBar, ClockHours, QuietDot, quietParts } from '@/components/ScreenKitDay';
import { segmentClass, segmentedClass } from '@/components/ScreenKitForms';

/** The menu's own words, without Quiet hours: here that is the line under the two buttons. */
const ON_OR_MUTED = ALERTS_CHOICES.flatMap(({ value, label }) => (value === 'quiet-hours' ? [] : [{ value, label }]));

/**
 * Quiet hours in words, said once on this page. `sending` is whether anything can arrive at all: while it
 * cannot, the line says the hours and claims nothing about an alert. From and Until at the same time hold
 * nothing back (inQuietHours), so that reads as off.
 */
export function quietWords(quiet: QuietHours, sending: 'alerts' | 'briefs' | null): { name: string; second?: string } {
  if (!quiet.quietHoursEnabled || quiet.quietStart === quiet.quietEnd) {
    return { name: 'Quiet hours are off', second: sending === 'alerts' ? 'Alerts can come at any time' : undefined };
  }
  const name = `Quiet from ${shortClock(quiet.quietStart)} to ${shortClock(quiet.quietEnd)}`;
  if (sending === 'briefs') return { name, second: 'Briefs are skipped in these hours' };
  if (sending === null) return { name };
  // "Until morning" only when that is when they end.
  const morning = quiet.quietEnd >= '04:00' && quiet.quietEnd < '12:00';
  return { name, second: `Alerts wait until ${morning ? 'morning' : shortClock(quiet.quietEnd)}` };
}

/**
 * The answer first, as account-notifications-v3.html draws it: "Alerts are On", then On or Muted, then the day as one
 * strip with the quiet hours in grey, and one line that says them and opens Message times. It preserves a timed snooze
 * and never changes the hours.
 */
export function AlertModeChoice({
  choice,
  snoozedUntil,
  busy,
  onChoose,
  status,
  quiet,
}: {
  /** What the account menu would show. Quiet hours presses On here: alerts are on, and the line says when they wait. */
  choice: AlertsChoice | null;
  /** The saved quiet hours. Left out, the line is not drawn. */
  quiet?: QuietHours;
  /**
   * The shared word (src/lib/alert-status.ts). An account whose alerts switch is off sends no stock
   * alert whatever the choice, so no choice shows as pressed and the line names the switch that does.
   * Under briefs only the choice still applies to the briefs (send-edition reads the mute and quiet
   * hours), so it stays pressed and the line says it never starts stock alerts.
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
  const pressed = held ? null : choice === 'quiet-hours' ? 'on' : choice;
  const sending = muted || held || snoozeEnds ? null : briefsOnly ? 'briefs' : choice === null ? null : 'alerts';
  // The word at the top. Under briefs only On is still pressed, so the word is the state and not "Off".
  const word = muted ? 'Muted' : snoozeEnds ? 'Snoozed' : held ? 'Off' : briefsOnly ? 'Briefs only' : choice === null ? 'Not set' : 'On';
  const strip = quiet?.quietHoursEnabled ? { from: quiet.quietStart, to: quiet.quietEnd } : null;
  const hasQuiet = quietParts(strip).length > 0;
  // What the word leaves out, one sentence a line.
  const lines = briefsOnly && muted
    ? ['Your alerts are muted, and your scheduled briefs are stopped too.', 'Tap On to get your briefs again.']
    : briefsOnly && snoozeEnds
      ? [`Snoozed until ${snoozeEnds}.`, 'Your scheduled briefs are not sent until then.', 'Your choice here keeps the snooze.']
      : briefsOnly
        ? ['Your scheduled briefs arrive, with no alerts about a single stock.', 'On keeps your briefs coming, and does not start stock alerts.']
        : held
          ? ['Alerts about a single stock are switched off for your account.', 'Turn on Instant alerts in More alerts to get them again.']
          : snoozeEnds
            ? [`Snoozed until ${snoozeEnds}.`, 'Your choice here keeps the snooze.']
            : muted
              ? ['Tap On to turn them back on.']
              : choice === null
                ? ['Alerts about a single stock are off until you choose On.', 'Levels you set yourself still arrive.']
                : [];
  return (
    <section className={`terminal-panel rounded-panel px-4 pt-[16px] ${quiet ? '' : 'pb-[16px]'}`} aria-labelledby="alert-mode-heading">
      <h2 id="alert-mode-heading" className="sr-only">
        Alerts
      </h2>
      <HeadlineFigure label={word === 'Briefs only' ? 'Alerts' : 'Alerts are'} value={word} />
      <div role="group" aria-labelledby="alert-mode-heading" className={`mt-[8px] ${segmentedClass}`}>
        {ON_OR_MUTED.map((entry) => (
          <button
            key={entry.value}
            type="button"
            aria-pressed={pressed === entry.value}
            disabled={busy}
            onClick={() => onChoose(entry.value)}
            className={`${segmentClass(pressed === entry.value)} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-focus disabled:opacity-40`}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {lines.length > 0 && (
        <p className="mt-[12px] text-sm leading-relaxed text-ink-2">
          {lines.map((sentence) => (
            <span key={sentence} className="block">
              {sentence}
            </span>
          ))}
        </p>
      )}
      {hasQuiet ? (
        <div className="grid gap-[6px] pt-[16px]">
          <ClockBar quiet={strip} />
          <ClockHours />
        </div>
      ) : null}
      {/* The strip's words, said once. The row ends at the card's edge, as the rows of the cards under it do. */}
      {quiet && (
        <ul className={hasQuiet ? '' : 'mt-[12px] border-t border-line'}>
          <PlainRow {...quietWords(quiet, sending)} lead={hasQuiet ? <QuietDot /> : undefined} href="/account/schedule" chevron tall />
        </ul>
      )}
    </section>
  );
}

export function ImportantAlerts({ important, muted, busy, onImportant }: {
  important: boolean;
  muted: boolean;
  busy: boolean;
  onImportant: (on: boolean) => void;
}) {
  return (
    <li className="flex min-h-[52px] items-center justify-between gap-3 border-b border-line py-2">
      <span className="min-w-0">
        <span className="block text-body font-medium text-ink">{ONLY_IMPORTANT.label}</span>
        <span className="block text-xs text-ink-3">{ONLY_IMPORTANT.line}</span>
      </span>
      <Toggle checked={important} onChange={onImportant} label={ONLY_IMPORTANT.label} disabled={busy || muted} largeTarget onClassName="bg-blue" offClassName="bg-line-strong" />
    </li>
  );
}
