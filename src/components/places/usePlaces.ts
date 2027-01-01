import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { FIRST_VIEW } from '@/lib/preferences/place-view';
import { devicePlaceView, savePlaceView } from '@/lib/preferences/place-view-save';
import type { Horizon } from '@/lib/research/horizons';
import type { Places } from '@/lib/research/places';

/** What the reader pressed since this tab was opened. It outranks the kept choice, which a page read earlier can still carry. */
let pressed: { view: Horizon; /** The save did not work. */ unsaved: boolean } | null = null;
const watching = new Set<() => void>();
const press = (next: typeof pressed) => {
  pressed = next;
  watching.forEach((tell) => tell());
};
const watch = (tell: () => void) => {
  watching.add(tell);
  return () => void watching.delete(tell);
};

export function forgetPressedForTests(): void {
  pressed = null;
}

export interface PlacesRead {
  /** `none`: this copy of Lyra has no places to show. `waiting`: they are still being read. `failed`: they did not load. */
  state: 'none' | 'waiting' | 'failed' | 'ready';
  places: Places | null;
  view: Horizon;
  choose: (view: Horizon) => void;
  unsaved: boolean;
}

/** The places a page did not wait for, and the one horizon that Signal Radar, Ones to watch and Compare names all show. */
export function usePlaces(coming: Promise<Places | null> | undefined): PlacesRead {
  const [read, setRead] = useState<{ of: typeof coming; places: Places | null } | null>(null);
  useEffect(() => {
    if (!coming) return undefined;
    let here = true;
    const arrive = (places: Places | null) => { if (here) setRead({ of: coming, places }); };
    coming.then(arrive, () => arrive(null));
    return () => { here = false; };
  }, [coming]);
  const [device, setDevice] = useState<Horizon | null>(null);
  useEffect(() => setDevice(devicePlaceView()), []);
  const now = useSyncExternalStore(watch, () => pressed, () => null);
  const choose = useCallback((view: Horizon) => {
    press({ view, unsaved: false });
    void savePlaceView(view).then((saved) => {
      if (!saved && pressed?.view === view) press({ view, unsaved: true });
    });
  }, []);
  const arrived = coming && read?.of === coming ? read : null;
  const places = arrived?.places ?? null;
  return {
    state: !coming ? 'none' : !arrived ? 'waiting' : places ? 'ready' : 'failed',
    places,
    view: now?.view ?? places?.view ?? device ?? FIRST_VIEW,
    choose,
    unsaved: now?.unsaved ?? false,
  };
}
