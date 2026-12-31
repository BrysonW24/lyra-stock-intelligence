'use client';

import type { ReactNode } from 'react';
import { Segmented } from '@/components/ScreenKitForms';
import { useKeptChoice } from '@/components/use-kept-choice';

/** Deals, Private, Governments: one at a time. The panels come ready drawn, so no facts are sent twice. */
export function PartTabs({ label, tabs }: { label: string; tabs: readonly { name: string; panel: ReactNode }[] }) {
  // Kept with the page's place in history, under the block's own name, so Back from a company's page finds the tab
  // left. A kept tab the block no longer has is ignored.
  const [open, setOpen] = useKeptChoice<string>(`part.${label}`, tabs[0]?.name ?? '', (kept) => tabs.find(({ name }) => name === kept)?.name);
  return (
    <div className="grid gap-[12px]">
      <Segmented label={label} value={open} onChange={setOpen} options={tabs.map(({ name }) => ({ value: name, label: name }))} />
      {tabs.map(({ name, panel }) => <div key={name} hidden={name !== open}>{panel}</div>)}
    </div>
  );
}
