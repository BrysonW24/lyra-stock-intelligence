/** When a practice buy is made, in words (practice-next-open-v3.html). Always Sydney time, and safe in a page. */
import type { NextOpen } from './order-rules';

const ZONE = 'Australia/Sydney';
/** A weekday alone names a day this close, and no further. */
const NAMED_BY_WEEKDAY_MS = 5 * 86_400_000;

function partsOf(at: string) {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = Number(get('hour'));
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(get('month')) - 1]!;
  return { weekday: get('weekday').slice(0, 3), date: `${Number(get('day'))} ${month}`, time: `${hour % 12 || 12}${get('minute') === '00' ? '' : `:${get('minute')}`}${hour < 12 ? 'am' : 'pm'}` };
}

export const marketOf = (opens: NextOpen): string => (opens.exchange === 'ASX' ? 'ASX' : 'US market');

/** "Thu 1:30am" over "Sydney time", with the date in the second where the weekday alone could be read as another week's, or a holiday comes first. */
export function opensAt(opens: NextOpen, now: Date = new Date()): { time: string; zone: string } {
  const { weekday, date, time } = partsOf(opens.at);
  const dated = opens.shut.length > 0 || Math.abs(Date.parse(opens.at) - now.getTime()) > NAMED_BY_WEEKDAY_MS;
  return { time: `${weekday} ${time}`, zone: dated ? `${date}, Sydney time` : 'Sydney time' };
}

/** "Thu 31 Dec, 1:30am Sydney". */
export function openedAt(at: string): string {
  const { weekday, date, time } = partsOf(at);
  return `${weekday} ${date}, ${time} Sydney`;
}

/** "Friday is a US holiday". Null when none comes before the open. */
export function holidayWords({ shut, exchange }: NextOpen): string | null {
  const days = shut.map((day) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${day}T00:00:00Z`)));
  if (!days.length) return null;
  const whose = exchange === 'ASX' ? 'ASX' : 'US';
  return days.length === 1 ? `${days[0]} is ${exchange === 'ASX' ? 'an' : 'a'} ${whose} holiday` : `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]} are ${whose} holidays`;
}
