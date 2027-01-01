/** Where a level's name sits over its line: at the left as drawn, or further along when the chart's own line is there. */
export type NamePlace = 'left' | 'middle' | 'right';

/** What a name takes of the plot: 90px of the 225px a 320px phone leaves, and 18px of its 176px. */
const WIDE = 0.4;
const TALL = 18 / 176;
const STARTS: Record<NamePlace, number> = { left: 0, middle: (1 - WIDE) / 2, right: 1 - WIDE };

/**
 * The first place along `level` where the line through `points` does not run behind the name. Null when it runs behind
 * all three. `top` and `bottom` are the values at the plot's edges. Pure.
 */
export function namePlace(points: readonly number[], level: number, top: number, bottom: number): NamePlace | null {
  const last = points.length - 1;
  if (last < 1 || top <= bottom) return 'left';
  const over = level + (top - bottom) * TALL;
  const clear = (place: NamePlace) => {
    const from = Math.floor(STARTS[place] * last);
    const to = Math.ceil((STARTS[place] + WIDE) * last);
    // Each step of the line, so one that crosses between two days counts.
    for (let at = from; at < Math.min(to, last); at += 1) {
      const [a, b] = [points[at]!, points[at + 1]!];
      if (Math.max(a, b) >= level && Math.min(a, b) <= over) return false;
    }
    return true;
  };
  return (['left', 'middle', 'right'] as const).find(clear) ?? null;
}
