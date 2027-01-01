'use client';

import Link from 'next/link';
import { IconTile } from '@/components/ScreenKit';
import { WAY_PAGES } from '@/lib/nav-pages';

/** The full guides as tiles on Guides, the same eight pages Explore lists under Learn. */
export function WaysCard() {
  return (
    <section aria-label="Ways to invest and borrow" className="terminal-panel rounded-panel">
      <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Ways to invest and borrow</h2>
      <ul className="grid grid-cols-2 gap-[8px] px-[16px] pb-[16px] pt-[8px] xl:grid-cols-4">
        {WAY_PAGES.map((page) => (
          <li key={page.href} className="flex min-w-0">
            <Link href={page.href} className="flex min-h-[60px] w-full min-w-0 items-center gap-[10px] rounded-control border border-line p-[8px] transition hover:border-line-strong max-[374px]:flex-col max-[374px]:items-start">
              <IconTile icon={page.icon} group="learn" row />
              <span className="min-w-0 max-w-full">
                <span className="block break-words text-sub font-semibold leading-[1.25] text-ink">{page.label}</span>
                <span className="block text-small leading-[1.3] text-ink-3">{page.gloss}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
