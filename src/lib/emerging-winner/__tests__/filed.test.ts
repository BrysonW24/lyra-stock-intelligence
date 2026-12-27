/** What the SEC has a company filed under, in words, and the group each industry code falls in. */
import { describe, expect, it } from 'vitest';
import { kindMark } from '@/components/emerging-winner/kind-mark';
import { withFiled } from '@/lib/emerging-winner/filed';
import { kindBySlug, kindOfCode } from '@/lib/emerging-winner/industries';

const RUN = '2026-12-27T14:00:00Z';
const stored = { text: 'Makes robots that move goods.', listed: 'Traded in the US (source: SEC ticker list)', source: 'Written from its annual report', href: 'https://www.sec.gov/report' };

describe('what an opened name does, with what is on file', () => {
  it('is its industry where no other words are stored, with the exchange, and the day each was read', () => {
    expect(withFiled(null, { name: 'NORTHWIND', sic: 7372, industry: 'Services-Prepackaged Software', exchange: 'Nasdaq' }, RUN)).toEqual({
      text: 'Prepackaged software', listed: 'Listed on Nasdaq (source: SEC, read 28 Dec)', source: 'Its industry on file with the SEC, read 28 Dec',
    });
    // Words that could not be read are not missed where the industry can stand in for them.
    expect(withFiled('unread', { sic: 3674, industry: 'Semiconductors & Related Devices' }, RUN)).toEqual({ text: 'Semiconductors and related devices', listed: null, source: 'Its industry on file with the SEC, read 28 Dec' });
  });

  it('keeps the stored words, and only names the exchange itself', () => {
    expect(withFiled(stored, { industry: 'Services-Prepackaged Software', exchange: 'NYSE' }, RUN)).toEqual({ ...stored, listed: 'Listed on NYSE (source: SEC, read 28 Dec)' });
    expect(withFiled(stored, { industry: 'Services-Prepackaged Software' }, RUN)).toEqual(stored);
  });

  it('says a share traded over the counter is, and writes the SEC\'s short forms out', () => {
    expect(withFiled(null, { sic: 7389, industry: 'Services-Business Services, NEC', exchange: 'OTC' }, RUN)).toMatchObject({ text: 'Business services', listed: 'Traded over the counter (source: SEC, read 28 Dec)' });
    expect(withFiled(null, { sic: 3663, industry: 'Radio & TV Broadcasting & Communications Equipment' }, RUN)).toMatchObject({ text: 'Radio and TV broadcasting and communications equipment' });
    expect(withFiled(null, { sic: 2836, industry: 'Biological Products, (No Diagnostic Substances)' }, RUN)).toMatchObject({ text: 'Biological products (no diagnostic substances)' });
    expect(withFiled(null, { sic: 3812, industry: 'Search, Detection, Navigation, Guidance, Aeronautical Sys' }, RUN)).toMatchObject({ text: 'Search, detection, navigation, guidance, aeronautical systems' });
  });

  it('says nothing of a company still filed as a shell, and changes nothing for a run that kept no company', () => {
    expect(withFiled(null, { sic: 6770, industry: 'Blank Checks', exchange: 'NYSE' }, RUN)).toBeNull();
    expect(withFiled('unread', undefined, RUN)).toBe('unread');
    expect(withFiled(null, null, RUN)).toBeNull();
    expect(withFiled(stored, { exchange: 'NYSE' }, null)).toBe(stored);
  });
});

describe('the industry a code falls in', () => {
  it('is the narrow group before the wide one that also holds the code', () => {
    const cases: [number, string][] = [
      [3674, 'Semiconductors'], [3672, 'Electronics'], [7372, 'Software'], [7389, 'Business services'], [2836, 'Medicines'], [2821, 'Chemicals'], [3845, 'Medical devices'],
      [3826, 'Instruments'], [3812, 'Aerospace and defence'], [3728, 'Aerospace and defence'], [3711, 'Vehicles'], [3569, 'Machinery'], [1311, 'Oil and gas'], [1221, 'Mining'],
      [4911, 'Utilities'], [4923, 'Utilities'], [4953, 'Utilities'], [6022, 'Banks'], [6798, 'Property'], [8731, 'Research'], [8742, 'Business services'],
      [4833, 'Media'], [4899, 'Telecoms'], [2911, 'Oil and gas'], [2950, 'Materials'], [3312, 'Materials'],
    ];
    expect(cases.map(([code]) => [code, kindBySlug(kindOfCode(code))?.label])).toEqual(cases);
  });

  it('is none for a shell, for no code, and for a code no group is true of', () => {
    // Rubber shoes, mobile homes, cosmetics, hand tools, watches and fishing: each sits inside a stretch whose word is wrong for it.
    expect([6770, 9995, 0, null, undefined, 3021, 2451, 2844, 3420, 3873, 900].map((code) => kindOfCode(code))).toEqual(Array(11).fill(null));
  });

  it('has its own icon and says which it is to a screen reader', () => {
    expect(kindMark('medicines')).toMatchObject({ short: 'Medicines', long: 'Industry: Medicines' });
    expect(kindMark(null)).toBeUndefined();
    const all = Array.from({ length: 10_000 }, (_, code) => kindOfCode(code)).filter((slug) => slug !== null);
    const icons = new Map(all.map((slug) => [slug, kindMark(slug)!.icon]));
    expect(icons.size).toBe(30);
    expect(new Set(icons.values()).size).toBe(30);
  });
});
