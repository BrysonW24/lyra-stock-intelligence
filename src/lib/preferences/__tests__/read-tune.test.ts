import { describe, expect, it } from 'vitest';
import { normaliseProfile } from '../profile';
import { DEFAULT_READ_TUNE, MAX_OTHER, READ_TUNE_SENDS, pressTheme, readOrder, readTuneOf, readTuneWords, sameTune } from '../read-tune';

describe('what a read is built around', () => {
  it('is saved and shown, and nothing is sent from it', () => {
    expect(READ_TUNE_SENDS).toBe(false);
  });

  it('keeps the order picked, drops what is not a choice, and starts from the drawn choices', () => {
    expect(readTuneOf(null)).toEqual(DEFAULT_READ_TUNE);
    expect(readTuneOf({ readTune: { themes: ['cybersecurity', 'horoscopes', 'agi-infrastructure', 'cybersecurity', 'semiconductors', 'macro'], detail: 'essay', when: 'noon', other: 7 } })).toEqual({
      themes: ['cybersecurity', 'agi-infrastructure', 'semiconductors'],
      other: '',
      detail: 'headlines',
      when: 'both',
    });
    expect(readTuneOf({ readTune: { themes: ['macro', 'names'], detail: 'paragraph', when: 'evening', other: 'sales' } })).toEqual({ themes: ['names'], other: 'sales', detail: 'paragraph', when: 'evening' });
  });

  it('keeps typed words on one line, at most sixty characters', () => {
    expect(readTuneOf({ readTune: { other: '  sales\n and\u0000 marketing ' } }).other).toBe('sales and marketing');
    expect([...readTuneOf({ readTune: { other: 'a'.repeat(200) } }).other]).toHaveLength(MAX_OTHER);
  });

  it('stays in the profile once chosen, and is not made up for a person who has not', () => {
    expect(normaliseProfile({ readTune: { themes: ['macro'] } }).readTune).toEqual({ ...DEFAULT_READ_TUNE, themes: ['macro'] });
    expect(normaliseProfile({ subjects: ['ipo'] })).not.toHaveProperty('readTune');
  });

  it('takes three themes and refuses a fourth, with "My names only" always alone', () => {
    expect(pressTheme(['cybersecurity'], 'macro')).toEqual(['cybersecurity', 'macro']);
    expect(pressTheme(['cybersecurity', 'macro'], 'cybersecurity')).toEqual(['macro']);
    expect(pressTheme(['cybersecurity', 'macro', 'policy'], 'semiconductors')).toBeNull();
    expect(pressTheme(['cybersecurity', 'macro', 'policy'], 'names')).toEqual(['names']);
    expect(pressTheme(['names'], 'policy')).toEqual(['policy']);
    expect(pressTheme(['names'], 'names')).toEqual([]);
  });

  it('gives the first theme the most, and claims no count where the order decides none', () => {
    expect(readOrder({ themes: ['cybersecurity', 'agi-infrastructure', 'semiconductors'] }).map(({ name, upTo }) => [name, upTo])).toEqual([['Cybersecurity', 3], ['AI', 2], ['Chips', 1]]);
    expect(readOrder({ themes: [] }).map(({ name, upTo }) => [name, upTo])).toEqual([['AI', null], ['Robotics', null], ['Cybersecurity', null], ['Quantum computing', null]]);
    expect(readOrder({ themes: ['names'] })).toEqual([{ id: 'names', name: 'Your names', upTo: null }]);
  });

  it('is told in a few words, and is the same choice whatever spaces were typed', () => {
    expect(readTuneWords({ themes: ['cybersecurity', 'semiconductors'], other: 'sales', detail: 'paragraph', when: 'both' })).toBe('Cybersecurity, Chips \u00b7 your words: sales \u00b7 with a paragraph each \u00b7 morning and evening');
    expect(readTuneWords(DEFAULT_READ_TUNE)).toBe('the four tech themes \u00b7 headlines \u00b7 morning and evening');
    expect(sameTune({ ...DEFAULT_READ_TUNE, other: ' sales ' }, { ...DEFAULT_READ_TUNE, other: 'sales' })).toBe(true);
    expect(sameTune({ ...DEFAULT_READ_TUNE, themes: ['macro', 'policy'] }, { ...DEFAULT_READ_TUNE, themes: ['policy', 'macro'] })).toBe(false);
  });
});
