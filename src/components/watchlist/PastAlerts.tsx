import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LocalTime } from '@/components/LocalTime';
import { ICON, TextAction } from '@/components/ScreenKit';
import { troubleWords, type SentMessage } from '@/lib/messaging/centre';
import { requestSent, type SentRead } from '@/lib/messaging/request-sent';

/** The newest few; Messages has the rest, with what each one said. */
const SHOWN = 3;

/** The alerts about one name. A scheduled message that happens to name it is not an alert on it. */
export function alertsOn(symbol: string, messages: readonly SentMessage[]): SentMessage[] {
  return messages.filter((message) => message.symbol?.toUpperCase() === symbol.toUpperCase() && message.why.startsWith('rule'));
}

/**
 * What Lyra already sent about one name, folded in its alert sheet and read only when opened. The account's whole list
 * is asked for and sorted out here, so the name never goes in a web address.
 */
export function PastAlerts({ symbol }: { symbol: string }) {
  const [read, setRead] = useState<SentRead | 'reading' | null>(null);
  async function load() {
    setRead('reading');
    setRead(await requestSent(true));
  }
  const ready = read !== null && read !== 'reading' && read.status === 'ready' ? read : null;
  const alerts = ready ? alertsOn(symbol, ready.messages) : [];
  return (
    <details data-past-alerts className="group border-b border-line" onToggle={(event) => { if (event.currentTarget.open && read === null) void load(); }}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-body font-medium text-ink [&::-webkit-details-marker]:hidden">
        Past alerts
        <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3 group-open:rotate-180" />
      </summary>
      <div className="pb-3">
        {read === 'reading' && (
          <div role="status" aria-label="Loading past alerts" className="space-y-3 pb-11 pt-1.5">
            {/* The room of a full answer: SHOWN rows, and the link under them. */}
            {Array.from({ length: SHOWN }, (_, row) => <span key={row} aria-hidden className="block h-9 rounded-control bg-well" />)}
          </div>
        )}
        {read !== null && read !== 'reading' && read.status === 'unavailable' && (
          <p className="text-sm text-ink-2">Past alerts could not be read. <TextAction label="Try again" onClick={() => void load()} /></p>
        )}
        {ready?.signedOut && <p className="text-sm text-ink-2">You are signed out, so past alerts are not shown. <TextAction href="/auth/login" label="Sign in" /></p>}
        {ready && !ready.signedOut && alerts.length === 0 && (
          // A list cut short speaks only from its oldest record on. It counts records, and one that sent nothing is no message.
          <p className="text-sm text-ink-2">{ready.oldest ? <>None on {symbol} since <LocalTime iso={ready.oldest} /></> : `None on ${symbol} yet`}</p>
        )}
        {alerts.length > 0 && (
          <ul aria-label={`Past alerts on ${symbol}`}>
            {alerts.slice(0, SHOWN).map((alert) => {
              const trouble = alert.outcome === 'waiting' ? 'Not sent yet' : troubleWords(alert);
              return (
                <li key={alert.id} className="break-words py-1.5 text-sm text-ink">
                  {alert.title}
                  <span className="block text-xs text-ink-3">
                    {trouble && <><span className="text-accent">{trouble}</span>{' \u00b7 '}</>}
                    <LocalTime iso={alert.heldTo ?? alert.at} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {ready && !ready.signedOut && ready.messages.length > 0 && <TextAction href="/account/messages" label="All messages" />}
      </div>
    </details>
  );
}
