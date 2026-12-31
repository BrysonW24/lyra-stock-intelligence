import { useRef } from 'react';
import { TextAction } from '@/components/ScreenKit';

/**
 * One more try, under the line that says a list's prices could not be read. Nothing without `again`, which a list has
 * only after a failed read. The button goes away while it reads, so focus moves to the card or page it was in: a
 * keyboard or a screen reader is not sent back to the top.
 */
export function RetryPrices({ again }: { again?: () => void }) {
  const place = useRef<HTMLDivElement>(null);
  if (!again) return null;
  const retry = () => {
    const around = place.current?.closest<HTMLElement>('section, main') ?? place.current?.parentElement;
    if (around) {
      if (!around.hasAttribute('tabindex')) around.tabIndex = -1;
      around.focus({ preventScroll: true });
    }
    again();
  };
  return (
    <div ref={place}>
      <TextAction label="Try again" ariaLabel="Try again to read the prices" onClick={retry} />
    </div>
  );
}
