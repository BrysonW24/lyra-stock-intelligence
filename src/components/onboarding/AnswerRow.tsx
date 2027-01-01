'use client';

import type { ReactNode } from 'react';
import { Check, type LucideIcon } from 'lucide-react';
import { IconTile } from '@/components/ScreenKit';

/** A tap goes straight to a new screen. Use buttons so arrowing through radio
 * options never moves a keyboard user on before they confirm their choice. */
export function AnswerRow({ name, second, icon, picture, picked, onClick }: {
  name: string;
  second?: string;
  icon?: LucideIcon;
  /** In place of the icon tile. */
  picture?: ReactNode;
  picked: boolean;
  onClick: () => void;
}) {
  return (
    <li className="border-b border-line last:border-none">
      <button type="button" data-name-row aria-pressed={picked} onClick={onClick}
        className={`flex min-h-[56px] w-full items-center gap-[12px] px-[16px] py-[8px] text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue ${picked ? 'bg-blue-tint' : 'hover:bg-well'}`}>
        {picture ?? (icon && <IconTile icon={icon} row />)}
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink">{name}</span>
          {second && <span className="block text-xs text-ink-3">{second}</span>}
        </span>
        {/* The kit's pick mark (ChoiceList mark="pick"): 24px, a 1.5px ring, the tick at 14px. */}
        <span aria-hidden className={`grid h-[24px] w-[24px] shrink-0 place-items-center rounded-full border-[1.5px] ${picked ? 'border-blue bg-blue text-white' : 'border-line-strong bg-panel'}`}>
          {picked && <Check aria-hidden size={14} strokeWidth={3} />}
        </span>
      </button>
    </li>
  );
}
