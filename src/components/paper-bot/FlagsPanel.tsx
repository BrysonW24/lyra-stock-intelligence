'use client';

import { Bell } from 'lucide-react';
import { clockTime } from '@/lib/format';
import type { Flag } from './paper-bot-types';

/*
 * Severity dots. The old orange warn (#ff8a5c) has no token; warn collapses into the accent
 * (caution) family at reduced intensity so status colours stay semantic (P3 ruling).
 */
const FLAG_DOT: Record<string, string> = {
  action: 'bg-accent',
  good: 'bg-positive',
  warn: 'bg-accent/70',
  info: 'bg-ink-3',
};

/** When an alert was raised, on the reader's own clock: "At 3:42 pm", or "On 24 Dec at 3:42 pm" on another day. */
const raisedAt = (iso: string) => (Number.isFinite(Date.parse(iso)) ? clockTime(iso).replace(/^./, (first) => first.toUpperCase()) : 'Time not known');

/** The alerts, or why there are none to list: not read yet, a read that failed, or nobody signed in to have any. */
export type Alerts = Flag[] | 'checking' | 'failed' | 'signed-out';

const UNREAD_WORDS = {
  checking: ['Checking', 'Reading your alerts.'],
  failed: ['Did not load', 'Your alerts did not load.'],
  'signed-out': ['Sign in to see them', 'Sign in to see your alerts.'],
} as const;

/** The most one read hands over (the alerts route), so a full list is not called the whole of it. */
const MOST = 20;

/** The row's own line while it is closed. A list that was not read is never said to be empty. */
export function alertsLine(flags: Alerts): string {
  if (typeof flags === 'string') return UNREAD_WORDS[flags][0];
  if (flags.length === 0) return 'None to show';
  return flags.length >= MOST ? `Newest ${MOST} alerts` : flags.length === 1 ? '1 alert' : `${flags.length} alerts`;
}

interface FlagsPanelProps {
  flags: Alerts;
  channels: string[];
}

/** The practice account's own alerts, newest first. There is no switch: nothing here can be turned off, so none is offered. */
export function FlagsPanel({ flags, channels }: FlagsPanelProps) {
  return (
    <div className="terminal-panel rounded-panel p-3">
      {/* Where else they go. A price move is not promised: with an account none is raised. */}
      <p className="mb-2 text-xs text-ink-2">What Lyra flagged in this account, such as an order waiting or a fill.</p>
      {channels.length > 0 && <p className="mb-2 text-xs text-ink-2">Also sent to {channels.map((name) => name.replace(/^./, (first) => first.toUpperCase())).join(' and ')}.</p>}

      {/* Flags feed */}
      {typeof flags === 'string' || flags.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-cell border border-dashed border-line py-5 text-center">
          <Bell aria-hidden size={16} className="text-ink-dim/80" />
          <p className="text-xs text-ink-dim">{typeof flags === 'string' ? UNREAD_WORDS[flags][1] : 'No alerts to show.'}</p>
        </div>
      ) : (
        <ul className="space-y-1">
          {flags.map((f) => (
            <li key={f.id} className={`flex items-start gap-2 rounded-cell border px-2.5 py-1.5 ${
              f.severity === 'action' ? 'border-accent-border/60 bg-accent-tint/60' :
              f.severity === 'good' ? 'border-positive/40 bg-positive-tint/80' :
              f.severity === 'warn' ? 'border-accent-border/40 bg-accent-tint/40' :
              'border-line bg-well'
            }`}>
              <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${FLAG_DOT[f.severity] ?? FLAG_DOT.info}`} />
              <span className="flex-1 text-xs leading-snug text-ink-2">
                {f.message}
                <span data-alert-time className="block text-ink-3">{raisedAt(f.createdAt)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
