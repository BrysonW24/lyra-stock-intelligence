// @vitest-environment jsdom
/** Audit V4-137/138 (row 456, partial): the bell says what Solo means on a tap; the feedback form has real labels and phone-sized fields. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
  createSupabaseBrowserClient: () => null,
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { AlertsBell } from '@/components/AlertsBell';
import { FeedbackWidget } from '@/components/FeedbackWidget';

afterEach(cleanup);

describe('the bell in Solo', () => {
  it('tap says Solo sends no alerts and opens Latest news; a second tap or a press outside closes it', () => {
    render(<AlertsBell />);
    const bell = screen.getByRole('button', { name: 'Alerts' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(bell);
    expect(screen.getByRole('status').textContent).toMatch(/Solo sends no alerts/);
    expect(screen.getByRole('status').textContent).toMatch(/saved on this device/i);
    expect(screen.getByRole('link', { name: 'Latest news' }).getAttribute('href')).toBe('/wire');
    // There is nothing to hold back, so there is no switch and no mute.
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText('Mute')).toBeNull();
    fireEvent.click(bell);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(bell);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Feedback form', () => {
  it('labels the message and email fields, types the email, keeps fields 16px on a phone, and has no trading bot box', () => {
    render(<FeedbackWidget open onClose={() => {}} />);
    const message = screen.getByLabelText('What should change?') as HTMLTextAreaElement;
    const email = screen.getByLabelText(/email, only if you want a reply/i) as HTMLInputElement;
    expect(message.tagName).toBe('TEXTAREA');
    expect(email.type).toBe('email');
    expect(message.className).toMatch(/text-body/); // the kit's 16px
    expect(email.className).toMatch(/text-body/);
    expect(email.className).toMatch(/min-h-11|h-11|h-\[4[4-9]px\]/);
    // The trading bot tick box asked for interest in a practice account that already exists, so it went (Lyra-comms, 17 Dec).
    expect(screen.queryByText(/trading bot/i)).toBeNull();
  });
});
