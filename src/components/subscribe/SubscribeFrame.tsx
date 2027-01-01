import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { Sentences } from '@/components/Sentences';
import { BRAND_NAME } from '@/lib/brand';

/** The mark and the name, the way to the front page. */
export function SubscribeMark() {
  return (
    <header>
      <Link href="/welcome" className="inline-flex min-h-11 items-center gap-[8px]">
        <BrandLogo size={32} />
        <span className="text-title font-bold leading-[1.15] tracking-[-0.01em] text-ink">{BRAND_NAME}</span>
      </Link>
    </header>
  );
}

/**
 * One column for every screen of the sign-up, 12px apart, with the research line at its foot. The three questions go
 * without the mark (circle-subscribe-v3.html). `wide` is the opening on a laptop, which lays out its own two columns.
 */
export function SubscribeFrame({ mark = true, wide = false, children }: { mark?: boolean; wide?: boolean; children: ReactNode }) {
  return (
    <div data-follows-text className={`mx-auto flex w-full max-w-md flex-col gap-[12px] ${wide ? 'xl:max-w-[960px]' : ''}`}>
      {mark ? <SubscribeMark /> : null}
      {children}
      <p className="text-xs text-ink-3">
        <Sentences plain headline="Research only - not financial advice." lines={[`${BRAND_NAME} never trades for you.`]} />
      </p>
    </div>
  );
}
