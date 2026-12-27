import { useEffect, useState } from 'react';
import { z } from 'zod';
import { heldBook, HeldBookSchema, type HeldBook } from '@/lib/held-and-cash';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { readHoldings } from '@/lib/use-solo-quotes';

const Reply = z.object({ ok: z.literal(true), book: HeldBookSchema.nullable(), fx: HeldBookSchema.shape.fx });

async function ask(): Promise<z.infer<typeof Reply> | null> {
  try {
    const response = await fetch('/api/account/held', { cache: 'no-store' });
    return Reply.safeParse(await response.json()).data ?? null;
  } catch {
    return null;
  }
}

async function read(onDevice: boolean): Promise<HeldBook | null> {
  if (!onDevice) return (await ask())?.book ?? null;
  const lots = loadLocalHoldings();
  if (lots.length === 0) return null;
  // Holdings in one currency need no rate, so one that could not be read does not hold them back.
  const [own, sent] = await Promise.all([readHoldings(lots).catch(() => null), ask()]);
  return own ? heldBook(own.rows, sent?.fx ?? null) : null;
}

/**
 * What the reader holds, for a picture beside a setup answer. Null while it is read, with no holdings and when it could
 * not be read: the picture is then left out and the question stands as it is, so a slow read never holds it up.
 */
export function useHeldBook({ wanted, onDevice }: { wanted: boolean; onDevice: boolean }): HeldBook | null {
  const [book, setBook] = useState<HeldBook | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void read(onDevice).then((found) => {
      if (live) setBook(found);
    });
    return () => {
      live = false;
    };
  }, [wanted, onDevice]);
  return book;
}
