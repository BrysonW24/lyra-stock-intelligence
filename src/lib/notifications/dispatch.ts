import { claimRow, consumeClaimRow } from '@/lib/circle/read-claims';
import { destinationSlots } from '@/lib/circle/destination-slot';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { voiceFirstName } from './voice';
import { withProvenTelegram } from './chat-proof';
import { cardMessageLines } from '@/lib/ai/card-lines';
import { randomUUID } from 'node:crypto';
import { countSend, typeForNotification } from '@/lib/messaging/ledger';
import { logSend } from '@/lib/messaging/log';
import { sendWebPush, type StoredPushSubscription } from '@/lib/push/server';
import { buildIdempotencyKey, isReaderLevel, isWithinQuietHours, quietHoursEndAfter, routeNotification, readerLevelMuteReason, retryMuteReason, PERIODIC_REPORT_TYPES, SAFETY_CRITICAL_TYPES } from './router';
import { ALERT_RETRY_WINDOW_MS, recoveryOn, taggedKind, tagReason, type FailureKind } from './delivery-kind';
import { renderNotificationText, renderNotificationPushBody } from './templates';
import { buildTelegramTextForEvent } from './telegram-templates';
import { actionKeyboard, openKeyboard } from './telegram-actions';
import { telegramCard } from './telegram-cards';
import { describeTickers } from '@/lib/ticker-words';
import { DEFAULT_NOTIFICATION_PREFERENCES, type ChannelType, type NotificationEvent, type NotificationPreferences, type NotificationType } from './types';
import { BRIEFINGS_ONLY, SYDNEY, usesBriefingSlot } from './briefing-mode';
import { LATE_LIMIT_MINUTES } from '@/lib/preferences/schedule';
import { sendTelegramMessage } from './telegram';
import { sendWhatsAppMessage } from './whatsapp';
import { sendSlackMessage } from './slack';
import { buildSlackTextForEvent } from './slack-templates';
import { isVoiceId } from './types';
import { buildWhatsAppMessageForEvent } from './whatsapp-templates';

type SupabaseLike = {
  // Only `.from()` is required of the injected client; the builder chain stays `any` on
  // purpose so unit tests can hand in a tiny fake without recreating supabase-js generics.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};

interface PreferenceRow {
  frequency?: string | null;
  alerts_enabled?: boolean | null;
  digest_enabled?: boolean | null;
  weekly_digest_enabled?: boolean | null;
  push_enabled?: boolean | null;
  telegram_enabled?: boolean | null;
  whatsapp_enabled?: boolean | null;
  slack_enabled?: boolean | null;
  voice_preset?: string | null;
  quiet_hours_enabled?: boolean | null;
  quiet_start?: string | null;
  quiet_end?: string | null;
  timezone?: string | null;
  min_signal_score?: number | null;
  paper_bot_alerts?: boolean | null;
  order_approval_alerts?: boolean | null;
  watchlist_movement_alerts?: boolean | null;
  level_alerts?: boolean | null;
  portfolio_movement_alerts?: boolean | null;
  macro_alerts?: boolean | null;
  theme_alerts?: boolean | null;
  mute_all?: boolean | null;
  muted_until?: string | null;
  muted_symbols?: string[] | null;
  muted_themes?: string[] | null;
  alert_mode?: string | null;
  max_alerts_per_hour?: number | null;
}

interface ChannelRow {
  id: string;
  channel_type: ChannelType;
  destination: string | null;
  is_active: boolean | null;
  is_verified?: boolean | null;
}

interface PushSubscriptionRow extends StoredPushSubscription {
  id: string;
  user_id: string;
}

export interface DispatchNotificationInput {
  userId: string;
  type: NotificationType;
  severity?: NotificationEvent['severity'];
  title: string;
  body: string;
  triggerReason?: string;
  evidenceRefs?: string[];
  symbol?: string;
  theme?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  relevanceScore?: number;
  /**
   * Engine-measured performance percent for outcome-reporting types (reviews, closed
   * trades). Persisted inside the event payload as `performance_pct` so held-event
   * release and retry re-renders keep the badge - there is no dedicated column.
   */
  performancePct?: number;
  url?: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string;
  idempotencyKey?: string;
  now?: Date;
  forceInstant?: boolean;
}

export interface DispatchNotificationResult {
  ok: boolean;
  deduped?: boolean;
  eventId?: string;
  deliveredChannels: string[];
  suppressedChannels: string[];
  routeReason?: string;
  errors: string[];
}

function hhmm(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : fallback;
}

async function loadActiveChannels(supabase: SupabaseLike, userId: string): Promise<ChannelRow[]> {
  const { data } = await supabase
    .from('notification_channels')
    .select('id, channel_type, destination, is_active, is_verified')
    .eq('user_id', userId)
    .eq('is_active', true);
  // Chat channels (telegram/whatsapp) only ever deliver once verified - an unverified row
  // means we have not yet confirmed we can actually reach that chat id / number, so sending
  // to it would silently black-hole. A null is_verified (legacy rows from before the column
  // existed) is treated as verified so existing working channels are not regressed. This gate
  // is chat-only; web push lives in push_subscriptions and is never loaded here.
  const rows = (data || []).filter(
    (row: ChannelRow) => row.destination && row.is_verified !== false,
  ) as ChannelRow[];
  // Telegram chats must also be confirmed (chat-proof.ts). Some callers pass the reader's own client,
  // which has no right to that table, so it is read with the service key.
  return withProvenTelegram(createSupabaseServiceClient() ?? supabase, userId, rows);
}

async function loadPreferences(
  supabase: SupabaseLike,
  userId: string,
  now: Date,
  type?: NotificationType,
): Promise<{ prefs: NotificationPreferences; channels: ChannelRow[]; displayName?: string; telegramSwitchOff: boolean }> {
  const [{ data: row, error: preferenceError }, channels, { data: profileRow }] = await Promise.all([
    supabase.from('user_alert_preferences').select('*').eq('user_id', userId).maybeSingle(),
    loadActiveChannels(supabase, userId),
    // First name feeds voice templates ({name}); absence degrades gracefully in fillVoiceTemplate.
    supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
  ]);

  // A successful lookup with no row uses defaults. A failed read cannot tell
  // a saved mute from a new user. Safety events retain their immediate route.
  if (preferenceError && !(type && SAFETY_CRITICAL_TYPES.has(type))) {
    throw new Error('Notification preferences read unavailable');
  }
  const prefsRow = (row || {}) as PreferenceRow;
  const displayName = voiceFirstName(profileRow);
  const hasTelegram = channels.some((channel) => channel.channel_type === 'telegram');
  const hasWhatsApp = channels.some((channel) => channel.channel_type === 'whatsapp');
  const hasSlack = channels.some((channel) => channel.channel_type === 'slack');
  // Timed snooze: active while now < muted_until. An unparseable timestamp fails OPEN (no mute) -
  // silently muting every alert forever on a bad value would be worse than delivering.
  const mutedUntil = prefsRow.muted_until ? new Date(prefsRow.muted_until) : null;
  const snoozed = mutedUntil !== null && Number.isFinite(mutedUntil.getTime()) && now < mutedUntil;

  return {
    channels,
    displayName,
    telegramSwitchOff: prefsRow.telegram_enabled === false,
    prefs: {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      // alert_mode 'muted' folds into muteAll - one enforcement point for both mute surfaces.
      muteAll: prefsRow.frequency === BRIEFINGS_ONLY || Boolean(prefsRow.mute_all) || snoozed || prefsRow.alert_mode === 'muted',
      // 'balanced' is the column's own default, so only these three mean the reader chose.
      perStockPings: ['live', 'quiet', 'custom'].includes(prefsRow.alert_mode ?? ''),
      alertMode:
        prefsRow.alert_mode === 'quiet' || prefsRow.alert_mode === 'muted' || prefsRow.alert_mode === 'custom'
          ? prefsRow.alert_mode
          : DEFAULT_NOTIFICATION_PREFERENCES.alertMode,
      maxAlertsPerHour:
        typeof prefsRow.max_alerts_per_hour === 'number' && Number.isFinite(prefsRow.max_alerts_per_hour)
          ? Math.max(0, Math.min(60, prefsRow.max_alerts_per_hour))
          : DEFAULT_NOTIFICATION_PREFERENCES.maxAlertsPerHour,
      mutedSymbols: prefsRow.muted_symbols ?? DEFAULT_NOTIFICATION_PREFERENCES.mutedSymbols,
      mutedThemes: prefsRow.muted_themes ?? DEFAULT_NOTIFICATION_PREFERENCES.mutedThemes,
      instantAlerts: prefsRow.alerts_enabled ?? DEFAULT_NOTIFICATION_PREFERENCES.instantAlerts,
      dailyDigest: prefsRow.digest_enabled ?? DEFAULT_NOTIFICATION_PREFERENCES.dailyDigest,
      weeklyDigest: prefsRow.weekly_digest_enabled ?? DEFAULT_NOTIFICATION_PREFERENCES.weeklyDigest,
      pushEnabled: prefsRow.push_enabled ?? DEFAULT_NOTIFICATION_PREFERENCES.pushEnabled,
      telegramEnabled: (prefsRow.telegram_enabled ?? false) || hasTelegram,
      whatsappEnabled: (prefsRow.whatsapp_enabled ?? false) || hasWhatsApp,
      slackEnabled: (prefsRow.slack_enabled ?? false) || hasSlack,
      voice: isVoiceId(prefsRow.voice_preset) ? prefsRow.voice_preset : DEFAULT_NOTIFICATION_PREFERENCES.voice,
      quietHoursEnabled: prefsRow.quiet_hours_enabled ?? DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnabled,
      quietStart: hhmm(prefsRow.quiet_start, DEFAULT_NOTIFICATION_PREFERENCES.quietStart),
      quietEnd: hhmm(prefsRow.quiet_end, DEFAULT_NOTIFICATION_PREFERENCES.quietEnd),
      timezone: prefsRow.timezone || DEFAULT_NOTIFICATION_PREFERENCES.timezone,
      minRelevanceScore: prefsRow.min_signal_score ?? DEFAULT_NOTIFICATION_PREFERENCES.minRelevanceScore,
      paperTradeAlerts: prefsRow.paper_bot_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.paperTradeAlerts,
      orderApprovalAlerts: prefsRow.order_approval_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.orderApprovalAlerts,
      watchlistMovementAlerts:
        prefsRow.watchlist_movement_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.watchlistMovementAlerts,
      levelAlerts: prefsRow.level_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.levelAlerts,
      portfolioMovementAlerts:
        prefsRow.portfolio_movement_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.portfolioMovementAlerts,
      macroAlerts: prefsRow.macro_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.macroAlerts,
      themeAlerts: prefsRow.theme_alerts ?? DEFAULT_NOTIFICATION_PREFERENCES.themeAlerts,
    },
  };
}

async function insertDelivery(
  supabase: SupabaseLike,
  params: {
    eventId: string;
    userId: string;
    channel: string;
    destination?: string | null;
    status: string;
    providerMessageId?: string;
    errorMessage?: string;
    idempotencyKey?: string;
    failureKind?: FailureKind;
    eventType?: NotificationEvent['type'];
    /** The row was written before the send (`markSending`), so the answer goes on that row. */
    marked?: boolean;
  },
): Promise<void> {
  // Immediate chat alerts can be retried by the ordinary sweep even when recovery is off.
  // Keep the sender's verdict across restarts. An unclassified failure may have arrived.
  const classify = recoveryOn() || (params.eventType !== undefined && ordinaryChatAlert(params.eventType));
  const reason = classify && params.status === 'failed'
    ? tagReason(params.failureKind ?? 'unknown', params.errorMessage)
    : (params.errorMessage ?? null);
  const answer = {
    destination: params.destination ?? null,
    status: params.status,
    provider_message_id: params.providerMessageId ?? null,
    error_message: reason,
    delivered_at: params.status === 'sent' ? new Date().toISOString() : null,
  };
  if (params.marked) {
    await supabase.from('notification_deliveries').update(answer).eq('idempotency_key', params.idempotencyKey).eq('user_id', params.userId);
  } else {
    await supabase.from('notification_deliveries').insert({
      event_id: params.eventId,
      user_id: params.userId,
      channel: params.channel,
      idempotency_key: params.idempotencyKey ?? null,
      ...answer,
    });
  }
  await logSend(supabase, params);
}

/**
 * Writes an alert's send down before it goes, as one whose outcome is not known. A sender that stops
 * halfway then leaves a true record, and nothing sends that copy again. False when this copy is already
 * on record. Throws when it could not be written: then nothing may go out.
 */
async function markSending(
  supabase: SupabaseLike,
  params: { eventId: string; userId: string; channel: string; destination?: string | null; idempotencyKey: string },
): Promise<boolean> {
  const { error } = await supabase.from('notification_deliveries').insert({
    event_id: params.eventId,
    user_id: params.userId,
    channel: params.channel,
    destination: params.destination ?? null,
    status: 'failed',
    // Messages reads only Telegram's reasons as a doubt. Elsewhere no reason is what says "not known".
    error_message: params.channel === 'telegram' ? tagReason('unknown', 'the sender stopped before an answer came back') : null,
    idempotency_key: params.idempotencyKey,
  });
  if (error?.code === '23505') return false;
  if (error) throw new Error('Could not record a send, so it was not sent');
  return true;
}

async function loadPushSubscriptions(supabase: SupabaseLike, userId: string): Promise<PushSubscriptionRow[]> {
  const { data } = await supabase
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .eq('user_id', userId)
    .eq('is_active', true);
  return (data || []) as PushSubscriptionRow[];
}

function eventUrl(input: DispatchNotificationInput): string {
  if (input.url) return input.url;
  if (input.symbol) return `/tickers/${encodeURIComponent(input.symbol.toUpperCase())}`;
  if (input.type.startsWith('paper_') || input.type === 'risk_blocked') return '/paper-bot';
  if (input.type.startsWith('portfolio_')) return '/portfolio';
  if (input.type.startsWith('watchlist_')) return '/watchlist';
  return '/';
}

/**
 * Tag an alert's deep link so OPENING it becomes a recorded engagement (nid + ch ->
 * /api/notifications/engaged via the client beacon). This is the first behavioral
 * validation the alert layer has ever had - relevance scores were previously never
 * checked against what users actually act on. Internal links only: an external URL is
 * left untouched (a foreign site would just drop unknown params anyway, and the beacon
 * only runs inside Lyra). Applied at DELIVERY time, so held-release re-renders and
 * sweep retries tag identically.
 */
export function tagEngagementUrl(url: string | undefined, eventId: string, channel: string): string | undefined {
  if (!url) return url;
  const isInternal = url.startsWith('/') && !url.startsWith('//');
  if (!isInternal) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}nid=${encodeURIComponent(eventId)}&ch=${encodeURIComponent(channel)}`;
}

async function deliverPush(
  supabase: SupabaseLike,
  event: NotificationEvent,
  input: DispatchNotificationInput,
): Promise<{ delivered: string[]; suppressed: string[]; errors: string[] }> {
  const subscriptions = await loadPushSubscriptions(supabase, event.userId);
  if (subscriptions.length === 0) {
    await insertDelivery(supabase, {
      eventId: event.id,
      userId: event.userId,
      channel: 'push',
      status: 'suppressed',
      errorMessage: 'no active push subscription',
      idempotencyKey: `${event.id}:push:none`,
    });
    return { delivered: [], suppressed: ['push'], errors: [] };
  }

  const delivered: string[] = [];
  const suppressed: string[] = [];
  const errors: string[] = [];

  for (const subscription of subscriptions) {
    const idempotencyKey = `${event.id}:push:${subscription.id}`;
    const marked = ordinaryChatAlert(event.type);
    if (marked && !(await markSending(supabase, { eventId: event.id, userId: event.userId, channel: 'push', destination: subscription.endpoint, idempotencyKey }))) continue;
    const result = await sendWebPush(subscription, {
      title: event.title,
      // Push carries the same substance as chat (data line + Why + disclaimer), not a bare title.
      body: renderNotificationPushBody(event),
      url: tagEngagementUrl(event.url, event.id, 'push'),
      tag: event.dedupeKey,
      dedupeKey: event.dedupeKey,
      data: { eventId: event.id, type: event.type, symbol: input.symbol, theme: input.theme },
    });

    await countSend(typeForNotification(event.type), 'app', result.status);
    await insertDelivery(supabase, {
      eventId: event.id,
      userId: event.userId,
      channel: 'push',
      destination: subscription.endpoint,
      status: result.status,
      providerMessageId: result.providerMessageId,
      errorMessage: result.errorMessage,
      idempotencyKey,
      marked,
    });

    if (result.expired) {
      await supabase
        .from('push_subscriptions')
        .update({
          is_active: false,
          disabled_at: new Date().toISOString(),
          disabled_reason: result.errorMessage || 'expired push subscription',
          failure_count: 1,
          updated_at: new Date().toISOString(),
        })
        .eq('id', subscription.id)
        .eq('user_id', event.userId);
    } else if (result.status === 'sent') {
      await supabase
        .from('push_subscriptions')
        .update({ last_used_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', subscription.id)
        .eq('user_id', event.userId);
    }

    // demo_logged = nothing actually sent (no real key/subscription). It must NOT count as
    // delivered or the UI shows a false green "sent" and the audit is poisoned.
    if (result.status === 'sent') delivered.push('push');
    else if (result.status === 'demo_logged') suppressed.push('push');
    if (result.status === 'failed') errors.push(result.errorMessage || 'push failed');
  }

  return { delivered: Array.from(new Set(delivered)), suppressed: Array.from(new Set(suppressed)), errors };
}

/** The absolute link for a button, when the app's own address is configured. */
function openUrl(path: string | undefined): string | null {
  const base = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_BASE_URL || '').replace(/\/+$/, '');
  return base && path?.startsWith('/') ? `${base}${path}` : null;
}

const SYDNEY_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: SYDNEY });

/** The claim date is the Sydney delivery day, even when the reader chose a different time zone. */
function briefingSlot(event: NotificationEvent, now: Date): { day: string; slot: 'morning' | 'evening' } | null {
  const created = new Date(event.createdAt);
  const age = now.getTime() - created.getTime();
  if (!(age >= 0)) return null;
  const day = SYDNEY_DAY.format(now);
  if (SYDNEY_DAY.format(created) !== day) return null;
  const slot = event.payload?.slot;
  const opensAt = event.payload?.opens_at;
  if (slot !== 'morning' && slot !== 'evening') return null;
  if (event.type === 'weekly_report' && slot !== 'morning') return null;
  if (event.type === 'ai_briefing' && (slot !== 'evening' || event.payload?.date !== day || age > ALERT_RETRY_WINDOW_MS)) return null;
  // A worker supplies the actual opening instant, after applying the reader's Sydney or local schedule.
  // A late dispatch or sweep must never start a fresh window for an old copy.
  if (typeof opensAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(opensAt)) return null;
  const elapsed = now.getTime() - Date.parse(opensAt);
  return elapsed >= 0 && elapsed < LATE_LIMIT_MINUTES * 60_000 ? { day, slot } : null;
}

function briefingRetryKey(event: NotificationEvent, target: ChannelRow): string {
  return JSON.stringify(['briefing-retry', event.type, event.id, event.userId, event.createdAt,
    event.payload?.date, event.payload?.slot, event.payload?.opens_at,
    event.title, event.body, event.triggerReason, event.evidenceRefs, event.severity ?? 'medium',
    event.relatedEntityType ?? null, event.relatedEntityId ?? null, event.url ?? null, target.id, target.destination]);
}

async function briefingTelegramHold(supabase: SupabaseLike, event: NotificationEvent, target: ChannelRow): Promise<string | null> {
  try {
    const { prefs, channels, telegramSwitchOff } = await loadPreferences(supabase, event.userId, new Date(), event.type);
    const now = new Date();
    if (!briefingSlot(event, now)) return 'briefing window closed';
    if (telegramSwitchOff) return 'Telegram switched off';
    const decision = routeNotification(event, prefs, { now });
    if (!decision.deliver) return decision.reason;
    if (prefs.quietHoursEnabled && isWithinQuietHours(now, prefs.quietStart, prefs.quietEnd, prefs.timezone)) return 'Telegram quiet hours';
    if (!decision.channels.includes('telegram') || !channels.some((row) =>
      row.channel_type === 'telegram' && row.id === target.id && row.destination === target.destination)) {
      return 'Telegram destination no longer confirmed';
    }
    return null;
  } catch {
    return 'Telegram briefing settings could not be read';
  }
}

async function deliverChat(
  supabase: SupabaseLike,
  event: NotificationEvent,
  channels: ChannelRow[],
  channelType: Extract<ChannelType, 'telegram' | 'whatsapp' | 'slack'>,
  voiceOpts: { voice: NotificationPreferences['voice']; name?: string; timezone?: string } = { voice: 'analyst' },
  // Distinguishes a sweep retry from the original attempt so the adapters' in-memory
  // idempotency dedupe does not swallow it and the delivery log shows attempt lineage.
  idempotencySuffix = '',
): Promise<{ delivered: string[]; suppressed: string[]; errors: string[] }> {
  const destinations = channels.filter((channel) => channel.channel_type === channelType && channel.destination);
  if (destinations.length === 0) {
    await insertDelivery(supabase, {
      eventId: event.id,
      userId: event.userId,
      channel: channelType,
      status: 'suppressed',
      errorMessage: `no active ${channelType} destination`,
      idempotencyKey: `${event.id}:${channelType}:none`,
    });
    return { delivered: [], suppressed: [channelType], errors: [] };
  }

  // Channel-tagged copy so this delivery's deep link records WHICH channel earned the
  // engagement - the renderers below only ever see the tagged event.
  const taggedEvent: NotificationEvent = { ...event, url: tagEngagementUrl(event.url, event.id, channelType) };
  const text = renderNotificationText(taggedEvent);
  // WhatsApp business-initiated sends (every scanner/alert send is one - we are messaging the
  // user, not replying inside their 24h customer-service window) MUST use a pre-approved Meta
  // template, not freeform text, or Meta rejects them. Map the event's structured fields into a
  // typed WhatsAppTemplateMessage via the existing builders. Freeform text is reserved for genuine
  // in-window webhook replies, which do not flow through this dispatch path. Telegram keeps text.
  const whatsAppMessage = channelType === 'whatsapp' ? buildWhatsAppMessageForEvent(taggedEvent, voiceOpts.timezone) : null;
  const delivered: string[] = [];
  const suppressed: string[] = [];
  const errors: string[] = [];
  // A short message opens its page from one button. Where no button can be made (no https address
  // for the app), the same way in is written as a line of text instead.
  const card = channelType === 'telegram' ? telegramCard(taggedEvent) : null;
  const cardPath = card ? tagEngagementUrl(card.button.path, event.id, channelType) : undefined;
  const cardKeys = card ? openKeyboard(card.button.label, openUrl(cardPath)) : null;
  // A scheduled summary keeps Why?, Mute a name and Less like this beside the button that opens its page.
  const scheduled = SCHEDULED_TYPES.includes(event.type);
  const telegramBriefing = channelType === 'telegram' && usesBriefingSlot(event.type);
  const slots = telegramBriefing ? destinationSlots(supabase) : null;
  const keys = scheduled ? actionKeyboard(openUrl(card ? cardPath : taggedEvent.url), card?.button.label) : cardKeys;

  for (const destination of destinations) {
    const idempotencyKey = `${buildIdempotencyKey(event.id, channelType)}:${destination.id}${idempotencySuffix}`;
    const marked = ordinaryChatAlert(event.type) || telegramBriefing;
    // A Slack address is the reader's secret: only the sender's redacted form is ever stored.
    const stored = channelType === 'slack' ? null : destination.destination;
    let slotToken: string | null = null;
    if (slots) {
      const due = briefingSlot(event, new Date());
      const chat = destination.destination!;
      let unavailable = false;
      if (due) slotToken = await slots.reserve(chat, due.day, due.slot, () => { unavailable = true; });
      if (!slotToken) {
        const reason = !due ? 'briefing window closed or unreadable' : unavailable ? 'briefing destination reservation unavailable'
          : 'briefing destination already reserved';
        await insertDelivery(supabase, { eventId: event.id, userId: event.userId, channel: channelType, status: 'suppressed', errorMessage: reason, idempotencyKey });
        suppressed.push(channelType);
        if (unavailable) errors.push(reason);
        continue;
      }
    }
    if (marked && !(await markSending(supabase, { eventId: event.id, userId: event.userId, channel: channelType, destination: stored, idempotencyKey }))) {
      if (slotToken) await slots?.release(slotToken);
      continue;
    }
    // The audit write can outlast an unlink, a mute or the end of the send window.
    const hold = slotToken ? await briefingTelegramHold(supabase, event, destination) : null;
    if (slotToken && hold) {
      await slots?.release(slotToken);
      await insertDelivery(supabase, { eventId: event.id, userId: event.userId, channel: channelType, status: 'suppressed',
        errorMessage: hold, idempotencyKey, marked });
      suppressed.push(channelType);
      continue;
    }
    const result =
      channelType === 'telegram'
        ? await sendTelegramMessage(
            destination.destination!,
            buildTelegramTextForEvent(taggedEvent, { voice: voiceOpts.voice, name: voiceOpts.name, linkPath: cardKeys ? undefined : cardPath }),
            idempotencyKey,
            { eventId: event.id, userId: event.userId, parseMode: 'HTML', ...(keys ? { replyMarkup: keys } : {}),
              ...(telegramBriefing ? { requireMessageId: true, beforeFallback: async () => !(await briefingTelegramHold(supabase, event, destination)) } : {}) },
          )
        : channelType === 'slack'
          ? await sendSlackMessage(
              destination.destination!,
              buildSlackTextForEvent(taggedEvent, { voice: voiceOpts.voice, name: voiceOpts.name }),
              idempotencyKey,
              { eventId: event.id, userId: event.userId },
            )
          : await sendWhatsAppMessage(destination.destination!, whatsAppMessage ?? text, idempotencyKey);
    if (slotToken && !idempotencySuffix && recoveryOn() && result.status === 'failed' &&
      result.failureKind === 'refused_retry' && result.providerMessageId == null &&
      !(await briefingTelegramHold(supabase, event, destination)) &&
      await claimRow(supabase, briefingRetryKey(event, destination)) === 'ours') {
      await slots?.release(slotToken);
    }

    await countSend(typeForNotification(event.type), channelType, result.status);

    await insertDelivery(supabase, {
      eventId: event.id,
      userId: event.userId,
      channel: channelType,
      // A Slack destination is the user's webhook URL - the secret itself - so the delivery
      // log only ever stores the adapter's redacted form. Other channels store the raw id.
      destination: channelType === 'slack' ? result.destination : destination.destination,
      status: result.status,
      providerMessageId: result.providerMessageId,
      errorMessage: result.errorMessage,
      idempotencyKey,
      failureKind: result.failureKind,
      eventType: event.type,
      marked,
    });

    // demo_logged = nothing actually sent; do not report it as delivered (false green / bad audit).
    if (result.status === 'sent') delivered.push(channelType);
    else if (result.status === 'demo_logged') suppressed.push(channelType);
    // With recovery on the error says its kind, so a caller and a public log can count kinds without the words.
    if (result.status === 'failed') errors.push(recoveryOn() ? tagReason(result.failureKind ?? 'unknown', result.errorMessage || `${channelType} failed`) : result.errorMessage || `${channelType} failed`);
  }

  return { delivered: Array.from(new Set(delivered)), suppressed: Array.from(new Set(suppressed)), errors };
}

interface StoredEventRow {
  id: string;
  type: NotificationType;
  severity?: NotificationEvent['severity'] | null;
  user_id: string;
  title: string;
  body: string;
  trigger_reason?: string | null;
  evidence_refs?: string[] | null;
  related_entity_type?: string | null;
  related_entity_id?: string | null;
  relevance_score?: number | null;
  dedupe_key?: string | null;
  idempotency_key?: string | null;
  url?: string | null;
  created_at?: string | null;
  symbol?: string | null;
  theme?: string | null;
  payload?: Record<string, unknown> | null;
}

/**
 * The company's name and what it does, for a message about one name. The names that ship with the app
 * answer first; the reference list fills what they lack. A failed read adds nothing and never throws.
 */
async function companyWords(supabase: SupabaseLike, symbol: string | undefined, figures?: Record<string, unknown>): Promise<Record<string, unknown>> {
  // A summary names companies in its figures (a review's best and hardest name, a digest's setups); they get their words too.
  const listed = Array.isArray(figures?.strong_names) ? (figures.strong_names as unknown[]) : [];
  const named = [figures?.best, figures?.worst, ...listed]
    .map((entry) => (entry && typeof entry === 'object' ? (entry as { symbol?: unknown }).symbol : null))
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
  if (!symbol && !named.length) return {};
  try {
    const found = await describeTickers([...(symbol ? [symbol] : []), ...named], supabase as never);
    const own = symbol ? found[0] : undefined;
    const others = Object.fromEntries(found.slice(symbol ? 1 : 0).map((entry) => [entry.symbol, { name: entry.name, what: entry.what }]));
    return {
      ...(own?.name ? { ticker_name: own.name } : {}),
      ...(own?.what ? { ticker_what: own.what } : {}),
      ...(named.length ? { ticker_words: others } : {}),
    };
  } catch {
    return {};
  }
}

/** performance_pct out of a stored payload - only a real finite number survives. */
function performancePctFromPayload(payload: Record<string, unknown> | null | undefined): number | undefined {
  const value = payload?.performance_pct;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Reconstruct a NotificationEvent from a stored notification_events row (for held-event release). */
function eventFromRow(row: StoredEventRow): NotificationEvent {
  return {
    id: row.id,
    type: row.type,
    severity: row.severity ?? 'medium',
    userId: row.user_id,
    triggerReason: row.trigger_reason ?? row.body,
    title: row.title,
    body: row.body,
    evidenceRefs: row.evidence_refs ?? [],
    relatedEntityType: row.related_entity_type ?? undefined,
    relatedEntityId: row.related_entity_id ?? undefined,
    relevanceScore: Number(row.relevance_score ?? 100),
    performancePct: performancePctFromPayload(row.payload),
    payload: row.payload ?? undefined,
    dedupeKey: row.dedupe_key ?? row.id,
    idempotencyKey: row.idempotency_key ?? `${row.id}:event`,
    url: row.url ?? undefined,
    createdAt: row.created_at ?? new Date().toISOString(),
  };
}

/**
 * An alert may wait a day from when it could first have been sent: when it was made or, if that was in the
 * reader's quiet hours, when those ended. One held longer is old news.
 */
const HELD_ALERT_LIFE_MS = 24 * 60 * 60 * 1000;
const HELD_TOO_LONG = 'held for more than a day';

function heldTooLong(event: NotificationEvent, madeAt: string | null | undefined, prefs: NotificationPreferences, now: Date): boolean {
  const made = new Date(madeAt ?? '');
  if (!ordinaryChatAlert(event.type) || Number.isNaN(made.getTime())) return false;
  const sendable = prefs.quietHoursEnabled ? quietHoursEndAfter(made, prefs.quietStart, prefs.quietEnd, prefs.timezone) : made;
  return now.getTime() - sendable.getTime() > HELD_ALERT_LIFE_MS;
}

/** A send still unfinished after this long belongs to a sender that stopped. */
const STOPPED_AFTER_MS = 15 * 60 * 1000;

/**
 * An alert that was made and then left with no record at all: its sender stopped before it began. Its key
 * is taken, so it can never be made again. It is held, and goes out by the same rules as any held alert.
 */
async function holdUnstartedAlerts(supabase: SupabaseLike, now: Date, userId?: string): Promise<void> {
  // A page that cannot be read could hide a send, so nothing is held on a part of the record.
  const incomplete = () => { throw new Error('Could not read which alerts were started'); };
  const made = await readAllRows<{ id: string; user_id: string; type: NotificationType }>(() => {
    const query = supabase.from('notification_events').select('id,user_id,type,created_at')
      .gte('created_at', new Date(now.getTime() - HELD_ALERT_LIFE_MS).toISOString())
      .lt('created_at', new Date(now.getTime() - STOPPED_AFTER_MS).toISOString());
    return userId ? query.eq('user_id', userId) : query;
  }, incomplete);
  const alerts = made.filter((event) => ordinaryChatAlert(event.type));
  for (let at = 0; at < alerts.length; at += 100) {
    const chunk = alerts.slice(at, at + 100);
    const records = await readAllRows<{ event_id: string }>(
      () => supabase.from('notification_deliveries').select('id,event_id,created_at').in('event_id', chunk.map((event) => event.id)),
      incomplete,
    );
    const started = new Set(records.map((row) => row.event_id));
    for (const event of chunk) {
      if (started.has(event.id)) continue;
      await insertDelivery(supabase, {
        eventId: event.id,
        userId: event.user_id,
        channel: 'held',
        status: 'held',
        errorMessage: 'held: its sender stopped before it began',
        idempotencyKey: `${event.id}:held`,
      });
    }
  }
}

/**
 * Drain events that were HELD by quiet hours / instant-off, once the window has ended. Called at
 * the top of each dispatch (hourly cron tick): every held event is re-routed against the current
 * clock; if it is now deliverable (quiet window passed) it is sent to the live channels and the
 * held row is marked released. This is the drainer the old "queued for digest" path lacked -
 * nothing is lost, it just delivers late instead of never.
 */
export async function releaseHeldEvents(supabase: SupabaseLike, userId: string, now: Date): Promise<number> {
  const { data: heldRows } = await supabase
    .from('notification_deliveries')
    .select('event_id')
    .eq('user_id', userId)
    .eq('channel', 'held')
    .eq('status', 'held');
  const eventIds = Array.from(
    new Set(((heldRows as { event_id: string }[] | null) || []).map((r) => r.event_id)),
  ).filter(Boolean);
  if (eventIds.length === 0) return 0;

  const { prefs, channels, displayName } = await loadPreferences(supabase, userId, now);
  // The release must not undo the rate cap: draining twenty held alerts at once is the same
  // flood the cap exists to stop. Release at most the remaining budget this pass; the rest
  // stay held for the next tick. Uncapped (0) releases everything, as before.
  let budget =
    prefs.maxAlertsPerHour > 0
      ? Math.max(0, prefs.maxAlertsPerHour - (await countRecentInstantEvents(supabase, userId, now)))
      : Number.POSITIVE_INFINITY;
  let released = 0;
  for (const eventId of eventIds) {
    const { data: row } = await supabase.from('notification_events').select('*').eq('id', eventId).maybeSingle();
    if (!row) {
      await supabase.from('notification_deliveries').update({ status: 'orphaned' }).eq('event_id', eventId).eq('channel', 'held');
      continue;
    }
    const storedRow = row as StoredEventRow;
    const event = eventFromRow(storedRow);
    // Only our still-held copy is retired. A competing release owns its claim.
    const retire = async (reason: string) => {
      const { error } = await supabase.from('notification_deliveries')
        .update({ status: 'suppressed', error_message: reason })
        .eq('event_id', eventId).eq('user_id', userId).eq('channel', 'held').eq('status', 'held');
      if (error) throw new Error('Could not retire a held alert');
    };
    if (heldTooLong(event, storedRow.created_at, prefs, now)) {
      await retire(HELD_TOO_LONG);
      continue;
    }
    const decision = routeNotification(event, prefs, { now });
    if (!decision.deliver) {
      // Once a sweep observes the reader muting an alert, unmuting must not replay it.
      const silence = retryMuteReason(event, prefs);
      if (silence) await retire(silence);
      continue;
    }
    if (decision.deferredToDigest) continue; // still inside quiet hours - keep holding
    if (rateCapApplies(event.type) && budget <= 0) continue; // window exhausted - keep holding for the next tick
    // CLAIM before sending. Release runs from two overlapping schedulers (the top of every
    // dispatchNotificationEvent for this user AND the nightly/on-demand sweep), and the old
    // read -> send -> mark pattern let both runners pass the held check before either marked,
    // double-sending the alert. The atomic UPDATE ... WHERE status='held' serialises on the row:
    // exactly one runner sees its row come back and owns the delivery; the loser sees zero rows.
    const { data: claimed } = await supabase
      .from('notification_deliveries')
      .update({ status: 'releasing', attempted_at: now.toISOString() })
      .eq('event_id', eventId)
      .eq('channel', 'held')
      .eq('status', 'held')
      .select('id');
    if (!claimed || (claimed as { id: string }[]).length === 0) continue; // another runner owns it
    const releaseInput: DispatchNotificationInput = {
      userId,
      type: event.type,
      title: event.title,
      body: event.body,
      symbol: storedRow.symbol ?? undefined,
      theme: storedRow.theme ?? undefined,
    };
    // A runner that stopped after sending leaves its own record of the attempt. That channel is not
    // sent again: what it recorded as refused is the retry pass's to decide.
    const { data: earlier, error: earlierError } = await supabase
      .from('notification_deliveries').select('channel').eq('event_id', eventId).neq('channel', 'held');
    if (earlierError) {
      // Not known, so nothing goes out on a guess. The claim goes back for the next pass.
      await supabase.from('notification_deliveries').update({ status: 'held' }).eq('event_id', eventId).eq('channel', 'held').eq('status', 'releasing');
      throw new Error('Could not read earlier attempts of a held alert');
    }
    const attempted = new Set(((earlier as { channel: string }[] | null) || []).map((attempt) => attempt.channel));
    try {
      for (const channel of decision.channels) {
        if (attempted.has(channel)) continue;
        if (channel === 'push') await deliverPush(supabase, event, releaseInput);
        else await deliverChat(supabase, event, channels, channel, { voice: prefs.voice, name: displayName, timezone: prefs.timezone });
      }
    } catch (error) {
      // What went out is on record and is skipped next time. The rest waits for the next pass.
      await supabase.from('notification_deliveries').update({ status: 'held' }).eq('event_id', eventId).eq('channel', 'held').eq('status', 'releasing');
      throw error;
    }
    await supabase.from('notification_deliveries').update({ status: 'released' }).eq('event_id', eventId).eq('channel', 'held');
    released += 1;
    if (rateCapApplies(event.type)) budget -= 1;
  }
  return released;
}

const INSTANT_CHANNELS = ['push', 'telegram', 'whatsapp', 'slack'] as const;
const RATE_WINDOW_MS = 60 * 60 * 1000;

/**
 * Distinct events actually SENT to this user over the rolling rate window - the measure the
 * per-user rate cap compares against. Distinct events, not delivery rows: one alert fanned out
 * to push + Slack is one ping-burst to the human, not two.
 */
async function countRecentInstantEvents(supabase: SupabaseLike, userId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - RATE_WINDOW_MS).toISOString();
  const { data } = await supabase
    .from('notification_deliveries')
    .select('event_id')
    .eq('user_id', userId)
    .eq('status', 'sent')
    .in('channel', [...INSTANT_CHANNELS])
    .gte('created_at', since);
  const rows = (data as { event_id: string }[] | null) || [];
  return new Set(rows.map((row) => row.event_id).filter(Boolean)).size;
}

/** True when the rate cap applies to this event type - safety-critical and scheduled digests never rate-limit. */
const SCHEDULED_TYPES = ['daily_digest', 'ai_briefing', ...PERIODIC_REPORT_TYPES];
export const SCHEDULED_PER_DAY = 2;
const DEFAULT_TIMEZONE = 'Australia/Sydney';

/** Scheduled summaries already sent on the reader's own calendar day. */
async function countScheduledToday(supabase: SupabaseLike, userId: string, timezone: string, now: Date): Promise<number> {
  const day = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(at);
  const { data } = await supabase
    .from('notification_events')
    .select('id, created_at')
    .eq('user_id', userId)
    .in('type', SCHEDULED_TYPES)
    .gte('created_at', new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString());
  const ids = ((data as { id: string; created_at: string }[] | null) || []).filter((row) => day(new Date(row.created_at)) === day(now)).map((row) => row.id);
  if (ids.length === 0) return 0;
  const { data: sent } = await supabase.from('notification_deliveries').select('event_id').in('event_id', ids).eq('status', 'sent').in('channel', [...INSTANT_CHANNELS]);
  return new Set(((sent as { event_id: string }[] | null) || []).map((row) => row.event_id)).size;
}

function rateCapApplies(type: NotificationType): boolean {
  return !SAFETY_CRITICAL_TYPES.has(type) && type !== 'daily_digest' && type !== 'ai_briefing' && !PERIODIC_REPORT_TYPES.has(type);
}

// Personal reads and goals have their own schedule and delivery claims.
// A requested test message uses immediate dispatch and the same retry ledger.
function ordinaryChatAlert(type: NotificationType): boolean {
  return !SAFETY_CRITICAL_TYPES.has(type) && !SCHEDULED_TYPES.includes(type)
    && type !== 'market_read' && type !== 'goal_message';
}

const RETRYABLE_CHAT_CHANNELS = ['telegram', 'whatsapp', 'slack'] as const;
const RETRY_SUFFIX = ':retry1';
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

type RetryHistory = {
  event_id: string;
  user_id: string;
  channel: string;
  status: string;
  destination: string | null;
  idempotency_key: string | null;
  error_message: string | null;
  created_at: string;
};

// A sent result can close just its own chat only when every attempt is attributable.
// Legacy claims, ambiguous outcomes and changed addresses still close the whole channel.
function pendingTelegramSiblings(
  event: NotificationEvent,
  attempts: RetryHistory[],
  channels: ChannelRow[],
  eligible: ChannelRow[],
  now: Date,
): ChannelRow[] {
  const prefix = buildIdempotencyKey(event.id, 'telegram');
  const proven = new Map(channels.filter(row => row.channel_type === 'telegram')
    .map(row => [`${prefix}:${row.id}`, row.destination]));
  const sent = new Set<string>();
  const refused = new Set<string>();
  for (const row of attempts) {
    const key = row.idempotency_key;
    if (!key || !row.destination || row.user_id !== event.userId || key === `${prefix}:claim${RETRY_SUFFIX}`) return [];
    const original = key.endsWith(RETRY_SUFFIX) ? key.slice(0, -RETRY_SUFFIX.length) : key;
    if (proven.get(original) !== row.destination) return [];
    // The same event already counts once in the rolling quota. Trust only recent attempts.
    const age = now.getTime() - Date.parse(row.created_at);
    if (!Number.isFinite(age) || age < 0 || age > RATE_WINDOW_MS) return [];
    if (row.status === 'sent') {
      sent.add(row.destination);
    } else if (row.status === 'failed' && key === original && taggedKind(row.error_message) === 'refused_retry') {
      refused.add(key);
    } else {
      return [];
    }
  }
  return eligible.filter(row => row.destination && !sent.has(row.destination) && refused.has(`${prefix}:${row.id}`));
}

export interface SweepResult {
  usersSwept: number;
  released: number;
  retried: number;
  errors: string[];
}

/** PostgREST silently cuts any read at this many rows unless it is paged. */
const READ_PAGE = 1000;
const MAX_PAGES = 200;

/**
 * Every row a query matches, not just the first 1,000 (row 532). `build` returns a fresh query for
 * each page; the order is stable (created_at, then id) so no row is skipped or read twice.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readAllRows<T>(build: () => any, onIncomplete?: () => void): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await build()
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(page * READ_PAGE, page * READ_PAGE + READ_PAGE - 1);
    if (error || !Array.isArray(data)) onIncomplete?.();
    const batch: T[] = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < READ_PAGE) return rows;
  }
  onIncomplete?.();
  return rows;
}

const retryClaimKey = (event: string, channel: string) => event + ':' + channel + ':claim' + RETRY_SUFFIX;

/** Retire every alert still held for later that a saved mute covers, so unmuting before the next
 * sweep cannot bring it back. A release that already claimed a row keeps it. */
async function retireMutedHolds(client: SupabaseLike, userId: string, prefs: NotificationPreferences): Promise<void> {
  const incomplete = () => { throw new Error('Incomplete held alerts'); };
  const held = await readAllRows<{ event_id: string }>(
    () => client.from('notification_deliveries').select('id,event_id,created_at')
      .eq('user_id', userId).eq('channel', 'held').eq('status', 'held'),
    incomplete,
  );
  const ids = [...new Set(held.map(row => row.event_id))].filter(Boolean);
  for (let offset = 0; offset < ids.length; offset += 100) {
    const events = await readAllRows<Pick<StoredEventRow, 'id' | 'user_id' | 'type' | 'dedupe_key' | 'related_entity_id' | 'related_entity_type' | 'created_at'>>(
      () => client.from('notification_events')
        .select('id,user_id,type,dedupe_key,related_entity_id,related_entity_type,created_at')
        .eq('user_id', userId).in('id', ids.slice(offset, offset + 100)),
      incomplete,
    );
    for (const row of events) {
      const reason = retryMuteReason(eventFromRow({ ...row, title: '', body: '' }), prefs);
      if (!reason) continue;
      const { error } = await client.from('notification_deliveries').update({ status: 'suppressed', error_message: reason })
        .eq('event_id', row.id).eq('user_id', userId).eq('channel', 'held').eq('status', 'held');
      if (error) throw new Error('Could not retire a held alert');
    }
  }
}

/** Retire an outstanding level refusal, and any held alert, when a mute is saved, even if the next
 * sweep sees restored preferences. Only a suppression competes with the retry. */
export async function retireMutedLevelRetries(
  client: SupabaseLike, userId: string, saved: Record<string, unknown>, now: Date,
): Promise<boolean> {
  const muteAll = saved.mute_all === true || saved.alert_mode === 'muted' || saved.frequency === BRIEFINGS_ONLY ||
    (typeof saved.muted_until === 'string' && Date.parse(saved.muted_until) > now.getTime());
  const mutedSymbols = Array.isArray(saved.muted_symbols) ? saved.muted_symbols : [];
  const mutedThemes = Array.isArray(saved.muted_themes) ? saved.muted_themes : [];
  const levelAlerts = saved.level_alerts !== false;
  if (!muteAll && levelAlerts && !mutedSymbols.length && !mutedThemes.length) return true;
  const prefs = { ...DEFAULT_NOTIFICATION_PREFERENCES, muteAll, mutedSymbols, mutedThemes, levelAlerts };
  try {
    await retireMutedHolds(client, userId, prefs);
    const since = new Date(now.getTime() - ALERT_RETRY_WINDOW_MS).toISOString();
    const incomplete = () => { throw new Error('Incomplete level history'); };
    const failed = await readAllRows<Pick<RetryHistory, 'event_id' | 'user_id' | 'channel' | 'idempotency_key' | 'error_message'>>(
      () => client.from('notification_deliveries')
        .select('id,event_id,user_id,channel,idempotency_key,error_message,created_at')
        .eq('user_id', userId).eq('status', 'failed').in('channel', [...RETRYABLE_CHAT_CHANNELS]).gte('created_at', since),
      incomplete,
    );
    const claims = new Map<string, Set<string>>();
    for (const row of failed) {
      const key = row.idempotency_key;
      if (!row.event_id || row.user_id !== userId || !key || key.endsWith(RETRY_SUFFIX) ||
        taggedKind(row.error_message) !== 'refused_retry' || !key.startsWith(row.event_id + ':' + row.channel + ':')) continue;
      const channels = claims.get(row.event_id) ?? new Set<string>();
      channels.add(row.channel);
      claims.set(row.event_id, channels);
    }
    const ids = [...claims.keys()];
    for (let offset = 0; offset < ids.length; offset += 100) {
      const events = await readAllRows<Pick<StoredEventRow, 'id' | 'user_id' | 'type' | 'dedupe_key' | 'related_entity_id' | 'related_entity_type' | 'created_at'>>(
        () => client.from('notification_events')
          .select('id,user_id,type,dedupe_key,related_entity_id,related_entity_type,created_at')
          .eq('user_id', userId).eq('type', 'watchlist_price_move').in('id', ids.slice(offset, offset + 100))
          .gte('created_at', since).lte('created_at', now.toISOString()),
        incomplete,
      );
      for (const row of events) {
        if (row.user_id !== userId || row.type !== 'watchlist_price_move' || !row.dedupe_key) continue;
        const reason = readerLevelMuteReason(eventFromRow({ ...row, title: '', body: '' }), prefs);
        if (!reason) continue;
        for (const channel of claims.get(row.id) ?? []) {
          const { error } = await client.from('notification_deliveries').insert({
            event_id: row.id, user_id: userId, channel, status: 'suppressed', error_message: reason,
            idempotency_key: retryClaimKey(row.id, channel),
          });
          if (error && error.code !== '23505') return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Scheduled maintenance pass over the delivery log - the drainer that makes deferral and
 * failure recoverable instead of terminal. Called by the nightly workflow (and on demand
 * via POST /api/notifications/dispatch {sweep:true} with the dispatch secret). Two jobs:
 *
 * 1. Release held events for EVERY user with a held row. releaseHeldEvents previously ran
 *    only when a NEW event arrived for that user, so a quiet night stranded holds forever.
 * 2. Retry recently failed chat deliveries exactly once. A 'failed' row used to be
 *    terminal; one bounded retry recovers transient provider errors without ever looping.
 */
/** A late alert says when it is from, in Sydney time, so an old level never reads as a new one. */
function withDelayNote(event: NotificationEvent): NotificationEvent {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: DEFAULT_TIMEZONE, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(event.createdAt));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const delayNote = `Delayed: this alert is from ${part('hour')}:${part('minute')}${part('dayPeriod').toLowerCase()} Sydney time.`;
  return { ...event, body: `${event.body}\n\n${delayNote}`, delayNote };
}

export async function sweepNotifications(supabase: SupabaseLike, now: Date = new Date(), options: { retriesOnly?: boolean } = {}): Promise<SweepResult> {
  const errors: string[] = [];

  // 0. Crash recovery: a runner that died between claiming a held row ('releasing', stamped via
  // attempted_at) and delivering would strand that event forever. Any claim older than the stale
  // window goes back to 'held' so this sweep re-releases it - late delivery over silent loss.
  const staleClaimBefore = new Date(now.getTime() - STOPPED_AFTER_MS).toISOString();
  try {
    await supabase
      .from('notification_deliveries')
      .update({ status: 'held' })
      .eq('channel', 'held')
      .eq('status', 'releasing')
      .lt('attempted_at', staleClaimBefore);
  } catch {
    /* recovery is best-effort - never blocks the sweep */
  }

  if (!options.retriesOnly) {
    try {
      await holdUnstartedAlerts(supabase, now);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'unknown');
    }
  }

  // 1. Held-event release across all users.
  // Read in full BEFORE releasing anything: releasing changes the set being paged.
  // The hourly recovery pass asks for retries only: when a held message is released stays as it was.
  const heldRows = options.retriesOnly
    ? []
    : await readAllRows<{ user_id: string }>(() => supabase.from('notification_deliveries').select('user_id').eq('channel', 'held').eq('status', 'held'));
  const heldUsers = Array.from(new Set(heldRows.map((row) => row.user_id))).filter(Boolean);
  let released = 0;
  for (const userId of heldUsers) {
    try {
      released += await releaseHeldEvents(supabase, userId, now);
    } catch (error) {
      errors.push(`release failed for ${userId}: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  // 2. Retry-once for failed chat deliveries inside the retry window.
  const since = new Date(now.getTime() - RETRY_WINDOW_MS).toISOString();
  type FailedRow = { event_id: string; user_id: string; channel: string; destination: string | null; idempotency_key: string | null; error_message?: string | null; created_at?: string | null };
  const recovery = recoveryOn();
  const failedRows = await readAllRows<FailedRow>(() =>
    supabase
      .from('notification_deliveries')
      .select('event_id, user_id, channel, destination, idempotency_key, error_message, created_at')
      .eq('status', 'failed')
      .in('channel', [...RETRYABLE_CHAT_CHANNELS])
      .gte('created_at', since),
  );
  const failures = failedRows.filter(
    // A failed row whose key carries the retry suffix IS the retry - never retry a retry.
    // A private edition keeps its claim after an uncertain delivery, even if preferences change.
    (row) => row.event_id && !row.idempotency_key?.startsWith('sydney-read/') && !(row.idempotency_key || '').endsWith(RETRY_SUFFIX),
  );
  const candidates = new Map<string, FailedRow>();
  const refusedByKey = new Map<string, FailedRow>();
  for (const row of failures) {
    candidates.set(JSON.stringify([row.event_id, row.channel, row.user_id]), row);
    if (row.idempotency_key && taggedKind(row.error_message) === 'refused_retry') {
      refusedByKey.set(`${row.user_id}:${row.idempotency_key}`, row);
    }
  }

  let retried = 0;
  if (candidates.size > 0) {
    const eventIds = Array.from(new Set(Array.from(candidates.values()).map((row) => row.event_id)));
    const history: RetryHistory[] = [];
    const incompleteHistory = new Set<string>();
    // In chunks, so the request address stays short however many events failed.
    for (let at = 0; at < eventIds.length; at += 100) {
      const chunk = eventIds.slice(at, at + 100);
      history.push(
        ...(await readAllRows<RetryHistory>(() =>
          supabase.from('notification_deliveries')
            .select('event_id, user_id, channel, status, destination, idempotency_key, error_message, created_at')
            .in('event_id', chunk),
          () => chunk.forEach(id => incompleteHistory.add(id)),
        )),
      );
    }

    for (const candidate of candidates.values()) {
      const attempts = history.filter(
        (row) => row.event_id === candidate.event_id && row.channel === candidate.channel,
      );
      const alreadyDelivered = attempts.some((row) => row.status === 'sent');
      // A completed, destination-specific send is distinct from an outstanding or retired claim.
      if (attempts.some(row => row.status !== 'sent' && row.idempotency_key?.endsWith(RETRY_SUFFIX))) continue;
      if (alreadyDelivered && candidate.channel !== 'telegram') continue;
      try {
        const { data: eventRow } = await supabase
          .from('notification_events')
          .select('*')
          .eq('id', candidate.event_id)
          .maybeSingle();
        if (!eventRow) continue;
        const stored = eventFromRow(eventRow as StoredEventRow);
        if (stored.userId !== candidate.user_id) continue;
        // An alert is news for an hour. After that it stays "not delivered" and shows on Messages;
        // a digest keeps the day. The clock starts when the alert was made, not when it failed.
        const alert = !SCHEDULED_TYPES.includes(stored.type);
        const ordinary = ordinaryChatAlert(stored.type);
        const telegramBriefing = usesBriefingSlot(stored.type) && candidate.channel === 'telegram';
        if (alreadyDelivered && !ordinary) continue;
        if (telegramBriefing && (!recovery || !briefingSlot(stored, now) ||
          taggedKind(candidate.error_message) !== 'refused_retry' || !candidate.destination ||
          !attempts.length || incompleteHistory.has(candidate.event_id))) continue;
        if (ordinary) {
          // A missing history page can hide a successful Telegram send or its retry claim.
          if (candidate.channel === 'telegram' && (!attempts.length || incompleteHistory.has(candidate.event_id))) continue;
          // Only an explicit temporary refusal is safe. Never infer it from legacy text.
          const age = now.getTime() - Date.parse((eventRow as StoredEventRow).created_at ?? '');
          if (stored.userId !== candidate.user_id || !Number.isFinite(age) || age < 0 || age > ALERT_RETRY_WINDOW_MS) continue;
        } else if (recovery) {
          if (taggedKind(candidate.error_message) !== 'refused_retry') continue;
          if (alert && now.getTime() - Date.parse(stored.createdAt) > ALERT_RETRY_WINDOW_MS) continue;
        }
        const event = recovery && alert ? withDelayNote(stored) : stored;
        const { prefs, channels, displayName, telegramSwitchOff } = await loadPreferences(supabase, candidate.user_id, now, event.type);
        const decision = routeNotification(event, prefs, { now });
        // Do not open a sibling retry when an active chat conflicts with a saved off switch.
        if (alreadyDelivered && decision.deliver && telegramSwitchOff) continue;
        const channelType = candidate.channel as Extract<ChannelType, 'telegram' | 'whatsapp' | 'slack'>;
        // The claim is per channel. A refusal belongs only to the original destination.
        // A second destination may have received its copy or been linked since then.
        const eligible = ordinary
          ? channels.filter((row) => {
              if (row.channel_type !== channelType) return false;
              const key = `${stored.userId}:${buildIdempotencyKey(stored.id, channelType)}:${row.id}`;
              const refused = refusedByKey.get(key);
              if (!refused || refused.event_id !== stored.id || refused.channel !== channelType) return false;
              // The refusal must belong to the event's lifetime, even for a single destination.
              if (stored.type === 'watchlist_price_move' && isReaderLevel(stored)) {
                const refusedAt = Date.parse(refused.created_at ?? '');
                if (!Number.isFinite(refusedAt) || refusedAt < Date.parse(stored.createdAt) || refusedAt > now.getTime()) return false;
              }
              // A proven Telegram chat can replace the old one under the same channel ID.
              return channelType !== 'telegram' || (!!refused.destination && row.destination === refused.destination);
            })
          : telegramBriefing
            ? channels.filter(row => row.channel_type === 'telegram' && row.destination === candidate.destination &&
                buildIdempotencyKey(stored.id, 'telegram') + ':' + row.id === candidate.idempotency_key)
            : channels;
        if (telegramBriefing && !eligible.length) continue;
        const targets = alreadyDelivered ? pendingTelegramSiblings(event, attempts, channels, eligible, now) : eligible;
        if (ordinary && targets.length === 0) {
          // A saved level mute still retires a refused crossing while its channel is
          // unavailable. No target can ever acquire a send claim through this path.
          if (decision.deliver || !readerLevelMuteReason(event, prefs)) continue;
          const prefix = buildIdempotencyKey(stored.id, channelType) + ':';
          const refused = attempts.some(row => row.user_id === stored.userId && row.status === 'failed' &&
            row.idempotency_key?.startsWith(prefix) && taggedKind(row.error_message) === 'refused_retry');
          if (!refused) continue;
        }
        // A mute and a send compete for the same retry slot. Keep the failed attempt for the
        // reader's history. Restoring alerts must not revive a failed send after a saved mute.
        const silence = ordinary ? retryMuteReason(event, prefs) : readerLevelMuteReason(event, prefs);
        if (!decision.deliver && !silence) continue;
        if (decision.deliver && (decision.deferredToDigest || !decision.channels.includes(channelType))) continue;
        // CLAIM before sending. Two overlapping sweeps both pass the alreadyRetried check above
        // (each read history before either wrote), so the old code sent the retry twice. The claim
        // is an INSERT whose idempotency_key is unique per event+channel retry; under the DB's
        // uq_notification_deliveries_idem index the second runner's identical insert fails 23505
        // and skips. The key ends with RETRY_SUFFIX so future sweeps' alreadyRetried guard sees it.
        // Delivery history is readable and writable by its owner. The service-only row proves
        // the original send got a temporary refusal for this exact briefing and destination.
        if (telegramBriefing && !(await consumeClaimRow(supabase, briefingRetryKey(event, eligible[0]!)))) continue;
        const claimKey = retryClaimKey(candidate.event_id, candidate.channel);
        const { error: claimError } = await supabase.from('notification_deliveries').insert({
          event_id: candidate.event_id,
          user_id: candidate.user_id,
          channel: candidate.channel,
          status: decision.deliver ? 'retrying' : 'suppressed',
          idempotency_key: claimKey,
          error_message: decision.deliver ? 'retry claim - the sweep that wrote this row owns the retry attempt' : silence,
        });
        if (!decision.deliver) {
          if (claimError && claimError.code !== '23505') throw new Error('Could not retire a muted alert');
          continue;
        }
        if (claimError) continue; // 23505 = another sweep owns this retry; any other error: do not send unclaimed
        const result = await deliverChat(
          supabase,
          event,
          targets,
          channelType,
          { voice: prefs.voice, name: displayName, timezone: prefs.timezone },
          RETRY_SUFFIX,
        );
        if (result.delivered.length > 0) retried += 1;
        errors.push(...result.errors);
      } catch (error) {
        errors.push(
          `retry failed for ${candidate.event_id}:${candidate.channel}: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }
  }

  return { usersSwept: heldUsers.length, released, retried, errors };
}

export async function dispatchNotificationEvent(
  supabase: SupabaseLike,
  input: DispatchNotificationInput,
): Promise<DispatchNotificationResult> {
  const now = input.now ?? new Date();
  const errors: string[] = [];

  // Drain any events held by an earlier quiet window before processing the new one. Best-effort:
  // a release failure must never block the incoming alert. Skipped for forced/test sends.
  if (!input.forceInstant) {
    try {
      await holdUnstartedAlerts(supabase, now, input.userId);
    } catch {
      /* the nightly sweep looks again */
    }
    try {
      await releaseHeldEvents(supabase, input.userId, now);
    } catch {
      /* release is best-effort - never block the live dispatch */
    }
  }
  const deliveredChannels: string[] = [];
  const suppressedChannels: string[] = [];

  let emoji = '';
  if (input.type.startsWith('portfolio_') || input.type === 'portfolio_news' || input.type === 'portfolio_risk' || input.type === 'portfolio_price_move') {
    emoji = '💼 ';
  } else if (input.type.startsWith('watchlist_') || input.type === 'watchlist_price_move' || input.type === 'signal_alert') {
    emoji = '⭐ ';
  } else if (input.type.startsWith('paper_') || input.type.startsWith('order_') || input.type === 'risk_blocked') {
    emoji = '🤖 ';
  }
  const embellishedTitle = emoji ? `${emoji}${input.title}` : input.title;

  if (input.dedupeKey) {
    const { data: existing } = await supabase
      .from('notification_events')
      .select('id')
      .eq('user_id', input.userId)
      .eq('dedupe_key', input.dedupeKey)
      .limit(1)
      .maybeSingle();
    if (existing?.id) {
      return {
        ok: true,
        deduped: true,
        eventId: existing.id,
        deliveredChannels,
        suppressedChannels,
        errors,
      };
    }
  }

  // A line or two code writes about this reader, under messages about a name and under scheduled
  // ones. A level they set stays exactly their own rule. The helper never throws.
  // Off unless CARD_LINES_ENABLED is exactly 1. No line speaks of a goal: that waits for a lawyer's view.
  const wantsCard = process.env.CARD_LINES_ENABLED === '1' && !input.dedupeKey?.startsWith('reader_level:') && (Boolean(input.symbol) || SCHEDULED_TYPES.includes(input.type));
  const about = wantsCard ? await cardMessageLines(supabase as never, input.userId, input.symbol) : [];
  const body = about.length ? `${input.body}\n\n${about.join('\n')}` : input.body;

  const payload: Record<string, unknown> = {
    ...(input.payload ?? {}),
    ...(await companyWords(supabase, input.symbol, input.payload)),
    // Stored in the payload jsonb (no dedicated column) so held-release and
    // retry re-renders can rebuild event.performancePct via eventFromRow.
    ...(typeof input.performancePct === 'number' && Number.isFinite(input.performancePct)
      ? { performance_pct: input.performancePct }
      : {}),
  };

  // Check before taking the event key so a read outage cannot consume a new alert.
  let settings;
  try {
    settings = await loadPreferences(supabase, input.userId, now, input.type);
  } catch {
    return { ok: false, deliveredChannels, suppressedChannels, errors: ['Notification preferences read unavailable'] };
  }
  const { prefs, channels, displayName } = settings;
  const { data: inserted, error: insertError } = await supabase
    .from('notification_events')
    .insert({
      user_id: input.userId,
      type: input.type,
      severity: input.severity ?? 'medium',
      title: embellishedTitle,
      body,
      trigger_reason: input.triggerReason ?? input.body,
      evidence_refs: input.evidenceRefs ?? [],
      symbol: input.symbol ?? null,
      theme: input.theme ?? null,
      related_entity_type: input.relatedEntityType ?? (input.symbol ? 'symbol' : input.theme ? 'theme' : null),
      related_entity_id: input.relatedEntityId ?? input.symbol ?? input.theme ?? null,
      relevance_score: input.relevanceScore ?? 100,
      url: eventUrl(input),
      payload,
      dedupe_key: input.dedupeKey ?? null,
      idempotency_key: input.idempotencyKey ?? randomUUID(),
    })
    .select('*')
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      return { ok: true, deduped: true, deliveredChannels, suppressedChannels, errors };
    }
    return { ok: false, deliveredChannels, suppressedChannels, errors: [insertError.message || 'event insert failed'] };
  }

  const event: NotificationEvent = {
    id: inserted.id,
    type: input.type,
    severity: input.severity,
    userId: input.userId,
    triggerReason: input.triggerReason ?? input.body,
    title: inserted.title,
    body,
    evidenceRefs: input.evidenceRefs ?? [],
    relatedEntityType: inserted.related_entity_type ?? undefined,
    relatedEntityId: inserted.related_entity_id ?? undefined,
    relevanceScore: Number(input.relevanceScore ?? 100),
    performancePct:
      typeof input.performancePct === 'number' && Number.isFinite(input.performancePct)
        ? input.performancePct
        : undefined,
    payload,
    dedupeKey: input.dedupeKey ?? inserted.id,
    idempotencyKey: input.idempotencyKey ?? `${inserted.id}:event`,
    url: inserted.url ?? eventUrl(input),
    createdAt: inserted.created_at ?? now.toISOString(),
  };

  const decision = routeNotification(event, prefs, { now, forceInstant: input.forceInstant });
  if (!decision.deliver) {
    await insertDelivery(supabase, {
      eventId: event.id,
      userId: event.userId,
      channel: 'router',
      status: 'suppressed',
      errorMessage: decision.reason,
      idempotencyKey: `${event.id}:router`,
    });
    return {
      ok: true,
      eventId: event.id,
      deliveredChannels,
      suppressedChannels: ['router'],
      routeReason: decision.reason,
      errors,
    };
  }

  if (decision.deferredToDigest) {
    // HELD, not black-holed. Quiet-hours / instant-off deferral parks the event as 'held'; the
    // next hourly dispatch (releaseHeldEvents) re-routes and delivers it once the window ends.
    // The old 'digest'/'queued' row had no drainer, so deferred alerts were lost forever.
    await insertDelivery(supabase, {
      eventId: event.id,
      userId: event.userId,
      channel: 'held',
      status: 'held',
      errorMessage: 'held by quiet hours / instant-alerts off - releases after the window ends',
      idempotencyKey: `${event.id}:held`,
    });
    return {
      ok: true,
      eventId: event.id,
      deliveredChannels: ['held'],
      suppressedChannels,
      errors,
    };
  }

  // The day's budget: two scheduled summaries. A third stays in the app and is not sent.
  if (SCHEDULED_TYPES.includes(event.type) && !input.forceInstant && (await countScheduledToday(supabase, input.userId, prefs.timezone ?? DEFAULT_TIMEZONE, now)) >= SCHEDULED_PER_DAY) {
    const reason = `the day's ${SCHEDULED_PER_DAY} scheduled messages have gone`;
    await insertDelivery(supabase, { eventId: event.id, userId: event.userId, channel: 'router', status: 'suppressed', errorMessage: reason, idempotencyKey: `${event.id}:router` });
    return { ok: true, eventId: event.id, deliveredChannels, suppressedChannels: ['router'], routeReason: reason, errors };
  }

  // Rate governor - the founder's live report was six pushes in five minutes. Once this user
  // has received maxAlertsPerHour distinct instant alerts inside the rolling hour, further
  // non-critical events PARK as held (the same rails as quiet hours) and drain later as the
  // window frees - late beats lost, and the phone stops buzzing. Approvals/kill-switch and
  // scheduled digests never rate-limit.
  if (prefs.maxAlertsPerHour > 0 && rateCapApplies(event.type) && !input.forceInstant) {
    const recent = await countRecentInstantEvents(supabase, input.userId, now);
    if (recent >= prefs.maxAlertsPerHour) {
      await insertDelivery(supabase, {
        eventId: event.id,
        userId: event.userId,
        channel: 'held',
        status: 'held',
        errorMessage: `held by the rate cap (${prefs.maxAlertsPerHour}/hour) - releases as the window frees`,
        idempotencyKey: `${event.id}:held`,
      });
      return {
        ok: true,
        eventId: event.id,
        deliveredChannels: ['held'],
        suppressedChannels,
        routeReason: 'rate cap',
        errors,
      };
    }
  }

  try {
    for (const channel of decision.channels) {
      const result =
        channel === 'push'
          ? await deliverPush(supabase, event, input)
          : await deliverChat(supabase, event, channels, channel, { voice: prefs.voice, name: displayName, timezone: prefs.timezone });
      deliveredChannels.push(...result.delivered);
      suppressedChannels.push(...result.suppressed);
      errors.push(...result.errors);
    }
  } catch (error) {
    // Scheduled and safety messages are never marked, so for them this is not a failed mark.
    if (!ordinaryChatAlert(event.type)) throw error;
    errors.push(error instanceof Error ? error.message : 'unknown');
    // What was not sent waits for the next pass. If this cannot be written either, an alert with no
    // record at all is found by holdUnstartedAlerts.
    await insertDelivery(supabase, { eventId: event.id, userId: event.userId, channel: 'held', status: 'held', errorMessage: 'held: the send could not be recorded', idempotencyKey: `${event.id}:held` });
  }

  return {
    ok: errors.length === 0,
    eventId: event.id,
    deliveredChannels: Array.from(new Set(deliveredChannels)),
    suppressedChannels: Array.from(new Set(suppressedChannels)),
    errors,
  };
}
