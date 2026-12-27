import type { ReactNode } from 'react';
import { Action, Tag } from '@/components/ScreenKit';
import { MessagePreview } from '@/components/ScreenKitCards';
import { Sentences } from '@/components/Sentences';

/**
 * The pieces of the Telegram card that telegram-connect-v3.html draws the same in every place it sits: Home,
 * Updates, Notifications and /telegram. One file, so no two places say it differently.
 */

/** The small line under Connect Telegram, wherever the card offers it. */
export const TELEGRAM_FREE = <Sentences plain headline="Free." lines={['Two taps in Telegram.']} />;

/**
 * The message the card shows (frame 1): a level alert in the approved shape, what happened, the company, then the
 * price beside its move. Every figure is made up, and a screen reader hears it as an example.
 */
export function TelegramSample() {
  return (
    <MessagePreview>
      <b className="font-semibold">📍 Fell below your US$170 level</b>
      {'\n'}Texas Instruments (TXN) · chips
      {'\n'}🔻 US$168.40 (-2.1%)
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

export type TelegramOnRow = { name: string; second: string; value: string };

/**
 * "Telegram is on" (frames 3 and 20): the mark, one line, an On tag, a row for each kind of message and a quiet
 * Manage. The drawing gives each row a switch. Here a row says its setting as a word, because this card is drawn
 * from a summary and does not load the settings a switch would save: Manage opens the page that does.
 */
export function TelegramOnCard({ icon, line, on, rows, manageHref }: {
  /** The brand's own mark, 36px. */
  icon: ReactNode;
  line: string;
  /** False while messages are muted: the tag is left out, and `line` says so. */
  on: boolean;
  rows: TelegramOnRow[];
  manageHref: string;
}) {
  return (
    <section aria-label="Telegram is on" className="terminal-panel rounded-card">
      <div className="flex items-center gap-[12px] px-[16px] py-[12px]">
        <span aria-hidden className="inline-flex shrink-0">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body font-[650] leading-[1.4] text-ink">Telegram is on</p>
          <p className="text-sub leading-[1.4] text-ink-2">{line}</p>
        </div>
        {on ? <Tag kind="good">On</Tag> : null}
      </div>
      <ul>
        {rows.map((row) => (
          <li key={row.name} className="flex min-h-[52px] items-center gap-[12px] border-t border-line px-[16px] py-[8px]">
            {/* A name is never cut: on a narrow phone it takes a second line, and the row grows with it. */}
            <span className="min-w-0 flex-1">
              <span className="block break-words text-body font-semibold text-ink">{row.name}</span>
              <span className="block break-words text-xs text-ink-3">{row.second}</span>
            </span>
            <span className="shrink-0 text-right text-body font-semibold text-ink">{row.value}</span>
          </li>
        ))}
      </ul>
      <div className="px-[16px] pb-[16px] pt-[4px]">
        <Action href={manageHref} wide quiet>
          Manage
        </Action>
      </div>
    </section>
  );
}
