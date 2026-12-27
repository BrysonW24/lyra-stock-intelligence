import { ListCard, PlainRow } from '@/components/ScreenKit';

/** The three daily sends of a Briefs only account. `alertsSaid`: the page already says stock alerts are off. */
export function TelegramTimes({ alertsSaid = false }: { alertsSaid?: boolean }) {
  return (
    <ListCard title="Telegram briefings" sub="Daily, in Sydney time" foot={alertsSaid ? undefined : ['Alerts about a single stock are off.']}>
      <PlainRow name="Morning news and themes" value="8 am" />
      <PlainRow name="Stocks near recent lows" value="Noon" />
      <PlainRow name="ASX and evening news" value="6 pm" />
    </ListCard>
  );
}
