/** A part of what a company owes is never given as the whole. The small cases first, then real companies, in US$ millions. */
import { describe, expect, it } from 'vitest';
import { longTermDebt, totalDebt, type Held } from '../debt';

const filed = (figures: Record<string, number>): Held => (concept) => figures[concept] ?? null;
const owed = (figures: Record<string, number>) => longTermDebt(filed(figures))?.amount ?? null;
const DUE = 'LongTermDebtMaturitiesRepaymentsOfPrincipalInNextTwelveMonths';

describe('long-term debt', () => {
  it('adds the part due within a year, under each name companies use', () => {
    expect(owed({ LongTermDebtNoncurrent: 80, LongTermDebtCurrent: 10 })).toBe(90);
    expect(owed({ LongTermNotesPayable: 80, NotesPayableCurrent: 10 })).toBe(90);
    expect(owed({ ConvertibleLongTermNotesPayable: 80, ConvertibleNotesPayableCurrent: 10 })).toBe(90);
    expect(owed({ ConvertibleDebtNoncurrent: 80, ConvertibleDebtCurrent: 10 })).toBe(90);
    expect(owed({ UnsecuredLongTermDebt: 80, UnsecuredDebtCurrent: 10 })).toBe(90);
    // ServiceNow, 2021: the notes under one name and the part due within a year under the plain one.
    expect(owed({ ConvertibleLongTermNotesPayable: 1484, LongTermDebtCurrent: 92 })).toBe(1576);
  });

  it('does not take the name LongTermDebt at its word when the figures beside it say it is a part', () => {
    expect(owed({ LongTermDebt: 80, LongTermDebtNoncurrent: 80, LongTermDebtCurrent: 10 })).toBe(90);
    expect(owed({ LongTermDebt: 80, DebtCurrent: 20, DebtInstrumentCarryingAmount: 101 })).toBe(100);
    expect(owed({ LongTermDebt: 80, DebtInstrumentCarryingAmount: 101 })).toBeNull();
    // Oracle, 2022, filed a nought under it.
    expect(owed({ LongTermDebt: 0, LongTermNotesPayable: 80, NotesPayableCurrent: 10 })).toBe(90);
  });

  it('takes a total filed with leases, less the leases, over a small part under the plain name', () => {
    // Marriott, 2025.
    const marriott = { LongTermDebt: 23, DebtAndCapitalLeaseObligations: 16204, LongTermDebtAndCapitalLeaseObligationsCurrent: 1209 };
    expect(longTermDebt(filed({ ...marriott, FinanceLeaseLiability: 120 }))).toEqual({ amount: 16084, due: 1209, dueHoldsPaper: false, everything: true });
    // Leases not filed, or large enough to matter if they were never in it: not known, and never the 23.
    expect(owed(marriott)).toBeNull();
    expect(owed({ ...marriott, FinanceLeaseLiability: 900 })).toBeNull();
    // Leases are the only thing between the two figures, so the plain name is the whole.
    expect(owed({ LongTermDebt: 60, DebtAndCapitalLeaseObligations: 100, FinanceLeaseLiability: 40 })).toBe(60);
  });

  it('holds a figure against the total less its leases, closely where the leases are filed', () => {
    expect(owed({ LongTermDebt: 86, DebtAndCapitalLeaseObligations: 100, FinanceLeaseLiability: 1 })).toBe(99);
    expect(owed({ LongTermDebt: 86, DebtAndCapitalLeaseObligations: 100 })).toBe(86);
  });

  it('asks a pair under any name but the plain one to come to all the debt', () => {
    expect(owed({ UnsecuredLongTermDebt: 80, UnsecuredDebtCurrent: 10, DebtInstrumentCarryingAmount: 200 })).toBeNull();
    expect(owed({ ConvertibleDebtNoncurrent: 80, ConvertibleDebtCurrent: 0, DebtInstrumentCarryingAmount: 200 })).toBeNull();
    expect(owed({ ConvertibleDebtNoncurrent: 80, ConvertibleDebtCurrent: 10, DebtInstrumentCarryingAmount: 92 })).toBe(90);
    // A smaller debt beside it does not make LongTermDebt the whole: the 20 due within a year is still missing.
    expect(owed({ LongTermDebt: 80, ConvertibleDebtNoncurrent: 30, DebtCurrent: 20, DebtInstrumentCarryingAmount: 101 })).toBe(100);
  });

  it('does not take nothing due within a year as proof by itself', () => {
    expect(owed({ LongTermDebt: 80, DebtCurrent: 0, DebtInstrumentCarryingAmount: 200 })).toBeNull();
    expect(owed({ LongTermDebtNoncurrent: 80, DebtCurrent: 0, DebtInstrumentCarryingAmount: 200 })).toBeNull();
    expect(owed({ LongTermDebt: 80, DebtCurrent: 0, DebtInstrumentCarryingAmount: 82 })).toBe(80);
  });

  it('does not leave out notes of another kind', () => {
    // Ondas, 2025 and 2024.
    expect(owed({ ConvertibleDebtNoncurrent: 3.8, ConvertibleDebtCurrent: 3, NotesPayableCurrent: 1.5 })).toBeNull();
    expect(owed({ LongTermDebt: 0.3, ConvertibleLongTermNotesPayable: 15.6, ConvertibleDebtNoncurrent: 15.9 })).toBeNull();
    // The same amount under two names is one debt.
    expect(owed({ ConvertibleLongTermNotesPayable: 2.8, ConvertibleNotesPayableCurrent: 25.7, ConvertibleDebtCurrent: 25.7 })).toBe(28.5);
  });

  it('keeps the whole when it is one, a rounding apart or well below the amount borrowed', () => {
    expect(owed({ LongTermDebt: 77100, LongTermDebtNoncurrent: 76073, LongTermDebtCurrent: 1049 })).toBe(77100);
    expect(owed({ LongTermDebt: 90 })).toBe(90);
    expect(owed({ LongTermDebt: 1395, LongTermDebtNoncurrent: 1325, DebtInstrumentCarryingAmount: 1629 })).toBe(1395);
    // AT&T, 2025: old low-interest bonds sit 7% below the amount owed, and the total with leases shows nothing is missing.
    const att = { LongTermDebt: 134718, DebtCurrent: 9011, DebtInstrumentCarryingAmount: 144311 };
    expect(owed({ ...att, LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities: 136100 })).toBe(134718);
    // Without that total it could be either, so it is not known.
    expect(owed(att)).toBeNull();
    // Nothing due within a year, and the filing says so.
    expect(owed({ LongTermDebt: 486, LongTermDebtNoncurrent: 486, DebtCurrent: 0, DebtInstrumentCarryingAmount: 563 })).toBe(486);
  });

  it('gives the later part by itself only when nothing says another part is due', () => {
    expect(owed({ LongTermDebtNoncurrent: 80 })).toBe(80);
    expect(owed({ ConvertibleDebtNoncurrent: 80, DebtInstrumentCarryingAmount: 82 })).toBe(80);
    expect(owed({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 1 })).toBeNull();
    expect(owed({ LongTermDebtNoncurrent: 80, [DUE]: 1 })).toBeNull();
    expect(owed({ LongTermDebtNoncurrent: 80, DebtInstrumentCarryingAmount: 90 })).toBeNull();
  });

  it('makes up the whole from another name or the repayment table only when the parts add up', () => {
    expect(owed({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 20, NotesPayable: 100 })).toBe(100);
    expect(owed({ LongTermDebtNoncurrent: 80, [DUE]: 20, DebtInstrumentCarryingAmount: 101 })).toBe(100);
    expect(owed({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 5, NotesPayable: 100 })).toBeNull();
    expect(owed({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 50, NotesPayable: 100 })).toBeNull();
  });

  it('gives none for two kinds of notes that could be one debt or two', () => {
    expect(owed({ LongTermNotesPayable: 80, ConvertibleDebtNoncurrent: 30 })).toBeNull();
    // One of them paid off is one debt.
    expect(owed({ LongTermNotesPayable: 80, ConvertibleDebtNoncurrent: 0 })).toBe(80);
  });

  it('is not known, never nought, when only the part due within a year is filed', () => {
    expect(owed({})).toBeNull();
    expect(owed({ LongTermDebtCurrent: 10 })).toBeNull();
    expect(owed({ ConvertibleDebtCurrent: 964 })).toBeNull();
    expect(owed({ ConvertibleDebtNoncurrent: 0, ConvertibleDebtCurrent: 0 })).toBe(0);
  });
});

describe('everything borrowed', () => {
  const all = (figures: Record<string, number>) => totalDebt(filed(figures));

  it('does not count short-term borrowings again once they have made up the long-term debt', () => {
    expect(all({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 20, NotesPayable: 100 })).toBe(100);
    expect(all({ LongTermNotesPayable: 80, NotesPayableCurrent: 10, CommercialPaper: 4 })).toBe(90);
  });

  it('adds nothing to a total that is already every debt', () => {
    const every = { DebtAndCapitalLeaseObligations: 1000, FinanceLeaseLiability: 5, LongTermDebtAndCapitalLeaseObligationsCurrent: 50 };
    expect(all({ ...every, ShortTermBorrowings: 80, CommercialPaper: 80 })).toBe(995);
    // The long-term name leaves short-term borrowings out, so they are added.
    expect(all({ LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities: 1000, FinanceLeaseLiability: 5, ShortTermBorrowings: 80 })).toBe(1075);
  });

  it('does not add the size of a paper programme that nothing was drawn from', () => {
    expect(all({ LongTermDebtNoncurrent: 80, LongTermDebtCurrent: 10, DebtCurrent: 10, CommercialPaper: 20 })).toBe(90);
    expect(all({ LongTermDebtNoncurrent: 80, LongTermDebtCurrent: 10, DebtCurrent: 14, CommercialPaper: 4 })).toBe(94);
  });

  it('is not known when the long-term debt is only a part and nothing makes it up', () => {
    expect(all({ LongTermDebtNoncurrent: 80, DebtInstrumentCarryingAmount: 100 })).toBeNull();
    expect(all({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 7 })).toBe(87);
  });
});
