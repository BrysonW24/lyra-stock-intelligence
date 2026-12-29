import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSavedPrompts, tryToggleSavedPrompt } from '../saved-prompts';

describe('saved question storage recovery', () => {
  beforeEach(() => localStorage.clear());
  it('does not report a failed save as persisted, then retries the same words', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    expect(tryToggleSavedPrompt('Why did it move?')).toEqual({ list: [], persisted: false });
    expect(loadSavedPrompts()).toEqual([]);
    expect(tryToggleSavedPrompt('Why did it move?')).toEqual({ list: ['Why did it move?'], persisted: true });
    expect(loadSavedPrompts()).toEqual(['Why did it move?']);
    write.mockRestore();
  });
});
