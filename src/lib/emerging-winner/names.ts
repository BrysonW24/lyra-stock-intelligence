import { companyLine, groupsBySymbol } from '@/lib/group-names';

/**
 * "Company · industry" for each name the scan list knows, for the Emerging Winner list and a name
 * opened. The rest go by the company's name on file with the SEC, where the run kept it, and the model's own type.
 */
export function emergingNames(
  signals: ReadonlyArray<{ symbol: string; companyName?: string | null }>,
  tickers: ReadonlyArray<{ symbol: string; companyName?: string | null; category?: string | null }>,
): Record<string, string> {
  const groups = groupsBySymbol(tickers);
  const names: Record<string, string> = {};
  for (const { symbol, companyName } of [...signals, ...tickers]) {
    const line = companyLine(companyName !== symbol ? companyName : null, groups[symbol]);
    if (line && !names[symbol]) names[symbol] = line;
  }
  return names;
}
