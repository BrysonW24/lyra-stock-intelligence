import { DEFAULT_DAY_ZONE } from '@/lib/local-day';
import type { HeadlineLink } from '@/lib/market-story/distinct-reports';
import { formatInZone } from '@/lib/market-story/zone';
import { validTimezone } from '@/lib/timezone';
import { safeSourceUrl } from '@/components/SourceLink';

/** Keep the original headline a one-tap link. Other outlets stay outside
 * that anchor and outside Market Story's independent source counts. */
export function HeadlineLinks({ links, zone }: { links?: HeadlineLink[]; zone?: string }) {
  if (!links?.length) return null;
  const safe = links.filter(({ name, url, publishedAt }) => {
    const href = safeSourceUrl(url);
    if (!href || !name.trim() || !Number.isFinite(Date.parse(publishedAt))) return false;
    const target = new URL(href);
    return !target.username && !target.password;
  });
  if (!safe.length) return null;
  return (
    <details className="min-w-0 pb-2 text-small text-ink-2">
      <summary className="min-h-[44px] cursor-pointer py-3 font-medium">Same headline elsewhere</summary>
      <p className="text-ink-3">These outlets may share the same report.</p>
      {safe.map(({ name, url, publishedAt }) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-[44px] items-center break-words text-blue-info underline underline-offset-2">
          <span className="min-w-0">{name} · {formatInZone(publishedAt, validTimezone(zone) ?? DEFAULT_DAY_ZONE)}</span>
        </a>
      ))}
    </details>
  );
}
