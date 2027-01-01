/** Moves as they are printed, and nothing else, so a screen can count them without loading how they were worked out. */

/** How far one company moved, in tenths of a percent. */
export interface Move {
  symbol: string;
  tenths: number;
}

/** How many of the others fell, stood still and rose, by the figures as printed. */
export function breadth(others: readonly Move[]): { fell: number; level: number; rose: number } {
  const fell = others.filter(({ tenths }) => tenths < 0).length;
  const rose = others.filter(({ tenths }) => tenths > 0).length;
  return { fell, level: others.length - fell - rose, rose };
}
