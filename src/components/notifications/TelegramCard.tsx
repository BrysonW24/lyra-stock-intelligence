import { MessagePreview, OfferCard } from '@/components/ScreenKitCards';
import { Sentences } from '@/components/Sentences';
import { TelegramLogo } from '@/components/TelegramLogo';
import type { AlertStatusWord } from '@/lib/alert-status';
import { PROD_ORIGIN } from '@/lib/community-contract';
import type { HomeAccount } from '@/lib/home-account';

/**
 * The pieces of the Telegram card that telegram-connect-v3.html draws the same in every place it sits: Home,
 * Updates, Notifications and /telegram. One file, so no two places say it differently.
 */

/** The small line under Connect Telegram, wherever the card offers it. */
export const TELEGRAM_FREE = <Sentences plain headline="Free." lines={['Two taps in Telegram.']} />;

/**
 * The message the card shows (frame 1): a level alert, word for word as the bot writes it (levelCard in
 * src/lib/notifications/telegram-cards.ts), less its last two lines. A test holds the two together. The drawing
 * has a pin and a percent that the real message does not. The price is made up, and "Example" is printed over it.
 */
export function TelegramSample() {
  return (
    <MessagePreview>
      <b className="font-semibold">Fell below your US$170 level</b>
      {'\n'}
      <b className="font-semibold">Texas Instruments</b> (TXN) · chips
      {'\n'}🔻 <b className="font-semibold">US$168.40</b> at the hourly close, Wed 23 Dec
    </MessagePreview>
  );
}

const PATH = [
  { name: 'Lyra', left: '8%' },
  { name: 'Telegram', left: '50%' },
  { name: 'Connected', left: '92%' },
] as const;

/**
 * Where connecting stands (frames 16 and 20): Lyra, Telegram, Connected on one line, with a filled dot for each
 * step reached, so a person leaving for Telegram knows they come back. `reached` is how many dots are filled.
 */
export function ConnectPath({ reached }: { reached: 1 | 2 | 3 }) {
  return (
    <ol aria-label="Where connecting stands" data-connect-path={reached} className="relative mx-[20px] mb-[24px] mt-[8px] h-[20px] border-b-2 border-line-strong">
      {PATH.map(({ name, left }, place) => (
        <li key={name} aria-current={place === reached - 1 ? 'step' : undefined} className="absolute -bottom-[6px] -translate-x-1/2" style={{ left }}>
          <span
            aria-hidden
            data-dot={place < reached ? 'reached' : 'ahead'}
            className={`block h-[12px] w-[12px] rounded-full ${place < reached ? 'bg-ink ring-2 ring-panel' : 'border-[3px] border-ink bg-panel'}`}
          />
          <span className="absolute left-1/2 top-full mt-[2px] -translate-x-1/2 whitespace-nowrap text-small text-ink-3">{name}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * When the two summaries arrive, for a reader in Sydney: nightly-maintenance.yml sends them at 22:05 UTC,
 * Monday to Friday, and the weekly one on Friday. No clock time, because it moves with daylight saving
 * (Lyra-comms, 21 Dec). If reader guides are turned on (ENABLE_READER_GUIDE or ENABLE_SCHEDULED_UPDATES),
 * each reader's own days and times apply and these lines need to change.
 */
const DAILY_WHEN = 'Mornings, Tuesday to Saturday';
const WEEKLY_WHEN = 'Saturday morning';

/** The word the header and Notifications give for the same settings, less the "Alerts" the row's name already says. */
const ALERTS_VALUE: Record<AlertStatusWord, string> = {
  'Alerts on': 'On',
  'Alerts off': 'Off',
  'Briefs only': 'Briefs only',
  'Not set': 'Not set',
};

export type TelegramSummary = NonNullable<HomeAccount['telegramSummary']>;

/** The head and rows of "Telegram is on" (frames 3 and 20), for the kit's `StatusCard`: Home and /telegram say it the same. */
export function telegramOn(summary: TelegramSummary) {
  const alerts = summary.alerts ?? (summary.instant ? 'Alerts on' : 'Alerts off');
  return {
    icon: <TelegramLogo size={36} />,
    title: 'Telegram is on',
    line: summary.muted ? 'Messages are muted' : 'This is what reaches you',
    // Muted is not on: the line says so and there is no tag.
    tag: summary.muted ? undefined : { label: 'On', kind: 'good' as const },
    rows: [
      { name: 'Alerts on your names', second: 'Your levels and holdings', value: ALERTS_VALUE[alerts] },
      { name: 'Daily summary', second: DAILY_WHEN, value: summary.daily ? 'On' : 'Off' },
      { name: 'Weekly review', second: WEEKLY_WHEN, value: summary.weekly ? 'On' : 'Off' },
    ],
    link: { label: 'Manage', href: '/account/notifications' },
  };
}

/** Signed out (frame 21). `quiet` where the page already has its one gradient button. */
export function TelegramSignedOutCard({ quiet = false }: { quiet?: boolean }) {
  return (
    <OfferCard
      icon={<TelegramLogo size={36} />}
      title="Get Lyra on Telegram"
      line="Sign in to connect it to your names"
      action={{ label: 'Sign in', href: '/auth/login' }}
      quiet={quiet}
    />
  );
}

/**
 * Solo (frame 22), where a page offers alerts: they need an account, and Solo has none. The account is made on Lyra
 * itself. The drawing says Solo keeps everything on the device and sends nothing, which PRIVACY.md says is not so.
 */
export function TelegramSoloCard() {
  return (
    <OfferCard
      icon={<TelegramLogo size={36} />}
      title="Telegram alerts need an account"
      line="Solo sends no alerts"
      action={{ label: 'Create a free account', href: `${PROD_ORIGIN}/auth/signup` }}
    />
  );
}
