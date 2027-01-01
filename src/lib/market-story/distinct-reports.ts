/** Match display copies only. A shared ticker or similar prose is never enough to infer the same event. */
interface Report {
  title: string;
  publisher: string;
  /** The outlet its link opens at, where that is another one. Named beside the link; copies are told by `publisher`. */
  opensAt?: string;
  url?: string | null;
  publishedAt: string;
  symbols: string[];
  official?: boolean;
  /** The outlet's own summary, where the page has it: what tells one story sent twice from two (sentTwiceKey). */
  summary?: string;
  /** Every company the story names, where the page lists it under only one of them. */
  named?: readonly string[];
}

const COPY_WINDOW_MS = 6 * 60 * 60 * 1000;
// Only an editorial label, optionally after a numbered update, marks a correction.
const CORRECTION_LABEL = /^\s*(?:update\s+\d+\s*[:–—-]\s*)?(?:corrected|correction|corrects)\s*[:–—-]\s*/i;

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

/**
 * A news feed's own forwarding address. Finnhub can give one for a story from any outlet, so it says who passed the
 * story on and never who wrote it: two of them are not one publisher, and their query is only the story's number.
 */
const forwarded = (url: URL): boolean => /^(?:www\.)?finnhub\.io$/i.test(url.hostname) && url.pathname === '/api/news' && url.searchParams.has('id');

/** An address whose whole query is the article's own number, as /story?id=81 is. Any other query can be a search or a changing page. */
function numbered(url: URL): boolean {
  const [only, ...rest] = [...url.searchParams];
  return only !== undefined && rest.length === 0 && /^(?:id|p|(?:article|story|news|post)_?id)$/i.test(only[0]) && /^(?=.*\d)[\w-]{1,80}$/.test(only[1]);
}

/** Whether an address opens one article, so another outlet's report with the same words can be set beside it. */
const oneArticle = (url: URL): boolean => !url.hash && (!url.search || forwarded(url) || numbered(url));

/** An outlet's name without its spacing and marks, so "Seeking Alpha" and "SeekingAlpha" are one outlet. */
const outletKey = (publisher: string): string => publisher.replace(/[^\p{L}\p{N}]/gu, '');

/** The publisher explicitly labels a correction and gives it a child URL of the original article. */
function correctedAddress(url: URL, title: string): { href: string; direct: boolean } | null {
  if (!CORRECTION_LABEL.test(title)) return null;
  const parent = new URL(url);
  const direct = /^\/.+\/[^/]+\/correction$/i.test(url.pathname) && !/(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname);
  if (direct) parent.pathname = parent.pathname.slice(0, parent.pathname.lastIndexOf('/'));
  else if (/\/(?:a|articles?|stories|posts?|news)\/[^/]*\d[^/]*$/i.test(url.pathname) && url.searchParams.size === 1 && [...url.searchParams].some(([key, value]) => /^(corrected|correction)$/i.test(key) && /^(1|true)$/i.test(value))) parent.search = '';
  else return null;
  return { href: parent.href, direct };
}

function sameCorrectionSubject(correction: string, original: string): boolean {
  const words = (text: string): string[] => titleKey(text.replace(CORRECTION_LABEL, '')).match(/[a-z]{2,}/g) ?? [];
  const a = words(correction);
  const b = words(original);
  return a[0] === b[0] && a.filter((word) => b.includes(word)).length >= 3;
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

/** A proper name in sentence case supplies a second subject beyond the ticker.
 * Title case alone gives no evidence. Never infer a match on the name alone. */
function hasNamedSubject(raw: string): boolean {
  const words = raw.normalize('NFKC').trim().split(/\s+/);
  return words.length === 4 && /^\p{Ll}+$/u.test(words[1]!) &&
    /^\p{Lu}\p{Ll}{2,}$/u.test(words[2]!) && /^\p{Ll}{3,}[.!]?$/u.test(words[3]!);
}

/** A compact headline needs more than the ticker tag or a generic announcement. */
function compactCopy(title: string, symbols: string[], a: string, b: string): boolean {
  const [issuer, ...words] = title.split(' ');
  const [symbol] = symbols;
  if (symbols.length !== 1 || !symbol || symbol.length < 2 || issuer !== symbol.toLowerCase()) return false;
  if (hasNamedSubject(a) || hasNamedSubject(b)) return true;
  // Otherwise require four further words, or three including a figure. A period label
  // like Q1, FY26 or 3Q alone is too weak to distinguish two company announcements.
  return words.length >= 4 || (words.length === 3 && words.some((word) => /^\p{Sc}?[+-]?\d+(?:[.,]\d+)*(?:%|[kmbt]|bn)?$/u.test(word)));
}

/** Words a headline can gain or lose when it is put in another order: "says he should" and "says the chief should". */
const SMALL_WORD = new Set(['a', 'an', 'the', 'he', 'she', 'they', 'it']);

/**
 * One outlet can send one story twice in the same second with its headline put in another order. What marks it: the
 * outlet, the second, the companies, a whole summary and the headline's words are all the same. Null where that cannot
 * be told. An outlet also sends different stories in one second and puts one standard summary under each, so a word
 * that differs (a name, a figure, rose or fell) keeps two stories apart.
 */
function sentTwiceKey(report: Report, url: URL, time: number): string | null {
  const summary = report.summary?.normalize('NFKC').replace(/\s+/g, ' ').trim() ?? '';
  const outlet = outletKey(report.publisher?.trim().toLowerCase() ?? '');
  const companies = [...(report.named ?? report.symbols)].sort();
  const words = report.title.normalize('NFKC').toLowerCase().split(/\s+/)
    .map((word) => word.replace(/^["'\u2018\u201c(]+|["'\u2019\u201d),.:;!?]+$/g, '')).filter((word) => word && !SMALL_WORD.has(word)).sort();
  // A link to one part of a page is its own update. In a short headline, the order can be the news: who bought whom.
  if (url.hash || !outlet || companies.length === 0 || words.length < 8 || CORRECTION_LABEL.test(report.title)) return null;
  // A summary that is only a link, or a few words, can stand under any number of bulletins.
  if (summary.split(' ').length < 10) return null;
  return JSON.stringify([companies, outlet, time, summary, words]);
}

interface PageCopy { time: number; section: boolean; title: string }

/**
 * An article may be linked at the top and at a section. Compare only on a dedicated
 * article permalink and within one publisher. Two anchors can name different posts.
 * Never strip a fragment or a generic "ref" from an arbitrary link.
 */
function articlePage(url: URL, report: Report): string | null {
  if (!report.publisher || report.symbols.length !== 1 || url.username || url.password ||
      !/\/(?:articles?|stories|story|posts?|news)\/[^/]*\d[^/]*$/i.test(url.pathname) ||
      /(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname)) return null;
  if (url.hash && !/^#[a-z]{3,20}$/i.test(url.hash)) return null;
  if (url.search && !/^\?ref=(?:feed|rss|email|newsletter|social|share)$/i.test(url.search)) return null;
  return JSON.stringify([report.publisher, report.symbols, url.origin, url.pathname]);
}

function samePageCopy(other: PageCopy, current: PageCopy): boolean {
  if (other.time - current.time > COPY_WINDOW_MS || (other.section && current.section)) return false;
  const a = other.title;
  const b = current.title;
  // An anchor is weaker evidence than a referral tag. Keep a changed lead
  // action separate, even when both reports concern exactly the same site.
  if ((other.section || current.section) && a.split(' ', 2).join(' ') !== b.split(' ', 2).join(' ')) return false;
  if (a === b) return true;
  if (/[\d?%]|\b(?:no|not|never|may|might|could|would|correction|corrected)\b/iu.test(a + ' ' + b)) return false;
  const terms = (s: string) => new Set(s.split(' ').slice(1).filter((word) =>
    /^\p{L}{3,}$/u.test(word) && !/^(?:and|the|for|with|from|into|its|new|says|has|will|after|over)$/.test(word),
  ));
  const left = terms(a);
  return [...terms(b)].filter((word) => left.has(word)).length >= 2;
}

/** Newest first, after the caller has filtered out irrelevant or late reports. Never edit a retained record. */
export function distinctReports<T>(items: readonly T[], describe: (item: T) => Report, limit = Infinity): T[] {
  return groupReports(items, describe, limit).map(({ primary }) => primary);
}

/** Another publisher with the same headline. This is a reading link only.
 * It says nothing about the original author or independent confirmation. */
export interface HeadlineLink {
  name: string;
  url: string;
  publishedAt: string;
}

/** A report left out because two versions of it carry one time, with the companies it is about. */
export interface DisputedReport extends HeadlineLink {
  symbols?: readonly string[];
}

interface ReportGroup<T> {
  primary: T;
  headlineLinks: HeadlineLink[];
}

/**
 * `onDisputed` hears once of each address whose newest correction has the same time as what it corrects. Neither version
 * is shown, because nothing says which is right, so the page has to say so and give the way to the publisher.
 */
export function groupReports<T>(items: readonly T[], describe: (item: T) => Report, limit = Infinity, onDisputed?: (report: HeadlineLink, symbols: readonly string[]) => void): ReportGroup<T>[] {
  const disputed = new Set<string>();
  const selected: ReportGroup<T>[] = [];
  const links = new Set<string>();
  const correctedAddresses = new Map<string, { title: string; direct: boolean }>();
  const pages = new Map<string, PageCopy[]>();
  const anchors = new Map<string, Set<string>>();
  const sent = new Map<string, string>();
  const titles = new Map<string, { time: number; url: URL; title: string; publisher: string; group: ReportGroup<T> }[]>();
  const newest = items.map((item) => {
    const report = describe(item);
    const url = reportAddress(report.url);
    const page = url && !report.official ? articlePage(url, report) : null;
    if (page && url?.hash) {
      const seen = anchors.get(page) ?? new Set<string>();
      seen.add(url.hash);
      anchors.set(page, seen);
    }
    return { item, report, url, page, time: Date.parse(report.publishedAt) };
  }).sort((a, b) => b.time - a.time);

  // Same-address corrections are registered before a syndicated copy can
  // consume their row. Equal-time conflicting versions have no known order.
  const corrections = new Map<string, number>();
  const tied = new Set<string>();
  const seenVersions = new Map<string, Map<number, Set<string>>>();
  for (const { report, url, time } of newest) {
    if (!url || !Number.isFinite(time) || /(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname)) continue;
    const key = JSON.stringify([[...report.symbols].sort(), report.publisher?.trim().toLowerCase() ?? '', url.href]);
    const title = titleKey(report.title);
    const times = seenVersions.get(key) ?? new Map<number, Set<string>>();
    const versions = times.get(time) ?? new Set<string>();
    versions.add(title);
    times.set(time, versions);
    seenVersions.set(key, times);
    if (CORRECTION_LABEL.test(report.title)) corrections.set(key, Math.max(time, corrections.get(key) ?? -Infinity));
  }
  for (const [key, times] of seenVersions)
    for (const [time, titles] of times)
      if (titles.size > 1 && [...titles].some((title) => CORRECTION_LABEL.test(title)))
        tied.add(JSON.stringify([key, time]));

  for (const { item, report, time, url, page } of newest) {
    const group: ReportGroup<T> = { primary: item, headlineLinks: [] };
    if (url && Number.isFinite(time)) {
      const scope = JSON.stringify([...report.symbols].sort());
      const title = titleKey(report.title);
      const publisher = report.publisher?.trim().toLowerCase() ?? '';
      // A rolling live page can carry separate events under one address. Keep its
      // headline in the identity; ordinary article permalinks retain URL deduplication.
      const rolling = /(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname);
      const identity = JSON.stringify([scope, publisher, url.href, rolling ? title : '']);
      const addressKey = JSON.stringify([[...report.symbols].sort(), publisher, url.href]);
      const correctedHere = corrections.get(addressKey);
      const isTied = tied.has(JSON.stringify([addressKey, time]));
      // A later correction settles an earlier tie, and is shown.
      if (isTied && time === correctedHere && report.url && !disputed.has(addressKey)) {
        disputed.add(addressKey);
        onDisputed?.({ name: report.opensAt ?? report.publisher.trim(), url: report.url, publishedAt: report.publishedAt }, report.symbols);
      }
      // An older copy of a tied correction must not decide the disputed amount.
      if (isTied || (correctedHere !== undefined && time < correctedHere)) continue;
      const replacement = correctedAddresses.get(JSON.stringify([scope, publisher, url.href]));
      if (links.has(identity) || (replacement && (replacement.direct || sameCorrectionSubject(replacement.title, report.title)))) continue;
      const key = scope + title;
      const previous = titles.get(key) ?? [];
      if (!report.official && title) {
        // Two anchor targets make a page ambiguous even if its bare URL ranks first.
        const current = { time, section: Boolean(url.hash), title };
        if (page && (anchors.get(page)?.size ?? 0) < 2 && pages.get(page)?.some((other) => samePageCopy(other, current))) continue;
        const sentKey = rolling ? null : sentTwiceKey(report, url, time);
        const sentAs = sentKey ? sent.get(sentKey) : undefined;
        // Two stories under the very same headline are for the rules below, which look at their addresses.
        if (sentAs !== undefined && sentAs !== title) continue;
        const detailed = title.split(' ').length >= 6;
        const duplicate = previous.find((other) => {
          if (other.time - time > COPY_WINDOW_MS) return false;
          const twoOutlets = outletKey(publisher) !== '' && outletKey(other.publisher) !== '' && outletKey(publisher) !== outletKey(other.publisher);
          if (forwarded(other.url) || forwarded(url)) {
            // The address does not say whose story it is, so the outlets' names have to.
            if (!twoOutlets) return false;
          } else if (other.url.hostname === url.hostname) {
            // Preserve different company bulletins from a publisher even if one is in all caps.
            // A reformatted market headline can still be a copy on another path.
            if (report.symbols.length || other.url.search !== url.search || other.url.hash !== url.hash) return false;
            return other.url.pathname !== url.pathname && other.title !== report.title;
          }
          // One outlet can run separate bulletins under one headline, told apart only by the number in their query.
          if (!oneArticle(url) || !oneArticle(other.url) || ((url.search || other.url.search) && !twoOutlets)) return false;
          return detailed || compactCopy(title, report.symbols, report.title, other.title);
        });
        // Past the limit, keep looking for links to displayed headlines.
        // A later correction must still prevent a retracted link from resurfacing.
        const corrected = correctedAddress(url, report.title);
        if (corrected) correctedAddresses.set(JSON.stringify([scope, publisher, corrected.href]), { title: report.title, direct: corrected.direct });
        if (duplicate) {
          const related = duplicate.group.headlineLinks;
          if (report.url && publisher && duplicate.publisher &&
              (url.hostname !== duplicate.url.hostname || forwarded(url)) && !url.username && !url.password &&
              !duplicate.url.username && !duplicate.url.password &&
              !CORRECTION_LABEL.test(duplicate.title) && !CORRECTION_LABEL.test(report.title) &&
              !related.some((link) => reportAddress(link.url)?.href === url.href)) {
            related.push({ name: report.opensAt ?? report.publisher.trim(), url: report.url, publishedAt: report.publishedAt });
          }
          continue;
        }
        if (selected.length >= limit) continue;
        // Only selected rows can suppress a later candidate. A discarded copy
        // cannot serve as a bridge between two otherwise separate reports.
        if (page) {
          const kept = pages.get(page) ?? [];
          kept.push(current);
          pages.set(page, kept);
        }
        if (sentKey && sentAs === undefined) sent.set(sentKey, title);
        previous.push({ time, url, title: report.title, publisher, group });
        titles.set(key, previous);
      }
      links.add(identity);
    }
    if (selected.length < limit) selected.push(group);
  }
  return selected;
}
