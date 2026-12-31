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
  it('keeps order across bounded pages and rejects a short later page', async () => {
    const ids = Array.from({ length: 202 }, (_, i) => String(i).padStart(3, '0'));
    const calls: number[] = [];
    let failLater = false;
    const redis: RedisCommand = async (cmd) => {
      if (cmd[0] === 'SMEMBERS') return [...ids].reverse();
      if (cmd[0] === 'MGET') {
        calls.push(cmd.length - 1);
        const values = cmd.slice(1).map((key) => JSON.stringify(member(String(key).split(':').at(-1)!)));
        return failLater && calls.length === 2 ? values.slice(1) : values;
      }
      return null;
    };
    const store = new CircleStore(redis, null);
    expect((await store.members()).map((m) => m.chatId)).toEqual(ids);
    expect(calls).toEqual([100, 100, 2]);
    calls.length = 0;
    failLater = true;
    await expect(store.members()).rejects.toThrow('batch read failed');
  });
  it.each([null, ['short'], { error: 'refused' }])('rejects an incomplete or refused batch', async (response) => {
    const redis: RedisCommand = async (cmd) => cmd[0] === 'SMEMBERS' ? ['a', 'b'] : response;
    await expect(new CircleStore(redis, null).members()).rejects.toThrow('batch read failed');
  });

  it('keeps absent records distinct from a chat identity conflict', async () => {
    expect(await new CircleStore(async () => null, null).getMember('one')).toBeNull();
    const other = new CircleStore(async () => JSON.stringify(member('two')), null);
    await expect(other.getMember('one')).rejects.toThrow('identity mismatch');
  });

  it('rejects a later page containing a different member before returning any recipients', async () => {
    const ids = Array.from({ length: 202 }, (_, i) => String(i).padStart(3, '0'));
    const redis: RedisCommand = async ([op, ...keys]) => {
      if (op === 'SMEMBERS') return ids;
      return keys.map((key) => {
        const id = String(key).split(':').at(-1)!;
        return JSON.stringify(member(id === '201' ? '000' : id));
      });
    };
    await expect(new CircleStore(redis, null).members()).rejects.toThrow('identity mismatch');
  });

  it('rejects repeated keys before looking up a recipient', async () => {
    const redis: RedisCommand = async () => ['one', 'one'];
    await expect(new CircleStore(redis, null).members()).rejects.toThrow('identity mismatch');
  });
});
