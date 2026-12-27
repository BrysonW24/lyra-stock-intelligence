/**
 * The kind of business a company is in, from the industry code the SEC has it filed under (SIC). The code and its words
 * are the SEC's; the groups here only gather its some 400 codes under a word a chip or a tag has room for. A code whose
 * companies no word here is true of (shoes, tobacco, cosmetics) is in no group: it is never put under the nearest one.
 */
export interface EWKind {
  slug: string;
  label: string;
}

/** First and last code of each stretch, both included. The first group that holds a code is its group. */
const KINDS: ReadonlyArray<EWKind & { codes: ReadonlyArray<readonly [number, number]> }> = [
  { slug: 'semiconductors', label: 'Semiconductors', codes: [[3674, 3674]] },
  { slug: 'software', label: 'Software', codes: [[7370, 7374]] },
  { slug: 'medicines', label: 'Medicines', codes: [[2833, 2836]] },
  { slug: 'medical-devices', label: 'Medical devices', codes: [[3841, 3851]] },
  { slug: 'health-care', label: 'Health care', codes: [[8000, 8099]] },
  { slug: 'aerospace', label: 'Aerospace and defence', codes: [[3480, 3489], [3720, 3729], [3760, 3769], [3812, 3812]] },
  { slug: 'electronics', label: 'Electronics', codes: [[3570, 3579], [3600, 3699]] },
  { slug: 'vehicles', label: 'Vehicles', codes: [[3700, 3799]] },
  { slug: 'machinery', label: 'Machinery', codes: [[3500, 3599]] },
  { slug: 'instruments', label: 'Instruments', codes: [[3800, 3869]] },
  { slug: 'oil-and-gas', label: 'Oil and gas', codes: [[1300, 1399], [2900, 2949]] },
  { slug: 'mining', label: 'Mining', codes: [[1000, 1299], [1400, 1499]] },
  { slug: 'utilities', label: 'Utilities', codes: [[4900, 4999]] },
  { slug: 'telecoms', label: 'Telecoms', codes: [[4800, 4829], [4850, 4899]] },
  { slug: 'transport', label: 'Transport', codes: [[4000, 4799]] },
  { slug: 'banks', label: 'Banks', codes: [[6000, 6099]] },
  { slug: 'insurance', label: 'Insurance', codes: [[6300, 6499]] },
  { slug: 'property', label: 'Property', codes: [[6500, 6599], [6798, 6798]] },
  { slug: 'finance', label: 'Finance', codes: [[6100, 6299]] },
  { slug: 'retail', label: 'Shops and restaurants', codes: [[5200, 5999]] },
  { slug: 'wholesale', label: 'Wholesale', codes: [[5000, 5199]] },
  { slug: 'construction', label: 'Construction', codes: [[1500, 1799]] },
  { slug: 'farming', label: 'Farming', codes: [[100, 799]] },
  { slug: 'food', label: 'Food and drink', codes: [[2000, 2099]] },
  { slug: 'chemicals', label: 'Chemicals', codes: [[2800, 2839], [2850, 2899]] },
  { slug: 'materials', label: 'Materials', codes: [[2400, 2449], [2600, 2699], [2950, 2959], [3050, 3099], [3200, 3419], [3440, 3479], [3490, 3499]] },
  { slug: 'media', label: 'Media', codes: [[2700, 2749], [4830, 4849], [7800, 7899]] },
  { slug: 'leisure', label: 'Travel and leisure', codes: [[7000, 7099], [7900, 7999]] },
  { slug: 'research', label: 'Research', codes: [[8730, 8733]] },
  { slug: 'services', label: 'Business services', codes: [[7300, 7399], [8700, 8799]] },
];

/** The group a code is in, or null for no code and for one outside them all. */
export function kindOfCode(sic: number | null | undefined): string | null {
  return (sic && KINDS.find(({ codes }) => codes.some(([from, to]) => sic >= from && sic <= to))?.slug) || null;
}

export const kindBySlug = (slug: string | null): EWKind | undefined => KINDS.find((kind) => kind.slug === slug);

/**
 * The code of a company set up to buy another ("Blank Checks"). Many keep it for years after they have, so it says
 * nothing of what the company does now.
 */
export const SHELL_CODE = 6770;
