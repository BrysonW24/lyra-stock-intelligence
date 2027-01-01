'use client';

import { useCallback, useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { Action, EmptyState, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import type { NotificationApiState } from '@/components/notifications/DeliveryChannels';
import { SettingRow } from '@/components/notifications/SettingRow';
import { TelegramTimes } from '@/components/notifications/TelegramTimes';
import { howItWorks } from '@/lib/how-it-works-links';
import { loadDeviceProfile } from '@/lib/preferences/device';
import { normaliseSchedule } from '@/lib/preferences/schedule';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { sendsOf, type SendRow, type SendsFacts, type Times } from './sends';

type Loaded = { status: 'signedOut' } | { status: 'unavailable' } | { status: 'ready'; facts: SendsFacts };

interface Reply {
  status: number;
  body: Record<string, unknown> | null;
}

async function ask(url: string): Promise<Reply> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    return { status: 0, body: null };
  }
}

/**
 * The reader's message times, read as Message times reads them (schedule-settings.ts): the account's own, or what
 * this device holds while the account has none. Null when the read failed, so a default is never shown as theirs.
 */
function timesOf(profile: Reply): Times | null {
  const device = () => loadDeviceProfile().schedule;
  if (profile.status === 200 && profile.body?.ok === true) {
    return profile.body.stored ? normaliseSchedule((profile.body.profile as { schedule?: unknown } | undefined)?.schedule) : device();
  }
  // Nowhere on the account to keep them yet: this device is where they are.
  return profile.body?.unavailable === true ? device() : null;
}

/** Both reads at once. The settings decide the page; the times alone can be missing. */
export async function loadSends(): Promise<Loaded> {
  const [settings, profile] = await Promise.all([ask('/api/notifications'), ask('/api/preferences')]);
  if (settings.status === 401) return { status: 'signedOut' };
  const account = settings.body as NotificationApiState | null;
  if (settings.status !== 200 || !account?.ok || !account.preferences) return { status: 'unavailable' };
  return {
    status: 'ready',
    facts: {
      prefs: account.preferences,
      briefingsOnly: account.briefingsOnly === true,
      snoozedUntil: account.snoozedUntil ?? null,
      marketReads: account.marketReads ?? null,
      times: timesOf(profile),
    },
  };
}

/** Grey outlines in the shape of what comes, while the settings are read: never a word that may be wrong. */
function SendsOutline() {
  const bar = (look: string) => <span className={`block rounded-control bg-well ${look}`} />;
  return (
    <section aria-busy="true" aria-label="Loading what Lyra sends">
      <div aria-hidden className="grid gap-[12px]">
        {[2, 4, 2].map((count, card) => (
          <div key={card} className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
            {bar('h-[20px] w-[40%]')}
            {Array.from({ length: count }, (_, row) => <span key={row}>{bar('h-[36px]')}</span>)}
          </div>
        ))}
      </div>
    </section>
  );
}

const rowsOf = (rows: SendRow[]) => rows.map(({ id, ...row }) => <SettingRow key={id} {...row} />);

/**
 * "What Lyra sends" (v4-17): one list of every setting that decides what an account is sent and when, with what is
 * really coming for each. It changes nothing: every row opens the page where it is set.
 */
export function WhatLyraSends() {
  const accounts = isSupabaseConfigured();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const load = useCallback(async () => {
    setLoaded(null);
    setLoaded(await loadSends());
  }, []);

  useEffect(() => {
    if (accounts) void load();
  }, [accounts, load]);

  const sends = loaded?.status === 'ready' ? sendsOf(loaded.facts) : null;
  const why = howItWorks('sent');

  return (
    <div className="mx-auto max-w-xl space-y-[12px]">
      <PageHeader backHref="/account" title="What Lyra sends" />

      {!accounts && (
        <section className="terminal-panel rounded-panel">
          <EmptyState icon={Send} line="Solo does not send messages." link={{ label: 'Why you get a message', href: why }} />
        </section>
      )}

      {accounts && loaded === null && <SendsOutline />}

      {loaded?.status === 'signedOut' && (
        <section className="terminal-panel rounded-panel">
          <EmptyState icon={Send} line="Sign in to see what Lyra sends you." action={<Action href="/auth/login">Sign in</Action>} link={{ label: 'Why you get a message', href: why }} />
        </section>
      )}

      {loaded?.status === 'unavailable' && (
        <>
          <Notice kind="trouble" headline="What Lyra sends: data unavailable" lines={['Nothing was changed.', 'Messages keep arriving as they were set.']} />
          <Action wide quiet onClick={() => void load()}>
            Try again
          </Action>
        </>
      )}

      {sends && (
        <>
          {sends.places.length === 0 && (
            <>
              <Notice kind="caution" headline="Lyra has nowhere to send to yet." lines={['Nothing is sent until a place is connected.']} />
              <Action wide href="/account/notifications">
                Connect a place
              </Action>
            </>
          )}
          <ListCard title="As it happens">{rowsOf(sends.alerts)}</ListCard>
          {/* A briefs only account has three briefs at fixed times, as Notifications lists them. */}
          {sends.briefs ? <TelegramTimes alertsSaid /> : <ListCard title="On a schedule">{rowsOf(sends.scheduled)}</ListCard>}
          <ListCard title="Where and when">{rowsOf(sends.reach)}</ListCard>
          <ListCard label="Sent">
            <SettingRow name="Messages" second="What Lyra sent you" href="/account/messages" />
          </ListCard>
          <div className="text-center">
            <SourceLine words="Each row opens the page where it is set." href={why} linkLabel="Why you get a message" />
          </div>
        </>
      )}
    </div>
  );
}
