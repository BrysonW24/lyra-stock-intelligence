/** Only the database's own refusal proves a save did not happen. Anything else may have been saved. */
import { describe, expect, it } from 'vitest';
import { definitelyRefused } from '@/lib/api/save-refused';

describe('whether a save was certainly refused', () => {
  it.each(['22023', '22P02', '23503', '23505', '28000', '42501', '42883', '40001', '40P01', '57014', 'P0001', 'PGRST202', 'PGRST301'])('%s is a refusal', (code) => {
    expect(definitelyRefused({ code })).toBe(true);
  });
  it.each(['', null, undefined, 'ECONNRESET', 'ETIMEDOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'ABORT_ERR', 'PGRST000', 'PGRST003', '08006', '57P01', 'XX000'])('%s is not', (code) => {
    expect(definitelyRefused({ code })).toBe(false);
  });
});
