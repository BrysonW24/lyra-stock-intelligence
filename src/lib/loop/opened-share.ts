/**
 * One share opened on Test an idea from a link, as the morning message's button does: /test-an-idea?symbol=NVDA. The
 * address is built and read here, so the two ends cannot drift apart. It names a share and nothing else: opening it
 * places no trade, and both taps of a pretend buy stay with the reader.
 */
import { markPrice } from '@/lib/mark-price';
import { priceDayOf } from '@/lib/price-as-of';
import { tradeCurrency } from '@/lib/symbols';
import { readPaperBotStart } from '@/lib/trading/paper-bot-link';
import type { PracticeEvidence } from '@/lib/trading/practice-evidence';
import type { SignalRow } from '@/types/scanner';
import type { LoopSource } from './idea';

const PAGE = '/test-an-idea';

/** The address that opens Test an idea on this share. A name that is not a ticker's shape gives the plain page. */
export function testAnIdeaHref(symbol: string): string {
  const name = readPaperBotStart({ symbol })?.symbol;
  return name ? `${PAGE}?symbol=${encodeURIComponent(name)}` : PAGE;
}

/** The share an address names. Null when it names none, names two, or is not a ticker's shape: the page then opens as it always has. */
export const openedSymbol = (params: { symbol?: string | string[] }): string | null => readPaperBotStart(params)?.symbol ?? null;

export interface OpenedShare {
  symbol: string;
  company?: string;
  price: { value: number; currency: string; /** The move on `source.on`, in percent. Null when it is not known. */ change: number | null; source: LoopSource } | null;
  /** 'none': Lyra has no scan of it, so there is nothing to show. Null: it could not be read just now. */
  evidence: PracticeEvidence | 'none' | null;
}

/** The share as its card shows it, from its row in the scan. A price with no day is left out, as every figure here has one. */
export function openedShare(symbol: string, signal: SignalRow | undefined, evidence: PracticeEvidence | null): OpenedShare {
  if (!signal) return { symbol, price: null, evidence: 'none' };
  const value = markPrice(signal);
  const on = priceDayOf(signal);
  return {
    symbol,
    company: signal.companyName,
    price: value && on ? {
      value,
      currency: tradeCurrency(symbol),
      change: Number.isFinite(signal.priceChange1d) ? signal.priceChange1d : null,
      source: { about: 'Price', source: 'Yahoo Finance', on, ...(signal.priceFinal ? { close: true } : {}) },
    } : null,
    evidence,
  };
}
