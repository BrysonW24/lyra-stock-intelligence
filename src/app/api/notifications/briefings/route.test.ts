import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';
import { sendEdition } from '@/lib/circle/send-edition';
import { readAsxDirectory, readAsxQuote } from '@/lib/market/eodhd-asx';
import { sendTelegramMessage } from '@/lib/notifications/telegram';
vi.mock('@/lib/market/eodhd-asx', () => ({ readAsxDirectory: vi.fn(), readAsxQuote: vi.fn() }));
vi.mock('@/lib/notifications/telegram', () => ({ sendTelegramMessage: vi.fn() }));
vi.mock('@/lib/circle/send-edition', () => ({ sendEdition: vi.fn() }));
const slotDb = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => ({ rpc: slotDb.rpc }) }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
const secret = 'x'.repeat(40);
const req = (token: string) =>
  new Request('https://example.test/api/notifications/briefings', { headers: { authorization: 'Bearer ' + token } });
describe('production cron', () => {
  it('never runs on preview or on missing or incorrect credentials', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await GET(req(secret))).status).toBe(401);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect((await GET(req(''))).status).toBe(401);
    expect((await POST(req('y'.repeat(40)))).status).toBe(401);
    expect(readAsxDirectory).not.toHaveBeenCalled();
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });
  it('wires the real slot constructor to a token-returning RPC and refuses a conflict', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'fixture-only');
    vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fixture-key-of-at-least-32-characters');
    const decisions: Array<string | null> = [];
    vi.mocked(sendEdition).mockImplementation(async (io) => {
      decisions.push(await io.destinationSlots!.reserve('12345', '2026-12-30', 'morning'));
      return 'sent';
    });
    slotDb.rpc.mockImplementation(async (_name: string, args: { p_token: string }) => ({ data: args.p_token, error: null }));
    await GET(req(secret));
    slotDb.rpc.mockResolvedValue({ data: null, error: { code: '23505' } });
    await GET(req(secret));
    expect(decisions[0]).toMatch(/^[0-9a-f-]{36}$/i);
    expect(decisions[1]).toBeNull();
    expect(slotDb.rpc).toHaveBeenCalledWith('reserve_circle_destination_slot', expect.objectContaining({ p_slot: 'morning' }));
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });
  it('checks the bounded private ASX feed without a message or returning prices', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.mocked(readAsxDirectory).mockResolvedValue([{ symbol: 'NXT.AX', name: 'NEXTDC', currency: 'AUD', exchange: 'ASX' }]);
    vi.mocked(readAsxQuote).mockImplementation(async (symbol) => ({
      valid: true,
      symbol,
      name: symbol,
      price: 23,
      currency: 'AUD',
      exchange: 'ASX',
      sessionDate: '2026-12-15',
      changePercent: null,
    }));
    const check = await POST(req(secret));
    expect(await check.json()).toEqual({ count: 2, sessions: ['2026-12-15', '2026-12-15'] });
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });
});
