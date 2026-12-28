import type { CompanyResearch } from '@/lib/ai/company-research';
import type { SignalRow } from '@/types/scanner';
import { splitSentences } from '@/lib/sentences';

/** Used only by the answer check. Never insert this index into a model prompt. */
interface Company {
  symbol: string;
  name: string;
  score: number | null;
  sales: number[];
  eps: number[];
  annual: boolean;
  snapshots: string[];
}

const normal = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function companyEvidence(signals: SignalRow[], entries: CompanyResearch[]): Company[] {
  const bySymbol = new Map(entries.map((e) => [e.symbol, e.lines]));
  return signals.filter((s) => !s.sample).map(({symbol, companyName, score}) => {
    const record: Company = { symbol, name: normal(companyName ?? ''), score: score ?? null, sales: [], eps: [], annual: false, snapshots: [] };
    for (const line of bySymbol.get(symbol) ?? []) {
      // Neither an article nor a user-supplied number can authorise a claim about the accounts.
      if (line.business && line.title.startsWith('SEC annual accounts, year to ')) {
        record.annual = true;
        const growth = /^Sales (rose|fell) ([\d.]+)%/.exec(line.business.change);
        if (growth) record.sales.push(Number(growth[2]) * (growth[1] === 'fell' ? -1 : 1));
      }
      const snapshot = /^(.+) snapshot, \d{4}-\d\d-\d\d/.exec(line.title);
      if (!snapshot || !line.business) continue;
      record.snapshots.push(normal(snapshot[1]!));
      for (const metric of line.detail.matchAll(/\b(Revenue|EPS) growth year on year (-?\d+(?:\.\d+)?)%/g)) {
        record[metric[1] === 'EPS' ? 'eps' : 'sales'].push(Number(metric[2]));
      }
    }
    return record;
  });
}

// A negation must apply to the relationship itself. "Sales, not profit, drove the score" still asserts a link.
function inventedCause(sentence: string) {
  if (!/\b(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b/i.test(sentence)
    || !/\bscores?\b/i.test(sentence)) return false;
  if (/\b(?:no (?:evidence|link|connection)|(?:not|never|cannot|can't|didn't|doesn't|isn't|wasn't) (?:directly )?(?:affect|caus|driv|responsible|because|due to)|unrelated to)/i.test(sentence)) return false;
  return /\b(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b.{0,70}\b(?:drove|drives?|caused?|causes|pushed|lifted|boosted|lowered|raised|explains?)\b.{0,36}\bscores?\b/i.test(sentence)
    || /\bscores?\b.{0,54}\b(?:because of|thanks to|due to|result of|consequence of|caused by|driven by|reflects?|came from)\b.{0,48}\b(?:sales|revenue|earnings|eps|profits?|accounts?|fundamentals?|cash flow)\b/i.test(sentence);
}

/**
 * Match explicit claims to the issuing company and metric, including direction.
 * A bag of allowed numbers alone accepts swapped sales and earnings. Where there are
 * several possible subjects we only judge a clause that identifies its subject.
 */
export function companyContradiction(text: string, records: Company[] = []): string | undefined {
  const researched = records.filter((r) => r.annual || r.snapshots.length);
  for (const line of text.replace(/[*_\x60]/g, '').replace(/’/g, "'").split('\n').flatMap(splitSentences)) {
    if (line.endsWith('?')) continue;
    if (inventedCause(line)) return 'unsupported score cause';
    if (!records.length) continue;
    const words = ' ' + normal(line) + ' ';
    const tokens = new Set(line.split(/[^A-Za-z0-9.-]/));
    const named = records.filter((r) => (r.name.length >= 5 && words.includes(' ' + r.name + ' '))
      || (r.symbol.length >= 2 && tokens.has(r.symbol)));
    const target = named.length ? named : researched;
    if (target.length !== 1) continue;
    const issuer = target[0]!;
    const score = /\bscore (?:is |of |was |stands at )?(\d{1,3})\b(?!\s*%)/i.exec(line);
    if (score && named.length && issuer.score !== null && issuer.score !== Number(score[1]) && !/\b(?:previous|prior|earlier|last|was|from|threshold|below|above)\b/i.test(line)) return 'score belongs to another company';
    const source = /\b((?:[A-Z][\w&.-]* ){1,4})(annual accounts|snapshot)\b/.exec(line);
    if (source && (issuer.annual || issuer.snapshots.length)) {
      const label = normal(source[1]!);
      const expected = source[2] === 'annual accounts' ? ['sec'] : issuer.snapshots;
      if (!['the','its','a','company','annual'].includes(label) && !expected.some((s) => label === s || label.endsWith(' ' + s))) return 'unverified company source';
    }
    for (const claim of line.matchAll(/\b(sales|revenue|eps|earnings per share)\s+(?:growth\s+)?(?:(?:is|was|were|has|have)\s+)?(grew|rose|up|increased|fell|down|declined|dropped|shrank|decreased)\s+(?:by\s+)?([+-]?\d+(?:\.\d+)?)\s*(?:%|per cent\b|percent\b)/gi)) {
      const values = /^(sales|revenue)$/i.test(claim[1]!) ? issuer.sales : issuer.eps;
      if (!values.length) continue;
      const falling = /^(fell|down|declined|dropped|shrank|decreased)$/i.test(claim[2]!);
      const signed = Number(claim[3]);
      if ((!falling && signed < 0) || !values.includes(Math.abs(signed) * (falling ? -1 : 1))) return 'company growth contradicts the dated figures';
    }
  }
}
