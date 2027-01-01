import type { ReactNode } from 'react';
import { PlaceKey } from '@/components/places/PlaceMark';
import type { PlacesRead } from '@/components/places/usePlaces';
import { PLACE_TITLE } from '@/components/places/words';
import { Notice } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { TryAgain } from '@/components/TryAgain';
import { HORIZON, TOO_EARLY } from '@/components/tickers/evidence-words';
import { HORIZONS } from '@/lib/research/horizons';
import { panelClass } from '@/lib/ui';

const CHOICES = HORIZONS.map((value) => ({ value, label: HORIZON[value].choice }));

/** The three horizons. One choice, kept for the account and used on Signal Radar, Ones to watch and Compare names. */
export function HorizonSwitch({ read }: { read: PlacesRead }) {
  return (
    <>
      <Segmented label="How far ahead" value={read.view} onChange={read.choose} options={CHOICES} />
      {read.unsaved ? <p role="status" className="text-small text-ink-2">This choice was not saved.</p> : null}
    </>
  );
}

/** The places did not load. What the same screen does show is still there, and it says so. */
export function PlacesFailed({ kept = 'The names and prices are still here.' }: { kept?: string }) {
  return (
    <div data-places-failed className="grid gap-[12px]">
      <Notice kind="trouble" headline="The places did not load" lines={[kept]} />
      <TryAgain />
    </div>
  );
}

/** The card over a list: its name, the switch, what it does, and what the squares mean. `lines` are its words, one sentence each. */
export function PlaceSwitch({ read, lines = ['Nine kinds of evidence, weighed three ways.', `${TOO_EARLY}.`], children }: { read: PlacesRead; lines?: readonly string[]; children?: ReactNode }) {
  if (read.state === 'none') return null;
  if (read.state === 'failed') return <PlacesFailed />;
  return (
    <section aria-label={PLACE_TITLE} aria-busy={read.state === 'waiting' || undefined} data-place-switch className={`${panelClass} grid gap-[8px] p-[16px]`}>
      <h2 className="text-body font-[650] text-ink">{PLACE_TITLE}</h2>
      <div className="grid gap-[8px] xl:max-w-[360px]"><HorizonSwitch read={read} /></div>
      <div className="text-small text-ink-3">{lines.map((line) => <p key={line}>{line}</p>)}</div>
      {children}
      <PlaceKey />
    </section>
  );
}
