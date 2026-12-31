/**
 * Whether the free evening briefing is being sent, and when: the one place a reader-facing promise
 * about it is read from. Off unless FREE_BRIEFING_ENABLED is '1' - the same name as the repository
 * variable that switches the sending job on, set here for the app too.
 */
export const BRIEFING_WHEN = 'around 8pm Sydney, Tuesday to Saturday';

/** The days BRIEFING_WHEN names, in Sydney, by the short names the calendar gives. */
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SENT_ON = new Set(['Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const SENT_AT_HOUR = 20;

/** Last scheduled Sydney date. It tells the reader when to check the backup, never that anything was published. */
export function lastBriefingEvening(now: Date): string {
  if (!Number.isFinite(now.getTime())) throw new RangeError('Invalid Sydney briefing time');
  const zone = { timeZone: 'Australia/Sydney' };
  const day = now.toLocaleDateString('en-CA', zone);
  const hour = Number(now.toLocaleTimeString('en-GB', { ...zone, hour: '2-digit', hourCycle: 'h23' }));
  const local = new Date(day + 'T00:00:00Z');
  if (hour < SENT_AT_HOUR) local.setUTCDate(local.getUTCDate() - 1);
  while (!SENT_ON.has(WEEK[local.getUTCDay()]!)) local.setUTCDate(local.getUTCDate() - 1);
  return local.toISOString().slice(0, 10);
}

/** The next `count` evenings it is sent on, soonest first: "Thu", "Fri", "Sat", "Tue". Tonight counts until 8pm in Sydney. */
export function nextBriefingEvenings(now: Date, count = 5): string[] {
  const sydney = new Intl.DateTimeFormat('en-US', { timeZone: 'Australia/Sydney', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = (type: string) => sydney.find((piece) => piece.type === type)?.value ?? '';
  const today = WEEK.indexOf(part('weekday'));
  const evenings: string[] = [];
  for (let ahead = Number(part('hour')) >= SENT_AT_HOUR ? 1 : 0; evenings.length < count; ahead += 1) {
    const day = WEEK[(today + ahead) % 7]!;
    if (SENT_ON.has(day)) evenings.push(day);
  }
  return evenings;
}

export const BRIEFING_NOT_YET = 'The free evening briefing is not being sent yet. Subscribing means you will get it when it starts.';

export function briefingIsOn(): boolean {
  return process.env.FREE_BRIEFING_ENABLED?.trim() === '1';
}

/**
 * Whether a subscriber is actually sent the briefing on Telegram or by email. Publishing it to
 * /updates (above) sends nobody anything, so no send time is promised until this is on too.
 */
export function subscriberBriefingIsOn(): boolean {
  return briefingIsOn() && process.env.SUBSCRIBER_BRIEFING_ENABLED?.trim() === '1';
}
