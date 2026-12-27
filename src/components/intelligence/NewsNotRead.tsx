import { RotateCw } from 'lucide-react';
import { Action, ICON, Notice } from '@/components/ScreenKit';

/**
 * The headlines could not be read: one red notice and Try again, on the feed and on a story alike. A get form drops its
 * action's own query, so what the address held rides along as `fields`.
 */
export function NewsNotRead({ action, fields = {} }: { action: string; fields?: Record<string, string | null> }) {
  return (
    <>
      <Notice kind="trouble" headline="Data unavailable" lines={['Lyra could not read the latest headlines.', 'Nothing is shown in its place.']} />
      <form action={action} method="get">
        {Object.entries(fields).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
        <Action quiet wide type="submit">
          <RotateCw aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
          Try again
        </Action>
      </form>
    </>
  );
}
