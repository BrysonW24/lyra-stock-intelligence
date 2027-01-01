'use client';

import { useRef, useState } from 'react';
import { Check, Smartphone } from 'lucide-react';
import { forgetCardChats } from '@/components/chat/card-answers';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetOwner } from '@/lib/device-owner';
import { fillFromAccount } from '@/lib/own-from-account';
import { BrandLogo } from '@/components/BrandLogo';
import { Action, EmptyState, ICON, Notice } from '@/components/ScreenKit';
import { PageHeader, StepHeader } from '@/components/ScreenKitForms';
import { PIN_SCREEN } from '@/components/auth/frame';
import { PinBoxes } from '@/components/auth/PinBoxes';
import { OWN_PIN } from '@/components/forms/checks';
import { closeNewPin, linkIsSpent, plainPinError } from '@/lib/auth/pin-link';

const TEXT_LINK = 'inline-flex min-h-11 items-center justify-center px-3 text-sm font-semibold text-blue-info hover:underline';

/**
 * Choose a new PIN, step 3 of 3, and what follows (auth-forgot-pin-b-v3.html, frames 4, 5 and 9). `ready` is the
 * server's word that the emailed link was opened here and signed the reader in. The PIN is typed twice, each time in six drawn boxes over one real field. Signing
 * out other devices is offered once the PIN is saved, never done for the reader.
 */
export function NewPinForm({ ready, email }: { ready: boolean; /** Whose PIN it is, so the phone changes the one it saved. */ email?: string }) {
  const supabase = createSupabaseBrowserClient();
  const [open, setOpen] = useState(ready && Boolean(supabase));
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [problems, setProblems] = useState<{ pin?: string; again?: string }>({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [others, setOthers] = useState<'in' | 'working' | 'out' | 'failed'>('in');
  const box = useRef<HTMLFormElement>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const found: typeof problems = {};
    // A box that refused a suggested password keeps saying so until something is typed in it.
    if (pin.length < 6) found.pin = problems.pin === OWN_PIN ? OWN_PIN : 'Your PIN is 6 digits, numbers only.';
    if (!found.pin && again !== pin) found.again = again ? 'The two PINs are not the same.' : problems.again === OWN_PIN ? OWN_PIN : 'Type the PIN again.';
    setProblems(found);
    const first = found.pin ? 'pin' : found.again ? 'again' : null;
    if (first) {
      box.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (!supabase) return;
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pin });
      if (error && linkIsSpent(error.message)) {
        closeNewPin();
        setOpen(false);
      } else if (error) setProblems({ pin: plainPinError(error.message, 'save') });
      else {
        // The same as after sign in: this device is the account's from here.
        forgetOwner();
        void fillFromAccount();
        forgetCardChats();
        closeNewPin();
        setPin('');
        setAgain('');
        setDone(true);
      }
    } catch {
      setProblems({ pin: plainPinError('', 'save') });
    }
    setSaving(false);
  }

  async function signOutOthers() {
    if (!supabase) return;
    setOthers('working');
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      setOthers(error ? 'failed' : 'out');
    } catch {
      setOthers('failed');
    }
  }

  if (done) {
    const otherWords = { in: 'Still signed in', working: 'Signing them out', out: 'Signed out', failed: 'Not signed out, so try again' }[others];
    return (
      <div data-follows-text className={PIN_SCREEN}>
        <div role="status">
          <EmptyState icon={Check} line="Your PIN is changed" second="You are signed in" group="discover" />
        </div>
        <div className="flex min-h-11 items-center gap-3">
          <Smartphone aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
          <p className="min-w-0 flex-1">
            <b className="block text-base font-semibold text-ink">Other devices</b>
            <span role="status" className="block text-sm text-ink-2">{otherWords}</span>
          </p>
        </div>
        <div className="grid gap-2 pt-2">
          <Action block href="/">Go to Home</Action>
          {others !== 'out' && (
            <Action quiet block disabled={others === 'working'} onClick={() => void signOutOthers()}>
              Sign out other devices
            </Action>
          )}
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <div data-follows-text className={PIN_SCREEN}>
        <PageHeader large title="Choose a new PIN" backHref="/auth/login" mark={<BrandLogo size={32} />} />
        <Notice kind="caution" headline="That link did not work" lines={['It may have expired or been used.', 'Open it in the browser you asked for it in.']} />
        <div className="grid gap-2 pt-2">
          <Action block href="/auth/forgot-pin">Send a new link</Action>
          <Action quiet block href="/auth/login">Back to sign in</Action>
        </div>
      </div>
    );
  }

  return (
    <div data-follows-text className={PIN_SCREEN}>
      <PageHeader large title="Choose a new PIN" mark={<BrandLogo size={32} />} />
      <StepHeader step={3} of={3} label="Forgot your PIN" />
      <form ref={box} onSubmit={save} noValidate className="flex flex-col gap-3">
        {/* Not for the reader: with no email in the form, a phone cannot tell which saved sign-in the new PIN belongs to. */}
        {email ? <input type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden className="sr-only" /> : null}
        <PinBoxes
          label="New PIN"
          name="pin"
          show={show}
          hint="6 digits, numbers only"
          value={pin}
          onChange={(typed, madeUp) => { setPin(typed); setProblems((was) => ({ ...was, pin: madeUp ? OWN_PIN : undefined })); }}
          error={problems.pin}
        />
        <PinBoxes
          label="Type it again"
          name="again"
          show={show}
          value={again}
          onChange={(typed, madeUp) => {
            setAgain(typed);
            // A phone fills both boxes at once, so it is said once, under New PIN, unless a PIN is already there.
            setProblems((was) => ({ pin: madeUp && !pin ? OWN_PIN : was.pin, again: madeUp && pin ? OWN_PIN : undefined }));
          }}
          error={problems.again}
        />
        <div className="grid gap-2 pt-2">
          <Action type="submit" block disabled={saving}>
            {saving ? 'Saving' : 'Save PIN'}
          </Action>
          <button type="button" aria-pressed={show} className={TEXT_LINK} onClick={() => setShow((value) => !value)}>
            {show ? 'Hide the digits' : 'Show the digits'}
          </button>
        </div>
      </form>
    </div>
  );
}
