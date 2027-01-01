/** Who gets an answer to typed words, through the real route: the private chat a Lyra account connected, and nobody else. */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '@/lib/__tests__/fake-supabase';
import { POST } from '../route';

const f = vi.hoisted(() => ({ paired: true, unreadable: false, sent: vi.fn(), ask: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (work: () => unknown) => void work() }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServiceClient: () =>
    fakeSupabase(({ table }) => {
      if (table !== 'notification_channels' && table !== 'telegram_chat_proofs') return { data: null };
      if (f.unreadable) return { error: { message: 'away' } };
      return { data: f.paired ? { user_id: 'test' } : null };
    }).client,
  getSessionUser: async () => null,
}));
vi.mock('@/lib/notifications/telegram', async (original) => ({ ...(await original<typeof import('@/lib/notifications/telegram')>()), sendTelegramMessage: f.sent }));
vi.mock('@/lib/notifications/telegram-question', async (original) => ({ ...(await original<typeof import('@/lib/notifications/telegram-question')>()), answerTypedQuestion: f.ask }));

let id = 81000;
async function say(text: string, more: Record<string, unknown> = {}, type = 'private') {
  ++id;
  const res = await POST(
    new NextRequest('https://lyra.example/api/webhooks/telegram', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'local-fixture' },
      body: JSON.stringify({ update_id: id, message: { message_id: id, text, chat: { id, type }, from: { id }, ...more } }),
    }),
  );
  expect(res.status).toBe(200);
  return f.sent.mock.calls.map((call) => String(call[1]));
}

beforeEach(() => {
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'local-fixture');
  vi.stubEnv('CIRCLE_INVITE_CODE', '');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://lyra.example');
  f.paired = true;
  f.unreadable = false;
  f.sent.mockReset().mockResolvedValue({ status: 'sent' });
  f.ask.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('typed words that are not a command', () => {
  it('are answered in a connected private chat, once, with no command guide', async () => {
    expect(await say('how is korea going?')).toEqual([]);
    expect(f.ask).toHaveBeenCalledExactlyOnceWith({ chatId: String(id), text: 'how is korea going?', updateId: id, base: 'https://lyra.example' });
  });

  it('get the guide, as before, from a chat with no account, a group, or an account that could not be read', async () => {
    f.paired = false;
    expect((await say('how is korea going?')).join()).toContain('Unknown command');
    f.sent.mockClear();
    f.paired = true;
    expect((await say('how is korea going?', {}, 'group')).join()).toContain('Unknown command');
    f.sent.mockClear();
    f.unreadable = true;
    expect((await say('how is korea going?')).join()).toContain('Unknown command');
    expect(f.ask).not.toHaveBeenCalled();
  });

  it('are a new question when sent as a reply to an answer, and still a note under any other message', async () => {
    const reply = (url: string) => ({ reply_to_message: { message_id: 1, from: { id: 1, is_bot: true }, reply_markup: { inline_keyboard: [[{ text: 'Open Ask', url }]] } } });
    expect(await say('and japan?', reply('https://lyra.example/ask'))).toEqual([]);
    expect(f.ask).toHaveBeenCalledOnce();
    expect(await say('and japan?', reply('https://lyra.example/updates'))).toHaveLength(1);
    expect(f.ask).toHaveBeenCalledOnce();
  });

  it('never take a command, a STOP, a request to stop or a reply to a message away from its own answer', async () => {
    for (const text of ['/help', '/nonsense', 'STOP', 'What can I do?']) await say(text);
    f.sent.mockClear();
    expect(await say('please stop sending these')).toEqual(['To disconnect this chat and end delivery, send STOP on its own.']);
    await say('too long', { reply_to_message: { message_id: 1, from: { id: 1, is_bot: true } } });
    expect(f.ask).not.toHaveBeenCalled();
  });
});
