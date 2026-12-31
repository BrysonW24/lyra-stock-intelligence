import { fixed, nearest, SCALE } from './practice-decimal';

export interface PracticeLot {
  id: string;
  entry_time: string | null;
  quantity: number;
  fees: number | null;
}

export interface PracticeSalePiece {
  id: string;
  sold: number;
  remaining: number;
  soldFee: number;
  remainingFee: number;
}

/** Plan a sale without mutating the account. Input lots are already split-adjusted. */
export function planPracticeSale(lots: readonly PracticeLot[], quantity: number): PracticeSalePiece[] | null {
  if (!Number.isFinite(quantity) || quantity <= 0 || !lots.every((lot) =>
    lot.id.length > 0 && Number.isFinite(lot.quantity) && lot.quantity > 0 &&
    (lot.fees === null || (Number.isFinite(lot.fees) && lot.fees >= 0)) &&
    (lot.entry_time === null || Number.isFinite(Date.parse(lot.entry_time))))) return null;
  if (new Set(lots.map((lot) => lot.id)).size !== lots.length) return null;
  const total = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  if (!Number.isFinite(total) || quantity > total) return null;
  const ordered = [...lots].sort((a, b) => {
    const at = a.entry_time === null ? Infinity : Date.parse(a.entry_time);
    const bt = b.entry_time === null ? Infinity : Date.parse(b.entry_time);
    return at - bt || a.id.localeCompare(b.id);
  });
  const pieces: PracticeSalePiece[] = [];
  let needed = quantity;
  for (const lot of ordered) {
    if (needed <= 0) break;
    const sold = Math.min(needed, lot.quantity);
    const remaining = lot.quantity - sold;
    const fee = lot.fees ?? 0;
    const soldFee = remaining === 0 ? fee : fee * (sold / lot.quantity);
    pieces.push({ id: lot.id, sold, remaining, soldFee, remainingFee: fee - soldFee });
    needed -= sold;
  }
  return needed > 1e-10 ? null : pieces;
}

/** Allocate one commission and the net amount cumulatively, so a rounded
 * fraction of a cent cannot be lost or counted again on the next purchase. */
export function pricePracticeSale(
  rows: readonly { id: string; sold: number; originalSold: number; originalQuantity: number; originalPrice: number; entryFee: number; conversion: number }[],
  quantity: number, price: number, commission: number,
) {
  let sold = 0n;
  let charged = 0n;
  let balance = 0n;
  let netCents = 0n;
  const money = (v: number) => nearest(fixed(v) * 100n, SCALE);
  const commissionCents = money(commission);
  const pieces = rows.map((row) => {
    const raw = fixed(row.originalSold);
    const buyFee = nearest(money(row.entryFee) * raw, fixed(row.originalQuantity));
    const units = fixed(row.sold);
    sold += units;
    const cumulativeFee = nearest(commissionCents * sold, fixed(quantity));
    const saleFee = cumulativeFee - charged;
    charged = cumulativeFee;
    balance += 100n * (fixed(price) * units - fixed(row.originalPrice) * raw)
      - (buyFee + saleFee + money(row.conversion)) * SCALE * SCALE;
    const cumulativeNet = nearest(balance, SCALE * SCALE);
    const pnl = cumulativeNet - netCents;
    netCents = cumulativeNet;
    return { id: row.id, sold_original: row.originalSold, sold: row.sold,
      purchase_fee: Number(buyFee) / 100, sale_fee: Number(saleFee) / 100, pnl: Number(pnl) / 100 };
  });
  if (sold !== fixed(quantity) || charged !== commissionCents || !Number.isSafeInteger(Number(netCents))) return null;
  return { pieces, net: Number(netCents) / 100 };
}
