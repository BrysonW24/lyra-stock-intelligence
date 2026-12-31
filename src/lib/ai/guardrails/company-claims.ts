import type { CompanyResearch } from '@/lib/ai/company-research';
import type { SignalRow } from '@/types/scanner';
import { writtenDay } from '@/lib/local-day';
import { ALSO_CALLED, writtenNames } from '@/lib/ai/asked-names';
import { splitSentences } from '@/lib/sentences';

/** Used only by the answer check. Never insert this index into a model prompt. */
interface Company {
  symbol: string;
  name: string;
  score: number | null;
  close: number | null;
  move: number | null;
  /** The names that mean this company and no other here. Only the price and move check reads them. */
  names: string[];
  /** The day both are for, YYYY-MM-DD; empty when neither is known. */
  day: string;
  reports: GrowthReport[];
}

interface GrowthReport {
  kind: 'annual accounts' | 'snapshot';
  provider: string;
  day: string;
  sales?: number;
  eps?: number;
}

const normal = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** An index, a material, a sector or a country that is also the start of a company's name: "Dow fell 1%" is the index, not Dow Inc, and "energy rose 2%" is not Energy Fuels. */
const MARKET_WORDS = new Set(['nasdaq', 's p', 'dow', 'dow jones', 'russell', 'bitcoin', 'ethereum', 'oil', 'brent', 'gas', 'gold', 'silver', 'copper', 'uranium', 'lithium', 'energy', 'quantum', 'quantum computing', 'usa']);

export function companyEvidence(signals: SignalRow[], entries: CompanyResearch[]): Company[] {
  const bySymbol = new Map(entries.map((e) => [e.symbol, e.lines]));
  const rows = signals.filter((s) => !s.sample);
  const written = new Map(rows.map((s) => [s.symbol, [...new Set([...writtenNames(s.companyName ?? ''), ...(ALSO_CALLED[s.symbol] ?? [])].map(normal))].filter((name) => name.length > 2 && !MARKET_WORDS.has(name))]));
  const holders = new Map<string, number>();
  for (const name of [...written.values()].flat()) holders.set(name, (holders.get(name) ?? 0) + 1);
  return rows.map(({ symbol, companyName, score, close, priceChange1d, priceFinal, priceDay }) => {
    const dated = priceFinal === true && /^\d{4}-\d\d-\d\d$/.test(priceDay ?? '');
    const record: Company = { symbol, name: normal(companyName ?? ''), score: score ?? null,
      close: dated && Number.isFinite(close) && close > 0 ? close : null,
      move: dated && Number.isFinite(priceChange1d) ? priceChange1d : null, day: dated ? priceDay! : '',
      names: (written.get(symbol) ?? []).filter((name) => holders.get(name) === 1).sort((a, b) => b.length - a.length), reports: [] };
    for (const line of bySymbol.get(symbol) ?? []) {
      // Neither an article nor a user-supplied number can authorise a claim about the accounts.
      const annual = /^SEC annual accounts, year to (\d{4}-\d\d-\d\d)$/.exec(line.title);
      if (annual) {
        const growth = /^Sales (rose|fell) ([\d.]+)%/.exec(line.business?.change ?? '');
        record.reports.push({
          kind: 'annual accounts', provider: 'sec', day: annual[1]!,
          sales: growth ? Number(growth[2]) * (growth[1] === 'fell' ? -1 : 1) : undefined,
        });
      }
      // A snapshot may have earnings even when no sales figure is available.
      const snapshot = /^(.+) snapshot, (\d{4}-\d\d-\d\d)(?: \(provider unknown\))?$/.exec(line.title);
      if (!snapshot) continue;
      const report: GrowthReport = { kind: 'snapshot', provider: normal(snapshot[1]!), day: snapshot[2]! };
      for (const metric of line.detail.matchAll(/(?:^|\. )(Revenue|EPS) growth year on year (-?\d+(?:\.\d+)?)%/g)) {
        report[metric[1] === 'EPS' ? 'eps' : 'sales'] = Number(metric[2]);
      }
      record.reports.push(report);
    }
    return record;
  });
}

// A negation must apply to the relationship itself. "Sales, not profit, drove the score" still asserts a link.
function inventedCause(sentence: string) {
  if (!/\b(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b/i.test(sentence)
    || !/\bscores?\b/i.test(sentence)) return false;
  // Strip only the negated relationship, so a second affirmative clause is still checked.
  const positive = sentence
    .replace(/\b(?:not|never|cannot|can't|didn't|doesn't|don't|isn't|wasn't)\s+(?:directly )?(?:affect\w*|caus\w*|dr[io]v\w*|explain\w*|reflect\w*|responsible|because|due to|push\w*|lift\w*|boost\w*|lower\w*|raise\w*)\b/gi, '')
    .replace(/\bnot\s+(?:(?:its|the)\s+)?(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b/gi, '')
    .replace(/\bno evidence (?:that )?[^,;]{0,100}?(?=,|;|\bbut\b|$)/gi, '');
  return /\b(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b.{0,70}\b(?:drove|drives?|caused?|causes|pushed|lifted|boosted|lowered|raised|explains?)\b.{0,36}\bscores?\b/i.test(positive)
    || /\bscores?\b.{0,54}\b(?:because|thanks to|due to|result of|consequence of|caused by|driven by|reflects?|came from)\b.{0,48}\b(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b/i.test(positive);
}

/** Bind an explicit source and its measurement date to one report. Never pool figures across reports. */
function reportsFor(line: string, reports: GrowthReport[]) {
  const source = /\b((?:[A-Z][\w&.-]* ){0,4})(annual accounts|snapshot)\b/.exec(line);
  if (!source) return reports;
  const provider = normal(source[1]!);
  if (provider === 'market') return reports;
  const suffix = line.slice(source.index + source[0].length);
  const day = /^(?:,)?\s+(?:(?:for the )?year to |dated |as of |on )?(\d{4}-\d\d-\d\d|\d{1,2} [A-Za-z]{3} \d{4})\b/i.exec(suffix)?.[1];
  return reports.filter((r) => {
    if (r.kind !== source[2]) return false;
    if (provider && !['the','its','a','company','annual'].includes(provider)
      && provider !== r.provider && !provider.endsWith(' ' + r.provider)) return false;
    return !day || day === r.day || (Number.isFinite(Date.parse(r.day)) && day === writtenDay(r.day));
  });
}

const MONTHS = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';
/** Another day, a longer stretch, or something that has not happened: the day's own figures cannot judge it. */
const OTHER_TIME = new RegExp(`\\b(?:if|would|could|might|last|past|after|before|until|ago|early|intraday|pre[- ]?market|extended trading|briefly|overnight|hours?|days|sessions|weeks|months|quarters|years|decades?|YTD|to date|so far|weekly|monthly|yearly|Q[1-4]|(?:Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?|Sun)(?:day)?|${MONTHS}|(?:in|during|for|of) (?:19|20)\\d\\d)\\b`, 'i');
/** A percentage that is not the day's move: a distance from a level, or another reading. */
const OTHER_MEASURE = /\b(?:from|over|above|below|than|high|low|average|RSI|MACD|histogram)\b/i;

const CLOSED = 'closed at (?:USD|US\\$|AUD|A\\$|\\$)\\s*([\\d,]+(?:\\.\\d+)?)\\b';
const MOVED = '(rose|fell) (?:by )?(\\d+(?:\\.\\d+)?)\\s*%';
/**
 * The company, written as § by `asSubject`, opening a clause and followed at once by its close, its move or both.
 * Anything else that rose or fell in the sentence, such as an index or a second company, is not the company's own.
 */
const OWN_FIGURES = new RegExp(
  "(?:^\\W*(?:(?:and|but|as|while|today|overall|yes|meanwhile|however|still|also),? )?|[,;:] (?:(?:and|but|as|while|whereas|yet) )?| (?:while|whereas|but) |[%\\d] and )(?:(?:the )?shares (?:of|in) )?§(?: \\(§\\))?(?:'s)?(?: (?:shares?|stock|(?:share )?price))?(?: (?:also|only|just))? "
  + `(?:${CLOSED}|${MOVED})(?:,? and (?:it )?(?:${CLOSED}|${MOVED}))?`, 'gi');

/** The sentence with the company's ticker and every name it goes by written as §. */
function asSubject(line: string, company: Company): string {
  const named = company.names.reduce((text, name) => text.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${name.split(' ').join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`, 'giu'), '$1§'), line);
  return named.replace(new RegExp(`(^|[^A-Za-z0-9.-])${company.symbol.replace(/[^A-Za-z0-9]/g, '\\$&')}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`, 'g'), '$1§');
}

/** "Micron, AMD, and Nvidia rose 3%, 2% and 1%": the last name in a list is not the one the first figure is for. */
function endsAList(before: string, match: string): boolean {
  if (!match.startsWith(',')) return false;
  const words = (before.split(/[,;:]/).pop() ?? '').trim().split(' ');
  return words.every((word) => /^(?:[A-Z(§]|and$)/.test(word));
}

/** The sentence without the price's own day, so any day left in it is another one. */
function withoutDay(line: string, day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const either = (part: 'weekday' | 'month') => {
    const name = date.toLocaleDateString('en-US', { [part]: 'long', timeZone: 'UTC' });
    return `${name.slice(0, 3)}(?:${name.slice(3)})?`;
  };
  const [weekday, month, number] = [either('weekday'), either('month'), date.getUTCDate()];
  return line.replace(new RegExp(`\\b(?:on )?(?:(?:${weekday},? )?(?:${number} ${month}|${month} ${number}|${day})(?:,? ${day.slice(0, 4)})?|${weekday})\\b`, 'gi'), '').replace(/\s+/g, ' ').replace(/ (?=[,.;:])/g, '');
}

/** True when a figure in an answer is the known one, rounded to the places the answer gives. */
const roundsTo = (written: string, known: number) =>
  Math.abs(Number(written) - known) <= 0.5 * 10 ** -(written.split('.')[1]?.length ?? 0) + 1e-9;

/**
 * A company's close or move on the price's own day that is not the one Lyra holds. A sales change, a previous close
 * or a multi-day move can legitimately differ from that observation, so a sentence about one is left alone.
 */
function wrongOwnFigure(line: string, company: Company): string | undefined {
  if (!company.day) return;
  const said = withoutDay(line, company.day);
  if (OTHER_TIME.test(said) || /\b(?:previous|prior|earlier|yesterday|week|month|year|quarter|since|sales|revenue|margin|earnings|profit|EPS|dividend|volume|score|index|sector|forecast|target)\b/i.test(said)) return;
  const text = asSubject(said, company);
  for (const found of text.matchAll(OWN_FIGURES)) {
    if (endsAList(text.slice(0, found.index), found[0])) continue;
    const [, close, way, size, thenClose, thenWay, thenSize] = found;
    const price = (close ?? thenClose)?.replace(/,/g, '');
    if (price && company.close !== null && !roundsTo(price, company.close)) return 'close belongs to another company';
    const moved = way ?? thenWay;
    const percent = size ?? thenSize;
    if (!moved || !percent || company.move === null || OTHER_MEASURE.test(said)) continue;
    const known = moved.toLowerCase() === 'fell' ? -company.move : company.move;
    if (Math.sign(known) !== Math.sign(Number(percent)) || !roundsTo(percent, known)) return 'move contradicts this company’s daily change';
  }
}

/**
 * Match explicit claims to the issuing company and metric, including direction.
 * A bag of allowed numbers alone accepts swapped sales and earnings. Where there are
 * several possible subjects we only judge a clause that identifies its subject.
 */
export function companyContradiction(text: string, records: Company[] = []): string | undefined {
  const researched = records.filter((r) => r.reports.length);
  for (const line of text.replace(/[*_\x60]/g, '').replace(/’/g, "'").split('\n').flatMap(splitSentences)) {
    if (line.endsWith('?')) continue;
    if (inventedCause(line)) return 'unsupported score cause';
    if (!records.length) continue;
    const words = ' ' + normal(line) + ' ';
    const tokens = new Set(line.split(/[^A-Za-z0-9.-]/));
    // Each company the sentence names is judged on its own figures, so a second name does not hide a wrong one.
    for (const company of records) {
      if (!tokens.has(company.symbol) && !company.names.some((name) => words.includes(` ${name} `))) continue;
      const wrong = wrongOwnFigure(line, company);
      if (wrong) return wrong;
    }
    const named = records.filter((r) => (r.name.length >= 5 && words.includes(' ' + r.name + ' '))
      || (r.symbol.length >= 2 && tokens.has(r.symbol)));
    const target = named.length ? named : researched;
    if (target.length !== 1) continue;
    const issuer = target[0]!;
    const score = /\bscore (?:is |of |was |stands at )?(\d{1,3})\b(?!\s*%)/i.exec(line);
    if (score && named.length && issuer.score !== null && issuer.score !== Number(score[1]) && !/\b(?:previous|prior|earlier|last|was|from|threshold|below|above)\b/i.test(line)) return 'score belongs to another company';
    if (!issuer.reports.length) continue;
    // A second attribution starts a new group. Unlabelled metrics stay with the
    // current source, including “sales rose … and EPS grew …”.
    for (const clause of line.split(/(?:[,;]\s*|\s+(?:while|whereas|and|but)\s+)(?=(?:(?:the|its) )?(?:[A-Z][\w&.-]* ){0,4}(?:annual accounts|snapshot)\b)/)) {
      let matching = reportsFor(clause, issuer.reports);
      if (!matching.length && !/\b(?:no|unavailable|without|missing|not|cannot|couldn't|don't|doesn't)\b/i.test(clause)) return 'unverified company source';
      for (const claim of clause.matchAll(/\b(sales|revenue|eps|earnings per share)\s+(?:growth\s+)?(?:(?:is|was|were|has|have)\s+)?(grew|rose|up|increased|fell|down|declined|dropped|shrank|decreased)\s+(?:by\s+)?([+-]?\d+(?:\.\d+)?)\s*(?:%|per cent\b|percent\b)/gi)) {
        const metric = /^(sales|revenue)$/i.test(claim[1]!) ? 'sales' : 'eps';
        const falling = /^(fell|down|declined|dropped|shrank|decreased)$/i.test(claim[2]!);
        const signed = Number(claim[3]);
        matching = matching.filter((r) => r[metric] === Math.abs(signed) * (falling ? -1 : 1));
        if ((!falling && signed < 0) || !matching.length) return 'company growth contradicts the dated figures';
      }
    }
  }
}
