// @vitest-environment jsdom
/** The saved list, through the functions the screens call: whose it is, and what a failed read or write leaves behind. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLocalCopy, saveProfile, DEFAULT_PROFILE } from '@/lib/account';
import { accountHere, forgetOwner } from '@/lib/device-owner';
import { hasEarlierList, isSaved, loadQueue, queueState, removeSaved, toggleSave, updateNote, type SavedItem } from '@/lib/research-queue';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

const PLAIN = 'lyra.researchQueue.v1';
const FIRST = { id: 'first', email: 'first@example.test' };
const SECOND = { id: 'second', email: 'second@example.test' };
type Person = typeof FIRST | null;

const signIn = (user: Person) => {
  document.cookie = 'sb-x-auth-token=; path=/; max-age=0';
  if (user) document.cookie = `sb-x-auth-token=base64-${Buffer.from(JSON.stringify({ access_token: 'a.b.c', user })).toString('base64url')}; path=/`;
};
/** A page opened by this person. */
const open = (user: Person) => {
  signIn(user);
  forgetOwner();
};
const item = (symbol: string, note?: string): SavedItem => ({ symbol, kind: 'ticker', savedAt: '2026-12-01T00:00:00Z', ...(note ? { note } : {}) });
const symbols = () => loadQueue().map((saved) => saved.symbol);
const copied = () => buildLocalCopy(window.localStorage).data[PLAIN] as SavedItem[] | undefined;
/** Storage that refuses to keep anything, as a full one does. */
const refuse = () => vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });

beforeEach(() => {
  installMemoryStorage();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
  open(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  open(null);
  vi.unstubAllEnvs();
});

describe('each person on a browser has their own saved list', () => {
  it('for two accounts and a visitor, in the list and in the copy they download', () => {
    open(FIRST);
    toggleSave(item('AAA', 'first words'));
    open(SECOND);
    expect([symbols(), copied(), isSaved('AAA')]).toEqual([[], undefined, false]);
    toggleSave(item('BBB', 'second words'));
    open(null);
    expect([symbols(), copied()]).toEqual([[], undefined]);
    toggleSave(item('CCC'));
    open(FIRST);
    expect(loadQueue()).toEqual([item('AAA', 'first words')]);
    expect(copied()).toEqual([item('AAA', 'first words')]);
    removeSaved('AAA');
    open(SECOND);
    expect(loadQueue()).toEqual([item('BBB', 'second words')]);
    open(null);
    expect(symbols()).toEqual(['CCC']);
  });

  it('a page left open reads and writes nothing once another account signs in', () => {
    open(FIRST);
    toggleSave(item('AAA', 'first words'));
    signIn(SECOND);
    expect([symbols(), queueState()]).toEqual([[], 'closed']);
    expect([toggleSave(item('BBB'), true), updateNote('AAA', 'changed'), removeSaved('AAA')]).toEqual([false, false, false]);
    open(SECOND);
    expect(symbols()).toEqual([]);
    open(FIRST);
    expect(loadQueue()).toEqual([item('AAA', 'first words')]);
  });

  it('Solo keeps its one list under the name it had', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    open(null);
    toggleSave(item('AAA'));
    expect(JSON.parse(window.localStorage.getItem(PLAIN)!)).toEqual([item('AAA')]);
    expect([symbols(), hasEarlierList()]).toEqual([['AAA'], false]);
  });
});

describe('a list saved before each account had its own', () => {
  const text = JSON.stringify([item('OLD', 'old words')]);
  /** The list as it was stored then, beside a profile that holds this email. */
  const earlier = (email?: string) => {
    window.localStorage.setItem(PLAIN, text);
    if (email) window.localStorage.setItem('lyra.account.profile', JSON.stringify({ ...DEFAULT_PROFILE, email }));
  };

  it('goes to the account it is shown to belong to, once', () => {
    earlier(FIRST.email);
    open(FIRST);
    expect(loadQueue()).toEqual([item('OLD', 'old words')]);
    expect(window.localStorage.getItem(PLAIN)).toBeNull();
    open(SECOND);
    expect([symbols(), hasEarlierList()]).toEqual([[], false]);
    open(FIRST);
    expect(symbols()).toEqual(['OLD']);
  });

  it('joins what that account saved since, and the newer save of a name stays', () => {
    earlier(FIRST.email);
    open(FIRST);
    loadQueue();
    updateNote('OLD', 'new words');
    toggleSave(item('AAA'));
    window.localStorage.setItem(PLAIN, JSON.stringify([item('OLD', 'old words'), item('MORE')]));
    expect(loadQueue().map((saved) => [saved.symbol, saved.note])).toEqual([['AAA', undefined], ['OLD', 'new words'], ['MORE', undefined]]);
  });

  it('goes to the one person here when no email was ever typed, on a browser the app has already sorted', () => {
    earlier();
    window.localStorage.setItem('lyra.device.earlier', 'several');
    window.localStorage.setItem('lyra.device.set-aside', '{}');
    window.localStorage.setItem('lyra.account.profile:first', JSON.stringify(DEFAULT_PROFILE));
    open(FIRST);
    expect([loadQueue(), hasEarlierList()]).toEqual([[item('OLD', 'old words')], false]);
    expect(window.localStorage.getItem(PLAIN)).toBeNull();
    open(SECOND);
    expect([symbols(), hasEarlierList()]).toEqual([[], false]);
  });

  it('waits for the first account here, even when a second one opens Saved before it', () => {
    earlier();
    open(FIRST);
    accountHere();
    open(SECOND);
    expect([symbols(), copied(), hasEarlierList()]).toEqual([[], undefined, true]);
    open(FIRST);
    expect(symbols()).toEqual(['OLD']);
  });

  it.each([
    ['settings of another account', 'lyra.account.profile:second', '{}'],
    ['a holding plan of another account', 'lyra.holding.plans:second', '[]'],
    ['a trade reason of another account', 'lyra.trade.reasons:second', '[]'],
    ['saved questions of another account', 'lyra.savedPrompts.v1:account:second', '[]'],
    ['saved names of another account', 'lyra.researchQueue.v1:account:second', '[]'],
    ['another account shown to own the earlier values', 'lyra.device.earlier', 'second'],
    ['earlier settings with another email', 'lyra.device.set-aside', JSON.stringify({ 'lyra.account.profile': JSON.stringify({ email: SECOND.email }) })],
    ['a value nobody can read', 'lyra.device.set-aside', '{broken'],
  ])('stays where it is, unseen, beside %s', (_what, key, value) => {
    earlier();
    window.localStorage.setItem(key, value);
    // And again on the next page, whatever the first one put away.
    for (let page = 0; page < 2; page++) {
      open(FIRST);
      expect([symbols(), copied(), hasEarlierList()]).toEqual([[], undefined, true]);
    }
    expect(window.localStorage.getItem(PLAIN)).toBe(text);
  });

  it.each([
    ['the profile is another account’s', SECOND.email, [FIRST]],
    ['another account came first', FIRST.email, [SECOND, FIRST]],
    ['nobody is signed in', FIRST.email, [null]],
  ])('is shown to nobody and left as it was when %s', (_why, email, people) => {
    earlier(email);
    for (const person of people) {
      open(person);
      expect([symbols(), copied(), hasEarlierList()]).toEqual([[], undefined, true]);
      toggleSave(item('AAA'), true);
      removeSaved('AAA');
    }
    expect(window.localStorage.getItem(PLAIN)).toBe(text);
  });

  it('is used where it is while there is no room for a copy, and then moved', () => {
    earlier(FIRST.email);
    open(FIRST);
    // The profile is brought along first, as any page does: only the list finds no room.
    saveProfile({ ...DEFAULT_PROFILE, email: FIRST.email });
    const full = refuse();
    expect([symbols(), hasEarlierList(), window.localStorage.getItem(PLAIN)]).toEqual([['OLD'], false, text]);
    full.mockRestore();
    expect([symbols(), window.localStorage.getItem(PLAIN)]).toEqual([['OLD'], null]);
  });
});

describe('a save is only said once it is stored', () => {
  beforeEach(() => open(FIRST));

  it('says not saved when storage is full, and a second try stores one copy', () => {
    const full = refuse();
    expect(toggleSave(item('AAA'), true)).toBe(false);
    expect(symbols()).toEqual([]);
    full.mockRestore();
    expect([toggleSave(item('AAA'), true), toggleSave(item('AAA'), true)]).toEqual([true, true]);
    expect(symbols()).toEqual(['AAA']);
  });

  it('says not saved when storage takes the words and keeps nothing', () => {
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {});
    expect(toggleSave(item('AAA'), true)).toBe(false);
  });

  it('keeps the name and its note when a removal or an edit is refused', () => {
    toggleSave(item('AAA', 'my words'));
    refuse();
    expect([removeSaved('AAA'), toggleSave(item('AAA'), false), updateNote('AAA', 'other')]).toEqual([false, true, false]);
    expect(loadQueue()).toEqual([item('AAA', 'my words')]);
  });

  it('a press on a button another tab has overtaken does not undo that tab’s change', () => {
    toggleSave(item('AAA', 'my words'));
    expect(toggleSave(item('AAA'), true)).toBe(true);
    expect(loadQueue()).toEqual([item('AAA', 'my words')]);
  });

  it('a name taken off by mistake and saved again keeps its note, and Remove does not', () => {
    toggleSave(item('AAA', 'my words'));
    toggleSave(item('AAA'));
    toggleSave(item('AAA'));
    expect(loadQueue()).toEqual([item('AAA', 'my words')]);
    removeSaved('AAA');
    toggleSave(item('AAA'));
    expect(loadQueue()[0]?.note).toBeUndefined();
  });

  it('a note on a name that is no longer saved is not said to be stored', () => {
    expect(updateNote('AAA', 'words')).toBe(false);
  });
});

describe('a list that cannot be read is never written over', () => {
  const key = `${PLAIN}:account:first`;
  beforeEach(() => open(FIRST));

  it.each(['{bad', '{"symbol":"AAA"}', '[null]', '[{"note":"no name"}]'])('when it holds %s', (text) => {
    window.localStorage.setItem(key, text);
    expect([queueState(), symbols()]).toEqual(['unread', []]);
    expect([toggleSave(item('BBB'), true), removeSaved('AAA'), updateNote('AAA', 'x')]).toEqual([false, false, false]);
    expect(window.localStorage.getItem(key)).toBe(text);
  });

  it('when a read fails once, the earlier names and notes are all there after', () => {
    toggleSave(item('AAA', 'my words'));
    const blocked = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect([queueState(), toggleSave(item('BBB'), true)]).toEqual(['unread', false]);
    blocked.mockRestore();
    expect(toggleSave(item('BBB'), true)).toBe(true);
    expect(loadQueue()).toEqual([item('BBB'), item('AAA', 'my words')]);
  });
});
