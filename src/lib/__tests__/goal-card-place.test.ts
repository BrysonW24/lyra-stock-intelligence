// @vitest-environment jsdom
/**
 * Where the goal card sits (first-goal-v3.html): right under Your portfolio, where the way to a first goal was.
 * On a laptop it runs across the page under the first row. A reader who arranged their own Home gets it there when
 * they save a first goal, and it is theirs to move after that.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { COMMAND_LAYOUT_KEY, OLD_DEFAULT_ORDER, addUnderBook, defaultLayout, loadCommandLayout, placeGoalCard, rowOverGoal, stacksThenRest } from '@/lib/command-layout';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

const GOAL = 'goal-cockpit';
/** Home's own order for a reader with a goal: the goal card second. */
const ORDER = ['book', GOAL, 'needs-you', 'setups', 'markets-tape', 'market-map', 'moved', 'watching', 'telegram', 'world', 'movers', 'new-this-week', 'themes-week', 'news-tape', 'coming-up', 'alerts', 'au-tape'];
const without = (ids: string[]) => ids.filter((id) => id !== GOAL);
const kept = () => JSON.parse(window.localStorage.getItem(COMMAND_LAYOUT_KEY) ?? 'null') as { order: string[]; hidden: string[]; seen: string[] } | null;
const keep = (layout: object) => window.localStorage.setItem(COMMAND_LAYOUT_KEY, JSON.stringify(layout));

beforeEach(() => installMemoryStorage());

describe('the goal card on a phone', () => {
  it('is second for a reader with a goal who has arranged nothing, and off for a reader with none', () => {
    const shown = (layout: { order: string[]; hidden: string[] }) => layout.order.filter((id) => !layout.hidden.includes(id));
    expect(shown(defaultLayout(ORDER, false, [GOAL])).slice(0, 3)).toEqual(['book', GOAL, 'needs-you']);
    expect(shown(defaultLayout(ORDER))).not.toContain(GOAL);
  });
});

describe('the goal card on a laptop', () => {
  it('runs across the page under the first row, and every other card stands as it would without it', () => {
    expect(rowOverGoal(ORDER)).toEqual(['book', 'needs-you']);
    const plain = stacksThenRest(without(ORDER), ORDER)!;
    expect(plain.stacks.lead).toEqual(['book', 'needs-you']);
    expect(stacksThenRest(ORDER, ORDER)).toEqual({ ...plain, stacks: { ...plain.stacks, top: [GOAL, ...plain.stacks.top] } });
  });

  it('goes under Your portfolio alone when nothing shares its row', () => {
    expect(rowOverGoal(['book', GOAL, 'markets-tape', 'setups'])).toEqual(['book']);
  });

  it('is drawn in the reader\u2019s own order anywhere else', () => {
    expect(rowOverGoal(['book', 'needs-you', GOAL])).toEqual([]);
    expect(rowOverGoal([GOAL, 'book', 'needs-you'])).toEqual([]);
    expect(rowOverGoal(without(ORDER))).toEqual([]);
    // Your portfolio is not in the first row here, so there is no row to run under.
    expect(rowOverGoal(['markets-tape', 'book', GOAL, 'watching'])).toEqual([]);
  });
});

describe('putting the goal card on Home', () => {
  it('goes right under Your portfolio, and first where that is off', () => {
    expect(addUnderBook({ order: ['book', 'needs-you', GOAL], hidden: [GOAL] }, GOAL)).toEqual({ order: ['book', GOAL, 'needs-you'], hidden: [] });
    expect(addUnderBook({ order: ['watching', 'book', 'markets-tape', GOAL], hidden: ['book', GOAL] }, GOAL)).toEqual({ order: [GOAL, 'watching', 'book', 'markets-tape'], hidden: ['book'] });
  });
});

describe('a first goal saved by a reader who arranged their own Home', () => {
  it('turns the goal card on under Your portfolio and leaves the rest as they had it', () => {
    keep({ order: ['watching', 'book', 'markets-tape', GOAL], hidden: [GOAL], seen: ['watching', 'book', 'markets-tape', GOAL], bookFirst: true });
    placeGoalCard();
    expect(kept()).toMatchObject({ order: ['watching', 'book', GOAL, 'markets-tape'], hidden: [] });
    expect(loadCommandLayout(['book', 'watching', 'markets-tape', GOAL])).toEqual({ order: ['watching', 'book', GOAL, 'markets-tape'], hidden: [] });
  });

  it('brings a card left at the foot up to that place', () => {
    keep({ order: ['book', 'watching', 'markets-tape', GOAL], hidden: [], seen: ['book', 'watching', 'markets-tape', GOAL], bookFirst: true });
    placeGoalCard();
    expect(kept()?.order).toEqual(['book', GOAL, 'watching', 'markets-tape']);
  });

  it('places a card this Home was saved before, and counts it as seen', () => {
    keep({ order: ['book', 'watching'], hidden: [], seen: ['book', 'watching'], bookFirst: true });
    placeGoalCard();
    expect(kept()).toMatchObject({ order: ['book', GOAL, 'watching'], hidden: [], seen: ['book', 'watching', GOAL] });
  });

  it('leaves a card the reader already has at the top where they put it', () => {
    for (const order of [[GOAL, 'book', 'watching'], ['book', GOAL, 'watching']]) {
      const layout = { order, hidden: [], seen: order, bookFirst: true };
      keep(layout);
      placeGoalCard();
      expect(kept()).toEqual(layout);
    }
  });

  it('saves nothing for a reader on Lyra\u2019s order, who gets the card with the goal', () => {
    placeGoalCard();
    expect(kept()).toBeNull();
    // The order of before 24 Dec, saved by opening Customise and moving nothing, is not a choice either.
    const on = ['markets-tape', 'book', 'needs-you', 'watching', 'telegram', 'setups', 'movers', 'news-tape', 'coming-up', 'alerts'];
    const old = { order: [...OLD_DEFAULT_ORDER], hidden: OLD_DEFAULT_ORDER.filter((id) => !on.includes(id)), seen: [...OLD_DEFAULT_ORDER] };
    keep(old);
    placeGoalCard();
    expect(kept()).toEqual(old);
  });
});
