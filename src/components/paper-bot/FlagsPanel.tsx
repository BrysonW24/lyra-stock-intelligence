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

interface FlagsPanelProps {
  flags: Flag[];
  channels: string[];
}

/** The practice account's own alerts, newest first. There is no switch: nothing here can be turned off, so none is offered. */
export function FlagsPanel({ flags, channels }: FlagsPanelProps) {
  return (
    <div className="terminal-panel rounded-panel p-3">
      {/* What is listed, and where else it goes. A price move is not promised: with an account none is raised. */}
      <p className="mb-2 text-xs text-ink-2">Orders waiting for you, fills, and orders the risk check stopped.</p>
      {channels.length > 0 && <p className="mb-2 text-xs text-ink-2">Also sent to {channels.map((name) => name.replace(/^./, (first) => first.toUpperCase())).join(' and ')}.</p>}

      {/* Flags feed */}
      {flags.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-cell border border-dashed border-line py-5 text-center">
          <Bell aria-hidden size={16} className="text-ink-dim/80" />
          <p className="text-xs text-ink-dim">No alerts to show.</p>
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
