// @vitest-environment jsdom
/**
 * Row 427 (audit V4-035): the Simple / Full switch says what Full adds. It was a note shown once under the top bar.
 * The switch is in the account menu now, and the words stay on the line under it (mockups/top-bar-v3.html).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ViewModeToggle } from '@/components/simple/ViewModeToggle';
import { VIEW_MODE_COOKIE } from '@/lib/view-mode';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
beforeEach(() => {
  installMemoryStorage();
  refresh.mockClear();
  document.cookie = `${VIEW_MODE_COOKIE}=; path=/; max-age=0`;
});
afterEach(cleanup);

describe('the line under Simple / Full', () => {
  it('says what Full adds, every time, with nothing to close', () => {
    for (const visit of [1, 2]) {
      render(<ViewModeToggle mode="simple" />);
      expect(screen.getByText('Full adds every research page and the detailed tables.'), `visit ${visit}`).toBeTruthy();
      expect(screen.queryByRole('note')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull();
      cleanup();
    }
  });

  it('is not on Appearance, where two pictures show the same thing', () => {
    render(<ViewModeToggle mode="simple" pictures />);
    expect(screen.queryByText(/Full adds/)).toBeNull();
  });

  it('a press on Full marks it at once, keeps it for the server and asks for the page again', () => {
    render(<ViewModeToggle mode="simple" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Full' }));
    expect(screen.getByRole('radio', { name: 'Full' }).getAttribute('aria-checked')).toBe('true');
    expect(document.cookie).toContain(`${VIEW_MODE_COOKIE}=full`);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
