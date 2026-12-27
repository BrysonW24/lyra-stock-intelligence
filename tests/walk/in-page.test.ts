// @vitest-environment jsdom
/**
 * What counts as a press having worked, and where a thing that moves is touched. The browser's own part (does it stop, is
 * it covered) is proved by the made-up page in catches.walk.ts. jsdom draws nothing, so what is on top is given here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWatching, stopLearning, touchAsItPasses, whatHappened } from './in-page';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const belt = () => document.querySelector<HTMLElement>('#belt')!;

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '<div id="belt" style="overflow-x: hidden"><button data-walk="1">Dead</button></div><p id="out"></p>';
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('a press after a touch', () => {
  /** Learns, touches after `late` ms, lets go, and says what is put down to the press. */
  const after = async (touch: () => void, letGoAndPress: () => void, late = 0) => {
    await startWatching(null);
    await wait(late);
    touch();
    await wait(20);
    stopLearning();
    letGoAndPress();
    await wait(20);
    return whatHappened(1);
  };

  it('is not credited with the belt stopping and starting again, however late the finger lands', async () => {
    const hold = () => { belt().dataset.held = 'yes'; };
    const letGo = () => { delete belt().dataset.held; };
    expect(await after(hold, letGo)).toEqual([]);
    expect(await after(hold, letGo, 700)).toEqual([]);
  });

  it('is not credited with what the touch kept, nor with what letting go took away again', async () => {
    const hold = () => { localStorage.touched = '1'; localStorage.held = 'yes'; };
    expect(await after(hold, () => { delete localStorage.held; })).toEqual([]);
  });

  it('is credited with what it does itself, on the page or in what is kept', async () => {
    expect(await after(() => undefined, () => { document.querySelector('#out')!.textContent = 'Pressed'; })).not.toEqual([]);
    expect(await after(() => { localStorage.held = 'yes'; }, () => { localStorage.held = 'pressed'; })).toEqual(['stored something']);
    expect(await after(() => { localStorage.held = 'yes'; }, () => { localStorage.chosen = 'NVDA'; })).toEqual(['stored something']);
  });
});

describe('a press with no touch before it', () => {
  it('is watched as before: what moved while learning does not count, and what the press does counts', async () => {
    const learning = startWatching(30);
    belt().dataset.tick = '1';
    await learning;
    belt().dataset.tick = '2';
    await wait(10);
    expect(whatHappened(1)).toEqual([]);
    localStorage.saved = 'yes';
    expect(whatHappened(1)).toEqual(['stored something']);
    delete localStorage.saved;
    document.querySelector('#out')!.textContent = 'Pressed';
    await wait(10);
    expect(whatHappened(1)).not.toEqual([]);
  });

  it('counts what was taken away', async () => {
    localStorage.saved = 'yes';
    await startWatching(10);
    delete localStorage.saved;
    expect(whatHappened(1)).toEqual(['stored something']);
  });
});

describe('where a thing that moves is touched', () => {
  const touches: string[] = [];
  /** A tape with one lap of four seconds. `top` says what is on top at a moment of it. */
  const tape = (top: (clock: number) => Element | null) => {
    const clock = { currentTime: 0, effect: { target: belt(), getComputedTiming: () => ({ duration: 4_000 }) } };
    document.getAnimations = () => [clock as unknown as Animation];
    document.elementFromPoint = () => top(clock.currentTime);
    Element.prototype.scrollIntoView = () => undefined;
    touches.length = 0;
    document.onpointerdown = (event) => touches.push(`${event.pointerType} on ${(event.target as Element).textContent}`);
    return clock;
  };
  const button = () => document.querySelector('button')!;

  it('is touched at once when it is there to be touched, and only by a finger', () => {
    const clock = tape(() => button());
    expect(touchAsItPasses({ id: 1, finger: true })).toEqual({ x: 0, y: 0, left: 0, top: 0 });
    expect(touches).toEqual(['touch on Dead']);
    expect(clock.currentTime).toBe(0);
    expect(touchAsItPasses({ id: 1, finger: false })).not.toBeNull();
    expect(touches).toHaveLength(1);
  });

  it('is waited for until the tape brings it round', () => {
    const clock = tape((now) => (now >= 3_000 ? button() : belt()));
    expect(touchAsItPasses({ id: 1, finger: true })).not.toBeNull();
    expect(clock.currentTime).toBe(3_000);
    expect(touches).toHaveLength(1);
  });

  it('is never touched when something is always over it, or it never comes round', () => {
    for (const top of [() => document.querySelector('#out'), () => belt(), () => null]) {
      const clock = tape(top);
      expect(touchAsItPasses({ id: 1, finger: true })).toBeNull();
      expect(clock.currentTime).toBe(4_000);
      expect(touches).toEqual([]);
    }
  });

  it('does not keep a cut-off row where only a browser could have scrolled it', () => {
    belt().scrollLeft = 300;
    let at = -1;
    tape(() => { at = belt().scrollLeft; return button(); });
    touchAsItPasses({ id: 1, finger: true });
    expect(at).toBe(0);
  });
});
