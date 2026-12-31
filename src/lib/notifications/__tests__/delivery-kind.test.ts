import { afterEach, describe, expect, it, vi } from 'vitest';
import { canRetryScheduledRead, kindFromStored, kindOfError, kindOfReply, reasonText, recoveryOn, taggedKind, tagReason } from '../delivery-kind';

afterEach(() => vi.unstubAllEnvs());

describe('what kind of failure a send was', () => {
  it('calls it a refusal only when Telegram itself said no', () => {
    expect(kindOfReply({ status: 429, saidNo: true })).toBe('refused_retry');
    expect(kindOfReply({ status: 403, saidNo: true })).toBe('refused_final');
    expect(kindOfReply({ status: 400, saidNo: true })).toBe('refused_final');
    // A proxy's error page, a server error or a cut-off reply may hide a delivered message.
    expect(kindOfReply({ status: 403, saidNo: false })).toBe('unknown');
    expect(kindOfReply({ status: 502, saidNo: true })).toBe('unknown');
    expect(kindOfReply({ status: 200, saidNo: false })).toBe('unknown');
  });

  it('treats a thrown send as unknown unless the connection never opened', () => {
    expect(kindOfError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))).toBe('refused_retry');
    expect(kindOfError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }))).toBe('unknown');
    expect(kindOfError(new DOMException('aborted', 'AbortError'))).toBe('unknown');
    expect(kindOfError('nothing useful')).toBe('unknown');
  });

  it('stores the kind in front of the reason and reads it back', () => {
    const stored = tagReason('refused_retry', 'telegram sendMessage 429: Too Many Requests');
    expect(taggedKind(stored)).toBe('refused_retry');
    expect(reasonText(stored)).toBe('telegram sendMessage 429: Too Many Requests');
    expect(tagReason('unknown', tagReason('refused_final', 'x'))).toBe('[unknown] x');
    expect(tagReason('unknown', null)).toBe('[unknown] no reason given');
  });

  it('never reads an untagged row as safe to retry by guess', () => {
    expect(taggedKind('telegram sendMessage 429: Too Many Requests')).toBeNull();
    expect(kindFromStored('telegram sendMessage timed out after 8000ms')).toBe('unknown');
    expect(kindFromStored(null)).toBe('unknown');
    expect(kindFromStored('telegram sendMessage 403: Forbidden: bot was blocked by the user')).toBe('refused_final');
    expect(kindFromStored('telegram: not sent, 4097 characters is over the limit of 4096')).toBe('refused_final');
    expect(kindFromStored('telegram sendMessage 500: Internal Server Error')).toBe('unknown');
  });
});

describe('the switch', () => {
  it('is off unless it is set to on', () => {
    expect(recoveryOn()).toBe(false);
    vi.stubEnv('DELIVERY_RECOVERY', 'true');
    expect(recoveryOn()).toBe(false);
    vi.stubEnv('DELIVERY_RECOVERY', ' On ');
    expect(recoveryOn()).toBe(true);
  });

  it.each(['off', 'on'])('allows a scheduled retry only for a proven temporary refusal with recovery %s', (mode) => {
    vi.stubEnv('DELIVERY_RECOVERY', mode);
    expect(canRetryScheduledRead({ status: 'failed', failureKind: 'unknown' })).toBe(false);
    expect(canRetryScheduledRead({ status: 'failed' })).toBe(false);
    expect(canRetryScheduledRead({ status: 'failed', failureKind: 'refused_final' })).toBe(false);
    expect(canRetryScheduledRead({ status: 'failed', failureKind: 'refused_retry' })).toBe(true);
    expect(canRetryScheduledRead({ status: 'sent' })).toBe(false);
  });
});
