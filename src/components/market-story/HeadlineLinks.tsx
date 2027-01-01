import { DEFAULT_DAY_ZONE } from '@/lib/local-day';
import type { DisputedReport, HeadlineLink } from '@/lib/market-story/distinct-reports';
import { formatInZone } from '@/lib/market-story/zone';
import { validTimezone } from '@/lib/timezone';
import { safeSourceUrl } from '@/components/SourceLink';

/** The links that can be opened: a real web address with no sign-in in it, a named outlet and a readable time. */
const openable = <T extends HeadlineLink>(links: readonly T[] | undefined): T[] => (links ?? []).filter(({ name, url, publishedAt }) => {
  const href = safeSourceUrl(url);
  if (!href || !name.trim() || !Number.isFinite(Date.parse(publishedAt))) return false;
  const target = new URL(href);
  return !target.username && !target.password;
});

/** `zoneWords` names the clock, where the page does not use the reader's own. */
function OutletLinks({ links, zone, zoneWords }: { links: DisputedReport[]; zone?: string; zoneWords?: string }) {
  return (
    <>
      {links.map(({ name, url, publishedAt, symbols, relatedTitle, credit }) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-[44px] items-center break-words text-blue-info underline underline-offset-2">
          <span className="min-w-0">{symbols?.length ? `${symbols.join(', ')} · ` : ''}{relatedTitle ? relatedTitle + " · " : ""}{name}{credit ? ` · ${credit}` : ''} · {formatInZone(publishedAt, validTimezone(zone) ?? DEFAULT_DAY_ZONE)}{zoneWords ? ` ${zoneWords}` : ''}</span>
        </a>
      ))}
    </>
  );
}

/** Keep the original headline a one-tap link. Other outlets stay outside
 * that anchor and outside Market Story's independent source counts. */
export function HeadlineLinks({ links, zone, zoneWords }: { links?: HeadlineLink[]; zone?: string; zoneWords?: string }) {
  const safe = openable(links);
  if (!safe.length) return null;
  const credited = safe.every(link => link.credit);
  return (
    <details className="min-w-0 pb-2 text-small text-ink-2">
      <summary className="min-h-[44px] cursor-pointer py-3 font-medium">{credited ? 'Article credits' : safe.some(link => link.relatedTitle) ? 'Other reporting on this development' : 'Same headline elsewhere'}</summary>
      {!credited ? <p className="text-ink-3">These outlets may share the same report.</p> : null}
      <OutletLinks links={safe} zone={zone} zoneWords={zoneWords} />
    </details>
  );
}

/** Two versions of a report with one time, one of them marked as a correction. Neither is shown, so the page says so. */
export function DisputedReports({ reports = [], zone, zoneWords }: { reports?: DisputedReport[]; zone?: string; zoneWords?: string }) {
  const each = reports.filter((report, place) => reports.findIndex((other) => other.url === report.url) === place);
  if (!each.length) return null;
  return (
    <div data-disputed-reports className="min-w-0 text-small text-ink-2">
      <p>{each.length === 1 ? 'A report is left out here' : `${each.length} reports are left out here`}: a correction and what it corrects carry the same time.</p>
      <p>Lyra cannot tell which is right, so check with the publisher.</p>
      <OutletLinks links={openable(each)} zone={zone} zoneWords={zoneWords} />
    </div>
  );
}
