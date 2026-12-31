'use client';

import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { OfferCard, StatusCard } from '@/components/ScreenKitCards';
import { TELEGRAM_FREE, telegramOn, TelegramSample, type TelegramSummary } from '@/components/notifications/TelegramCard';
import { TelegramLogo } from '@/components/TelegramLogo';

/** Set on this device when the reader closes the card. Home and Updates both honour it. */
export const TELEGRAM_OFFER_KEY = 'lyra.telegramOffer.dismissed';

const neverChanges = () => () => {};
function readPutAway(): boolean {
  try {
    return window.localStorage.getItem(TELEGRAM_OFFER_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * "Get Lyra on Telegram" on Home and Updates, as telegram-connect-v3.html draws it: what it sends, the message
 * itself, one button. Connect opens the alert settings, where the button opens Telegram. The X hides it on this
 * device. A connected account gets its own settings instead of the invitation. The card promises alerts on your
 * names and nothing more, because that is what reaches every connected account today.
 *
 * The card is in the page the server sends, so nothing under it moves when the app starts. For someone who has put it
 * away, the early script (lib/setup-first-draw) hides that first drawing, and the app then draws nothing.
 */
export function TelegramOffer({ connected, sample = true, primary = true, summary }: {
  connected: boolean | null;
  /** The example message. Updates leaves it out on a day with no session. */
  sample?: boolean;
  primary?: boolean;
  summary?: TelegramSummary;
}) {
  // Null in the page the server sends, and while the app takes that page over.
  const kept = useSyncExternalStore(neverChanges, readPutAway, () => null);
  // Put away in this visit, also when the browser will not keep it.
  const [putAway, setPutAway] = useState(false);
  if (connected === null || kept || putAway) return null;
  const inFirstDrawing = (card: ReactNode) => <div data-setup-unless={kept === null ? 'telegram-away' : undefined}>{card}</div>;
  if (connected) {
    return summary ? inFirstDrawing(<StatusCard {...telegramOn(summary)} />) : null;
  }
  const dismiss = () => {
    setPutAway(true);
    try {
      window.localStorage.setItem(TELEGRAM_OFFER_KEY, '1');
    } catch {
      /* the card still goes for this visit */
    }
  };
  return inFirstDrawing(
    <OfferCard
      icon={<TelegramLogo size={36} />}
      title="Get Lyra on Telegram"
      line="Alerts on your names"
      action={{ label: 'Connect Telegram', href: '/account/notifications' }}
      under={TELEGRAM_FREE}
      preview={sample ? <TelegramSample /> : undefined}
      onDismiss={dismiss}
      quiet={!primary}
    />,
  );
}
