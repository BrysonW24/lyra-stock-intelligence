import type { Fact, FactSource } from './types';

/** A future source adapter must supply the original publisher page and its own read time. */
export interface WorldEventOrigin {
  publisherId: string;
  publisherGroup: string;
  publisherName: string;
  originalUrl: string;
  headline: string;
  publishedAt: string;
  readAt: string;
}

export interface WorldEventCandidate { origins: WorldEventOrigin[] }
export interface WorldEvent { headline: string; origins: WorldEventOrigin[] }

const MAX_AGE_MS = 48 * 60 * 60 * 1000;
const MAX_EVENTS = 2;
const MAX_ORIGINS = 4;
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const claimKey = (title: string) => title.toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim();

function validTime(value: string, now: Date): number | null {
  if (!ISO_UTC_RE.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19) && time <= now.getTime() && now.getTime() - time <= MAX_AGE_MS ? time : null;
}

/** Whether a headline is refused for what it says. The server's screen is in ./world-events-server. */
type Refused = (headline: string) => boolean;

function validOrigin(value: unknown, now: Date, refused: Refused): WorldEventOrigin | null {
  if (!value || typeof value !== 'object') return null;
  const origin = value as Partial<WorldEventOrigin>;
  if (typeof origin.publisherId !== 'string' || !ID_RE.test(origin.publisherId) ||
      typeof origin.publisherGroup !== 'string' || !ID_RE.test(origin.publisherGroup) ||
      typeof origin.publisherName !== 'string' || !origin.publisherName.trim() || origin.publisherName.length > 80 ||
      typeof origin.headline !== 'string' || !origin.headline.trim() || origin.headline.length > 180 || refused(origin.headline) ||
      typeof origin.originalUrl !== 'string' || origin.originalUrl.length > 512 || typeof origin.publishedAt !== 'string' || typeof origin.readAt !== 'string') return null;
  let url: URL;
  try { url = new URL(origin.originalUrl); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') || /^\d+(?:\.\d+){3}$/.test(url.hostname) || url.hostname.endsWith('.local') || url.pathname === '/') return null;
  const published = validTime(origin.publishedAt, now);
  const read = validTime(origin.readAt, now);
  if (published === null || read === null || read < published) return null;
  // Retain every original field verbatim; the boundary never makes up an outlet or link.
  return { ...(origin as WorldEventOrigin), publisherName: origin.publisherName.trim(), headline: origin.headline.trim() };
}

/** Strict exact-claim corroboration: no semantic matcher or model decides that two events agree. */
export function corroboratedEvents(candidates: unknown, now: Date, refused: Refused): WorldEvent[] {
  if (!Array.isArray(candidates)) return [];
  const kept: WorldEvent[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const raw = (candidate as { origins?: unknown }).origins;
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_ORIGINS) continue;
    const origins = raw.map((value) => validOrigin(value, now, refused));
    if (origins.some((origin) => origin === null)) continue;
    const safe = origins as WorldEventOrigin[];
    const claim = claimKey(safe[0]!.headline);
    if (!claim || safe.some((origin) => claimKey(origin.headline) !== claim)) continue;
    const publishers = new Set(safe.map((origin) => origin.publisherId));
    const groups = new Set(safe.map((origin) => origin.publisherGroup));
    const hosts = new Set(safe.map((origin) => new URL(origin.originalUrl).hostname.replace(/^www\./, '')));
    if (publishers.size !== safe.length || groups.size !== safe.length || hosts.size !== safe.length || seen.has(claim)) continue;
    seen.add(claim);
    kept.push({ headline: safe[0]!.headline.trim(), origins: safe });
    if (kept.length === MAX_EVENTS) break;
  }
  return kept;
}

/**
 * Outside events belong under corroboration, never under the causal "Why" beat. This runs in the reader's browser on
 * what the server sent, and the server has already screened every headline, so only the shape is checked again.
 */
export function worldEventFacts(events: unknown, now: Date): Fact[] {
  return corroboratedEvents(events, now, () => false).map((event) => {
    const links: FactSource[] = event.origins.map((origin) => ({
      name: origin.publisherName,
      url: origin.originalUrl,
      readAt: origin.readAt,
      publishedAt: origin.publishedAt,
    }));
    const observedAt = event.origins.map((origin) => origin.readAt).sort().at(-1)!;
    return {
      id: `world_event:${claimKey(event.headline).slice(0, 80)}:${event.origins[0]!.publishedAt}`,
      kind: 'world_event',
      beat: 'agree',
      text: `${event.origins.length} independent sources reported: “${event.headline}”.`,
      values: { sourceCount: event.origins.length },
      observedAt,
      source: links[0]!,
      moreSources: links.slice(1),
      symbols: [],
      quote: event.headline,
    };
  });
}
