import { describe, it, expect } from 'vitest';
import {
  scoreCompany,
  scoreThemeCompanies,
  bucketSmallCaps,
  getThemes,
  leadingThemes,
  getNodesForTheme,
  getNode,
  getThemeCompanies,
  getSmallCapCompanies,
  getCapitalEvents,
  capitalAmount,
  capitalEventSource,
  capitalEventWords,
  crowdingWord,
  newsWord,
  type CapitalEvent,
  type ThemeCompany,
} from '@/lib/world-radar';

/**
 * The World Radar opportunity scorer + discovery buckets feed the Small Caps flagship and the
 * theme dossiers. It was untested; these pin the scoring shape, the risk-penalty behaviour, and the
 * bucketing invariants so the small-caps surface can't silently drift.
 */

const base: ThemeCompany = {
  symbol: 'TEST',
  name: 'Test Co',
  theme: 'agi-infrastructure',
  nodes: getNodesForTheme('agi-infrastructure')[0] ? [getNodesForTheme('agi-infrastructure')[0].id] : [],
  sizeBucket: 'small',
  exposure: 'direct',
  whyItMatters: 'x',
  evidence: 70,
  evidenceSummary: 'x',
  financialQuality: 70,
  liquidity: 60,
  crowding: 30,
  hypeRisk: 20,
  dilutionRisk: 10,
  risks: [],
};

describe('scoreCompany', () => {
  it('returns a bounded 0-100 total with a research-only action', () => {
    const s = scoreCompany(base, 60);
    expect(s.total).toBeGreaterThanOrEqual(0);
    expect(s.total).toBeLessThanOrEqual(100);
    expect(['Research', 'Watch', 'Monitor', 'Review risk']).toContain(s.action);
  });

  it('counts money going in only from an agreed deal', () => {
    const deal = (type: string) => [{ ...getCapitalEvents()[0]!, symbol: base.symbol, type }] as CapitalEvent[];
    const none = scoreCompany(base, 60, []).capitalFlow;
    for (const type of ['contract', 'grant', 'loan']) expect(scoreCompany(base, 60, deal(type)).capitalFlow, type).toBe(Math.min(100, none + 12));
    for (const type of ['contract-notice', 'proposed-grant', 'conditional-loan']) expect(scoreCompany(base, 60, deal(type)), type).toEqual(scoreCompany(base, 60, []));
  });

  it('flags high hype/dilution as avoid + review risk', () => {
    const risky = scoreCompany({ ...base, hypeRisk: 85 }, 50);
    expect(risky.state).toBe('Avoid - hype/dilution risk');
    expect(risky.action).toBe('Review risk');
  });

  it('penalises crowding/hype/dilution (higher risk -> lower total)', () => {
    const clean = scoreCompany({ ...base, crowding: 10, hypeRisk: 10, dilutionRisk: 10 }, 60);
    const crowded = scoreCompany({ ...base, crowding: 90, hypeRisk: 60, dilutionRisk: 60 }, 60);
    expect(crowded.total).toBeLessThan(clean.total);
  });

  it('rewards direct exposure over second-order', () => {
    const direct = scoreCompany({ ...base, exposure: 'direct' }, 60);
    const secondOrder = scoreCompany({ ...base, exposure: 'second-order' }, 60);
    expect(direct.themeFit).toBeGreaterThan(secondOrder.themeFit);
  });

  it('treats a missing momentum as neutral 50', () => {
    const s = scoreCompany(base, undefined);
    expect(s.momentum).toBe(50);
  });
});

describe('scoreThemeCompanies + bucketSmallCaps', () => {
  it('ranks companies best-first', () => {
    const scored = scoreThemeCompanies('agi-infrastructure', {});
    for (let i = 1; i < scored.length; i++) {
      expect(scored[i - 1].score.total).toBeGreaterThanOrEqual(scored[i].score.total);
    }
  });

  it('buckets every company exactly once (no dup, no drop)', () => {
    const scored = scoreThemeCompanies(undefined, {});
    const buckets = bucketSmallCaps(scored);
    const placed = buckets.flatMap((b) => b.items.map((c) => c.symbol));
    expect(placed.length).toBe(scored.length);
    expect(new Set(placed).size).toBe(placed.length); // no company in two buckets
  });
});

describe('data integrity', () => {
  it('every small-cap company references a real theme', () => {
    const themeSlugs = new Set(getThemes().map((t) => t.slug));
    for (const c of getSmallCapCompanies()) {
      expect(themeSlugs.has(c.theme)).toBe(true);
    }
  });

  it('every company node id resolves to a real supply-chain node (cross-theme links allowed)', () => {
    // A company may touch nodes in OTHER themes (NVDA sits in agi-infrastructure but is also a
    // semiconductor designer) - that cross-theme web is the value-chain linkage, not a bug. So the
    // invariant is that every node id resolves GLOBALLY, not that it lives in the company's theme.
    for (const c of getThemeCompanies()) {
      for (const nodeId of c.nodes) {
        expect(getNode(nodeId), `${c.symbol} -> ${nodeId}`).toBeDefined();
      }
    }
  });
});

describe('raises and loans read as what they are', () => {
  const events = getCapitalEvents();
  it('writes the four company raises as raised, never as the company investing the money', () => {
    const ids = ['ce-2025-09-figure-series-c', 'ce-2024-04-rubrik-ipo', 'ce-2025-09-psiquantum-series-e', 'ce-2025-09-quantinuum-raise'];
    const raises = events.filter((event) => ids.includes(event.id));
    expect(raises.map((event) => event.id).sort()).toEqual([...ids].sort());
    for (const event of raises) {
      expect(event.type).toBe('raise');
      expect(capitalEventWords(event)).toBe('raised');
    }
    expect(capitalAmount(raises.find((event) => event.id === 'ce-2025-09-figure-series-c')?.amountUsdM)).toBe('US$1B');
  });

  it('lists each DOE loan once, in the copy that names the borrower', () => {
    expect(events.some((event) => ['ce-2024-10-lac-doe-loan', 'ce-2024-12-novonix-doe-loan'].includes(event.id))).toBe(false);
    expect(events.find((event) => event.id === 'ce-2024-10-lithium-americas-doe-atvm-loan')?.beneficiary).toBe('Lithium Americas');
    expect(events.find((event) => event.id === 'ce-2024-12-novonix-doe-graphite-loan')?.beneficiary).toBe('Novonix');
    expect(events.filter((event) => event.symbol === 'LAC' && event.actor === 'US Department of Energy')).toHaveLength(1);
    expect(events.filter((event) => event.symbol === 'NVX' && event.actor === 'US Department of Energy')).toHaveLength(1);
  });
});

describe('capital news happened when, and to whom, the row says', () => {
  const events = getCapitalEvents();
  it('links every event to a publication', () => {
    expect(events.length).toBeGreaterThan(0);
    for (const { id, sourceUrl } of events) expect(sourceUrl, id).toMatch(/^https:\/\/\S+$/);
  });
  it('lists no deal twice in one theme', () => {
    const deals = events.map(({ theme, date, actor, symbol, node }) => [theme, date, actor.toLowerCase(), symbol ?? node].join(' '));
    expect(new Set(deals).size).toBe(deals.length);
    expect(events.filter(({ theme, date }) => theme === 'semiconductors' && date === '2025-05-21').map(({ beneficiary }) => beneficiary)).toEqual(['Navitas Semiconductor']);
  });
  it('dates an old award by its own day, and names the body that made it', () => {
    const one = (symbol: string) => events.filter((event) => event.symbol === symbol).map(({ actor, date, amountUsdM }) => [actor, date, amountUsdM]);
    expect(one('RKLB')).toEqual([['US Space Development Agency', '2024-01-08', 515]]);
    expect(one('RDW')).toEqual([['US Air Force Research Laboratory', '2024-12-10', 45]]);
    expect(one('LEU')).toEqual([['US Department of Energy', '2025-06-20', 110]]);
  });
  it('puts the enrichment money on the day it was awarded, not on the day four companies could start to bid', () => {
    const fuel = events.filter(({ actor, node, symbol }) => actor === 'US Department of Energy' && node === 'nuc-enrichment-fuel' && !symbol);
    expect(fuel.map(({ date, amountUsdM }) => [date, capitalAmount(amountUsdM)])).toEqual([['2026-01-05', 'US$2.7B'], ['2024-10-17', null]]);
  });
  it('gives what a purchase cost when it finished, and no total where the filing gives none', () => {
    const paid = (id: string) => capitalAmount(events.find((event) => event.id === id)!.amountUsdM);
    expect(paid('ce-2026-03-google-wiz-completed')).toBe('US$29.5B');
    expect(paid('ce-2026-02-panw-cyberark-completed')).toBe('US$21.1B');
    expect(paid('ce-2025-07-synopsys-ansys-close')).toBe('US$34.9B');
    expect(paid('ce-2025-09-ionq-oxford-ionics')).toBeNull();
  });
  it('never writes a notice as a contract, a conditional loan as money paid, or shares bought as a supply deal', () => {
    const title = (symbol: string) => events.filter((event) => event.symbol === symbol && event.sourceUrl).map((event) => [capitalAmount(event.amountUsdM), capitalEventWords(event)]);
    expect(title('OKLO')).toEqual([[null, 'notice of a contract with Oklo']]);
    expect(title('UUUU')).toEqual([['US$725M', 'conditional loan to Energy Fuels']]);
    expect(title('MP')).toEqual([['US$400M', 'investment in MP Materials']]);
    expect(title('ASTS')).toEqual([['US$100M', 'commitment to AST SpaceMobile']]);
    expect(title('SKYT')).toEqual([['US$16M', 'proposed grant to SkyWater Technology']]);
    expect(title('NVX')).toEqual([['US$754.8M', 'conditional loan to Novonix']]);
    expect(title('LAC')).toEqual([['US$2.3B', 'loan to Lithium Americas']]);
    expect(title('LTBR')).toEqual([[null, 'partnership with Lightbridge']]);
  });
});

describe('capital news in plain words', () => {
  const [event] = getCapitalEvents();
  it('names the kind of deal and who the money went to, never the spender twice', () => {
    expect(capitalEventWords({ ...event, type: 'grant', actor: 'US Department of Energy', beneficiary: 'Energy Fuels' })).toBe('grant to Energy Fuels');
    expect(capitalEventWords({ ...event, type: 'offtake', actor: 'Apple', beneficiary: undefined })).toBe('supply deal');
    expect(capitalEventWords({ ...event, type: 'expansion', actor: 'TSMC', beneficiary: 'TSMC' })).toBe('expansion');
    expect(capitalEventWords({ ...event, type: 'ppa', actor: 'Microsoft', beneficiary: 'Constellation Energy' })).toBe('power purchase agreement with Constellation Energy');
    // A kind the list does not know keeps its own name, in words.
    expect(capitalEventWords({ ...event, type: 'joint-venture', actor: 'A', beneficiary: 'B' })).toBe('joint venture');
  });

  it('writes a date inside a source as a day, and leaves any other source as it is', () => {
    expect(capitalEventSource({ ...event, sourceName: 'Furukawa Electric press release (2026-06-15) / World Nuclear News' })).toBe('Furukawa Electric press release (15 Jun 2026) / World Nuclear News');
    expect(capitalEventSource({ ...event, sourceName: 'Company 8-K' })).toBe('Company 8-K');
  });

  it('gives every kind of event in the research its own words', () => {
    for (const e of getCapitalEvents()) expect(capitalEventWords({ ...e, beneficiary: undefined })).not.toMatch(/^(ma|ppa|capex|offtake)$/);
  });
});

describe('an opened theme in words', () => {
  it('reads Crowding as Low at 40 or under and High at 70 or over, the cut points the company scoring uses', () => {
    expect([0, 40, 41, 69, 70, 100].map(crowdingWord)).toEqual(['Low', 'Low', 'Medium', 'Medium', 'High', 'High']);
  });

  it('reads News as Quiet at 40 or under and Rising at 70 or over', () => {
    expect([0, 40, 41, 69, 70, 100].map(newsWord)).toEqual(['Quiet', 'Quiet', 'Steady', 'Steady', 'Rising', 'Rising']);
  });

  it('writes an amount the same way on the theme list and an opened theme', () => {
    expect([350, 350.5, 1500, 2000].map(capitalAmount)).toEqual(['US$350M', 'US$350.5M', 'US$1.5B', 'US$2B']);
    expect(capitalAmount(undefined)).toBeNull();
  });
});

describe('leadingThemes', () => {
  const [base] = getThemes();
  const theme = (name: string, confidence: number) => ({ ...base, name, confidence });

  it('is the theme World Radar opens on, by its Highest score', () => {
    const top = [...getThemes()].sort((a, b) => b.confidence - a.confidence)[0];
    expect(leadingThemes()[0]).toBe(top.name.replace(' & ', ' and '));
  });

  it('gives every theme that shares the top score, and none for an empty list', () => {
    expect(leadingThemes([theme('Power Grid', 85), theme('Cybersecurity', 82), theme('Defence & Drones', 85)])).toEqual(['Power Grid', 'Defence and Drones']);
    expect(leadingThemes([])).toEqual([]);
  });
});
