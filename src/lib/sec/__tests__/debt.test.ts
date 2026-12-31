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

  it('does not add the size of a paper programme that nothing was drawn from', () => {
    expect(all({ LongTermDebtNoncurrent: 80, LongTermDebtCurrent: 10, DebtCurrent: 10, CommercialPaper: 20 })).toBe(90);
    expect(all({ LongTermDebtNoncurrent: 80, LongTermDebtCurrent: 10, DebtCurrent: 14, CommercialPaper: 4 })).toBe(94);
  });

  it('is not known when the long-term debt is only a part and nothing makes it up', () => {
    expect(all({ LongTermDebtNoncurrent: 80, DebtInstrumentCarryingAmount: 100 })).toBeNull();
    expect(all({ LongTermDebtNoncurrent: 80, ShortTermBorrowings: 7 })).toBe(87);
  });
});
