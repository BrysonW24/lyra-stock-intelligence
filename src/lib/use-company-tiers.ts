'use client';

import { useEffect, useState } from 'react';
import type { CompanySize, UsdRates } from '@/lib/company-size';

/** The route's limit for one request. */
const BATCH = 40;

/**
 * Each symbol's size band (and its market value in US$ millions) from the weekly reference list, via the
 * `tiers` half of `/api/reference/stocks?symbols=`. Empty until it answers; a name the list does not know
 * is simply absent, never guessed. A long list is asked for in parts and used only once every part has answered:
 * with some of it missing, large companies would be listed as if their size were not known.
 */
export function useCompanyTiers(symbols: readonly string[]): { tiers: Map<string, CompanySize>; usdPer: UsdRates } {
  const [tiers, setTiers] = useState<Map<string, CompanySize>>(new Map());
  const [usdPer, setUsdPer] = useState<UsdRates>({});
  const key = [...new Set(symbols.map((symbol) => symbol.toUpperCase()))].sort().join(',');
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    const asked = key.split(',');
    const parts = Array.from({ length: Math.ceil(asked.length / BATCH) }, (_, i) => asked.slice(i * BATCH, (i + 1) * BATCH).join(','));
    Promise.all(
      parts.map(async (part): Promise<{ tiers?: Record<string, CompanySize>; usdPer?: UsdRates } | null> => {
        const res = await fetch(`/api/reference/stocks?symbols=${encodeURIComponent(part)}`, { signal: controller.signal });
        return res.ok ? res.json() : null;
      }),
    )
      .then((bodies) => {
        if (controller.signal.aborted || bodies.some((body) => !body)) return;
        setTiers(new Map(bodies.flatMap((body) => Object.entries(body?.tiers ?? {}))));
        setUsdPer(Object.assign({}, ...bodies.map((body) => body?.usdPer ?? {})) as UsdRates);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [key]);
  return { tiers, usdPer };
}
