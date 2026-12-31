// @vitest-environment jsdom
/** What Saved and its Save button say when this browser will not keep or give back the list. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResearchQueueView } from '@/components/research/ResearchQueueView';
import { SaveButton } from '@/components/research/SaveButton';
import { forgetOwner } from '@/lib/device-owner';
import { loadQueue, toggleSave, updateNote } from '@/lib/research-queue';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const KEY = 'lyra.researchQueue.v1';
const save = (symbol: string, note?: string) => toggleSave({ symbol, kind: 'ticker', savedScore: 60, savedPrice: 100, savedAt: '2026-12-01T00:00:00Z', ...(note ? { note } : {}) });
// A signed-in reader's page: the saved names are on the device, and the scan holds none of them.
const saved = () => render(<ResearchQueueView current={{}} watchlist={[]} mode="supabase" />);
const refuse = () => vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
const openRow = (symbol: string) => fireEvent.click(screen.getByRole('button', { name: `${symbol} details` }));
const note = () => screen.getByPlaceholderText('Add a note...') as HTMLInputElement;
/** As the browser tells this tab that another one changed storage. */
const otherTab = () => act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY })));

beforeEach(() => {
  installMemoryStorage();
  forgetOwner();
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ actions: {} })));
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'visibilityState');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetOwner();
});

describe('the Save button', () => {
  it('says a save was not stored, stays off, and works on the next press', () => {
    render(<SaveButton symbol="AAA" />);
    const button = screen.getByRole('button', { name: 'Save for research' });
    const full = refuse();
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('alert').textContent).toBe('This was not saved, so try again.');
    full.mockRestore();
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(loadQueue()).toHaveLength(1);
  });

  it('stays on when taking the name off was not stored', () => {
    save('AAA', 'my words');
    render(<SaveButton symbol="AAA" />);
    const button = screen.getByRole('button', { name: 'Save for research' });
    refuse();
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('This is still saved, so try again.');
    expect(loadQueue()[0]?.note).toBe('my words');
  });

  it('follows a save made in another tab', () => {
    render(<SaveButton symbol="AAA" />);
    window.localStorage.setItem(KEY, JSON.stringify([{ symbol: 'AAA', kind: 'ticker', savedAt: '2026-12-01T00:00:00Z' }]));
    otherTab();
    expect(screen.getByRole('button', { name: 'Save for research' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the Saved page', () => {
  it('does not call a list it cannot read empty', () => {
    window.localStorage.setItem(KEY, '{bad');
    saved();
    expect(screen.getByRole('alert').textContent).toContain('Your saved names could not be read.');
    expect(screen.queryByText('Nothing saved yet.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('keeps the names on screen when a later read fails', () => {
    save('AAA');
    saved();
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    otherTab();
    expect(screen.getByRole('button', { name: 'AAA details' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Your saved names could not be read.');
  });

  it('keeps the words of a note that was not stored, and stores them on Try again', () => {
    save('AAA', 'first');
    saved();
    openRow('AAA');
    const full = refuse();
    fireEvent.blur(note(), { target: { value: 'second' } });
    expect(screen.getByRole('alert').textContent).toBe('This note was not saved.');
    expect([note().value, loadQueue()[0]?.note]).toEqual(['second', 'first']);
    full.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Try saving the note on AAA again' }));
    expect(loadQueue()[0]?.note).toBe('second');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stores a note still being typed when the app is left', () => {
    save('AAA');
    saved();
    openRow('AAA');
    fireEvent.change(note(), { target: { value: 'half a thought' } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(loadQueue()[0]?.note).toBe('half a thought');
  });

  it('leaving an untouched box does not put an older note back', () => {
    save('AAA', 'first');
    saved();
    openRow('AAA');
    act(() => void updateNote('AAA', 'from elsewhere'));
    expect(note().value).toBe('from elsewhere');
    fireEvent.blur(note());
    expect(loadQueue()[0]?.note).toBe('from elsewhere');
  });

  it('says a name is still saved when Remove was not stored', () => {
    save('AAA');
    saved();
    openRow('AAA');
    refuse();
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAA' }));
    expect(screen.getByRole('alert').textContent).toBe('This is still saved, so try again.');
    expect(screen.getByRole('button', { name: 'AAA details' })).toBeTruthy();
  });

  describe('Remove, where there is a note', () => {
    const remove = () => fireEvent.click(screen.getByRole('button', { name: 'Remove AAA' }));
    const sheet = () => screen.queryByRole('dialog', { name: 'Remove AAA from Saved?' });

    it('asks first, and keeps the name and the note when the reader closes it', () => {
      save('AAA', 'my words');
      saved();
      openRow('AAA');
      remove();
      expect(screen.getByText('Your note on AAA is deleted from this device.')).toBeTruthy();
      // Not inside the row: an opened row is a layer of its own, under the bottom bar.
      expect(sheet()!.closest('li')).toBeNull();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(sheet()).toBeNull();
      expect(loadQueue()).toMatchObject([{ symbol: 'AAA', note: 'my words' }]);
    });

    it('removes that name only, once it is confirmed', () => {
      save('AAA', 'my words');
      save('BBB', 'other words');
      saved();
      openRow('AAA');
      remove();
      fireEvent.click(screen.getByRole('button', { name: 'Remove AAA and its note' }));
      expect(sheet()).toBeNull();
      expect(loadQueue()).toMatchObject([{ symbol: 'BBB', note: 'other words' }]);
    });

    it('acts at once where there is no note', () => {
      save('AAA');
      saved();
      openRow('AAA');
      remove();
      expect(sheet()).toBeNull();
      expect(loadQueue()).toEqual([]);
    });

    it('asks for words that were typed and could not be stored', () => {
      save('AAA');
      saved();
      openRow('AAA');
      const full = refuse();
      fireEvent.blur(note(), { target: { value: 'typed words' } });
      full.mockRestore();
      remove();
      expect(sheet()).toBeTruthy();
      expect(loadQueue()).toHaveLength(1);
      expect(note().value).toBe('typed words');
    });

    it('says it is still saved when the confirmed removal was not stored', () => {
      save('AAA', 'my words');
      saved();
      openRow('AAA');
      remove();
      refuse();
      fireEvent.click(screen.getByRole('button', { name: 'Remove AAA and its note' }));
      expect(screen.getByRole('alert').textContent).toBe('This is still saved, so try again.');
      expect(loadQueue()).toMatchObject([{ symbol: 'AAA', note: 'my words' }]);
    });
  });

  it('says some earlier names are not shown when nobody can tell whose they are, and names none of them', () => {
    save('AAA', 'old words');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    forgetOwner();
    saved();
    expect(screen.getByRole('status').textContent).toContain('Some names saved here earlier are not shown.');
    expect(screen.getByText('Nothing saved yet.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/AAA|old words/);
  });
});
