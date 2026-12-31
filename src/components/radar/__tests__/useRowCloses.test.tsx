// @vitest-environment jsdom
/** A list's prices: what counts as a failed read, and asking again. The source answers null for a name it could not read. */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRowCloses } from '@/components/radar/useRowCloses';

const { closesRead } = vi.hoisted(() => ({ closesRead: vi.fn() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

const LINE = { dates: ['2020-01-06', '2020-01-07', '2020-01-08'], closes: [100, 101, 102], lastDayFinished: true };

async function listOf(first: string[]) {
  const drawn = renderHook(({ names }: { names: string[] }) => useRowCloses(names), { initialProps: { names: first } });
  await act(async () => {});
  return drawn;
}

beforeEach(() => {
  closesRead.mockReset();
});
afterEach(cleanup);

describe('the prices of a list', () => {
  it('counts an answer with no closes for any name as a failed read, and reads again when asked', async () => {
    closesRead.mockResolvedValueOnce({ AAA: null, BBB: null }).mockResolvedValueOnce({ AAA: LINE, BBB: null });
    const { result } = await listOf(['AAA', 'BBB']);
    expect(result.current.status).toBe('failed');
    await act(async () => result.current.again?.());
    expect(closesRead).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('read');
    expect(Object.keys(result.current.rows)).toEqual(['AAA']);
    expect(result.current.again).toBeUndefined();
  });

  it('is read when one name of the list has closes', async () => {
    closesRead.mockResolvedValue({ AAA: LINE, BBB: null });
    const { result } = await listOf(['AAA', 'BBB']);
    expect(result.current.status).toBe('read');
  });

  it('does not say a read failed over prices already on the page', async () => {
    closesRead.mockResolvedValueOnce({ AAA: LINE }).mockResolvedValueOnce({ BBB: null });
    const { result, rerender } = await listOf(['AAA']);
    await act(async () => rerender({ names: ['AAA', 'BBB'] }));
    expect(closesRead.mock.calls.map(([names]) => names)).toEqual(['AAA', 'BBB']);
    expect(result.current.status).toBe('read');
    expect(Object.keys(result.current.rows)).toEqual(['AAA']);
  });

  it('is read when there was no name it could ask about', async () => {
    closesRead.mockResolvedValue({});
    const { result } = await listOf(['GONE']);
    expect(result.current.status).toBe('read');
  });
});
