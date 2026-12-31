/** The ranking's three horizons, in a file of its own so a screen can list them without the database reader behind them. */
export const HORIZONS = ['recovery', 'six-month', 'three-year'] as const;
export type Horizon = (typeof HORIZONS)[number];
