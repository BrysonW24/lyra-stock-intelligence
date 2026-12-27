'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { Action, Notice, Tag, kitChipClass, kitChipOnClass, kitLabelClass } from '@/components/ScreenKit';
import { MessagePreview } from '@/components/ScreenKitCards';
import { CheckDots } from '@/components/ScreenKitCharts';
import { PageHeader, Segmented, TextField } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import {
  DEFAULT_READ_TUNE,
  MAX_OTHER,
  MAX_READ_THEMES,
  READ_DETAILS,
  READ_THEMES,
  READ_TUNE_SENDS,
  READ_WHENS,
  pressTheme,
  readOrder,
  sameTune,
  type ReadDetail,
  type ReadTune,
} from '@/lib/preferences/read-tune';
import { loadReadTune, saveReadTune, type TuneHome, type TuneLoad } from '@/lib/preferences/read-tune-settings';
import { isSupabaseConfigured } from '@/lib/supabase/client';

/**
 * Your read, as telegram-tune-v3.html draws it: the read as an ordered list with a dot for each item a theme
 * may get, then the themes, a few words of the reader's own, how much, when, and Save. On a laptop the list
 * sits beside the choices with an example under it.
 *
 * It saves a choice and nothing more. No read is built from it yet (READ_TUNE_SENDS), so the list says so
 * where the drawing gives the next read's time.
 */

/** The first column on a phone is the list; on a laptop the choices come first. */
const COLUMNS = 'grid grid-cols-[minmax(0,1fr)] items-start gap-[12px] xl:grid-cols-2 xl:gap-x-[16px]';
const STACK = 'grid grid-cols-[minmax(0,1fr)] gap-[12px]';
const BAR = 'block rounded-control bg-well';

/** What the list under "Your next read" is, in a few words. */
function orderWords(tune: ReadTune, unsaved: boolean, failed: boolean): string {
  // The buttons still show what did not save, so the list says which choice it is.
  if (failed) return tune.themes.length === 0 ? 'The four tech themes, until your choice saves' : 'Your last saved choice';
  if (tune.themes.length === 0) return 'The four tech themes, until you pick';
  const what = tune.themes[0] === 'names' ? 'Only what you hold or watch' : 'In this order';
  return unsaved ? `${what}, once you save` : what;
}

/** Where the choice goes, and that nothing is built from it yet. */
const KEPT: Record<'account' | 'device' | 'signedOut', [string, string[]]> = {
  account: ['Lyra keeps your choice.', ['No read is built from it yet.']],
  device: ['Solo sends no messages.', ['Your choice is kept on this device.']],
  signedOut: ['No read is built from this yet.', []],
};

function NextRead({ tune, unsaved, failed, reader }: { tune: ReadTune; unsaved: boolean; failed: boolean; reader: keyof typeof KEPT }) {
  const [headline, lines] = KEPT[reader];
  return (
    <section aria-label="Your next read" className="terminal-panel rounded-panel px-4">
      <div className="-mx-4 flex items-start justify-between gap-3 px-[16px] pb-[4px] pt-[12px]">
        <h2 className="text-body font-[650] text-ink">Your next read</h2>
        {READ_TUNE_SENDS ? null : (
          <span className="shrink-0 whitespace-nowrap">
            <Tag kind="caution">Not in use yet</Tag>
          </span>
        )}
      </div>
      <p data-order-words className="pb-[6px] text-sub text-ink-2">{orderWords(tune, unsaved, failed)}</p>
      <ul>
        {readOrder(tune).map((row) => (
          <li key={row.id} className="flex min-h-[52px] items-center gap-3 border-t border-line py-1.5 first:border-t-0">
            {row.upTo === null ? null : <CheckDots passed={row.upTo} total={MAX_READ_THEMES} quiet />}
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold text-ink">{row.name}</span>
              {row.upTo === null ? null : <span className="block text-xs text-ink-3">{`Up to ${row.upTo} ${row.upTo === 1 ? 'item' : 'items'}`}</span>}
            </span>
          </li>
        ))}
      </ul>
      {READ_TUNE_SENDS ? null : (
        <p className="border-t border-line pb-[12px] pt-[10px] text-xs text-ink-3">
          <Sentences plain headline={headline} lines={lines} />
        </p>
      )}
    </section>
  );
}

/** A made-up read in the shape drawn, for a laptop, where there is room beside the choices. */
function ExampleRead({ detail }: { detail: ReadDetail }) {
  return (
    <div className="hidden gap-[8px] xl:grid">
      <p className={kitLabelClass}>What that read looks like</p>
      <MessagePreview label="Example read">
        <b className="font-semibold">☀️ Lyra morning read</b>
        {'\n'}A VPN flaw is being attacked now.{'\n\n'}
        <b className="font-semibold">🔐 Cybersecurity</b>
        {'\n'}• Northwind VPN flaw under active attack - Sample Security News, 4 sources
        {detail === 'paragraph' ? <span data-example-paragraph>{'\n'}The flaw lets a stranger in without a password, and the maker has a fix out.</span> : null}
        {'\n\n'}
        <b className="font-semibold">📊 Movers</b>
        {'\n'}🔺 CRWD US$412.30 (+4.2%){'\n'}🔻 FTNT US$96.10 (-3.1%){'\n\n'}
        <b className="font-semibold">🌎 Markets</b>
        {'\n'}Nasdaq 100 25,140 (-1.6%) · ASX 200 8,743 (+0.2%){'\n\n'}Research, not advice
      </MessagePreview>
      <p className="text-xs text-ink-3">An example for Cybersecurity, with made-up news and figures</p>
    </div>
  );
}

/** The page in outline while the saved choice is read, as the drawing's loading frame has it. */
function TunerOutline() {
  return (
    <div role="status" aria-busy="true" className={COLUMNS}>
      <span className="sr-only">Reading your choice</span>
      <div aria-hidden className="terminal-panel grid gap-[12px] rounded-panel p-[16px] xl:order-2">
        <span data-outline className={`${BAR} h-[16px] w-[40%]`} />
        {[0, 1, 2].map((bar) => <span key={bar} data-outline className={`${BAR} h-[28px]`} />)}
      </div>
      <div aria-hidden className={`${STACK} xl:order-1`}>
        {[0, 1, 2, 3].map((bar) => <span key={bar} data-outline className={`${BAR} h-[44px]`} />)}
      </div>
    </div>
  );
}

export function ReadTuner() {
  const accounts = isSupabaseConfigured();
  const [loaded, setLoaded] = useState<TuneLoad | null>(null);
  /** The choice last known to be kept, and the one on the screen. */
  const [kept, setKept] = useState<ReadTune>(DEFAULT_READ_TUNE);
  const [form, setForm] = useState<ReadTune>(DEFAULT_READ_TUNE);
  const [savedTo, setSavedTo] = useState<TuneHome | null>(null);
  const [saving, setSaving] = useState(false);
  /** How many saves have failed in a row. The notice shows while it is over nought. */
  const [failures, setFailures] = useState(0);
  /** The sign-in ended between opening the page and pressing Save. */
  const [endedOnSave, setEndedOnSave] = useState(false);
  const [full, setFull] = useState(false);
  const notice = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoaded(null);
    const result = await loadReadTune(accounts);
    if (result.status === 'ready') {
      setKept(result.tune);
      setForm(result.tune);
    }
    setLoaded(result);
  }, [accounts]);

  useEffect(() => {
    void load();
  }, [load]);

  // The notice is at the top, as drawn, and Save is at the foot: take the reader to it.
  useEffect(() => {
    if (failures > 0 || endedOnSave) notice.current?.focus();
  }, [failures, endedOnSave]);

  const change = (patch: Partial<ReadTune>) => {
    setFailures(0);
    setSavedTo(null);
    setFull(false);
    setForm((current) => ({ ...current, ...patch }));
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const result = await saveReadTune(form, accounts);
    setSaving(false);
    if (result.ok) {
      setKept(result.tune);
      setSavedTo(result.home);
      setFailures(0);
    } else if (result.signedOut) {
      setSavedTo(null);
      setFailures(0);
      setEndedOnSave(true);
    } else {
      setSavedTo(null);
      setFailures((count) => count + 1);
    }
  };

  const failed = failures > 0;
  const unsaved = !sameTune(form, kept);
  const signedOut = endedOnSave || (loaded?.status === 'ready' && loaded.signedOut);

  return (
    <div className="mx-auto max-w-xl space-y-[12px] xl:max-w-[1160px]">
      <PageHeader backHref="/account" title="Your read" sub="Pick up to three themes" />

      {loaded === null ? <TunerOutline /> : null}

      {loaded?.status === 'unavailable' ? (
        <>
          <Notice kind="trouble" icon={CircleAlert} headline="Your choice could not be read just now" lines={['Nothing is shown, so nothing you saved is written over.']} />
          <Action quiet wide onClick={() => void load()}>
            Try again
          </Action>
        </>
      ) : null}

      {signedOut ? (
        <div ref={notice} tabIndex={-1} className={`${STACK} outline-none`}>
          <Notice kind="caution" headline="Sign in to choose what your read covers" lines={['Nothing on this page is saved while you are signed out.']} />
          <Action quiet wide href="/auth/login">
            Sign in
          </Action>
        </div>
      ) : null}

      {failed ? (
        <div ref={notice} tabIndex={-1} className="outline-none">
          <Notice kind="trouble" icon={CircleAlert} headline="Your read did not save" lines={['Nothing changed.', 'What you picked is still here to try again.']} />
        </div>
      ) : null}

      {loaded?.status === 'ready' ? (
        <div className={COLUMNS}>
          <div className={`${STACK} xl:order-2`}>
            {/* After a failed save this is the choice that still stands, not the one that did not save. */}
            <NextRead tune={failed ? kept : form} unsaved={unsaved} failed={failed} reader={!accounts ? 'device' : signedOut ? 'signedOut' : 'account'} />
            {failed ? (
              <Action quiet wide onClick={() => void save()} disabled={saving}>
                {saving ? 'Saving...' : 'Try again'}
              </Action>
            ) : null}
            <ExampleRead detail={form.detail} />
          </div>

          {/* Signed out, every control is off: there is nowhere to keep the choice, and the notice above says so. */}
          <fieldset disabled={signedOut} className={`m-0 min-w-0 border-0 p-0 xl:order-1 ${STACK}`}>
            <legend className="sr-only">What your read is built around</legend>
            <div>
              <div role="group" aria-label="Themes" className="flex flex-wrap gap-2">
                {READ_THEMES.map((theme) => {
                  const on = form.themes.includes(theme.id);
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        const themes = pressTheme(form.themes, theme.id);
                        if (themes) change({ themes });
                        else setFull(true);
                      }}
                      className={`inline-flex min-h-11 items-center rounded-full px-4 text-sub disabled:cursor-not-allowed disabled:opacity-50 ${on ? kitChipOnClass : kitChipClass}`}
                    >
                      {theme.label}
                    </button>
                  );
                })}
              </div>
              <p role="status" data-most-themes className={full ? 'mt-[8px] text-sub text-ink-2' : 'sr-only'}>
                {full ? 'Three is the most, so take one off to add another' : ''}
              </p>
            </div>

            <TextField
              label="Something else"
              value={form.other}
              onChange={(other) => change({ other })}
              placeholder="A few words"
              hint="Lyra covers this only once it has a source for it"
              input={{ maxLength: MAX_OTHER, autoComplete: 'off' }}
            />

            <p className={kitLabelClass}>How much</p>
            <Segmented label="How much" value={form.detail} onChange={(detail) => change({ detail })} options={[...READ_DETAILS]} />
            <p className={kitLabelClass}>When</p>
            <Segmented label="When" value={form.when} onChange={(when) => change({ when })} options={[...READ_WHENS]} />

            <Action wide onClick={() => void save()} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </Action>
            <p role="status" data-saved-line className={savedTo && !unsaved ? 'text-sub text-positive' : 'sr-only'}>
              {savedTo && !unsaved ? (savedTo === 'account' ? 'Saved to your account.' : 'Saved on this device only.') : ''}
            </p>
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}
