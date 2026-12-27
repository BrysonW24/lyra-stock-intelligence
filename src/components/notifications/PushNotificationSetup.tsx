'use client';

import { TelegramTimes } from './TelegramTimes';
import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { communitySignupHref } from '@/lib/community';
import { Action, IconTile, ListCard, Notice, NOTICE_LINK, PlainRow, TextAction } from '@/components/ScreenKit';
import { OfferCard } from '@/components/ScreenKitCards';
import { TelegramLogo } from '@/components/TelegramLogo';
import { ChoiceList, compactFieldClass, Sheet, SwitchRow } from '@/components/ScreenKitForms';
import { MoveScale, moveSizes } from '@/components/ScreenKitMoves';
import { loadNotifications, saveNotifications } from '@/lib/account';
import { saveAlertPrefsOnDevice, type AlertPrefs } from '@/lib/alert-prefs';
import { accountAlertsChoice, accountAlertsPatch, onlyImportantPatch, type AccountAlertsPatch } from '@/lib/alerts-control';
import { DEFAULT_WATCHLIST_ALERT_PCTS } from '@/lib/onboarding';
import { saveNotificationPreferences } from '@/lib/notifications/preferences';
import { VoicePreview } from './VoicePreview';
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences, type VoiceId } from '@/lib/notifications/types';
import { VOICE_PRESETS, voicePreset } from '@/lib/notifications/voice';
import { HowManyAlerts } from '@/components/notifications/HowManyAlerts';
import { ALWAYS_COME, howMany, HOW_MANY_NAME } from '@/components/notifications/how-many';
import { STRONG_SCORE, WATCH_SCORE } from '@/lib/score-bands';
import { SYDNEY } from '@/lib/notifications/briefing-mode';
import { deviceTimezone } from '@/lib/timezone';
import { AlertModeChoice, ImportantAlerts, NOTHING_SENT } from './AlertModeChoice';
import { alertStatus } from '@/lib/alert-status';
import { ChannelRow, PhoneRow } from '@/components/notifications/ChannelRows';
import { SettingRow } from '@/components/notifications/SettingRow';
import { focusButton, READ_SAVE_ERROR, saveMarketReads, savedChannel, TelegramConnect, TelegramConnectedControls, usePhonePush, verifiedDestination, WaitingButton, type Channel, type NotificationApiState } from './DeliveryChannels';
import { WATCHLIST_ALERTS_SENT } from '@/lib/notifications/watchlist-sending';

/** The ways this page can reach a reader, in the order it sets them up. */
const CHANNEL_NAMES = ['push', 'Telegram', 'WhatsApp', 'Slack'] as const;
/**
 * What an account gets a signed-out reader, in one sentence that promises only what the page does:
 * every channel is off until its switch is turned on.
 */
export const ACCOUNT_GETS_YOU = `With an account you can turn on alerts by ${CHANNEL_NAMES.slice(0, -1).join(', ')} or ${CHANNEL_NAMES[CHANNEL_NAMES.length - 1]}; each one stays off until you do.`;

/** Shape of the /api/push/test response this panel renders. */
interface NotificationTestResult {
  ok?: boolean;
  eventId?: string;
  deliveredChannels?: string[];
  suppressedChannels?: string[];
  errors?: string[];
  routeReason?: string;
}

type Panel = Channel | 'Voice' | 'More alerts' | 'How many' | 'How alerts work';
const channels = { telegram: 'Telegram', whatsapp: 'WhatsApp', slack: 'Slack' };
const voices = { analyst: 'Precise and neutral', coach: 'Warm and direct', minimal: 'Just the numbers', narrator: 'Told as a story' };
const moreAlerts = [
  ['instantAlerts', 'Instant alerts'],
  // Nothing sends an order alert: a practice draft lives only in the tab that made it.
  ['orderApprovalAlerts', 'Order approval alerts', 'Not sent yet'],
  ['themeAlerts', 'Theme alerts'],
  ['macroAlerts', 'Macro alerts'],
  ['dailyDigest', 'Daily digest'],
  ['weeklyDigest', 'Weekly report'],
] as const;
/** What Save sends, when it differs from what is saved. The other screens own the rest. */
const SAVED_HERE = [
  'portfolioMovementAlerts', 'watchlistMovementAlerts', 'levelAlerts', 'paperTradeAlerts',
  'voice', 'minRelevanceScore', 'orderApprovalAlerts', 'instantAlerts', 'themeAlerts', 'macroAlerts',
  'dailyDigest', 'weeklyDigest',
] as const;

/** What the page says when Save did not go through. It keeps every choice on screen, and the button becomes Try again. */
const NOT_SAVED = 'Not saved';
const CHECK_CONNECTION = 'Check your connection and try again.';

/** One column on a phone. On a laptop where it goes is on the left, and what it is about on the right. */
const COLUMNS = 'grid grid-cols-[minmax(0,1fr)] gap-[12px] xl:grid-cols-2 xl:items-start xl:gap-x-[16px]';

/** Grey outlines in the shape of what comes, while the settings are read: never a switch that may be wrong. */
function SettingsOutline() {
  const card = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';
  const bars = (heights: string[]) => heights.map((look, place) => <span key={place} className={`block rounded-control bg-well ${look}`} />);
  return (
    <section data-columns aria-busy="true" aria-label="Loading your notification settings">
      <div aria-hidden className={COLUMNS}>
        <div className="grid min-w-0 gap-[12px]">
          <div className={card}>{bars(['h-[32px]', 'h-[32px]'])}</div>
          <div className={card}>{bars(['h-[20px] w-[30%]', 'h-[32px]', 'h-[32px]', 'h-[32px]', 'h-[32px]'])}</div>
        </div>
        <div className="grid min-w-0 gap-[12px]">
          <div className={card}>{bars(['h-[20px] w-[40%]', 'h-[32px]', 'h-[32px]', 'h-[32px]', 'h-[32px]', 'h-[32px]'])}</div>
          <div className={card}>{bars(['h-[32px]', 'h-[32px]'])}</div>
          {bars(['h-[44px]'])}
        </div>
      </div>
    </section>
  );
}

function TestResult({ result }: { result: NotificationTestResult }) {
  const sent = result.deliveredChannels?.includes('push');
  const suppressed = result.suppressedChannels?.includes('push');
  return (
    <div className="terminal-panel break-words rounded-panel p-4 text-sub text-ink-2">
      <p role="status" className="font-semibold text-ink">{sent ? 'Test push sent' : suppressed ? 'Test logged but suppressed' : 'Push not delivered'}</p>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-blue-info">Delivery details</summary>
        <p>{result.routeReason}</p>
        <p>{result.deliveredChannels?.join(', ') || 'No channels reached'}</p>
        <p>{result.errors?.join(', ')}</p>
        <p className="text-xs text-ink-3">{result.eventId}</p>
      </details>
    </div>
  );
}

export function SoloNotificationLimits() {
  return (
    <section className="terminal-panel grid justify-items-center gap-[12px] rounded-panel px-[16px] py-[32px] text-center">
      <IconTile icon={Bell} row />
      <h2 className="text-body font-semibold text-ink">Solo shows changes while Lyra is open.</h2>
      <Action href={communitySignupHref('solo-settings')}><span aria-hidden>Create a free account</span><span className="sr-only">Create a free Community account</span></Action>
    </section>
  );
}

export function PushNotificationSetup() {
  const [account, setAccount] = useState<NotificationApiState>({});
  // Pairing refreshes the channels. Keep the original form values separate so a save
  // never replays unchanged fields over settings changed from another device.
  const savedPrefs = useRef<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [status, setStatus] = useState<'loading' | 'signedOut' | 'failed' | 'ready' | 'solo'>('loading');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [destination, setDestination] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [snoozedUntil, setSnoozedUntil] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Why the server refused a save, in its own words. Null for a save that simply did not go through.
  const [refused, setRefused] = useState<string | null>(null);
  // The Alerts switch writes at once, so what went wrong is said under it, not down beside Save.
  const [switchFailed, setSwitchFailed] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<NotificationTestResult | null>(null);
  // Counts each Try again, so the settings are read once more.
  const [tries, setTries] = useState(0);
  const ready = status === 'ready';
  const phone = usePhonePush(account, ready);
  const waiting = busy !== null || phone.busy;
  const connected = !!verifiedDestination(account, 'telegram');
  const choice = accountAlertsChoice(prefs, snoozedUntil);
  // Stock alerts, off being briefs only. Null until the reader touches it, so Save never sends a choice made elsewhere.
  const [stockPick, setStockPick] = useState<boolean | null>(null);
  const stockSaved = account.briefingsOnly !== true;
  const stockOn = stockPick ?? stockSaved;
  const stockOffered = !stockSaved || account.stockAlertsChoice === true;
  const channel = panel === 'telegram' || panel === 'whatsapp' || panel === 'slack' ? panel : null;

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
      savedPrefs.current = data.preferences;
      setPrefs(data.preferences);
      saveNotificationPreferences(data.preferences);
      setSnoozedUntil(data.snoozedUntil ?? null);
      setAccount(data);
      setStockPick(null);
      setStatus('ready');
    }).catch(() => { if (!controller.signal.aborted) setStatus('failed'); });
    return () => controller.abort();
  }, [tries]);

  function open(next: Panel) {
    // How alerts work is words only, so it opens for anyone.
    if (waiting || !(ready || next === 'How alerts work')) return;
    if (next === 'whatsapp' || next === 'slack') {
      setDestination(savedChannel(account, next)?.destination ?? '');
    }
    setError(null);
    setSwitchFailed(null);
    setNotice(null);
    setPanel(next);
  }

  function close() {
    setPanel(null);
    setSwitchFailed(null);
    setDestination('');
  }

  function updatePrefs(patch: Partial<NotificationPreferences>) {
    setPrefs((current) => ({ ...current, ...patch }));
    setNotice(null);
  }

  const changedHere = () => SAVED_HERE.filter((field) => prefs[field] !== savedPrefs.current[field]);
  const toSave = () => changedHere().length > 0 || stockOn !== stockSaved;

  // Only send fields edited here. The other screens own per-name mutes, channel verification
  // and message times. Saving a form must never opt someone in or turn a snooze indefinite.
  async function savePrefs() {
    if (!ready || waiting) return;
    const changed = changedHere();
    if (!toSave()) {
      setError(null);
      setNotice('No changes to save.');
      return;
    }
    const patch: Partial<NotificationPreferences> = Object.fromEntries(changed.map((field) => [field, prefs[field]]));
    // Briefs run on Sydney time. Ordinary alerts go by this device's, as the Alerts switch saves it.
    const stock = stockOn === stockSaved ? null : { stockAlerts: stockOn, timezone: stockOn ? deviceTimezone() : SYDNEY };
    setBusy('save');
    setError(null);
    setRefused(null);
    setNotice(null);
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferences: { ...patch, ...stock } }),
      });
      const data = await res.json();
      if (stock && res.status === 403 && data.error) setRefused(data.error);
      if (!res.ok || !data.ok) throw new Error();
      savedPrefs.current = { ...savedPrefs.current, ...patch };
      saveNotificationPreferences(patch);
      if (stock) {
        setAccount((current) => ({ ...current, briefingsOnly: !stock.stockAlerts }));
        setStockPick(null);
        // The top bar's word follows at once.
        saveAlertPrefsOnDevice({ briefsOnly: !stock.stockAlerts });
      }
      setNotice('Preferences saved.');
    } catch {
      setError(NOT_SAVED);
    } finally {
      setBusy(null);
    }
  }

  /**
   * The Alerts control and its switch write the account at once (src/lib/alerts-control.ts). No
   * mutedUntil is ever sent: a running snooze stays. On sends muteAll false, which ends a mute with no
   * end time; the switch sends only the mode, so it never unmutes. None of them names quiet hours.
   */
  async function writeAlerts(patch: AccountAlertsPatch) {
    setBusy('prefs');
    setError(null);
    setNotice(null);
    setSwitchFailed(null);
    try {
      const response = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: { ...patch, timezone: account.briefingsOnly ? SYDNEY : deviceTimezone() } }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        // The server's own words help a reader who was signed out. A fault of its own is not theirs to read.
        setSwitchFailed(response.status < 500 && data.error ? data.error : CHECK_CONNECTION);
        return;
      }
      // Read again, as a snooze may have started since this screen loaded.
      const refreshed = await fetch('/api/notifications', { cache: 'no-store' })
        .then((res) => res.json() as Promise<NotificationApiState>)
        .catch(() => null);
      const answered = refreshed !== null && refreshed.snoozedUntil !== undefined;
      const until = answered ? (refreshed.snoozedUntil ?? null) : snoozedUntil;
      setSnoozedUntil(until);
      // Muted, or a snooze: what this screen loads as muteAll. The switch is off while muted, so
      // after any other write the only mute left is a running snooze.
      const muted = patch.alertMode === 'muted';
      const change = { alertMode: patch.alertMode, perStockPings: !muted, muteAll: muted || until !== null };
      updatePrefs(change);
      saveNotificationPreferences(change);
      // The device follows the account's snooze; with no answer it keeps its own.
      const device: Partial<AlertPrefs> = { mode: patch.alertMode, quietHoursEnabled: prefs.quietHoursEnabled };
      saveAlertPrefsOnDevice(answered ? { ...device, mutedUntil: until ? Date.parse(until) : null } : device);
    } catch {
      setSwitchFailed(CHECK_CONNECTION);
    } finally {
      setBusy(null);
    }
  }

  async function sendTest() {
    setBusy('test');
    setError(null);
    setTestResult(null);
    setNotice(null);
    try {
      const response = await fetch('/api/push/test', { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.errors?.[0] || data.error || 'Could not send test notification.');
      setTestResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send test notification.');
    } finally {
      setBusy(null);
    }
  }

  async function changeMarketReads(on: boolean) {
    setBusy('reads');
    setError(null);
    if (await saveMarketReads(on)) setAccount((current) => ({ ...current, marketReads: { on } }));
    else setError(READ_SAVE_ERROR);
    setBusy(null);
  }

  function paired(data: NotificationApiState) {
    setAccount(data);
    saveNotificationPreferences({ telegramEnabled: true });
    setNotice('Telegram connected.');
    if (panel === 'telegram') close();
  }

  async function changeChannel(kind: Channel, remove: boolean) {
    if (!ready || waiting) return;
    const address = destination.trim();
    if (!remove && !address) {
      setError(kind === 'whatsapp' ? 'Enter your WhatsApp number.' : 'Paste your Slack webhook.');
      return;
    }
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/notifications', {
        method: remove ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelType: kind, ...(!remove && { destination: address }) }),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) throw new Error();
      const verified = !remove && result.verification?.verified === true;
      const rest = account.channels?.filter((row) => row.channel_type !== kind) ?? [];
      const updated = remove ? rest : [...rest, { channel_type: kind, destination: address, is_verified: verified }];
      setAccount((current) => ({ ...current, channels: updated }));
      if (kind !== 'telegram') {
        // Keep no copy of a Slack webhook on this device.
        const local = loadNotifications();
        saveNotifications({ ...local, slackWebhook: '', ...(kind === 'whatsapp' && { whatsappPhone: remove ? '' : address }) });
      }
      saveNotificationPreferences({ [`${kind}Enabled`]: verified });
      if (!remove && !verified) {
        setError(result.verification?.message || 'Saved, but delivery is still unverified.');
        return;
      }
      setNotice(`${channels[kind]} ${remove ? 'disconnected' : 'verified'}.`);
      close();
    } catch {
      setError(`Could not ${remove ? 'disconnect' : 'verify'} ${channels[kind]} - please try again.`);
    } finally {
      setBusy(null);
    }
  }

  if (status === 'solo') return <SoloNotificationLimits />;
  const notSaved = error === NOT_SAVED;
  const feedback = error ? <Notice kind="trouble" headline={error} lines={notSaved ? [refused ?? CHECK_CONNECTION] : undefined} /> : notice ? <Notice kind="good" headline={notice} /> : null;
  const switchNotice = switchFailed ? <Notice kind="trouble" headline="Alerts not saved" lines={['The switch is back where it was.', switchFailed]} /> : null;
  // Not said to a visitor: "Off" would read as a setting of theirs.
  const channelState = (kind: Channel) => !ready ? undefined : verifiedDestination(account, kind) ? 'On' : savedChannel(account, kind) ? 'Unverified' : 'Off';
  const telegramRow = <ChannelRow channel="telegram" name="Telegram" state="On" onOpen={() => open('telegram')} />;
  const scoreHelp = (
    <p id="score-floor-help" className="text-sub text-ink-2">
      {WATCH_SCORE} and above is a setup that is forming, {STRONG_SCORE} and above is a strong one.
    </p>
  );

  const sheet = (
    <Sheet open={!!panel} title={channel ? channels[channel] : panel ?? ''} onClose={close}>
      <div className="space-y-3">
        {/* First in every sheet about alerts on single stocks: with Stock alerts off, none of what it lists comes. */}
        {!stockOn && (panel === 'More alerts' || panel === 'How many' || panel === 'How alerts work') && <p className="text-sub text-ink-2">{NOTHING_SENT}</p>}
        {panel === 'More alerts' && (
          <ul>
            <ImportantAlerts important={prefs.alertMode === 'quiet'} muted={choice === 'muted'} quiet={!stockOn} busy={waiting}
              onImportant={(on) => void writeAlerts(onlyImportantPatch(on))} />
            {moreAlerts.map(([key, title, second]) => <SwitchRow key={key} name={title} second={second} quiet={!stockOn} disabled={waiting} checked={prefs[key]} onChange={(on) => updatePrefs({ [key]: on })} />)}
          </ul>
        )}
        {panel === 'How many' && (
          <>
            <HowManyAlerts floor={prefs.minRelevanceScore} savedFloor={savedPrefs.current.minRelevanceScore}
              onChange={(minRelevanceScore) => updatePrefs({ minRelevanceScore })} />
            {stockOn && <p className="text-sub text-ink-2">{ALWAYS_COME}</p>}
            {scoreHelp}
            <p className="text-xs text-ink-3">Nothing changes until you press Save.</p>
          </>
        )}
        {panel === 'Voice' && (
          <>
            <ChoiceList<VoiceId> mark="check" label="Voice" value={prefs.voice}
              choices={VOICE_PRESETS.map(({ id, name }) => ({ value: id, label: name, second: voices[id] }))}
              onChange={(voice) => updatePrefs({ voice })} />
            <VoicePreview voice={prefs.voice} firstName={account.voiceFirstName} />
            <p className="text-xs text-ink-3">The numbers never change, only the wording.</p>
            <details className="text-xs text-ink-3">
              <summary className="inline-flex min-h-11 min-w-11 cursor-pointer list-none items-center text-blue-info underline underline-offset-2 [&::-webkit-details-marker]:hidden">More</summary>
              <p>Voice changes the introduction on Telegram and Slack, while WhatsApp uses fixed wording.</p>
            </details>
          </>
        )}
        {panel === 'How alerts work' && (
          <>
            <p className="text-sub text-ink-2">A holding is measured from the price you paid.</p>
            <MoveScale moves={DEFAULT_WATCHLIST_ALERT_PCTS} start="What you paid" />
            {scoreHelp}
            <p className="text-sub text-ink-2">{WATCHLIST_ALERTS_SENT ? 'Watchlist moves start from the price when you added the name.' : 'Watchlist moves are not sent yet.'}</p>
            <p className="text-sub text-ink-2">Set a price level on your Watchlist to hear when it crosses.</p>
            <p className="text-sub text-ink-2">On iPhone, open Lyra from the Home Screen before enabling push.</p>
            <TextAction href="/account/schedule" label="Message times" />
            {!ready && (
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-sub text-blue-info">Preview a sample alert</summary>
                <VoicePreview voice="analyst" />
              </details>
            )}
          </>
        )}
        {channel === 'telegram' && (
          <>
            <p className="text-sub text-ink-2">Telegram is connected.</p>
            <TelegramConnectedControls account={account} onReads={changeMarketReads} onPaired={paired} disabled={waiting} />
          </>
        )}
        {channel && channel !== 'telegram' && (
          <>
            <label className="block text-body font-medium text-ink">
              {channel === 'slack' ? 'Slack webhook' : 'WhatsApp number'}
              <input className={`mt-2 ${compactFieldClass}`} autoComplete="off" type={channel === 'slack' ? 'password' : 'tel'}
                value={destination} placeholder={channel === 'slack' ? 'https://hooks.slack.com/services/…' : '+61 400 000 000'}
                onChange={(event) => setDestination(event.target.value)} />
            </label>
            {channel === 'slack' && <a className="inline-flex min-h-11 items-center text-sub text-blue-info underline" href="https://api.slack.com/messaging/webhooks" target="_blank" rel="noopener noreferrer">Create a webhook</a>}
            <p className="text-sub text-ink-2">Lyra sends one message to check the connection.</p>
            <Action block disabled={waiting} onClick={() => changeChannel(channel, false)}>Save and verify</Action>
          </>
        )}
        {channel && savedChannel(account, channel) && (
          <Action quiet wide disabled={waiting} onClick={() => changeChannel(channel, true)}>Disconnect {channels[channel]}</Action>
        )}
        {switchNotice}
        {feedback}
        {!channel && <Action wide quiet disabled={waiting} onClick={close}>Done</Action>}
      </div>
    </Sheet>
  );
  const alertsCard = ready ? (
    <AlertModeChoice choice={choice} snoozedUntil={snoozedUntil} busy={waiting} quiet={prefs} status={alertStatus({
      briefsOnly: account.briefingsOnly === true,
      muted: choice === 'muted',
      snoozed: snoozedUntil !== null,
      stockAlertsOff: prefs.instantAlerts === false,
      modeChosen: choice !== null,
      quietHoursEnabled: prefs.quietHoursEnabled,
      quietStart: prefs.quietStart,
      quietEnd: prefs.quietEnd,
    })}
      stock={stockOffered ? {
        on: stockOn,
        saved: stockSaved,
        telegram: connected,
        canReturn: account.stockAlertsChoice === true,
        onChange: (on) => { setStockPick(on); setNotice(null); },
      } : undefined}
      onChoose={(next) => void writeAlerts(accountAlertsPatch(next, prefs))} />
  ) : null;

  if (status === 'loading') return <SettingsOutline />;

  return (
    <div data-columns={status === 'failed' ? undefined : ''} className="space-y-[12px]">
      {/* Signed out, the form below is switched off: the page says why first, with the way in. */}
      {status === 'signedOut' && (
        <div className={COLUMNS}>
          <div role="status" className="terminal-panel space-y-2 rounded-panel p-4">
            <h2 className="text-body font-semibold text-ink">Sign in to set up notifications.</h2>
            <p className="text-sub text-ink-2">{ACCOUNT_GETS_YOU}</p>
            {/* A visitor looking around lands here with no session: creating an account is the row, as
                look-around-v3.html draws it, with Sign in beside it for a reader who has one. */}
            <ul><PlainRow name="Create an account" href="/auth/signup" chevron /></ul>
            <TextAction href="/auth/login" label="Sign in" />
          </div>
          <OfferCard
            icon={<TelegramLogo size={36} />}
            title="Get Lyra on Telegram"
            line="Alerts on your names"
            action={{ label: 'Connect Telegram', href: '/telegram#alerts' }}
          />
        </div>
      )}
      {status === 'failed' ? (
        <>
          <Notice kind="trouble" headline="Your alert settings could not be read." lines={['Nothing was changed.', 'Alerts keep arriving as they were set.']} />
          <Action wide quiet className={focusButton} onClick={() => { setStatus('loading'); setTries((count) => count + 1); }}>Try again</Action>
        </>
      ) : (
      <fieldset disabled={!ready || waiting} aria-label="Notification settings" className={`min-w-0 ${!ready ? 'opacity-60' : ''}`}>
        <div className={COLUMNS}>
          <div className="grid min-w-0 gap-[12px]">
            {ready && !connected && <TelegramConnect account={account} onPaired={paired} disabled={waiting} />}
            {alertsCard}
            {!panel && switchNotice}
            {ready && !stockOn && <TelegramTimes alertsSaid />}
            <ListCard title="Send to">
              {connected && telegramRow}
              {/* Signed out, the switch is drawn as it is for an account, off with the rest of the form. */}
              <PhoneRow phone={ready ? phone : undefined} />
              <ChannelRow channel="whatsapp" name="WhatsApp" state={channelState('whatsapp')} onOpen={() => open('whatsapp')} />
              <ChannelRow channel="slack" name="Slack" state={channelState('slack')} onOpen={() => open('slack')} />
            </ListCard>
          </div>
          <div className="grid min-w-0 gap-[12px]">
            {/* With Stock alerts off these keep their choices and send nothing, so an on one is grey and the card says why. */}
            <ListCard title="Tell me about" sub={stockOn ? undefined : NOTHING_SENT}>
              <SwitchRow name="My holdings" quiet={!stockOn} second={`${moveSizes(DEFAULT_WATCHLIST_ALERT_PCTS)} from what you paid`} checked={ready && prefs.portfolioMovementAlerts}
                onChange={(portfolioMovementAlerts) => updatePrefs({ portfolioMovementAlerts })} />
              <SwitchRow name="My watchlist" quiet={!stockOn} second={WATCHLIST_ALERTS_SENT ? undefined : 'Moves and score rules, not sent yet'} checked={ready && prefs.watchlistMovementAlerts}
                onChange={(watchlistMovementAlerts) => updatePrefs({ watchlistMovementAlerts })} />
              <SwitchRow name="Price levels I set" quiet={!stockOn} checked={ready && prefs.levelAlerts} onChange={(levelAlerts) => updatePrefs({ levelAlerts })} />
              <SwitchRow name="Practice trades" quiet={!stockOn} checked={ready && prefs.paperTradeAlerts} onChange={(paperTradeAlerts) => updatePrefs({ paperTradeAlerts })} />
              {ready && <SettingRow name="More alerts" onClick={() => open('More alerts')} />}
            </ListCard>
            <ListCard label="Alert details">
              <SettingRow name="How many" value={ready ? HOW_MANY_NAME[howMany(prefs.minRelevanceScore)] : undefined} onClick={() => open('How many')} />
              <SettingRow name="Voice" value={ready ? voicePreset(prefs.voice).name : undefined} onClick={() => open('Voice')} />
            </ListCard>
            {!panel && feedback}
            {/* Quiet until something is waiting to be saved. While Connect Telegram is on the page, that is the one main button. */}
            <Action wide quiet={!toSave() || (!connected && account.telegramConnect !== false)} className={focusButton} disabled={!ready || waiting} onClick={savePrefs}>
              {busy === 'save' ? 'Saving…' : notSaved ? 'Try again' : <><span aria-hidden>Save</span><span className="sr-only">Save preferences</span></>}
            </Action>
            {/* A test goes the way of an alert, so on briefs only it would be held back. */}
            {!stockSaved ? (
              <WaitingButton plain label="Send a test" reason="Tests are sent only while stock alerts are on." />
            ) : phone.enabled ? (
              <p className="text-center"><TextAction label={busy === 'test' ? 'Sending…' : 'Send a test'} disabled={waiting} onClick={sendTest} /></p>
            ) : <WaitingButton plain label="Send a test" reason="Turn on push on this device first, then send a test." />}
            {testResult && <TestResult result={testResult} />}
          </div>
        </div>
      </fieldset>
      )}
      {/* Outside the form, so a signed-out reader can open it. On a laptop it is under the right column. */}
      <p className={`text-center text-xs text-ink-3 ${status === 'failed' ? '' : 'xl:pl-[calc(50%+8px)]'}`}>
        {notSaved ? 'Nothing was changed.' : (
          <>
            Each channel stays off until you turn it on.{' '}
            <button type="button" aria-haspopup="dialog" disabled={waiting} className={`${NOTICE_LINK} ${focusButton}`} onClick={() => open('How alerts work')}>How alerts work</button>
          </>
        )}
      </p>
      {sheet}
    </div>
  );
}
