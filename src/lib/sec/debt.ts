/**
 * What a company owes on long-term debt, the part due within a year included - pure.
 *
 * Companies file it under different names, and some give one part under a name that reads like the whole: Qualcomm's
 * `LongTermDebt` leaves out the US$2.0bn due within a year. A part is never given as the whole. It is made up from the
 * other part when the same year's figures show the two belong together, and otherwise the debt is not known.
 */

/** A concept's amount at one year's end, or null when the filings give none. */
export type Held = (concept: string) => number | null;

/** The part due after a year, and the name its other part goes by. */
const LATER = [
  ['LongTermDebtNoncurrent', 'LongTermDebtCurrent'],
  ['LongTermNotesPayable', 'NotesPayableCurrent'],
  ['ConvertibleLongTermNotesPayable', 'ConvertibleNotesPayableCurrent'],
  ['ConvertibleDebtNoncurrent', 'ConvertibleDebtCurrent'],
  ['UnsecuredLongTermDebt', 'UnsecuredDebtCurrent'],
] as const;
/** All the debt in one figure. Some are before issue costs, so they run a little above the balance sheet. */
const EVERYTHING = ['DebtLongtermAndShorttermCombinedAmount', 'DebtInstrumentCarryingAmount', 'DebtInstrumentFaceAmount', 'NotesPayable'];
/** The balance sheet's own total, with finance leases on top. Long-term debt that comes to about this much is the whole. */
const WITH_LEASES = ['LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities', 'DebtAndCapitalLeaseObligations'];
const LEASES = 'FinanceLeaseLiability';
const DUE_NEXT_YEAR = 'LongTermDebtMaturitiesRepaymentsOfPrincipalInNextTwelveMonths';
/** Other names for what is due within a year. They can hold commercial paper too. */
const SHORT = ['DebtCurrent', 'ShortTermBorrowings'];
/** Two figures this close are the same one, rounded differently. */
const SAME = 0.99;
/** Issue costs and discounts take the balance sheet's figure this far below the amount borrowed, and seldom further. */
const NEARLY_ALL = 0.95;
/** Two parts are the whole when they come this close to all the debt. */
const ADDS_UP = 0.02;
/** `LongTermDebt` this near all the debt could be the whole at a discount (AT&T's is 7% below), so nothing is added to it. */
const COULD_BE_WHOLE = 0.85;

export interface LongTermDebt {
  amount: number;
  /** The part of `amount` due within a year. Nought when none is filed. */
  due: number;
  /** True when `due` can already hold commercial paper, so it is not added again. */
  dueHoldsPaper: boolean;
  /** Set when `amount` is every debt, short-term borrowings with it, so nothing is added to it. */
  everything?: true;
}

const first = (held: Held, concepts: readonly string[]) => concepts.map(held).find((value) => value !== null) ?? null;
const everything = (held: Held) => Math.max(0, ...EVERYTHING.map((concept) => held(concept) ?? 0));

/** The part due after a year and its other part. Two names with different amounts could be two debts or one, so neither is used. */
function parts(held: Held): { later: number | null; due: number | null; paper: boolean; plain: boolean } {
  const [plain, ...others] = LATER.map(([after, within]) => ({ later: held(after), due: held(within), paper: within === 'NotesPayableCurrent', plain: after === 'LongTermDebtNoncurrent' }));
  const plainDue = plain!.due;
  if (plain!.later !== null) return plain!;
  const given = others.filter((pair) => pair.later !== null);
  const owing = given.filter((pair) => pair.later! > 0 || (pair.due ?? 0) > 0);
  if (owing.length > 1) return { later: null, due: plainDue, paper: false, plain: false };
  const pair = owing[0] ?? given[0];
  // Notes of another kind due within a year, for a different amount: a second debt, or the same one again. It does not say.
  const otherDue = others.some((other) => other !== pair && (other.due ?? 0) > 0 && other.due !== pair?.due);
  if (pair && otherDue) return { later: null, due: plainDue, paper: false, plain: false };
  return pair ? { ...pair, due: pair.due ?? plainDue } : { later: null, due: plainDue, paper: false, plain: false };
}

/**
 * Marriott files all its debt only together with its leases, and US$23m of it as `LongTermDebt`. Where the leases are 1% of
 * that total or less, the rest is the debt to within 1%, whether or not they were in it. Null when they are larger.
 */
function lessLeases(held: Held): LongTermDebt | null {
  const total = first(held, WITH_LEASES);
  const leases = held(LEASES);
  if (total === null || leases === null || leases > total * (1 - SAME)) return null;
  const due = held('LongTermDebtAndCapitalLeaseObligationsCurrent') ?? 0;
  // The name without `LongTerm` is short-term debt and long-term debt together.
  return { amount: total - leases, due, dueHoldsPaper: false, ...(held(WITH_LEASES[0]!) === null ? { everything: true as const } : {}) };
}

/** Null when the filings give no long-term debt, or only a part of it. */
export function longTermDebt(held: Held): LongTermDebt | null {
  const named = byName(held);
  const total = first(held, WITH_LEASES);
  const leases = held(LEASES);
  // Less than the total with leases, by more than the leases: a part, whatever its name says. Unfiled leases get more room.
  if (named && (total === null || named.amount >= (leases === null ? total * COULD_BE_WHOLE : (total - leases) * NEARLY_ALL))) return named;
  return lessLeases(held);
}

function byName(held: Held): LongTermDebt | null {
  const whole = held('LongTermDebt');
  const { later, due, paper, plain } = parts(held);
  const all = everything(held);
  if (later !== null && due !== null) {
    const sum = later + due;
    const amount = whole !== null && whole >= sum * SAME ? whole : sum;
    // A company can have notes of one kind and loans of another, so any name but the plain one must come to all the debt.
    return plain || amount >= all * NEARLY_ALL ? { amount, due, dueHoldsPaper: paper } : null;
  }
  const found = Math.max(whole ?? 0, later ?? 0);
  if (whole === null && later === null) return null;
  // Ondas filed US$0.3m as `LongTermDebt` beside US$15.6m of convertible notes: less than one part is not the whole.
  if (later === null && LATER.some(([after]) => (held(after) ?? 0) * SAME > found)) return null;

  const short = first(held, SHORT);
  const next = held(DUE_NEXT_YEAR);
  const someDue = (short ?? 0) > 0 || (next ?? 0) > 0;
  // Clearly more than the part due after a year, so it holds the other part.
  const holdsBoth = plain && whole !== null && later !== null && later < whole * SAME;
  // Nothing is due, and either both plain names give this figure (AMD, 2019, well below what it borrowed) or it is about all.
  const bothSay = plain && whole !== null && later !== null;
  const noneDue = !someDue && (short !== null || next !== null) && (bothSay || found >= all * NEARLY_ALL);
  // Otherwise it must be about all the debt there is. `LongTermDebt` by itself is then taken at its name.
  const leases = first(held, WITH_LEASES);
  const isTotal = later === null && leases !== null && found >= leases * NEARLY_ALL;
  if (holdsBoth || noneDue || isTotal || (found >= all * NEARLY_ALL && (later === null || !someDue))) {
    return { amount: found, due: due ?? (holdsBoth ? whole! - later! : 0), dueHoldsPaper: false };
  }
  if (later === null && found >= all * COULD_BE_WHOLE) return null;
  // The other part, under another name or from the repayment table: right only when the two come to all the debt.
  const missing = [short ?? 0, next ?? 0].find((part) => part > 0 && Math.abs(found + part - all) <= all * ADDS_UP);
  return missing === undefined ? null : { amount: found + missing, due: missing, dueHoldsPaper: missing === short };
}

/**
 * Everything borrowed: long-term debt and short-term borrowings. The part due within a year is often filed a second time
 * inside short-term borrowings (AMD files 874m under both; Analog Devices' 1,681m is 1,343m of it plus commercial paper), so
 * borrowings at least that large are read as holding it, and it counts once.
 */
export function totalDebt(held: Held): number | null {
  const long = longTermDebt(held);
  const borrowed = held('ShortTermBorrowings');
  if (long) {
    const { amount, due, dueHoldsPaper } = long;
    if (long.everything) return amount;
    if (borrowed === null) {
      // `CommercialPaper` can be the size of the programme (NXP's US$2bn), so it is never more than current debt leaves room for.
      const room = Math.max(0, (held('DebtCurrent') ?? Infinity) - due);
      return amount + (dueHoldsPaper ? 0 : Math.min(held('CommercialPaper') ?? 0, room));
    }
    return amount + (borrowed >= due ? borrowed - due : borrowed);
  }
  // Short-term borrowings need not be told apart from the part due within a year here: both are counted.
  const { later } = parts(held);
  if (later === null || !borrowed) return null;
  const made = later + borrowed;
  return made >= everything(held) * NEARLY_ALL && borrowed >= (held(DUE_NEXT_YEAR) ?? 0) * SAME ? made : null;
}
