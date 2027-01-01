/**
 * Businesses that win US contracts under another name, each with the watched company its own USAspending record names as
 * its parent. Their contracts are left out of every figure here: only a company's own name counts towards it
 * (isSameRecipient, lib/ingestion/usaspending.ts). A row needs the record's parent to be the company. A name that only
 * looks alike is not enough, so other businesses may be missing from this list.
 */
export interface AwardSubsidiary {
  symbol: string;
  name: string;
  /** Its own federal recipient ID. */
  uei: string;
  /** The parent as the record gives it. */
  parent: string;
  parentUei: string;
  /** The contract whose record says so. */
  record: string;
  /** The day the record was read. */
  checkedOn: string;
}

const CHECKED = '2026-12-31';
const row = (symbol: string, name: string, uei: string, parent: string, parentUei: string, award: string): AwardSubsidiary => ({
  symbol, name, uei, parent, parentUei, record: `https://www.usaspending.gov/award/${award}`, checkedOn: CHECKED,
});

export const AWARD_SUBSIDIARIES: readonly AwardSubsidiary[] = [
  row('LUNR', 'Space Network Solutions LLC', 'C1K1HHDZKB75', 'INTUITIVE MACHINES, LLC', 'HQHKENU27Y83', 'CONT_AWD_80GSFC23CA051_8000_-NONE-_-NONE-'),
  row('FEIM', 'FEI-Elcom Tech, Inc.', 'RDXKF1E5XJE3', 'FREQUENCY ELECTRONICS INC', 'LQJ8L3UFTVX3', 'CONT_AWD_N0010425PSB82_9700_-NONE-_-NONE-'),
  row('POWL', 'Powell Electrical Systems Inc', 'E3B3M9D6NLM8', 'POWELL INDUSTRIES, INC.', 'JPLMBA184GM6', 'CONT_AWD_FA251726PA008_9700_-NONE-_-NONE-'),
  row('RDW', 'Redwire Space Solutions, LLC', 'HGG7FMJH8MM3', 'REDWIRE LLC', 'LURTD2FDXSG2', 'CONT_AWD_80MSFC21CA008_8000_-NONE-_-NONE-'),
  row('RDW', 'Redwire Space Missions LLC', 'R4JJMR334MT1', 'REDWIRE LLC', 'LURTD2FDXSG2', 'CONT_AWD_FA881926FB010_9700_FA881926DB012_9700'),
  row('BKSY', 'BlackSky Geospatial Solutions, LLC', 'NGNJATA6JMG1', 'BLACKSKY TECHNOLOGY INC', 'EXALS5RN55F9', 'CONT_AWD_FA238526FB002_9700_FA238526DB001_9700'),
];

export const subsidiariesOf = (symbol: string): AwardSubsidiary[] => AWARD_SUBSIDIARIES.filter((one) => one.symbol === symbol);
