// @vitest-environment jsdom
/**
 * Your read, as telegram-tune-v3.html draws the setting in the app (frames 4, 12 and 13): the read as an
 * ordered list, the themes, the reader's own words, how much, when, and Save. It saves a choice and sends
 * nothing, so the page never gives a time for a read that is not coming.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadTuner } from '../ReadTuner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ usePathname: () => '/account/read', useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }));

const kept = { themes: ['cybersecurity', 'agi-infrastructure', 'semiconductors'], other: '', detail: 'headlines', when: 'both' };
const theirs = () => Response.json({ ok: true, stored: true, profile: { version: 1, readTune: kept } });

/** An account site: GET answers with `read`, PUT with `write`. Every body sent is kept. */
function account(read: () => Response | Promise<Response>, write: (sent: { readTune: typeof kept }) => Response = (sent) => Response.json({ ok: true, profile: { version: 1, readTune: sent.readTune } })) {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  const sent: Array<{ readTune: typeof kept }> = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    expect(url).toBe('/api/preferences');
    if (init?.method !== 'PUT') return read();
    sent.push(JSON.parse(String(init.body)));
    return write(sent[sent.length - 1]!);
  });
  return sent;
}

const card = () => screen.findByRole('region', { name: 'Your next read' });
const rows = (region: HTMLElement) => within(region).getAllByRole('listitem').map((row) => [row.textContent, row.querySelectorAll('[data-check="pass"]').length]);
const chip = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  installMemoryStorage();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the setting', () => {
  it('draws the saved read in its order, with a dot for each item a theme may get', async () => {
    account(theirs);
    render(<ReadTuner />);
    const next = await card();
    expect(screen.getByRole('heading', { level: 1, name: 'Your read' })).toBeTruthy();
    expect(screen.getByText('Pick up to three themes')).toBeTruthy();
    expect(rows(next)).toEqual([['CybersecurityUp to 3 items', 3], ['AIUp to 2 items', 2], ['ChipsUp to 1 item', 1]]);
    expect(next.querySelector('[data-order-words]')?.textContent).toBe('In this order');
    expect(within(screen.getByRole('group', { name: 'Themes' })).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
      ['AI', 'true'], ['Robotics', 'false'], ['Cybersecurity', 'true'], ['Quantum computing', 'false'],
      ['Policy and politics', 'false'], ['Chips', 'true'], ['Markets and macro', 'false'], ['My names only', 'false'],
    ]);
    expect(screen.getByRole('radio', { name: 'Headlines' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Both' }).getAttribute('aria-checked')).toBe('true');
  });

  it('promises no read: it says the choice is kept and nothing is built from it, and gives no time', async () => {
    account(theirs);
    const { container } = render(<ReadTuner />);
    const next = await card();
    expect(next.textContent).toContain('Not in use yet');
    expect(next.textContent).toContain('No read is built from it yet.');
    expect(container.textContent).not.toMatch(/tomorrow|8:45/i);
  });

  it('starts from the four tech themes, with no count claimed for them', async () => {
    account(() => Response.json({ ok: true, stored: false, profile: { version: 1 } }));
    render(<ReadTuner />);
    const next = await card();
    expect(rows(next)).toEqual([['AI', 0], ['Robotics', 0], ['Cybersecurity', 0], ['Quantum computing', 0]]);
    expect(next.querySelector('[data-order-words]')?.textContent).toBe('The four tech themes, until you pick');
  });

  it('refuses a fourth theme in words, and lets "My names only" stand alone', async () => {
    account(theirs);
    render(<ReadTuner />);
    const next = await card();
    fireEvent.click(chip('Robotics'));
    expect(chip('Robotics').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Three is the most, so take one off to add another')).toBeTruthy();
    fireEvent.click(chip('My names only'));
    expect(screen.queryByText('Three is the most, so take one off to add another')).toBeNull();
    expect(chip('Cybersecurity').getAttribute('aria-pressed')).toBe('false');
    expect(rows(next)).toEqual([['Your names', 0]]);
    expect(next.querySelector('[data-order-words]')?.textContent).toBe('Only what you hold or watch, once you save');
  });

  it('saves every answer to the account, and drops the saved line when one changes', async () => {
    const sent = account(theirs);
    render(<ReadTuner />);
    await card();
    fireEvent.click(chip('AI'));
    fireEvent.click(chip('Markets and macro'));
    fireEvent.change(screen.getByLabelText('Something else'), { target: { value: ' sales ' } });
    fireEvent.click(screen.getByRole('radio', { name: 'With a paragraph each' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Evening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved to your account.')).toBeTruthy();
    expect(sent).toEqual([{ readTune: { themes: ['cybersecurity', 'semiconductors', 'macro'], other: 'sales', detail: 'paragraph', when: 'evening' } }]);
    fireEvent.click(screen.getByRole('radio', { name: 'Both' }));
    expect(screen.queryByText('Saved to your account.')).toBeNull();
  });
});

describe('when it cannot', () => {
  it('holds the page in outline while the choice is read', async () => {
    let answer: (reply: Response) => void = () => {};
    account(() => new Promise<Response>((done) => { answer = done; }));
    const { container } = render(<ReadTuner />);
    expect(screen.getByRole('status').textContent).toBe('Reading your choice');
    expect(container.querySelectorAll('[data-outline]')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await act(async () => answer(theirs()));
    expect(await card()).toBeTruthy();
    expect(container.querySelector('[data-outline]')).toBeNull();
  });

  it('says a save failed, keeps the last saved read in the list and the new picks to try again', async () => {
    let works = false;
    const sent = account(theirs, (body) => (works ? Response.json({ ok: true, profile: { version: 1, readTune: body.readTune } }) : Response.json({ ok: false }, { status: 500 })));
    render(<ReadTuner />);
    const next = await card();
    fireEvent.click(chip('AI'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain('Your read did not save');
    expect(notice.textContent).toContain('Nothing changed.');
    await waitFor(() => expect(document.activeElement?.contains(notice)).toBe(true));
    expect(rows(next).map(([name]) => name)).toEqual(['CybersecurityUp to 3 items', 'AIUp to 2 items', 'ChipsUp to 1 item']);
    expect(chip('AI').getAttribute('aria-pressed')).toBe('false');
    expect(next.querySelector('[data-order-words]')?.textContent).toBe('Your last saved choice');

    works = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Saved to your account.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(rows(next).map(([name]) => name)).toEqual(['CybersecurityUp to 3 items', 'ChipsUp to 2 items']);
    expect(next.querySelector('[data-order-words]')?.textContent).toBe('In this order');
    expect(sent).toHaveLength(2);
  });

  it('claims no saved choice when the first save of all fails', async () => {
    account(() => Response.json({ ok: true, stored: false, profile: { version: 1 } }), () => Response.json({ ok: false }, { status: 500 }));
    render(<ReadTuner />);
    const next = await card();
    fireEvent.click(chip('Chips'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('alert');
    expect(next.querySelector('[data-order-words]')?.textContent).toBe('The four tech themes, until your choice saves');
  });

  it('asks for a sign-in, not another try, when the sign-in ended before Save', async () => {
    account(theirs, () => Response.json({ ok: false }, { status: 401 }));
    render(<ReadTuner />);
    await card();
    fireEvent.click(chip('AI'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const signIn = await screen.findByRole('link', { name: 'Sign in' });
    await waitFor(() => expect(document.activeElement?.contains(signIn)).toBe(true));
    expect(screen.queryByText('Your read did not save')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('shows no choice when the saved one could not be read, and offers one way to read it again', async () => {
    const replies = [() => Response.json({ ok: false }, { status: 500 }), theirs];
    account(() => replies.shift()!());
    render(<ReadTuner />);
    expect((await screen.findByRole('alert')).textContent).toContain('Your choice could not be read just now');
    expect(screen.queryByRole('group', { name: 'Themes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(rows(await card())).toHaveLength(3);
  });

  it('is switched off for a visitor who is signed out, says why, and never says it keeps their choice', async () => {
    account(() => Response.json({ ok: false }, { status: 401 }));
    const { container } = render(<ReadTuner />);
    const next = await card();
    expect(screen.getByText('Sign in to choose what your read covers')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(container.querySelector('fieldset')?.disabled).toBe(true);
    expect(next.textContent).not.toContain('Lyra keeps your choice');
  });
});

describe('Solo', () => {
  it('keeps the choice on the device, asks no server, and says Solo sends no messages', async () => {
    const asked = vi.fn();
    vi.stubGlobal('fetch', asked);
    render(<ReadTuner />);
    const next = await card();
    expect(next.textContent).toContain('Solo sends no messages.');
    fireEvent.click(chip('Chips'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved on this device only.')).toBeTruthy();
    cleanup();
    render(<ReadTuner />);
    expect(rows(await card())).toEqual([['ChipsUp to 3 items', 3]]);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('the example on a laptop', () => {
  it('is named as made up, and gains a paragraph when one is asked for', async () => {
    account(theirs);
    const { container } = render(<ReadTuner />);
    await card();
    const example = screen.getByRole('group', { name: 'Example read' });
    expect(screen.getByText('An example for Cybersecurity, with made-up news and figures')).toBeTruthy();
    // A phone has no room for it beside the choices, so it is drawn from 1280 up.
    expect(example.parentElement?.className).toMatch(/(^| )hidden .*xl:grid/);
    expect(container.querySelector('[data-example-paragraph]')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'With a paragraph each' }));
    expect(container.querySelector('[data-example-paragraph]')).not.toBeNull();
  });
});
