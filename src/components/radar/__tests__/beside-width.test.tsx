// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBeside } from '../Beside';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps CSS columns narrow when only an opened sheet has room beside the list', () => {
  const query = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => query);
  vi.stubGlobal('innerWidth', 1280);
  const { result } = renderHook(() => [useBeside(), useBeside('sheet')]);
  expect(result.current).toEqual([false, true]);
  act(() => {
    query.matches = true;
    query.dispatchEvent(new Event('change'));
  });
  expect(result.current).toEqual([true, true]);
});
