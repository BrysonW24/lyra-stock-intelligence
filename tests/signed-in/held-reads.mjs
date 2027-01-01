/**
 * Four made-up readers for whom one read goes wrong, so a page's outline while it waits, and its words when a read
 * failed, each have a picture (waits-and-failures.shots.ts). These pages are built on the server, so a browser test
 * cannot make them wait or fail. Each reader's read of one table waits or fails, and every other reader's is answered.
 */
export const HELD_READERS = [
  { id: '00000000-0000-4000-8000-000000005ca1', email: 'scan-waits-reader@example.test', table: 'stock_scanner_runs', how: 'waits' },
  { id: '00000000-0000-4000-8000-000000005ca2', email: 'scan-lost-reader@example.test', table: 'stock_scanner_runs', how: 'fails' },
  { id: '00000000-0000-4000-8000-000000009a51', email: 'past-waits-reader@example.test', table: 'signal_outcomes', how: 'waits' },
  { id: '00000000-0000-4000-8000-000000009a52', email: 'past-lost-reader@example.test', table: 'signal_outcomes', how: 'fails' },
];

/** Long enough for its picture. Then it is answered with no rows, so a page nobody looks at any more is let go. */
export const HELD_FOR_MS = 30_000;

/** The four as accounts the stand-in knows, each past setup. */
export const heldUsers = () =>
  HELD_READERS.map(({ id, email }) => ({
    id, email, aud: 'authenticated', role: 'authenticated',
    email_confirmed_at: '2026-01-05T00:00:00Z', created_at: '2026-01-05T00:00:00Z', updated_at: '2026-01-05T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { onboarded: true }, identities: [],
  }));

/** 'waits' or 'fails' when this reader's read of this table is one of those above, and null for every other. */
export const heldRead = (reader, table) => HELD_READERS.find((held) => held.id === reader && held.table === table)?.how ?? null;
