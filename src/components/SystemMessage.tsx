import { User, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { SafeSearch } from '@/components/SafeSearch';

/**
 * The system states as system-states-v3.html draws them: the app's bar at the top, then one card under it with a
 * picture for what happened, one bold line, one small line, one button and at most one quiet link.
 * Nothing red, nothing that moves, nothing that blames the reader.
 *
 * Kept free of data reads, because an error boundary draws it and must not be able to crash itself. The bar's search
 * is the one part that could, so it stands behind its own boundary (SafeSearch).
 */

const BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-[6px] rounded-control bg-[image:var(--lyra-brand-gradient)] px-[16px] text-body font-semibold text-[color:var(--lyra-on-brand)] transition hover:brightness-105';

/** `icon` is for a button that does something here (Try again, Reload). A way to another page has none. */
export type SystemAction = { label: string; icon?: LucideIcon } & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

/** The bar above the card, in the shell's place and size: the mark, the ticker search and the way to the account. */
export function SystemBar() {
  return (
    <header className="border-b border-line bg-panel/80" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="flex h-[64px] items-center gap-[12px] px-[16px]">
        <Link href="/" aria-label="Lyra home" className="-mx-[6px] inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center">
          <BrandLogo size={32} />
        </Link>
        <SafeSearch />
        <Link href="/account" aria-label="Your account" className="ml-auto grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-ink-2 transition hover:text-ink">
          <User aria-hidden size={20} strokeWidth={1.75} />
        </Link>
      </div>
    </header>
  );
}

export function SystemMessage({
  icon: Icon,
  title,
  line,
  action,
  link,
  reference,
}: {
  icon: LucideIcon;
  title: string;
  line: string;
  action: SystemAction;
  /** The quiet link under the button. */
  link?: { label: string; href: string };
  /** A reference shown under the card, only when there is one. */
  reference?: string;
}) {
  const ActionIcon = action.icon;
  const inner = (
    <>
      {ActionIcon ? <ActionIcon aria-hidden size={16} strokeWidth={1.75} /> : null}
      {action.label}
    </>
  );
  return (
    <div className="min-h-screen bg-ground text-ink">
      <SystemBar />
      {/* At the top, where the page would have been, and 560px wide at most. */}
      <main id="main" className="mx-auto grid w-full max-w-[592px] gap-[12px] px-[16px] pb-[24px] pt-[12px]">
        <div className="terminal-panel rounded-panel">
          <div className="grid justify-items-center gap-[12px] px-[16px] py-[32px] text-center">
            <span aria-hidden className="grid h-[36px] w-[36px] place-items-center rounded-control bg-blue-tint text-blue-info">
              <Icon size={20} strokeWidth={1.75} />
            </span>
            <h1 className="text-body font-semibold">{title}</h1>
            <p className="max-w-[26ch] text-xs text-ink-3">{line}</p>
            {action.href ? (
              <Link href={action.href} className={BUTTON}>
                {inner}
              </Link>
            ) : (
              <button type="button" onClick={action.onClick} className={BUTTON}>
                {inner}
              </button>
            )}
            {link ? (
              <Link href={link.href} className="inline-flex min-h-11 items-center text-sub font-medium text-blue-info hover:underline">
                {link.label}
              </Link>
            ) : null}
          </div>
        </div>
        {reference ? <p className="text-xs leading-[1.6] text-ink-3">Reference {reference}</p> : null}
      </main>
    </div>
  );
}
