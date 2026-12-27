'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, ChevronDown, Mail, Moon, Sun } from 'lucide-react';
import { doubtLine, type SentMessage } from '@/lib/messaging/centre';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { howItWorks } from '@/lib/how-it-works-links';
import { PageHeader } from '@/components/ScreenKitForms';
import { Action, EmptyState, GroupLabel, ICON, IconTile, ListCard, Notice, SourceLine, Tag, TextAction } from '@/components/ScreenKit';
import { LogoTile } from '@/components/LogoTile';
import { kindOf, MessageWeek, weekOf } from '@/components/account/MessageWeek';

const ONE_COLUMN = 'grid grid-cols-[minmax(0,1fr)] gap-[12px]';
/** On a laptop the week stands beside the list, with the last line under it. */
const COLUMNS = `${ONE_COLUMN} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-[16px]`;

type Loaded = { status: 'ready'; signedIn: boolean; messages: SentMessage[]; oldest?: string } | { status: 'unavailable' } | null;

async function read(accounts: boolean): Promise<Loaded> {
  if (!accounts) return { status: 'ready', signedIn: false, messages: [] };
  try {
    const response = await fetch('/api/messages', { cache: 'no-store' });
    const body = (await response.json()) as { ok?: boolean; demo?: boolean; messages?: SentMessage[]; oldest?: string };
    if (response.status === 401 || body.demo) return { status: 'ready', signedIn: false, messages: [] };
    if (!response.ok || !body.ok || !body.messages) return { status: 'unavailable' };
    return { status: 'ready', signedIn: true, messages: body.messages, oldest: body.oldest };
  } catch {
    return { status: 'unavailable' };
  }
}

function groupByDay(rows: SentMessage[]) {
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const groups = new Map<string, SentMessage[]>();
  for (const row of rows) {
    const time = new Date(row.at);
    const label = time.toDateString() === now.toDateString() ? 'Today'
      : time.toDateString() === yesterday.toDateString() ? 'Yesterday'
      : time.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const group = groups.get(label) ?? [];
    group.push(row);
    groups.set(label, group);
  }
  return [...groups];
}

const channelNames: Record<string, string> = { telegram: 'Telegram', slack: 'Slack', whatsapp: 'WhatsApp' };

const via = (message: SentMessage) => message.channels.map((channel) => channelNames[channel] ?? channel).join(', ');

/** Refused, or sent with no clear answer. */
const notConfirmed = (message: SentMessage) => message.outcome === 'failed' || message.outcome === 'unconfirmed';

/** How it went, in full, for the opened row. */
function outcomeLine(message: SentMessage): string {
  if (message.outcome === 'waiting') return 'Not sent yet - waiting for quiet hours or your hourly limit';
  if (message.outcome === 'failed') return `Could not be delivered by ${via(message)}`;
  if (message.outcome === 'unconfirmed') return doubtLine(message.doubt, via(message));
  return `Sent by ${via(message)}${message.opened ? ' - opened' : ''}`;
}

const clock = (at: string) => new Date(at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '');

/** After the time on the row, as drawn: the channel ("8:12 am, Telegram"), "held", when it was let go, or that it failed. */
function rowLine(message: SentMessage): string {
  if (message.outcome === 'waiting') return ', held';
  if (message.outcome === 'failed') return ` \u00b7 Could not be delivered by ${via(message)}`;
  // As drawn (account-messages-delivery.html); the opened row says what the doubt is.
  if (message.outcome === 'unconfirmed') return message.doubt === 'no_reason' ? ' \u00b7 No record that it arrived' : ` \u00b7 May not have arrived on ${via(message)}`;
  if (message.heldTo) return `, held to ${clock(message.heldTo)}`;
  return `, ${via(message)}`;
}

/** Why it came, as a tag. Anything centre.ts does not know (it falls back to "a Lyra alert") gets none. */
function reasonTag(why: string): string | null {
  if (why.startsWith('schedule')) return 'Scheduled';
  if (why.startsWith('you asked')) return 'Test';
  if (!why.startsWith('rule')) return null;
  if (/a level you set/.test(why)) return 'Your level';
  if (/you hold|holding/.test(why)) return 'You hold it';
  if (/you watch/.test(why)) return 'You watch it';
  return 'Your alerts';
}

/** What it is about: the company's own mark for an alert that names one, and a sun or a moon for a scheduled message. */
function MessageTile({ message }: { message: SentMessage }) {
  const kind = kindOf(message);
  if (kind === 'Alert' && message.symbol) return <LogoTile symbol={message.symbol} />;
  return <IconTile row icon={kind !== 'Scheduled' ? Bell : new Date(message.at).getHours() < 12 ? Sun : Moon} />;
}

/**
 * One message as account-messages-v3.html draws it: its mark, its title, then the time and channel, with the reason as
 * a tag. It opens in place to the message, why it came, how it went and the two settings that change it.
 */
function MessageRow({ message }: { message: SentMessage }) {
  const tag = reasonTag(message.why);
  return (
    <li className="border-b border-line last:border-b-0">
      <details className="group">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-[12px] py-[8px] [&::-webkit-details-marker]:hidden">
          <MessageTile message={message} />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-body font-semibold text-ink">{message.title}</span>
            <span className="mt-0.5 block text-xs text-ink-3">
              <time dateTime={message.at}>{clock(message.at)}</time>
              {rowLine(message)}
            </span>
          </span>
          {tag && <span className="shrink-0"><Tag kind="muted">{tag}</Tag></span>}
          {/* The smallest phone has no room for it beside the tag, as drawn. */}
          <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3 group-open:rotate-180 max-[359px]:hidden" />
        </summary>
        <div className="space-y-2 break-words pb-3 text-sub text-ink-2">
          <p className="whitespace-pre-line">{message.body}</p>
          <p><b className="font-semibold text-ink">Why:</b> {message.why}.</p>
          {message.detail && <p>{message.detail}</p>}
          {/* Said once in the down colour, here and not on the row (account-messages-delivery.html). */}
          <p className={notConfirmed(message) ? 'font-semibold text-negative' : undefined}>{outcomeLine(message)}.</p>
          {message.notSentAgain && <p>It was not sent again.</p>}
          <p className="flex flex-wrap gap-x-4">
            {notConfirmed(message) && message.channels.includes('telegram') && <TextAction href="/telegram" label="Reconnect Telegram" />}
            <TextAction href="/account/notifications" label="Change what Lyra sends" />
            <TextAction href="/account/schedule" label="Quiet hours" />
          </p>
        </div>
      </details>
    </li>
  );
}

/** Grey outlines in the shape of what comes: the week, then two days of messages. */
function MessagesOutline() {
  const card = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';
  const bar = (look: string) => <span className={`block rounded-control bg-well ${look}`} />;
  return (
    <section aria-busy="true" aria-label="Loading your messages">
      <div aria-hidden className={COLUMNS}>
        <div className={card}>
          {bar('h-[20px] w-[30%]')}
          {bar('h-[16px] w-[60%]')}
          {bar('h-[40px]')}
        </div>
        <div className="grid min-w-0 gap-[12px]">
          {['w-[20%]', 'w-[25%]'].map((day) => (
            <div key={day} className="grid gap-[12px]">
              {bar(`h-[16px] ${day}`)}
              <div className={card}>
                {bar('h-[44px]')}
                {bar('h-[44px]')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function MessageCentre() {
  const accounts = isSupabaseConfigured();
  const [loaded, setLoaded] = useState<Loaded>(null);
  const load = useCallback(async () => setLoaded(await read(accounts)), [accounts]);

  useEffect(() => {
    void load();
  }, [load]);

  const why = howItWorks('sent');
  const ready = loaded?.status === 'ready' ? loaded : null;
  const week = ready ? weekOf(ready.messages, ready.oldest) : null;

  return (
    <div className={`mx-auto max-w-xl space-y-[12px] ${loaded === null || week ? 'xl:max-w-[960px]' : ''}`}>
      <PageHeader backHref="/account" title="Messages" />

      {loaded === null && <MessagesOutline />}

      {loaded?.status === 'unavailable' && (
        <>
          <Notice kind="trouble" headline="Messages: data unavailable" lines={['Nothing was changed.', 'Messages already sent are not lost.']} />
          <Action wide quiet onClick={() => void load()}>
            Try again
          </Action>
        </>
      )}

      {ready?.messages.length === 0 && (
        <section className="terminal-panel rounded-panel">
          {/* The one button, for everyone: Notifications is where alerts start, signed in or not. */}
          <EmptyState icon={Mail} line="No messages yet" action={<Action href="/account/notifications">Turn on alerts</Action>} link={{ label: 'Why you get a message', href: why }} />
        </section>
      )}

      {ready && ready.messages.length > 0 && (
        <div className={week ? COLUMNS : ONE_COLUMN}>
          {week && <MessageWeek week={week} />}
          <div className={`grid min-w-0 gap-[12px] ${week ? 'xl:col-start-2 xl:row-span-2 xl:row-start-1' : ''}`}>
            {groupByDay(ready.messages).map(([day, messages]) => (
              <div key={day} className="grid min-w-0 gap-[12px]">
                <GroupLabel>{day}</GroupLabel>
                <ListCard label={day}>
                  {messages.map((message) => (
                    <MessageRow key={message.id} message={message} />
                  ))}
                </ListCard>
              </div>
            ))}
          </div>
          <div className="text-center">
            <SourceLine words="Last 100 account messages." href={why} linkLabel="Why you get a message" />
          </div>
        </div>
      )}
    </div>
  );
}
