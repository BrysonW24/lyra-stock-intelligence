import { ListCard } from '@/components/ScreenKit';
import { SettingRow } from '@/components/notifications/SettingRow';

/**
 * The three daily sends of a Briefs only account, each with its time. None can be turned off alone, so no row has a
 * switch. The noon one is not sent at a weekend (briefing-edition.ts). `alertsSaid`: the page already says stock alerts are off.
 */
export function TelegramTimes({ alertsSaid = false }: { alertsSaid?: boolean }) {
  return (
    <ListCard title="Your briefs" sub="On Telegram every day, Sydney time" foot={alertsSaid ? undefined : ['Alerts about a single stock are off.']}>
      <SettingRow name="Morning news and themes" value="8 am" />
      <SettingRow name="Stocks near recent lows" second="Weekdays only" value="Noon" />
      <SettingRow name="ASX and evening news" value="6 pm" />
    </ListCard>
  );
}
