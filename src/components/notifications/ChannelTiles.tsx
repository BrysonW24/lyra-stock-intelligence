'use client';

import type { ReactNode } from 'react';
import { Smartphone } from 'lucide-react';
import { ICON, TextAction } from '@/components/ScreenKit';
import { Toggle } from '@/components/Toggle';
import { ChannelLogo } from '@/components/notifications/ChannelLogo';
import { WaitingButton, type Channel, type usePhonePush } from '@/components/notifications/DeliveryChannels';

/** The places Lyra can write to, two across, as account-notifications-v3.html draws "Send to". */
export function ChannelTiles({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Send to" className="terminal-panel rounded-panel">
      <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Send to</h2>
      <ul className="grid grid-cols-2 gap-[8px] px-[16px] pb-[16px] pt-[4px]">{children}</ul>
    </section>
  );
}

/**
 * One place: its mark and name, then what it is set to beside its one control. Leave `state` out where it is not known,
 * as for a visitor with no account: "Off" would read as a setting of theirs.
 */
function Tile({ mark, name, state, children }: { mark: ReactNode; name: string; state?: string; children: ReactNode }) {
  return (
    <li className="grid min-w-0 content-start gap-[2px] rounded-control border border-line p-[8px]">
      <span className="flex min-w-0 items-center gap-[8px] text-small text-ink-3">
        {mark}
        <span className="min-w-0">{name}</span>
      </span>
      <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-[8px]">
        {state ? <span className={`text-sub ${state === 'On' ? 'font-semibold text-ink' : 'text-ink-3'}`}>{state}</span> : null}
        {children}
      </span>
    </li>
  );
}

/** Telegram, WhatsApp or Slack: the action opens its sheet. */
export function ChannelTile({ channel, name, state, action, onOpen }: { channel: Channel; name: string; state?: string; action: string; onOpen: () => void }) {
  return (
    <Tile mark={<ChannelLogo channel={channel} size={ICON.small} />} name={name} state={state}>
      <TextAction label={action} onClick={onOpen} />
    </Tile>
  );
}

/** Push on this device: a switch, or the reason it cannot be turned on here. With no `phone`, the switch is a visitor's and is off. */
export function PhoneTile({ phone }: { phone?: ReturnType<typeof usePhonePush> }) {
  const mark = <Smartphone aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" />;
  if (phone?.why) {
    return (
      <Tile mark={mark} name="This phone">
        <span className="mt-[4px] block w-full">
          <WaitingButton label="Enable push" reason={phone.why} />
        </span>
      </Tile>
    );
  }
  return (
    <>
      <Tile mark={mark} name="This phone" state={phone ? (phone.enabled ? 'On' : 'Off') : undefined}>
        <Toggle checked={phone?.enabled ?? false} onChange={(on) => void phone?.change(on)} label="This phone" disabled={phone?.busy} largeTarget onClassName="bg-blue" offClassName="bg-line-strong" />
      </Tile>
      {phone?.error ? <li role="alert" className="col-span-2 text-sub text-negative-soft">{phone.error}</li> : null}
    </>
  );
}
