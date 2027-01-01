'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { forgetCardChats } from '@/components/chat/card-answers';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetOwner } from '@/lib/device-owner';
import { CircleAlert, Mail } from 'lucide-react';
import { JoinLayout } from '@/components/onboarding/JoinLayout';
import { WhatYouGet } from '@/components/onboarding/WhatYouGet';
import { emailProblem, madeUpPassword, OWN_PIN } from '@/components/forms/checks';
import { BrandLogo } from '@/components/BrandLogo';
import { PIN_SCREEN } from '@/components/auth/frame';
import { SignInSample } from '@/components/auth/SignInSample';
import { SHORTEST_WAIT_MS, SignInWaiting, type Place, type SignInStage } from '@/components/auth/SignInWaiting';
import { Action, Notice } from '@/components/ScreenKit';
import { PageHeader, TextField } from '@/components/ScreenKitForms';
import { comeAlongWords } from '@/lib/come-along';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { loadLocalWatchlist } from '@/lib/local-watchlist';
import { keepForgotEmail } from '@/lib/auth/pin-link';
import { openSignedIn, takeSignInReturn } from '@/lib/auth/sign-in-return';

/** The service's own words for the common failures, as a sentence that says what to do. */
export function plainAuthError(message: string, mode: 'login' | 'signup'): string {
  const text = message.toLowerCase();
  if (text.includes('already registered') || text.includes('already been registered')) return 'That email already has an account. Sign in instead.';
  if (text.includes('invalid login') || text.includes('invalid credentials')) return 'That email and PIN do not match.';
  if (text.includes('email not confirmed')) return 'Confirm your email first: open the link we sent you, then sign in.';
  if (text.includes('rate limit') || text.includes('too many')) return 'Too many tries. Wait a minute and try again.';
  if (text.includes('password should be')) return 'Your PIN must be 6 digits.';
  return mode === 'signup' ? `We could not create the account: ${message}` : message;
}

/** What the sign-in library calls a try whose connection was lost. */
const LOST = { name: 'AuthRetryableFetchError', message: '', status: 0 };
/** The email and PIN got no answer: the connection was lost, or the sign-in service is down. */
const noAnswer = ({ name, status = 0 }: { name?: string; status?: number }): boolean => name === LOST.name || name === 'AuthUnknownError' || status >= 500;

/**
 * Simple, founder-friendly auth: first name, last name, email and a 6-digit PIN.
 * The PIN is the account secret (mapped to the Supabase password, which needs ≥6 chars).
 * In Solo (no Supabase configured) there are no accounts, so no form is drawn: one button goes on
 * to onboarding, which Solo's middleware allows and which sets the onboarded cookie.
 */
export function AuthForm({ mode, linkProblem }: { mode: 'login' | 'signup'; /** A confirmation link that failed: a headline, then further lines. */ linkProblem?: string[] }) {
  const supabase = createSupabaseBrowserClient();
  const demo = !supabase;

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  // What the account service said, kept under the box it belongs to.
  const [error, setError] = useState<{ box: 'email' | 'pin'; text: string } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [showLinkProblem, setShowLinkProblem] = useState(Boolean(linkProblem));
  const [loading, setLoading] = useState(false);
  // Sign in, from the press until the next page shows. Null: the form waits for the reader.
  const [stage, setStage] = useState<SignInStage | null>(null);
  const [unanswered, setUnanswered] = useState(false);
  /** How many tries the waiting screen has seen: each gets the whole wait before it is called slow. */
  const [tries, setTries] = useState(0);
  /** Which try is the newest. An answer to an older one never takes the waiting screen down. */
  const newest = useRef(0);
  /** The newest try when Back last brought this page up. An answer to that one, or to any before it, is too late. */
  const left = useRef(0);
  const waiting = useRef(false);
  /** The mark beside the back arrow, and where its middle was as Sign in was pressed: the waiting screen's mark leaves from there. */
  const markAt = useRef<HTMLSpanElement>(null);
  const [from, setFrom] = useState<Place | null>(null);
  /** The page being opened, once the PIN was right. */
  const next = useRef<string | null>(null);
  /** Where the reader carries on when the form comes back. */
  const carryOn = useRef<string | null>(null);
  const [showPin, setShowPin] = useState(false);
  // Nothing is marked wrong before the first try; after it each sentence clears as its box is fixed.
  const [problems, setProblems] = useState<Partial<Record<'firstName' | 'lastName' | 'email' | 'pin', string>>>({});
  const form = useRef<HTMLFormElement>(null);
  const pinNote = useRef('');
  // look-around-v3.html, frame 7: what a visitor kept on this device comes along. Read after the first
  // paint, as the server cannot see the device.
  const [brought, setBrought] = useState<ReturnType<typeof comeAlongWords>>(null);
  useEffect(() => {
    if (mode === 'signup' && !demo) setBrought(comeAlongWords(loadLocalHoldings().length, loadLocalWatchlist().length));
  }, [mode, demo]);
  useEffect(() => {
    if (stage !== null || !carryOn.current) return;
    form.current?.querySelector<HTMLElement>(carryOn.current)?.focus();
    carryOn.current = null;
  }, [stage]);
  // Back from the next page can bring this one up whole, still waiting.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      left.current = newest.current += 1;
      next.current = null;
      waiting.current = false;
      setStage(null);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  function check(): typeof problems {
    const found: typeof problems = {};
    if (mode === 'signup' && !firstName.trim()) found.firstName = 'Type your first name.';
    if (mode === 'signup' && !lastName.trim()) found.lastName = 'Type your last name.';
    if (!email.trim()) found.email = 'Type your email, like name@example.com.';
    else if (emailProblem(email)) found.email = 'Type it like name@example.com.';
    if (pin.length < 6) found.pin = pinNote.current || 'Your PIN is 6 digits, numbers only.';
    return found;
  }

  /** The PIN was right. The next page settles what this browser holds for the account as it opens (PageOwnerGuard). */
  function open() {
    if (next.current) return;
    next.current = takeSignInReturn();
    forgetOwner();
    // A session that ran out was never signed out of, so its answers are cleared here too.
    forgetCardChats();
    // Back can show this form again, so the PIN does not stay in it.
    setPin('');
    setShowPin(false);
    setStage('opening');
    openSignedIn(next.current);
  }

  async function signIn() {
    if (!supabase) return;
    waiting.current = true;
    const mine = (newest.current += 1);
    const began = Date.now();
    const mark = markAt.current?.getBoundingClientRect();
    setFrom(mark ? { x: mark.left + mark.width / 2, y: mark.top + mark.height / 2 } : null);
    setTries((count) => count + 1);
    setStage('checking');
    const failed = await supabase.auth.signInWithPassword({ email, password: pin }).then(({ error: refused }) => refused, () => LOST);
    // The reader has come Back since this try was sent: its answer opens nothing and changes nothing.
    if (mine <= left.current) return;
    // A right PIN never waits for the picture.
    if (!failed) return open();
    if (mine !== newest.current || next.current) return;
    const early = SHORTEST_WAIT_MS - (Date.now() - began);
    if (early > 0) {
      await new Promise((done) => window.setTimeout(done, early));
      if (mine !== newest.current || next.current) return;
    }
    waiting.current = false;
    setStage(null);
    if (noAnswer(failed)) {
      carryOn.current = '[type="submit"]';
      setUnanswered(true);
    } else {
      carryOn.current = '[name="pin"]';
      setError({ box: 'pin', text: plainAuthError(failed.message, 'login') });
    }
  }

  /** From the waiting screen, once it has been slow: the same email and PIN again, or the same page. */
  function tryAgain() {
    if (next.current) {
      setTries((count) => count + 1);
      openSignedIn(next.current);
    } else void signIn();
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // A second press before the waiting screen is drawn sends nothing.
    if (waiting.current) return;
    setError(null);
    setUnanswered(false);
    setShowLinkProblem(false);

    const found = check();
    setProblems(found);
    const first = (['firstName', 'lastName', 'email', 'pin'] as const).find((name) => found[name]);
    if (first) {
      form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }

    // Solo draws no form, so nothing is submitted without the account service.
    if (!supabase) return;

    if (mode === 'login') return signIn();

    setLoading(true);
    const { error: signUpError } = await supabase.auth.signUp({
      email,
      password: pin,
      options: {
        data: {
          first_name: firstName,
          last_name: lastName,
          display_name: `${firstName} ${lastName}`.trim() || email.split('@')[0],
        },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (signUpError) {
      const text = plainAuthError(signUpError.message, 'signup');
      setError({ box: text.startsWith('That email') ? 'email' : 'pin', text });
    } else setSentTo(email);
    setLoading(false);
  }

  function changePin(typed: string) {
    // Only on joining. Someone who joined before this could have a PIN cut from a made-up password, and what their browser
    // saved is that password, so signing in cuts it the same way.
    const madeUp = mode === 'signup' && madeUpPassword(typed);
    const digits = madeUp ? '' : typed.replace(/\D/g, '').slice(0, 6);
    if (madeUp) pinNote.current = OWN_PIN;
    else pinNote.current = digits !== typed && /\D/.test(typed) ? 'Numbers only - 6 digits.' : '';
    setPin(digits);
    if (pinNote.current) setProblems((prev) => ({ ...prev, pin: pinNote.current }));
    else setProblems((prev) => ({ ...prev, pin: digits.length === 6 ? undefined : prev.pin }));
  }

  const signup = mode === 'signup';

  const typePin = (
    <TextField
      label={signup ? <>PIN<span className="sr-only"> (6 digits, numbers only)</span></> : <>PIN<span className="sr-only"> (6 digits)</span></>}
      type={showPin ? 'text' : 'password'}
      inputMode="numeric"
      placeholder="6 digits"
      value={pin}
      onChange={changePin}
      error={problems.pin ?? (error?.box === 'pin' ? error.text : undefined)}
      input={{ name: 'pin', autoComplete: signup ? 'new-password' : 'current-password', pattern: '[0-9]*' }}
      // Not in the render: a way to see what was typed is a reader need (row 422), so it stays.
      suffix={
        <button type="button" onClick={() => setShowPin((value) => !value)} aria-pressed={showPin} className="min-h-11 px-3 text-sm font-semibold text-ink-2">
          {showPin ? 'Hide' : 'Show'}
        </button>
      }
    />
  );
  const typeEmail = (
    <TextField
      label="Email"
      type="email"
      inputMode="email"
      placeholder="name@example.com"
      value={email}
      onChange={setEmail}
      error={problems.email ?? (error?.box === 'email' ? error.text : undefined)}
      // "username" is what ties the email to the PIN in the phone's own saved passwords, on joining and on signing in.
      input={{ name: 'email', autoComplete: 'username', autoCapitalize: 'none' }}
    />
  );
  /* Support answers how accounts work, a forgotten PIN included, and links to the privacy policy.
     The app's own How it works page needs a sign-in, so it cannot be the link here. */
  const how = (
    <Link href="/support" className="inline-block py-[calc((44px-1lh)/2)] -my-[calc((44px-1lh)/2)] text-blue-info hover:underline">
      How it works
    </Link>
  );
  /* sign-in-waiting-v3.html, frame 1: on Sign in the link has a line of its own at every width. Beside the sentence it broke in two.
     The drawing's 12px, 12px under the buttons: `text-xs` grows to 14 on a phone, where the sentence itself then took two lines. */
  const foot = signup ? (
    <p className="text-xs leading-relaxed text-ink-3">Your names and holdings stay private to you · {how}</p>
  ) : (
    <p className="-mt-[3px] text-small leading-[1.6] text-ink-3">
      Your names and holdings are kept with your account
      <br />
      {how}
    </p>
  );

  // join-in-five-v3.html, frames 1 and 2: the first two of the five joining screens. Setup goes on from the third.
  if (signup && !demo) {
    return (
      <div data-follows-text data-setup-column className="mx-auto w-full max-w-[430px] pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(10px,env(safe-area-inset-top))] lg:max-w-[1040px]">
        {sentTo ? (
          <JoinLayout key="sent" step={2} of={5} title="Check your email" onBack={() => setSentTo(null)} picture={<WhatYouGet />} laptopOnly>
            <Notice
              icon={Mail} headline="Tap the link we sent" lines={[`It went to ${sentTo}.`, 'It signs you in.']}
              facts={['Open it on this device, in this browser.', 'Not there in a minute? Look in junk.']}
            />
            <div className="grid gap-[8px]">
              <Action wide quiet href="/auth/login">I opened it somewhere else</Action>
              <p className="text-xs text-ink-3">Then you sign in with your PIN.</p>
              <Action wide quiet onClick={() => setSentTo(null)}>Use a different email</Action>
            </div>
          </JoinLayout>
        ) : (
          <JoinLayout key="account" step={1} of={5} title="Create your account" backHref="/welcome" picture={<WhatYouGet />} laptopOnly>
            {brought && <Notice headline={brought.headline} lines={[brought.line]} />}
            <form ref={form} onSubmit={handleSubmit} noValidate className="grid gap-[12px]">
              <div className="terminal-panel grid gap-[12px] rounded-panel p-4">
                <div data-stack className="grid grid-cols-2 items-start gap-2">
                  <TextField label="First name" value={firstName} onChange={setFirstName} error={problems.firstName} input={{ name: 'firstName', autoComplete: 'given-name', autoCapitalize: 'words' }} />
                  <TextField label="Last name" value={lastName} onChange={setLastName} error={problems.lastName} input={{ name: 'lastName', autoComplete: 'family-name', autoCapitalize: 'words' }} />
                </div>
                {typeEmail}
                {typePin}
              </div>
              <div className="grid gap-[8px]">
                <Action type="submit" wide disabled={loading}>{loading ? 'Working…' : 'Create account'}</Action>
                <Action quiet wide href="/auth/login">I have an account</Action>
              </div>
            </form>
            {foot}
          </JoinLayout>
        )}
      </div>
    );
  }

  /** Sign in to an account: on a laptop a labelled sample sits beside the form. */
  const beside = !demo && !signup;
  // While the waiting screen is up the form is under it with everything typed, and cannot be reached.
  const column = (
    <div data-follows-text={beside ? undefined : ''} className={beside ? PIN_SCREEN : `${PIN_SCREEN} sm:my-auto`} inert={stage !== null}>
      {/* As the renders draw it: back and the mark in a row, the name on its own line at 34px. */}
      <PageHeader large title={signup ? 'Create your account' : 'Sign in'} backHref="/welcome" mark={<span ref={markAt} className="inline-flex"><BrandLogo size={32} /></span>} />

      {showLinkProblem && linkProblem && <Notice kind="caution" headline={linkProblem[0]} lines={linkProblem.slice(1)} />}
      {/* auth-sign-in-v3.html, frame 6. */}
      {unanswered && (
        <Notice kind="trouble" icon={CircleAlert} headline="Could not sign in just now." lines={['Your email and PIN were not checked.', 'Try again.']} />
      )}

      {/* Solo has no accounts, so it draws no boxes to fill in: the note, and the one way on. */}
      {demo ? (
        <>
          <Notice headline="Solo mode: there are no accounts here." lines={['Your watchlist, holdings and trade log stay in this browser.']} />
          <div className="grid gap-2 pt-2">
            <Action block href="/onboarding">Continue without an account</Action>
          </div>
        </>
      ) : (
        <form ref={form} onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
          {typeEmail}
          {typePin}
          {/* auth-sign-in-v3.html, frame 1: the buttons and the line under them follow the boxes, not the foot of the phone. */}
          <div className="grid gap-2 pt-2">
            {/* The renders' 52px buttons (.btn.block), the main one and the quiet one alike. */}
            <Action type="submit" block>Sign in</Action>
            {/* auth-forgot-pin-b-v3.html, frame 1. The email typed here goes with the reader, never in the address. */}
            <Link href="/auth/forgot-pin" onClick={() => keepForgotEmail(email)} className="inline-flex min-h-11 items-center justify-center px-3 text-sm font-semibold text-blue-info hover:underline">
              Forgot your PIN?
            </Link>
            <Action quiet block href="/auth/signup">Create an account</Action>
          </div>
        </form>
      )}

      {demo ? null : foot}
    </div>
  );
  if (!beside) return column;
  // auth-sign-in-v3.html, the laptop: the form on the left, and a labelled sample of what Lyra draws on the right.
  return (
    <div data-follows-text className="mx-auto flex w-full flex-1 flex-col sm:my-auto sm:flex-none lg:grid lg:max-w-[960px] lg:grid-cols-[2fr_3fr] lg:items-start lg:gap-[16px]">
      {column}
      <div className="hidden min-w-0 lg:block">
        <SignInSample />
      </div>
      <SignInWaiting stage={stage} tries={tries} from={from} onTryAgain={tryAgain} />
    </div>
  );
}
