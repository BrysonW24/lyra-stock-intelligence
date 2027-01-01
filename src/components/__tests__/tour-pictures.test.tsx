// @vitest-environment jsdom
/** The quick tour as onboarding-tour-v3.html draws it: three cards, each on a picture that is already on Home. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPEN_TOUR_EVENT, ProductTour, TOUR_REPLAY_KEY } from '@/components/ProductTour';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const said = () => [...document.querySelectorAll('#tour-step-body p')].map((line) => line.textContent);
const lit = () => document.querySelectorAll('[role="dialog"] .bg-blue').length;
const windowAt = () => {
  const at = document.querySelector<HTMLElement>('[data-tour-window]')?.style;
  return at ? [at.left, at.top, at.height] : null;
};

/** Home with its cards at these places on the screen. */
function Home({ busy = false, sample = false, empty = false }: { busy?: boolean; sample?: boolean; empty?: boolean }) {
  return (
    <>
      <div data-widget="book">
        {empty ? <p>Nothing added yet</p> : <section data-testid="card" data-home-portfolio aria-busy={busy || undefined} data-sample={sample || undefined} />}
      </div>
      <div data-testid="watch" data-widget="setups" />
      <nav data-testid="bar" data-phone-bar><a href="/ask" aria-label="Ask Lyra">Ask</a></nav>
    </>
  );
}
type At = { left: number; top: number; width: number; height: number };
const put = (element: Element, at: () => At) => { element.getBoundingClientRect = () => at() as DOMRect; };

describe('what each card says', () => {
  it('is one thing about one picture, with how far along it is', () => {
    render(<><Home /><ProductTour /></>);
    expect(screen.getByRole('heading', { name: 'This is Home' })).toBeTruthy();
    expect(said()).toEqual(['Your own return against the index comes first.']);
    expect(lit()).toBe(1);
    next();
    expect(screen.getByRole('heading', { name: 'Ones to watch' })).toBeTruthy();
    expect(said()).toEqual(['The score leads, with the price beside each name.', 'Tap a name for what is behind it.']);
    expect(lit()).toBe(2);
    next();
    expect(screen.getByRole('heading', { name: 'Ask anything' })).toBeTruthy();
    expect(said()).toEqual(['Every answer shows where it came from.']);
    expect(lit()).toBe(3);
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('points to the available action on a quiet day and offers recovery on a failed read', () => {
    const widget = (failed: boolean) => (
      <>
        <div data-widget="setups">
          {failed ? <div role="alert">Prices unavailable</div> : <section data-tour-quiet><a href="/radar">Open radar</a></section>}
        </div>
        <ProductTour />
      </>
    );
    const { rerender } = render(widget(false));
    next();
    expect(said()).toEqual(['When a name appears here, tap it to see why.', 'Open radar to see the full scan.']);
    rerender(widget(true));
    fireEvent(window, new Event('resize'));
    expect(said()).toEqual(['The list is unavailable.', 'Try again in a minute.']);
  });

  it('says a sample is one, over the sample', () => {
    render(<><Home sample /><ProductTour /></>);
    expect(said()).toEqual(['A sample for now.', 'Yours appears once you add a holding.']);
  });

  it('claims no return over a Home with nothing added', () => {
    render(<><Home empty /><ProductTour /></>);
    expect(said()).toEqual(['Your own return against the index comes first, once you add a holding.']);
  });
});

describe('when it opens', () => {
  it('waits while Home is being read, and opens once it is drawn', async () => {
    const page = render(<><Home busy /><ProductTour /></>);
    expect(screen.queryByRole('dialog')).toBeNull();
    page.rerender(<><Home /><ProductTour /></>);
    expect(await screen.findByRole('dialog', { name: 'Quick tour, 1 of 3' })).toBeTruthy();
  });

  it('keeps a request from another page until it has opened', async () => {
    store.set('lyra.tourSeen', 'true');
    store.set(TOUR_REPLAY_KEY, 'true');
    const page = render(<><Home busy /><ProductTour /></>);
    expect(store.get(TOUR_REPLAY_KEY)).toBe('true');
    page.rerender(<><Home /><ProductTour /></>);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(store.has(TOUR_REPLAY_KEY)).toBe(false);
  });

  it('stays away from a Home that did not load, and is still to come when it does', () => {
    const page = render(<ProductTour loaded={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.has('lyra.tourSeen')).toBe(false);
    page.rerender(<ProductTour loaded />);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('opens on a Home that did not load when the reader asks for it', () => {
    store.set('lyra.tourSeen', 'true');
    render(<ProductTour loaded={false} />);
    act(() => void window.dispatchEvent(new Event(OPEN_TOUR_EVENT)));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('where it stands', () => {
  /** A phone 800 tall, its tab bar from 736, and Ones to watch a screen further down Home. */
  function onAPhone() {
    let scrolled = 0;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrolled });
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(((where: ScrollToOptions) => { scrolled = where.top!; }) as typeof window.scrollTo);
    const by = vi.spyOn(window, 'scrollBy').mockImplementation(((where: ScrollToOptions) => { scrolled += where.top!; }) as typeof window.scrollBy);
    store.set('lyra.tourSeen', 'true');
    render(<><Home /><ProductTour /></>);
    put(screen.getByTestId('card'), () => ({ left: 16, top: 130 - scrolled, width: 343, height: 460 }));
    put(screen.getByTestId('watch'), () => ({ left: 16, top: 900 - scrolled, width: 343, height: 300 }));
    put(screen.getByTestId('bar'), () => ({ left: 0, top: 736, width: 375, height: 64 }));
    put(screen.getByRole('link', { name: 'Ask Lyra' }), () => ({ left: 250, top: 742, width: 60, height: 51 }));
    act(() => void window.dispatchEvent(new Event(OPEN_TOUR_EVENT)));
    return { by, to };
  }

  it('sits on the tab bar on a phone, with a window over the card it is about', () => {
    const { by } = onAPhone();
    expect(screen.getByRole('dialog').style.bottom).toBe('64px');
    expect(windowAt()).toEqual(['16px', '130px', '460px']);
    expect(by).not.toHaveBeenCalled();
  });

  it('brings Ones to watch into view, lights Ask where it is, and leaves Home where it was', () => {
    const { by, to } = onAPhone();
    next();
    expect(by).toHaveBeenCalledTimes(1);
    expect(windowAt()).toEqual(['16px', '12px', '300px']);
    next();
    expect(by).toHaveBeenCalledTimes(1);
    expect(windowAt()).toEqual(['250px', '742px', '51px']);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(to).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('dims all of Home when what a card is about is not on it', () => {
    render(<ProductTour />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(windowAt()).toBeNull();
  });
});
