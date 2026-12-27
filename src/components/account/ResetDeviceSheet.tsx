'use client';

import { ShieldCheck, Trash2 } from 'lucide-react';
import { Action, PlainRow } from '@/components/ScreenKit';
import { OpeningRow, Sheet } from '@/components/ScreenKitForms';
import { CLEAR_LOCAL_REMOVES } from '@/lib/account';
import { accountHere } from '@/lib/device-owner';
import { siteHasAccounts } from '@/lib/trading/site-accounts';

/** The button on the lock screen's sheet, and the end of the link that opens it. */
export const RESET_DEVICE_LABEL = 'Reset this device';

/** The same for everyone: what is on this device goes, whether or not an account has it too. */
const CLEARED = 'The lock, and your holdings, watchlist, plans, notes and settings on this device';

/**
 * What stays, for whoever is here. Being signed in does not put holdings in the account: someone who kept some while
 * looking around, or is part way through setup, has the only copy on this device. So the words promise what was saved
 * to the account, never the holdings themselves. A visitor may have no account, and Solo has none, so neither is promised one.
 */
function keptFor(): string | null {
  if (accountHere() !== null) return 'Your account, and everything saved to it';
  return siteHasAccounts() ? 'Anything saved to a Lyra account' : null;
}

/**
 * The way past a forgotten PIN, as auth-forgot-pin-b-v3.html draws it (frame 11): what is cleared, what is kept, that it
 * cannot be undone, then the button. Opening, closing and reading it clear nothing: only `onReset` does.
 * It offers no copy to download, as Clear this device does: whoever is here has not given the PIN.
 */
export function ResetDeviceSheet({ open, onClose, onReset }: { open: boolean; onClose: () => void; onReset: () => void }) {
  if (!open) return null;
  const kept = keptFor();
  return (
    <Sheet open title={`${RESET_DEVICE_LABEL}?`} onClose={onClose}>
      <ul>
        <PlainRow icon={Trash2} group="practice" name="Cleared" second={CLEARED} />
        {kept ? <PlainRow icon={ShieldCheck} group="discover" name="Kept" second={kept} /> : null}
        <OpeningRow name="See all that is cleared">
          <p>From this browser only:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 leading-snug text-ink">
            {CLEAR_LOCAL_REMOVES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </OpeningRow>
      </ul>
      <div className="mt-3 text-xs text-ink-3">
        <p>It cannot be undone.</p>
        {kept ? null : <p>There is no other copy, unless you saved one.</p>}
      </div>
      <div className="mt-3 grid gap-2">
        <Action wide onClick={onReset}>
          {RESET_DEVICE_LABEL}
        </Action>
        <Action quiet wide onClick={onClose}>
          Cancel
        </Action>
      </div>
    </Sheet>
  );
}
