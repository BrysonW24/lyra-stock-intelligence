'use client';

import { useEffect, useState } from 'react';
import { dateWords } from '@/lib/date-words';
import { Notice, TextAction } from '@/components/ScreenKit';
import { StatusCard } from '@/components/ScreenKitCards';
import { SettingsLoading } from '@/components/account/SettingsLoading';
import { ConnectPath, telegramOn, TelegramSignedOutCard, type TelegramSummary } from '@/components/notifications/TelegramCard';
import { alertStatus } from '@/lib/alert-status';
import { accountAlertsChoice } from '@/lib/alerts-control';
import { doubtLine, lastTelegramFailure, type SentMessage } from '@/lib/messaging/centre';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';
import {
  READ_SAVE_ERROR,
  saveMarketReads,
  TelegramConnect,
  TelegramConnectedControls,
  verifiedDestination,
  type NotificationApiState,
} from './DeliveryChannels';

function when(at: string): string {
  const words = dateWords(new Date(at));
  return words ? `${words.weekday}, ${words.day} ${words.month}, ${words.clock}` : 'a time that was not recorded';
}

/** The settings this page has read, summed up as Home sums them (src/lib/home-account.ts), so the two cards agree. */
function summaryOf(account: NotificationApiState): TelegramSummary {
  const prefs = account.preferences ?? DEFAULT_NOTIFICATION_PREFERENCES;
  const snoozed = account.snoozedUntil ?? null;
  const choice = accountAlertsChoice(prefs, snoozed);
  return {
    daily: prefs.dailyDigest,
    weekly: prefs.weeklyDigest,
    instant: prefs.instantAlerts,
    // A running snooze counts, as the sender counts it. Alerts switched off are Off, not muted.
    muted: prefs.instantAlerts && (prefs.muteAll || prefs.alertMode === 'muted'),
    alerts: alertStatus({
      briefsOnly: account.briefingsOnly === true,
      muted: choice === 'muted',
      snoozed: snoozed !== null,
      stockAlertsOff: !prefs.instantAlerts,
      modeChosen: choice !== null,
      quietHoursEnabled: prefs.quietHoursEnabled,
      quietStart: prefs.quietStart,
      quietEnd: prefs.quietEnd,
    }).word,
  };
}

type Status = 'loading' | 'signedOut' | 'failed' | 'ready' | 'solo';

/**
 * The reader's own Telegram connection at the top of /telegram, from the same read and the same card as
 * Notifications: Connect (with its 10-minute link and its waiting and run-out states), or "Telegram is on" with
 * what reaches the reader, the read switch, message times, Reconnect and STOP. A reader who has just connected
 * comes back to all three dots filled. When the newest message to Telegram was refused, it
 * says so from the rows Messages already shows. Nothing about delivery is decided here.
 */
export function TelegramStatusCard() {
  const [status, setStatus] = useState<Status>('loading');
  const [account, setAccount] = useState<NotificationApiState>({});
  const [failure, setFailure] = useState<SentMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Connected in this visit: the path is shown finished over the card (frame 20). */
  const [arrived, setArrived] = useState(false);
  const connected = status === 'ready' && !!verifiedDestination(account, 'telegram');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/notifications', { cache: 'no-store', signal: controller.signal }).then(async (res) => {
      const data = await res.json() as NotificationApiState;
      if (controller.signal.aborted) return;
      if (data.demo) {
        setStatus('solo');
        return;
      }
      if (res.status === 401) {
        setStatus('signedOut');
        return;
      }
      if (!res.ok || !data.ok || !data.preferences) throw new Error();
      setAccount(data);
      setStatus('ready');
    }).catch(() => { if (!controller.signal.aborted) setStatus('failed'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!connected) {
      setFailure(null);
      return;
    }
    const controller = new AbortController();
    fetch('/api/messages', { cache: 'no-store', signal: controller.signal }).then(async (res) => {
      const data = await res.json() as { ok?: boolean; messages?: SentMessage[] };
      if (!controller.signal.aborted && res.ok && data.ok) setFailure(lastTelegramFailure(data.messages ?? []));
    }).catch(() => {
      // Messages could not be read: the card says nothing about a send it cannot see.
    });
    return () => controller.abort();
  }, [connected]);

  function paired(data: NotificationApiState) {
    setAccount(data);
    setArrived(true);
  }

  async function changeReads(on: boolean) {
    setBusy(true);
    setError(null);
    if (await saveMarketReads(on)) setAccount((current) => ({ ...current, marketReads: { on } }));
    else setError(READ_SAVE_ERROR);
    setBusy(false);
  }

  if (status === 'solo') return null;
  if (status === 'loading') return <div className="mt-4"><SettingsLoading rows={2} label="Loading your Telegram connection" /></div>;
  if (status === 'signedOut') return <div className="mt-4"><TelegramSignedOutCard /></div>;
  if (status === 'failed') {
    return <div className="mt-4"><Notice kind="trouble" headline="Your notification settings could not be loaded." lines={['Reload the page to try again.']} /></div>;
  }
  if (!connected) return <div className="mt-4"><TelegramConnect account={account} onPaired={paired} /></div>;
  const on = telegramOn(summaryOf(account));
  const trouble = failure ? (
    <Notice
      kind="caution"
      {...(failure.outcome === 'failed'
        ? {
            headline: 'Your last message did not reach Telegram.',
            lines: [`${failure.title}, ${when(failure.at)}: could not be delivered by Telegram.`, 'If you blocked Lyra or deleted the chat, reconnect to start again.'],
          }
        : {
            headline: `${doubtLine(failure.doubt, 'Telegram')}.`,
            lines: [`${failure.title}, ${when(failure.at)}.`, 'Open Telegram to see if it is there.'],
          })}
    />
  ) : null;
  return (
    <div className="mt-4">
      {arrived ? <ConnectPath reached={3} /> : null}
      <StatusCard
        {...on}
        tag={failure ? { label: failure.outcome === 'failed' ? 'Not delivered' : 'Not confirmed', kind: 'caution' } : on.tag}
        note={trouble}
      >
        <TelegramConnectedControls account={account} onReads={changeReads} onPaired={paired} disabled={busy} />
        {error && <p role="alert" className="text-sub text-negative-soft">{error}</p>}
        {failure && <TextAction href="/account/messages" label="See it in Messages" />}
      </StatusCard>
    </div>
  );
}
