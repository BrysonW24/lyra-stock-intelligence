/** Match display copies only. A shared ticker or similar prose is never enough to infer the same event. */
interface Report {
  title: string;
  publisher: string;
  /** The outlet its link opens at, where that is another one. Named beside the link; copies are told by `publisher`. */
  opensAt?: string;
  url?: string | null;
  /** Article address explicitly credited by the source. */
  originalUrl?: string | null;
  publishedAt: string;
  symbols: string[];
  official?: boolean;
  /** The outlet's own summary, where the page has it: what tells one story sent twice from two (sentTwiceKey). */
  summary?: string;
  /** Every company the story names, where the page lists it under only one of them. */
  named?: readonly string[];
}

// A local wall clock or a calendar day alone cannot order a correction or explain a market move.
export function reportInstant(stamp: string): number {
  const match = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.exec(stamp);
  if (!match) return NaN;
  // Date.parse normalises some impossible days (for example, 29 February 2027 to 1 March).
  // Reject those before using the instant to order corrections or explain a price move.
  const day = match[1]!;
  const [year, month, date] = day.split('-').map(Number);
  if (new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10) !== day) return NaN;
  return Date.parse(stamp);
}

/** Comparable UTC key preserving the feed's fractional seconds. */
export function reportOrder(stamp: string): string {
  const time = reportInstant(stamp);
  if (!Number.isFinite(time)) return '';
  const tail = (/\.(\d+)/.exec(stamp)?.[1] ?? '').slice(3).replace(/0+$/, '');
  return new Date(time).toISOString().slice(0, -1) + tail;
}

// Compare dates only at the precision the publisher supplied. Never infer midnight.
export function inReportWindow(stamp: string, publication: string, readAt?: string | null): boolean {
  const first = reportOrder(publication);
  const last = readAt && reportOrder(readAt);
  if (!first || (last && last < first)) return false;
  const day = reportDay(stamp);
  if (day) return day >= first.slice(0, 10) && (!last || day <= last.slice(0, 10));
  const at = reportOrder(stamp);
  return at >= first && (!last || at <= last);
}

/** Check a source's calendar day while retaining its date-only precision. */
export function reportDay(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && reportOrder(value + 'T00:00:00Z') ? value : null;
}

const COPY_WINDOW_MS = 6 * 60 * 60 * 1000;
// Only an editorial label, optionally after a numbered update, marks a correction.
const CORRECTION_LABEL = /^\s*(?:update\s+\d+\s*[:–—-]\s*)?(?:corrected|correction|corrects)\s*[:–—-]\s*/i;

function correctionPrefix(title: string, symbols: readonly string[]): string {
  const code = /^\s*\$?([A-Z][A-Z0-9.]{0,6})\s+/.exec(title);
  const hasIssuer = code && symbols.includes(code[1]!);
  const offset = hasIssuer ? code[0].length : 0;
  const label = CORRECTION_LABEL.exec(title.slice(offset));
  return label ? title.slice(0, offset + label[0].length) : (CORRECTION_LABEL.exec(title)?.[0] ?? '');
}

export function isCorrection(title: string, symbols: readonly string[]): boolean {
  return Boolean(correctionPrefix(title, symbols));
}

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

const rollingAddress = (url: URL) => /(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname);

/** An original credit must identify an article directly. A redirect or rolling page cannot do that. */
export function creditedArticleAddress(raw?: string | null): URL | null {
  const url = reportAddress(raw);
  return url && !url.username && !url.password && !rollingAddress(url) && !forwarded(url) && oneArticle(url) ? url : null;
}

/** An outlet's name without its spacing and marks, so "Seeking Alpha" and "SeekingAlpha" are one outlet. */
const outletKey = (publisher: string): string => publisher.replace(/[^\p{L}\p{N}]/gu, '');

/** The publisher explicitly labels a correction and gives it a child URL of the original article. */
export function correctedAddress(url: URL, title: string, symbols: readonly string[] = []): { href: string; direct: boolean } | null {
  if (!isCorrection(title, symbols)) return null;
  const parent = new URL(url);
  const direct = /^\/.+\/[^/]+\/correction$/i.test(url.pathname) && !/(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname);
  if (direct) parent.pathname = parent.pathname.slice(0, parent.pathname.lastIndexOf('/'));
  else if (/\/(?:a|articles?|stories|posts?|news)\/[^/]*\d[^/]*$/i.test(url.pathname) && url.searchParams.size === 1 && [...url.searchParams].some(([key, value]) => /^(corrected|correction)$/i.test(key) && /^(1|true)$/i.test(value))) parent.search = '';
  else return null;
  return { href: parent.href, direct };
}

export function sameCorrectionSubject(correction: string, original: string, symbols: readonly string[] = []): boolean {
  const words = (text: string): string[] => {
    const prefix = correctionPrefix(text, symbols);
    const issuer = prefix.match(/^\s*(\$?[A-Z][A-Z0-9.]{0,6})\s+/)?.[1];
    const kept = issuer && symbols.includes(issuer.replace(/^\$/, '')) ? issuer + ' ' : '';
    return titleKey(kept + text.slice(prefix.length)).match(/[a-z]{2,}/g) ?? [];
  };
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
  if (url.hash || !outlet || companies.length === 0 || words.length < 8 || isCorrection(report.title, report.symbols)) return null;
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

/** Group coverage of one development without asserting that either outlet copied the other.
 * Require one common listing, a named subject, a matching action and topic, and matching
 * amounts. Do not compare speculative reports or use this to overwrite publisher text. */
const concepts: [string, RegExp][] = [
  ['staffing', /\b(?:jobs?|staff|workers|employees|workforce|positions)\b/],
  ['cut', /\b(?:cuts?|cutting|shed|sheds|eliminate|eliminates|reduce|reduces|shrink)\b/],
  ['discovery', /\b(?:finds?|discovery|discovers?|found)\b/],
  ['gas', /\bgas\b/], ['oil', /\boil\b/],
  ['chief', /\b(?:chief|ceo|boss|leader|president)\b/],
  ['departure', /\b(?:leaves|steps? down|resigns?|quits?|departs?)\b/],
  ['legal win', /\b(?:wins? (?:a )?(?:court|legal)|(?:court|judge) sides with|prevails in court)\b/],
  ['acquisition', /\b(?:buys?|acquires?|sold to|bought by|acquired by)\b/],
  ['increase', /\b(?:higher|lifts?|raises?|increases?|boosts?)\b/],
  ['sales', /\b(?:sales|revenue)\b/], ['forecast', /\b(?:forecasts?|expects?|outlook|guidance)\b/],
  ['grounding', /\b(?:grounds?|grounded)\b/], ['aircraft', /\b(?:aircraft|jets?|planes?)\b/],
  ['approval', /\b(?:approves?|approved|approval|cleared)\b/],
  ['vaccine', /\bvaccines?\b/], ['europe', /\beurope(?:an)?\b/],
  ['drought', /\b(?:drought|dry weather)\b/], ['harvest', /\b(?:harvest|crop)\b/],
  ['restart', /\b(?:restarts?|reopens?|run again|resumes?)\b/],
  ['contract loss', /\b(?:loses? (?:a |the )?\w+ contract|picks? (?:a )?rival over)\b/],
];

function development(title: string, symbols: string[]): string | null {
  if (symbols.length !== 1 || /[?]|\b(?:not|no|never|may|might|could|denies|rumou?r|possible|reportedly|correction|corrected|considering|talks|against|fails?|rejects?|blocks?|cancels?|halts?)\b/i.test(title)) return null;
  const text = titleKey(title);
  const tags = concepts.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag);
  if (!tags.some(tag => ['cut', 'discovery', 'departure', 'legal win', 'acquisition', 'increase',
    'grounding', 'approval', 'restart', 'contract loss'].includes(tag))) return null;
  // A generic action alone can describe entirely different developments.
  if (tags.length === 1 && !['legal win', 'contract loss', 'restart', 'acquisition'].includes(tags[0]!)) return null;
  if (tags.includes('acquisition')) {
    // The buyer must be named, on the correct side of the verb.
    const buyer = title.match(/([A-Z][a-z]+ [A-Z][a-z]+) (?:buys|acquires)\b/)?.[1]
      ?? title.match(/(?:sold to|bought by|acquired by) ([A-Z][a-z]+ [A-Z][a-z]+)/)?.[1];
    if (!buyer || !/\d/.test(title)) return null;
    tags.push(buyer);
  }
  const numbers = text.match(/\p{Sc}?[+-]?\d[\d.,]*(?:%| ?(?:thousand|million|billion|trillion|bn|[kmbt])\b)?/gu) ?? [];
  return JSON.stringify([tags, numbers.sort()]);
}

function sameDevelopment(a: string, b: string): boolean {
  // Keep all named entities. A conflicting location or counterparty means a separate row.
  const names = (s: string) => s.match(/\b[A-Z][A-Za-z]+\b/g) ?? [];
  const left = names(a), right = names(b);
  if (!left.some((word, i) => left[i+1] && b.includes(word + ' ' + left[i+1]))) return false;
  const normalize = (s: string) => s.toLowerCase().replace(/^european$/, 'europe');
  const terms = (s: string) => new Set((titleKey(s).match(/[a-z]{2,}/g) ?? []).map(normalize));
  const x = terms(a), y = terms(b);
  if (left.slice(1).some(w => !y.has(normalize(w))) || right.slice(1).some(w => !x.has(normalize(w)))) return false;
  const shared = [...x].filter(w => y.has(w) && w.length >= 3 && !/^(the|for|its|with|and|from|that|this|says|after|over)$/.test(w));
  return shared.length >= 3 || (shared.length === 2 && /\b(?:chief|boss|ceo)\b/i.test(a) && /\b(?:chief|boss|ceo)\b/i.test(b));
}

/** Newest first, after the caller has filtered out irrelevant or late reports. Never edit a retained record. */
export function distinctReports<T>(items: readonly T[], describe: (item: T) => Report, limit = Infinity): T[] {
  return groupReports(items, describe, limit).map(({ primary }) => primary);
}

/** Another publisher with the same headline. This is a reading link only.
 * It says nothing about the original author or independent confirmation. */
export interface HeadlineLink {
  relatedTitle?: string;
  credit?: 'Credited original' | 'Syndicated copy';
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

interface SelectedReport<T> {
  time: number;
  url: URL;
  title: string;
  publisher: string;
  copies: Set<string>;
  group: ReportGroup<T>;
  credit: string | undefined;
}

/**
 * `onDisputed` hears once of each address whose newest correction has the same time as what it corrects. Neither version
 * is shown, because nothing says which is right, so the page has to say so and give the way to the publisher.
 */
export function groupReports<T>(items: readonly T[], describe: (item: T) => Report, limit = Infinity, onDisputed?: (report: HeadlineLink, symbols: readonly string[]) => void): ReportGroup<T>[] {
  const disputed = new Set<string>();
  const selected: ReportGroup<T>[] = [];
  const links = new Set<string>();
  // Keep simultaneous conflicting attributions, but suppress older tracking variants.
  const alternatives = new Map<string, string>();
  const correctedAddresses = new Map<string, { title: string; direct: boolean }>();
  const pages = new Map<string, PageCopy[]>();
  const anchors = new Map<string, Set<string>>();
  const sent = new Map<string, string>();
  const titles = new Map<string, SelectedReport<T>[]>();
  const byOriginal = new Map<string, SelectedReport<T>[]>();
  const newest = items.map((item) => {
    const report = describe(item);
    const time = reportInstant(report.publishedAt);
    if (!Number.isFinite(time)) return null;
    const url = reportAddress(report.url);
    const page = url && !report.official ? articlePage(url, report) : null;
    if (page && url?.hash) {
      const seen = anchors.get(page) ?? new Set<string>();
      seen.add(url.hash);
      anchors.set(page, seen);
    }
    // Keep the source's sub-millisecond precision for ordering, leaving copy windows in milliseconds.
    const instant = reportOrder(report.publishedAt);
    return { item, report, url, page, time, instant };
  }).filter((entry): entry is NonNullable<typeof entry> => entry !== null).sort((a, b) => a.instant === b.instant ? 0 : a.instant > b.instant ? -1 : 1);

  // Same-address corrections are registered before a syndicated copy can
  // consume their row. Equal-time conflicting versions have no known order.
  const corrections = new Map<string, string>();
  const tied = new Set<string>();
  const correctionTimes = new Set<string>();
  const seenVersions = new Map<string, Map<string, Set<string>>>();
  for (const { report, url, time, instant } of newest) {
    if (!url || !Number.isFinite(time) || /(?:^|[\W_])(?:live|liveblog|timeline|rolling)(?:$|[\W_])/i.test(url.pathname)) continue;
    const key = JSON.stringify([[...report.symbols].sort(), report.publisher?.trim().toLowerCase() ?? '', url.href]);
    const title = titleKey(report.title);
    const times = seenVersions.get(key) ?? new Map<string, Set<string>>();
    const versions = times.get(instant) ?? new Set<string>();
    versions.add(title);
    times.set(instant, versions);
    seenVersions.set(key, times);
    if (isCorrection(report.title, report.symbols)) {
      correctionTimes.add(JSON.stringify([key, instant]));
      if (!corrections.has(key)) corrections.set(key, instant);
    }
  }
  for (const [key, times] of seenVersions)
    for (const [time, titles] of times)
      if (titles.size > 1 && correctionTimes.has(JSON.stringify([key, time])))
        tied.add(JSON.stringify([key, time]));

  for (const { item, report, time, instant, url, page } of newest) {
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
      const isTied = tied.has(JSON.stringify([addressKey, instant]));
      // A later correction settles an earlier tie, and is shown.
      if (isTied && instant === correctedHere && report.url && !disputed.has(addressKey)) {
        disputed.add(addressKey);
        onDisputed?.({ name: report.opensAt ?? report.publisher.trim(), url: report.url, publishedAt: report.publishedAt }, report.symbols);
      }
      // An older copy of a tied correction must not decide the disputed amount.
      if (isTied || (correctedHere !== undefined && instant < correctedHere)) continue;
      const replacement = correctedAddresses.get(JSON.stringify([scope, publisher, url.href]));
      const destination = JSON.stringify([scope, title, url.href]);
      if ((alternatives.get(destination) ?? '') > instant || links.has(identity) || (replacement && (replacement.direct || sameCorrectionSubject(replacement.title, report.title, report.symbols)))) continue;
      const event = development(report.title, report.symbols);
      const key = scope + (event ?? title);
      const previous = titles.get(key) ?? [];
      if (!report.official && title) {
        const correction = isCorrection(report.title, report.symbols);
        const credit = correction || rolling ? undefined : creditedArticleAddress(report.originalUrl)?.href;
        const ownedAddress = correction || rolling ? undefined : creditedArticleAddress(report.url)?.href;
        const originAddress = credit ?? ownedAddress;
        const originKey = originAddress ? JSON.stringify([[...(report.named ?? report.symbols)].sort(), scope, originAddress]) : null;
        const sameOrigin = originKey ? byOriginal.get(originKey) ?? [] : [];
        const credited = report.url && publisher && !url.username && !url.password
          ? sameOrigin.find(other => (credit || other.credit) && other.publisher && other.url.href !== url.href &&
              !other.group.headlineLinks.some(link => reportAddress(link.url)?.href === url.href))
          : undefined;
        // Two anchor targets make a page ambiguous even if its bare URL ranks first.
        const current = { time, section: Boolean(url.hash), title };
        if (page && (anchors.get(page)?.size ?? 0) < 2 && pages.get(page)?.some((other) => samePageCopy(other, current))) continue;
        const sentKey = rolling ? null : sentTwiceKey(report, url, time);
        const sentAs = sentKey ? sent.get(sentKey) : undefined;
        // Two stories under the very same headline are for the rules below, which look at their addresses.
        if (sentAs !== undefined && sentAs !== title) continue;
        const detailed = title.split(' ').length >= 6;
        const duplicate = credited ?? previous.find((other) => {
          if (credit && other.credit && credit !== other.credit) return false;
          // Corrections cannot be attached as corroborating links. Keep distinct addresses visible.
          if (correction || isCorrection(other.title, report.symbols)) {
            if (report.title !== other.title || url.search || other.url.search || url.hash || other.url.hash) return false;
          }
          const rewritten = titleKey(other.title) !== title;
          if (rewritten && (!event || other.time - time > 2 * 3600_000 || !sameDevelopment(other.title, report.title) ||
              !publisher || !other.publisher || outletKey(publisher) === outletKey(other.publisher) ||
              (other.url.hostname === url.hostname && !forwarded(url)))) return false;
          const extended = !rewritten && !/\d/.test(title) && report.title === other.title && title.split(' ').length >= 8 && !forwarded(url) && !forwarded(other.url) &&
            report.symbols.length === 1 && other.url.hostname !== url.hostname && publisher !== other.publisher;
          if (other.time - time > (extended ? 12 * 3600_000 : COPY_WINDOW_MS)) return false;
          // A reprint cannot swallow two distinct bulletins from the same outlet.
          if (publisher && other.copies.has(outletKey(publisher))) return false;
          // A third outlet's reprint must not hide two publishers claiming one address.
          if (other.url.href === url.href || other.group.headlineLinks.some(link => reportAddress(link.url)?.href === url.href)) return false;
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
          return rewritten || detailed || compactCopy(title, report.symbols, report.title, other.title);
        });
        // Past the limit, keep looking for links to displayed headlines.
        // A later correction must still prevent a retracted link from resurfacing.
        const corrected = correctedAddress(url, report.title, report.symbols);
        if (corrected) correctedAddresses.set(JSON.stringify([scope, publisher, corrected.href]), { title: report.title, direct: corrected.direct });
        if (duplicate) {
          duplicate.copies.add(outletKey(publisher));
          links.add(identity);
          const related = duplicate.group.headlineLinks;
          if (report.url && publisher && duplicate.publisher &&
              (credited || url.hostname !== duplicate.url.hostname || forwarded(url)) && !url.username && !url.password &&
              !duplicate.url.username && !duplicate.url.password &&
              !isCorrection(duplicate.title, report.symbols) && !correction &&
              !related.some((link) => reportAddress(link.url)?.href === url.href)) {
            alternatives.set(destination, instant);
            related.push({
              ...(titleKey(duplicate.title) !== title ? { relatedTitle: report.title } : {}),
              ...(credited ? { credit: ownedAddress === originAddress ? 'Credited original' : 'Syndicated copy' } : {}),
              name: report.opensAt ?? report.publisher.trim(), url: report.url, publishedAt: report.publishedAt,
            });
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
        const reportShown = { time, url, title: report.title, publisher, copies: new Set<string>(), group, credit };
        previous.push(reportShown);
        if (originKey) {
          sameOrigin.push(reportShown);
          byOriginal.set(originKey, sameOrigin);
        }
        titles.set(key, previous);
      }
      links.add(identity);
    }
    if (selected.length < limit) selected.push(group);
  }
  return selected;
}
