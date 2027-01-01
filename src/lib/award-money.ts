/** What a US contract's own record says of its money, beside the committed amount the lists carry - pure, for page and server. */
export interface AwardMoney {
  /** Committed so far, on the record now. */
  committedUsd: number | null;
  /** What it could reach with every option taken up. Null where the record gives none, or one below what is committed. */
  ceilingUsd: number | null;
  /** The payments the record holds, which can be fewer than were made. Null where the record gives none, which is not the same as nothing paid. */
  paidUsd: number | null;
  /** The day the record was last changed, YYYY-MM-DD. */
  changedOn: string | null;
  /** When the record was read (ISO). */
  readAt: string;
}

/** A contract's id on USAspending. Nothing else is ever asked for. */
export const AWARD_ID = /^CONT_AWD_[A-Za-z0-9_.-]{5,160}$/;

/** The id in a contract's own link, or null where the link is not to one contract's record. */
export function awardIdOf(url: string): string | null {
  const part = /^https:\/\/www\.usaspending\.gov\/award\/([^/?#]+)/.exec(url)?.[1];
  if (!part) return null;
  try {
    const id = decodeURIComponent(part);
    return AWARD_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}
