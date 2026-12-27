import { ChartKeys, DatesLine } from '@/components/ScreenKitCharts';
import type { SentMessage } from '@/lib/messaging/centre';

/**
 * The week as one line, as account-messages-b-v3.html draws it: a mark for each message at the hour it went, a filled dot
 * for an alert and a ring for a scheduled one. It is drawn from the list under it, so it asks for nothing more.
 */
const KINDS = {
  Alert: { slot: 'own', one: 'alert', many: 'alerts' },
  Scheduled: { slot: 'ring', one: 'scheduled', many: 'scheduled' },
  Test: { slot: 'other', one: 'test', many: 'tests' },
} as const;
export type MessageKind = keyof typeof KINDS;

/** A type centre.ts does not know reads "a Lyra alert": a real alert, so it is never called a test. */
export const kindOf = ({ why }: Pick<SentMessage, 'why'>): MessageKind => (why.startsWith('schedule') ? 'Scheduled' : why.startsWith('you asked') ? 'Test' : 'Alert');

const DAYS = 7;

export interface Week {
  days: [first: Date, middle: Date];
  marks: Array<{ id: string; kind: MessageKind; at: number }>;
  /** The list stopped inside the week, so there may be earlier messages it does not show. */
  cut: boolean;
}

/**
 * The last seven days, today's whole day the last, on the reader's own clock. A message that waited is at the hour it was
 * let go, and one still waiting has not been sent, so it is not on the line. Null when nothing was sent in them.
 */
export function weekOf(messages: SentMessage[], oldest?: string, now = new Date()): Week | null {
  const day = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
  const start = day(DAYS - 1).getTime();
  const end = day(-1).getTime();
  const marks = messages
    .filter((message) => message.outcome !== 'waiting')
    .map((message) => ({ id: message.id, kind: kindOf(message), at: (Date.parse(message.heldTo ?? message.at) - start) / (end - start) }))
    .filter(({ at }) => at >= 0 && at < 1)
    .sort((a, b) => a.at - b.at);
  return marks.length === 0 ? null : { days: [day(DAYS - 1), day((DAYS - 1) / 2)], marks, cut: oldest !== undefined && Date.parse(oldest) > start };
}

const named = (day: Date) => day.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

export function MessageWeek({ week }: { week: Week }) {
  const { days, marks, cut } = week;
  const counts = (Object.keys(KINDS) as MessageKind[]).map((kind) => ({ kind, count: marks.filter((mark) => mark.kind === kind).length })).filter(({ count }) => count > 0);
  const many = `${marks.length} ${marks.length === 1 ? 'message' : 'messages'}`;
  return (
    <section aria-labelledby="message-week" className="terminal-panel rounded-panel px-[16px] py-[12px]">
      <h2 id="message-week" className="text-body font-[650] text-ink">This week</h2>
      {/* The key counts them. Only a list that stopped inside the week needs a word more. */}
      {cut && <p className="mt-[4px] text-sub text-ink-2">The newest {many}, as there are more than Lyra lists here</p>}
      <DatesLine
        label={`${many} from ${named(days[0])} to today: ${counts.map(({ kind, count }) => `${count} ${count === 1 ? KINDS[kind].one : KINDS[kind].many}`).join(', ')}`}
        dots={marks.map(({ kind, at }) => ({ name: kind, at, slot: KINDS[kind].slot }))}
        ticks={[{ text: named(days[0]), at: 0 }, { text: named(days[1]), at: 0.5 }, { text: 'Today', at: 1 }]}
      />
      <ChartKeys label="Marks on the line" keys={counts.map(({ kind, count }) => ({ name: kind, value: String(count), slot: KINDS[kind].slot }))} />
    </section>
  );
}
