'use client';

import { Smartphone } from 'lucide-react';
import { ICON } from '@/components/ScreenKit';
import { SwitchRow } from '@/components/ScreenKitForms';
import { ChannelLogo } from '@/components/notifications/ChannelLogo';
import type { Channel, usePhonePush } from '@/components/notifications/DeliveryChannels';
import { SettingRow } from '@/components/notifications/SettingRow';

/** Telegram, WhatsApp or Slack: its own logo, what it is set to, and its sheet one tap down. */
export function ChannelRow({ channel, name, state, onOpen }: { channel: Channel; name: string; state?: string; onOpen: () => void }) {
  return <SettingRow mark={<ChannelLogo channel={channel} size={28} />} name={name} value={state} onClick={onOpen} />;
}

/** Push on this device: a switch, or the reason it cannot be turned on here. With no `phone`, the switch is a visitor's and is off. */
export function PhoneRow({ phone }: { phone?: ReturnType<typeof usePhonePush> }) {
  return (
    <>
      <SwitchRow
        name="This phone"
        // As wide as the logos over and under it, so every name starts in one line.
        mark={<span aria-hidden className="grid h-[28px] w-[28px] shrink-0 place-items-center text-ink-2"><Smartphone size={ICON.body} strokeWidth={ICON.stroke} /></span>}
        checked={phone?.enabled ?? false}
        onChange={(on) => void phone?.change(on)}
        disabled={phone?.busy}
        waiting={phone?.why ?? undefined}
      />
      {phone?.error ? <li role="alert" className="border-b border-line pb-[8px] text-sub text-negative-soft">{phone.error}</li> : null}
    </>
  );
}
