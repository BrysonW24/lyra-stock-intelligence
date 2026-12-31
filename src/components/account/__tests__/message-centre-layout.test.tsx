// @vitest-environment jsdom
/**
 * Messages as account-messages-b-v3.html draws it: rows straight in each day's list with the reason in quiet
 * words and the channel's own mark at the end, the kit's empty state with the one button, and one "Why you get a message" link. Every message,
 * why line and setting link is still there: the links sit in the opened row.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { communitySignupHref } from '@/lib/community';
import { MessageCentre } from '../MessageCentre';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const accounts = () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
};

const message = (id: string, why: string) => ({ id, at: '2026-12-07T09:00:00Z', title: `Message ${id}`, body: 'b', why, detail: null, outcome: 'sent', channels: ['telegram'], opened: false });

describe('Messages layout', () => {
  it('puts each message straight in its day list, with the reason in words and no pill', async () => {
    accounts();
    const messages = [message('a', 'schedule - your daily summary'), message('b', 'rule - a price move in a name you hold'), message('c', 'you asked for a test message'), message('d', 'a Lyra alert'), message('e', 'rule - a price move on a name you watch'), message('f', 'rule - a theme alert')];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages })));
    const { container } = render(<MessageCentre />);
    await screen.findByText('Message a');
    expect(container.querySelector('ul ul')).toBeNull();
    const summary = (id: string) => screen.getByText(`Message ${id}`).closest('summary')!;
    const reasons = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => summary(id).querySelector('time')!.parentElement!.textContent!.match(/ \u00b7 (.+), Telegram$/)?.[1] ?? null);
    // A type centre.ts does not know reads "a Lyra alert": a real alert, so it is never called a test.
    expect(reasons).toEqual(['Scheduled', 'You hold it', 'Test', null, 'You watch it', 'Your alerts']);
    expect(container.querySelector('summary .rounded-full')).toBeNull();
    // As drawn, the row ends at the arrow that says it opens, with the channel's own logo before it.
    const rows = [...container.querySelectorAll('summary')];
    expect(rows.map((row) => row.lastElementChild?.tagName)).toEqual(rows.map(() => 'svg'));
    expect(rows.map((row) => row.querySelectorAll('img[src="/logos/telegram.svg"][alt=""]').length)).toEqual(rows.map(() => 1));
    expect(screen.getAllByText('Why:')[0]!.parentElement?.textContent).toBe('Why: schedule - your daily summary.');
  });

  it('leads an alert with its company, and any other message with a sun, a moon or a bell', async () => {
    accounts();
    const at = (hour: number) => new Date(2026, 11, 7, hour, 30).toISOString();
    const messages = [
      { ...message('nvda', 'rule - a price move in a name you hold'), symbol: 'NVDA' },
      { ...message('morning', 'schedule - your morning and evening read'), at: at(7) },
      { ...message('evening', 'schedule - your morning and evening read'), at: at(18) },
      // A goal message keeps the company it wrote about, and is still a scheduled message.
      { ...message('goal', 'schedule - your goal, once a day'), at: at(9), symbol: 'AMD' },
      message('theme', 'rule - a theme alert'),
    ];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages })));
    render(<MessageCentre />);
    await screen.findByText('Message nvda');
    const lead = (id: string) => {
      const first = screen.getByText(`Message ${id}`).closest('summary')!.firstElementChild!;
      return first.getAttribute('data-letters') ?? first.querySelector('svg')?.getAttribute('class')?.match(/lucide-(sun|moon|bell)/)?.[1];
    };
    expect(['nvda', 'morning', 'evening', 'goal', 'theme'].map(lead)).toEqual(['NV', 'sun', 'moon', 'sun', 'bell']);
  });

  it('draws the week over the list once something was sent in it, and leaves it out when nothing was', async () => {
    accounts();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 1).toISOString();
    const serve = (at: string) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages: [{ ...message('a', 'rule - a theme alert'), at }] })));
    serve(today);
    render(<MessageCentre />);
    const week = await screen.findByRole('region', { name: 'This week' });
    expect(within(week).getByRole('img').getAttribute('aria-label')).toMatch(/^1 message from .+ to today: 1 alert$/);
    expect(week.compareDocumentPosition(screen.getByRole('region', { name: 'Today' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    serve(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 20).toISOString());
    render(<MessageCentre />);
    await screen.findByText('Message a');
    expect(screen.queryByRole('region', { name: 'This week' })).toBeNull();
  });

  it('draws grey outlines while the list is read, and no message', () => {
    accounts();
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
    const { container } = render(<MessageCentre />);
    expect(container.querySelector('[aria-busy="true"][aria-label="Loading your messages"]')).not.toBeNull();
    expect(screen.queryByText('No messages yet')).toBeNull();
    expect(container.querySelector('summary')).toBeNull();
  });

  it('keeps the setting links in the opened row, and ends on one source line with the why link', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, messages: [message('a', 'rule - a theme alert')] })));
    render(<MessageCentre />);
    const opened = (await screen.findByText('Message a')).closest('details') as HTMLElement;
    expect(within(opened).getByRole('link', { name: 'Change what Lyra sends' }).getAttribute('href')).toBe('/account/notifications');
    expect(within(opened).getByRole('link', { name: 'Quiet hours' }).getAttribute('href')).toBe('/account/schedule');
    expect(screen.queryByRole('region', { name: 'Message settings' })).toBeNull();
    const why = screen.getByRole('link', { name: 'Why you get a message' });
    expect(why.getAttribute('href')).toBe('/account/how-it-works#what-gets-sent');
    expect(why.parentElement?.textContent).toBe('Last 100 account messages. Why you get a message');
    // The two notes on what is not listed moved behind that link.
    expect(screen.queryByText(/Direct Telegram deliveries/)).toBeNull();
  });

  it('offers Try again on a failed read', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response('{"ok":false}', { status: 500 }));
    render(<MessageCentre />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it.each([
    ['Solo', false, 200, 'No messages yet', 'Create a free account', communitySignupHref('solo-messages')],
    ['signed out', true, 401, 'Sign in to see your messages.', 'Sign in', '/auth/login'],
    ['signed in', true, 200, 'No messages yet', 'Turn on alerts', '/account/notifications'],
  ] as const)('empty, %s: one line, the one gradient button and the why link', async (_name, withAccounts, status, words, button, href) => {
    if (withAccounts) accounts();
    else {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    }
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(status === 200 ? { ok: true, messages: [] } : { ok: false }), { status }));
    const { container } = render(<MessageCentre />);
    const line = await screen.findByText(words);
    // As drawn, one card holds the line, the button and the link, and nothing more.
    expect(line.closest('section')?.textContent).toBe(`${words}${button}Why you get a message`);
    const links = screen.getAllByRole('link').filter((link) => link.getAttribute('href') !== '/account');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [button, href],
      ['Why you get a message', '/account/how-it-works#what-gets-sent'],
    ]);
    expect(links[0].className).toContain('lyra-brand-gradient');
    expect([...container.querySelectorAll('a, button')].filter((el) => el.className.includes('lyra-brand-gradient'))).toHaveLength(1);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
