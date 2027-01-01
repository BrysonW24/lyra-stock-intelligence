/**
 * What a person asked their morning or evening read to be built around (telegram-tune-v3.html): up to three
 * themes in the order they picked them, a few words of their own, how much of each story, and when. Kept
 * inside their preference profile (preference_profiles), beside the choice about the reads themselves. Pure.
 *
 * It is kept apart from `subjects`, `detail` and `schedule` on purpose: messages already sent read those, and
 * this choice changes no message.
 */

/**
 * Whether any read is built from this choice. False: it is saved and shown back, and no sender reads it.
 * The words of a read built this way wait for the founder's yes, so this is turned on in the change that
 * builds the sending, never by a setting.
 */
export const READ_TUNE_SENDS: boolean = false;

export type ReadTheme =
  | 'agi-infrastructure'
  | 'robotics-automation'
  | 'cybersecurity'
  | 'quantum-computing'
  | 'policy'
  | 'semiconductors'
  | 'macro'
  | 'names';

/** In the order drawn. The ids are the ones Lyra's news already uses, where it has the theme. */
export const READ_THEMES: ReadonlyArray<{ id: ReadTheme; label: string }> = [
  { id: 'agi-infrastructure', label: 'AI' },
  { id: 'robotics-automation', label: 'Robotics' },
  { id: 'cybersecurity', label: 'Cybersecurity' },
  { id: 'quantum-computing', label: 'Quantum computing' },
  { id: 'policy', label: 'Policy and politics' },
  { id: 'semiconductors', label: 'Chips' },
  { id: 'macro', label: 'Markets and macro' },
  { id: 'names', label: 'My names only' },
];

/** What a read covers for someone who picks nothing. */
export const FOUR_TECH_THEMES: readonly ReadTheme[] = ['agi-infrastructure', 'robotics-automation', 'cybersecurity', 'quantum-computing'];

export const MAX_READ_THEMES = 3;
export const MAX_OTHER = 60;

export type ReadDetail = 'headlines' | 'paragraph';
export type ReadWhen = 'morning' | 'evening' | 'both';

export interface ReadTune {
  /** First picked first. "My names only" is always alone. Empty is the four tech themes. */
  themes: ReadTheme[];
  /** Their own words, as typed. Lyra matches nothing to them. */
  other: string;
  detail: ReadDetail;
  when: ReadWhen;
}

export const DEFAULT_READ_TUNE: ReadTune = { themes: [], other: '', detail: 'headlines', when: 'both' };

const THEME_IDS: ReadonlySet<string> = new Set(READ_THEMES.map((theme) => theme.id));
const labelOf = (id: ReadTheme): string => READ_THEMES.find((theme) => theme.id === id)!.label;

/** Their words on one line, with nothing a database or a screen would refuse. */
function cleanWords(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const line = raw.replace(/[\p{Cc}\p{Cs}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...line].slice(0, MAX_OTHER).join('').trim();
}

/** The choice kept in a profile, or the starting one. What is not a choice is dropped, never kept. */
export function readTuneOf(profile: unknown): ReadTune {
  const raw = (profile && typeof profile === 'object' ? (profile as { readTune?: unknown }).readTune : null) as Record<string, unknown> | null | undefined;
  const kept: unknown = raw?.themes;
  const when: unknown = raw?.when;
  const picked = Array.isArray(kept) ? [...new Set(kept.filter((id: unknown): id is ReadTheme => typeof id === 'string' && THEME_IDS.has(id)))] : [];
  return {
    themes: picked.includes('names') ? ['names'] : picked.slice(0, MAX_READ_THEMES),
    other: cleanWords(raw?.other),
    detail: raw?.detail === 'paragraph' ? 'paragraph' : 'headlines',
    when: when === 'morning' || when === 'evening' ? when : 'both',
  };
}

/** The themes after one is pressed: off if it was on, else last in the order. Null when three are already on. */
export function pressTheme(themes: readonly ReadTheme[], id: ReadTheme): ReadTheme[] | null {
  if (themes.includes(id)) return themes.filter((theme) => theme !== id);
  if (id === 'names') return ['names'];
  const others = themes.filter((theme) => theme !== 'names');
  return others.length >= MAX_READ_THEMES ? null : [...others, id];
}

export interface ReadRow {
  id: ReadTheme;
  name: string;
  /** The most items it would get: three for the first, two for the second, one for the third. Null where the order decides nothing. */
  upTo: number | null;
}

/** The read as an ordered list. The first picked gets the most. */
export function readOrder(tune: Pick<ReadTune, 'themes'>): ReadRow[] {
  if (tune.themes.length === 0) return FOUR_TECH_THEMES.map((id) => ({ id, name: labelOf(id), upTo: null }));
  if (tune.themes[0] === 'names') return [{ id: 'names', name: 'Your names', upTo: null }];
  return tune.themes.map((id, place) => ({ id, name: labelOf(id), upTo: MAX_READ_THEMES - place }));
}

export const READ_DETAILS: ReadonlyArray<{ value: ReadDetail; label: string }> = [
  { value: 'headlines', label: 'Headlines' },
  { value: 'paragraph', label: 'With a paragraph each' },
];
export const READ_WHENS: ReadonlyArray<{ value: ReadWhen; label: string }> = [
  { value: 'morning', label: 'Morning' },
  { value: 'evening', label: 'Evening' },
  { value: 'both', label: 'Both' },
];

/** The whole choice in a few words, for the page that lists what Lyra keeps. */
export function readTuneWords(tune: ReadTune): string {
  const themes = tune.themes.length === 0 ? 'the four tech themes' : tune.themes.map(labelOf).join(', ');
  return [
    themes,
    tune.other ? `your words: ${tune.other}` : '',
    READ_DETAILS.find((option) => option.value === tune.detail)!.label.toLowerCase(),
    tune.when === 'both' ? 'morning and evening' : tune.when,
  ].filter(Boolean).join(' \u00b7 ');
}

/** Same choice, whatever was typed around the words. */
export const sameTune = (a: ReadTune, b: ReadTune): boolean =>
  a.themes.join() === b.themes.join() && cleanWords(a.other) === cleanWords(b.other) && a.detail === b.detail && a.when === b.when;
