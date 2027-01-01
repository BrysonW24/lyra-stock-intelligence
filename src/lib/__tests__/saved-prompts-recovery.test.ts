import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSavedPrompts, tryToggleSavedPrompt } from '../saved-prompts';

const key = 'lyra.savedPrompts.v1';
let data: string | null;
let blockedRead = false;
let blockedWrite = false;
const localStorage = {
  getItem: vi.fn(() => { if (blockedRead) throw Error('read blocked'); return data; }),
  setItem: vi.fn((_key: string, value: string) => { if (blockedWrite) throw Error('write blocked'); data = value; }),
};

describe('saved question storage recovery', () => {
  beforeEach(() => { data = null; blockedRead = false; blockedWrite = false; localStorage.getItem.mockClear(); localStorage.setItem.mockClear(); vi.stubGlobal('window', { localStorage }); });
  afterEach(() => vi.unstubAllGlobals());
  it('does not show a failed save as persisted, and retries the same words', () => {
    blockedWrite = true;
    expect(tryToggleSavedPrompt('Why did it move?')).toEqual({ list: [], persisted: false, action: 'save' });
    blockedWrite = false;
    expect(tryToggleSavedPrompt('Why did it move?')).toEqual({ list: ['Why did it move?'], persisted: true, action: 'save' });
    expect(loadSavedPrompts()).toEqual(['Why did it move?']);
  });
  it('does not claim a failed removal succeeded', () => {
    data = JSON.stringify(['Why did it move?']); blockedWrite = true;
    expect(tryToggleSavedPrompt('Why did it move?')).toEqual({ list: ['Why did it move?'], persisted: false, action: 'remove' });
    expect(loadSavedPrompts()).toEqual(['Why did it move?']);
  });
  it('keeps the displayed saved question when removal cannot read storage, then removes it after recovery', () => {
    data = JSON.stringify(['Why did it move?']);
    blockedRead = true;
    expect(tryToggleSavedPrompt('Why did it move?', ['Why did it move?'])).toEqual({ list: ['Why did it move?'], persisted: false, action: 'remove' });
    expect(data).toBe(JSON.stringify(['Why did it move?']));
    blockedRead = false;
    expect(tryToggleSavedPrompt('Why did it move?', ['Why did it move?'])).toEqual({ list: [], persisted: true, action: 'remove' });
    expect(loadSavedPrompts()).toEqual([]);
  });
  it.each(['blocked', 'corrupt'])('does not overwrite earlier questions when reading is %s', (state) => {
    data = state === 'corrupt' ? '{bad' : JSON.stringify(['Earlier question']);
    blockedRead = state === 'blocked';
    expect(tryToggleSavedPrompt('New question').persisted).toBe(false);
    expect(localStorage.setItem).not.toHaveBeenCalledWith(key, JSON.stringify(['New question']));
    expect(data).toBe(state === 'corrupt' ? '{bad' : JSON.stringify(['Earlier question']));
  });
});
