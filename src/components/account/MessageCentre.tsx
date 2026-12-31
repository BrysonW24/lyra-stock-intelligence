'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, ChevronDown, Mail, Moon, Smartphone, Sun } from 'lucide-react';
import { communitySignupHref } from '@/lib/community';
import { doubtLine, type SentMessage } from '@/lib/messaging/centre';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { howItWorks } from '@/lib/how-it-works-links';
import { PageHeader } from '@/components/ScreenKitForms';
import { Action, EmptyState, GroupLabel, ICON, ListCard, Notice, SourceLine, TextAction } from '@/components/ScreenKit';
import { LogoTile } from '@/components/LogoTile';
import { ChannelLogo } from '@/components/notifications/ChannelLogo';
import { kindOf, MessageWeek, weekOf } from '@/components/account/MessageWeek';

const ONE_COLUMN = 'grid grid-cols-[minmax(0,1fr)] gap-[12px]';
/** On a laptop the week stands beside the list, with the last line under it. */
const COLUMNS = `${ONE_COLUMN} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-[16px]`;

/** `signedOut` is a reader with no account open where accounts exist. Nothing was looked up, so the page never says there is nothing. */
type Loaded = { status: 'ready'; signedOut?: true; messages: SentMessage[]; oldest?: string } | { status: 'unavailable' } | null;

async function read(accounts: boolean): Promise<Loaded> {
  if (!accounts) return { status: 'ready', messages: [] };
  try {
    const response = await fetch('/api/messages', { cache: 'no-store' });
    const body = (await response.json()) as { ok?: boolean; demo?: boolean; messages?: SentMessage[]; oldest?: string };
    if (response.status === 401) return { status: 'ready', signedOut: true, messages: [] };
    if (body.demo) return { status: 'ready', messages: [] };
    if (!response.ok || !body.ok || !body.messages) return { status: 'unavailable' };
    return { status: 'ready', messages: body.messages, oldest: body.oldest };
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

const channelNames: Record<string, string> = { telegram: 'Telegram', slack: 'Slack', whatsapp: 'WhatsApp', push: 'phone notification' };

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

/** A whole hour is said short, as `shortClock` says the settings' hours: "7am", and "8:12am" as it is. */
const clock = (at: string) => new Date(at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').replace(/:00(?=[ap]m$)/i, '');

/** What went wrong, said first on the row. The opened row says it in full, and what a doubt is. */
function troubleWords(message: SentMessage): string | null {
  if (message.outcome === 'failed') return 'Not delivered';
  if (message.outcome === 'unconfirmed') return message.doubt === 'no_reason' ? 'No record that it arrived' : 'May not have arrived';
  return null;
}

/** Why it came, in two or three words after the time. Anything centre.ts does not know (it falls back to "a Lyra alert") gets none. */
function reasonWords(why: string): string | null {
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
  const Icon = kind !== 'Scheduled' ? Bell : new Date(message.at).getHours() < 12 ? Sun : Moon;
  // The box a company's mark has, so every title starts in one line and no colour stands for a time of day.
  return (
    <span aria-hidden className="grid h-[36px] w-[36px] shrink-0 place-items-center rounded-control bg-well text-ink-2">
      <Icon size={ICON.body} strokeWidth={ICON.stroke} />
    </span>
  );
}

/**
 * Where it went, or was meant to go: each channel's own mark, named in the row's words for a reader who cannot see it. One
 * still waiting has none, and one not known to have arrived is grey: in colour the mark would say it went.
 */
function ChannelMarks({ channels, grey }: { channels: string[]; grey: boolean }) {
  return channels.length === 0 ? null : (
    <span data-marks={grey ? 'grey' : 'colour'} className={`flex shrink-0 items-center gap-[4px] ${grey ? 'opacity-60 grayscale' : ''}`}>
      {channels.map((channel) => (channel === 'telegram' || channel === 'slack' || channel === 'whatsapp' ? (
        <ChannelLogo key={channel} channel={channel} size={20} />
      ) : (
        <Smartphone key={channel} aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="text-ink-3" />
      )))}
    </span>
  );
}

/**
 * One message as account-messages-b-v3.html draws it: its mark, its title, then two facts in quiet words
 * (when it came and why, or that it was held or not delivered), and the mark of its channel. It opens in place to the
 * message, why it came, how it went and the two settings that change it.
 */
function MessageRow({ message }: { message: SentMessage }) {
  const trouble = troubleWords(message);
  const reason = reasonWords(message.why);
  const held = message.outcome === 'waiting' ? 'held' : message.heldTo ? `held to ${clock(message.heldTo)}` : null;
  return (
    <li className="border-b border-line last:border-b-0">
      <details className="group">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-[12px] py-[8px] [&::-webkit-details-marker]:hidden">
          <MessageTile message={message} />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-body font-semibold text-ink">{message.title}</span>
            <span className="mt-0.5 block text-xs text-ink-3">
              {/* Amber, as the Telegram page tags it. Red is kept for a price that fell. */}
              {trouble && <><span className="text-accent">{trouble}</span>{' \u00b7 '}</>}
              <time dateTime={message.at} className="whitespace-nowrap">{clock(message.at)}</time>
              {held ? <>, <span className="whitespace-nowrap">{held}</span></> : null}
              {reason && !trouble && !held ? ` \u00b7 ${reason}` : null}
              {message.channels.length > 0 && <span className="sr-only">, {via(message)}</span>}
            </span>
          </span>
          <ChannelMarks channels={message.channels} grey={trouble !== null} />
          {/* The smallest phone has no room for it beside two marks, as drawn. */}
          <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3 group-open:rotate-180 max-[359px]:hidden" />
        </summary>
        <div className="space-y-2 break-words pb-3 text-sub text-ink-2">
          <p className="whitespace-pre-line">{message.body}</p>
          <p><b className="font-semibold text-ink">Why:</b> {message.why}.</p>
          {message.detail && <p>{message.detail}</p>}
          {/* The row has it in amber, so here it is in ink. */}
          <p className={notConfirmed(message) ? 'font-semibold text-ink' : undefined}>{outcomeLine(message)}.</p>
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
          <EmptyState
            icon={Mail}
            line={ready.signedOut ? 'Sign in to see your messages.' : 'No messages yet'}
            // Solo sends nothing, so it offers the account that can, never a switch it does not have.
            action={ready.signedOut ? <Action href="/auth/login">Sign in</Action> : !accounts ? <Action href={communitySignupHref('solo-messages')}>Create a free account</Action> : <Action href="/account/notifications">Turn on alerts</Action>}
            link={{ label: 'Why you get a message', href: why }}
          />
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
