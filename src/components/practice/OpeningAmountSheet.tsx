'use client';

import { useState, type FormEvent } from 'react';
import { Action, Notice } from '@/components/ScreenKit';
import { Sheet, TextField } from '@/components/ScreenKitForms';
import { OPENING, OPENING_REFUSED, readOpening } from '@/lib/trading/opening-amount';

/** Longer than the server's own 30 seconds (the route's `maxDuration`), so it never gives up on an amount still being saved. */
const WAIT_MS = 35_000;

/**
 * "What do you want to start with?" (mockups/pretend-trade), opened from Practice until the first pretend trade or
 * order. `onChanged` reads the account again, so the page behind shows the amount the server kept.
 */
export function OpeningAmountSheet({ open, startsWith, currency, onClose, onChanged }: {
  open: boolean;
  startsWith: number;
  currency: string;
  onClose: () => void;
  onChanged: (amount: number) => Promise<void> | void;
}) {
  return (
    <Sheet open={open} title={OPENING.title} onClose={onClose}>
      {open ? <OpeningAmountForm startsWith={startsWith} currency={currency} onChanged={onChanged} /> : null}
    </Sheet>
  );
}

function OpeningAmountForm({ startsWith, currency, onChanged }: { startsWith: number; currency: string; onChanged: (amount: number) => Promise<void> | void }) {
  const [text, setText] = useState(startsWith.toLocaleString('en-AU'));
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const amount = readOpening(text, currency);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (amount === null || saving) return;
    setSaving(true);
    setRefused(null);
    try {
      const response = await fetch('/api/trading/paper-account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startWith: amount }),
        signal: AbortSignal.timeout(WAIT_MS),
      });
      const answer = (await response.json()) as { ok?: boolean; reason?: string };
      if (answer.ok) await onChanged(amount);
      else setRefused(answer.reason ?? OPENING_REFUSED.unsure);
    } catch {
      setRefused(OPENING_REFUSED.unsure);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="grid gap-[12px]">
      <div className="text-sub text-ink-2">
        {OPENING.lines.map((line) => <p key={line}>{line}</p>)}
      </div>
      <TextField
        label={OPENING.label(currency)}
        value={text}
        onChange={setText}
        inputMode="numeric"
        input={{ autoComplete: 'off', enterKeyHint: 'done' }}
        hint={OPENING.fixed}
        error={text.trim() && amount === null ? OPENING.wrong(currency) : undefined}
      />
      {refused ? <Notice kind="trouble" headline={refused} /> : null}
      <Action block type="submit" disabled={amount === null || saving}>{saving ? 'Saving...' : OPENING.button(amount, currency)}</Action>
      <p className="text-center text-xs text-ink-3">{OPENING.foot}</p>
    </form>
  );
}
