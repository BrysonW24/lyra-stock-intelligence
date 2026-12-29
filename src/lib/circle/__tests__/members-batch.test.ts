import { describe, expect, it } from 'vitest';
import { CircleStore, type RedisCommand } from '../store';

const member = (id: string) => ({ chatId: id, name: id, role: 'member', joinedAt: '2026-12-01T00:00:00Z', topics: [], holdings: [], reads: { morning: true, evening: true }, paused: false });

describe('Circle member batch read', () => {
  it('uses one ordered MGET for multiple records and omits absent or malformed values', async () => {
    const calls: string[][] = [];
    const redis: RedisCommand = async (cmd) => {
      calls.push(cmd.map(String));
      if (cmd[0] === 'SMEMBERS') return ['b', 'missing', 'bad', 'a'];
      if (cmd[0] === 'MGET') return [JSON.stringify(member('a')), JSON.stringify(member('b')), 'bad', null];
      return null;
    };
    const result = await new CircleStore(redis, null).members();
    expect(result.map((m) => m.chatId)).toEqual(['a', 'b']);
    expect(calls.map((c) => c[0])).toEqual(['SMEMBERS', 'MGET']);
  });
  it.each([null, ['short'], { error: 'refused' }])('rejects an incomplete or refused batch', async (response) => {
    const redis: RedisCommand = async (cmd) => cmd[0] === 'SMEMBERS' ? ['a', 'b'] : response;
    await expect(new CircleStore(redis, null).members()).rejects.toThrow('batch read failed');
  });
});
