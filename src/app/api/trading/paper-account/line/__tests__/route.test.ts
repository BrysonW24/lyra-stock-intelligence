import { beforeEach, describe, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock('@/lib/trading/account-line-read', () => ({ readAccountLine: async () => read.answer }));

import { GET } from '../route';

describe('GET /api/trading/paper-account/line', () => {
  beforeEach(() => {
    read.answer = null;
  });

  it('is the reader\'s own and kept by nobody else', async () => {
    read.answer = { line: null, why: 'none', fills: [], held: {} };
    const reply = await GET();
    expect(reply.status).toBe(200);
    expect(reply.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await reply.json()).toEqual(read.answer);
  });

  it('answers 503 when it could not be read, never an empty account', async () => {
    const reply = await GET();
    expect(reply.status).toBe(503);
    expect(await reply.json()).toEqual({ ok: false });
  });
});
