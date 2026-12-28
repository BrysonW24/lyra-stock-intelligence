/** Match display copies only. A shared ticker or similar prose is never enough to infer the same event. */
interface Report {
  title: string;
  url?: string | null;
  publishedAt: string;
  symbols: string[];
  official?: boolean;
}

const COPY_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Comparison only. The reader always opens the original address, with its query and fragment intact. */
export function reportAddress(raw?: string | null): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol)) return null;
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_.+|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    // Live blogs and hash-routed pages can put the actual story id after '#'.
    if (/^#(share$|:~:text=)/i.test(url.hash)) url.hash = '';
    url.pathname = url.pathname.replace(/\/$/, '');
    // A homepage alone cannot identify an article.
    return url.pathname === '/' && !url.search && !url.hash ? null : url;
  } catch {
    return null;
  }
}

/** The publisher explicitly labels a correction and gives it a child URL of the original article. */
function correctedAddress(url: URL, title: string): string | null {
  if (!/\b(corrected|correction|corrects)\s*[:\-–—]/i.test(title) || !/^\/.+\/[^/]+\/correction$/i.test(url.pathname)) return null;
  const parent = new URL(url);
  parent.pathname = parent.pathname.slice(0, parent.pathname.lastIndexOf('/'));
  return parent.href;
}

function titleKey(title: string): string {
  // Compare house styles without erasing a clause break, number separator, minus sign,
  // security code, quotation or question. Never stem, reorder or substitute words.
  return title.normalize('NFKC').replace(/\s+/g, ' ').trim()
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/([a-z]{2})[-‐‑](?=[a-z]{2})/g, '$1 ')
    .replace(/([a-zA-Z])(?:[:,;] | [-–—] )(?=[a-zA-Z])/g, '$1: ')
    .toLowerCase().replace(/[.!]$/, '');
}

/** A compact headline needs more than the ticker tag or a generic announcement. */
function compactCopy(title: string, symbols: string[]): boolean {
  const [issuer, ...words] = title.split(' ');
  const [symbol] = symbols;
  if (symbols.length !== 1 || !symbol || symbol.length < 2 || issuer !== symbol.toLowerCase()) return false;
  // Require four further words, or three including an explicit figure. A period label
  // like Q1, FY26 or 3Q alone is too weak to distinguish two company announcements.
  return words.length >= 4 || (words.length === 3 && words.some((word) => /^\p{Sc}?[+-]?\d+(?:[.,]\d+)*(?:%|[kmbt]|bn)?$/u.test(word)));
}

/** Newest first, after the caller has filtered out irrelevant or late reports. Never edit a retained record. */
export function distinctReports<T>(items: readonly T[], describe: (item: T) => Report, limit = Infinity): T[] {
  const selected: T[] = [];
  const links = new Set<string>();
  const titles = new Map<string, { time: number; url: URL; title: string }[]>();
  const newest = items.map((item) => {
    const report = describe(item);
    return { item, report, time: Date.parse(report.publishedAt) };
  }).sort((a, b) => b.time - a.time);

  for (const { item, report, time } of newest) {
    const url = reportAddress(report.url);
    if (url && Number.isFinite(time)) {
      const scope = JSON.stringify([...report.symbols].sort());
      if (links.has(scope + url.href)) continue;
      const title = titleKey(report.title);
      const key = scope + title;
      const previous = titles.get(key) ?? [];
      if (!report.official && title) {
        const detailed = title.split(' ').length >= 6;
        if (previous.some((other) => {
          if (other.time - time > COPY_WINDOW_MS) return false;
          if (other.url.hostname === url.hostname) {
            // Preserve different company bulletins from a publisher even if one is in all caps.
            // A reformatted market headline can still be a copy on another path.
            if (report.symbols.length || other.url.search !== url.search || other.url.hash !== url.hash) return false;
            return other.url.pathname !== url.pathname && other.title !== report.title;
          }
          if (detailed) return true;
          if (url.search || other.url.search || url.hash || other.url.hash) return false;
          return compactCopy(title, report.symbols);
        })) continue;
        previous.push({ time, url, title: report.title });
        titles.set(key, previous);
        const corrected = correctedAddress(url, report.title);
        if (corrected) links.add(scope + corrected);
      }
      links.add(scope + url.href);
    }
    selected.push(item);
    if (selected.length >= limit) break;
  }
  return selected;
}
