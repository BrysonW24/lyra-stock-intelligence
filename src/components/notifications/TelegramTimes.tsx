import { ListCard } from '@/components/ScreenKit';
import { SettingRow } from '@/components/notifications/SettingRow';

/**
 * The Sydney schedule for a Briefs only account. Noon runs Monday to Friday. None can be turned off alone, so no row has a
 * switch. `alertsSaid`: the page already says stock alerts are off.
 */
export function TelegramTimes({ alertsSaid = false }: { alertsSaid?: boolean }) {
  return (
    <ListCard title="Your briefs" sub="On Telegram, Sydney time" foot={alertsSaid ? undefined : ['Alerts about a single stock are off.']}>
      <SettingRow name="Morning news and themes" second="Every day" value="8 am" />
      <SettingRow name="Stocks near recent lows" second="Monday to Friday" value="Noon" />
      <SettingRow name="ASX and evening news" second="Every day" value="6 pm" />
    </ListCard>
  );
}
