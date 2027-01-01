'use client';

import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { ASK_PATH, rememberPage } from '@/components/chat/ask-from';
import { answerReady, onKeptChat } from '@/components/chat/kept-chat';
import { openLauncher } from '@/lib/launcher-events';

const BRAND = 'bg-[image:var(--lyra-brand-gradient)] text-[color:var(--lyra-on-brand)]';

/**
 * Ask, the one item of each bar in Lyra's own colours (ask-way-in-v3.html, A). On a phone it opens the Ask page. On a
 * laptop (`menu` and `rail`) the page being read stays in view and Ask opens as the panel beside it. A dot says an
 * answer came after the reader left the Ask page, and then every bar opens that page, where the answer is. `look` and
 * `word` are the bar's own classes for an item and its label.
 */
export function AskTab({ place, pathname, pageFigures = false, look = '', word }: {
  place: 'bar' | 'menu' | 'rail';
  pathname: string;
  pageFigures?: boolean;
  look?: string;
  word?: string;
}) {
  const ready = useSyncExternalStore(onKeptChat, answerReady, () => false);
  const current = pathname === ASK_PATH;
  const beside = place !== 'bar' && !current && !ready;
  const icon = <Sparkles aria-hidden size={18} strokeWidth={1.75} />;
  // On the tile the dot is smaller and a pixel further out, so it sits on the corner and not on the icon.
  const dot = ready ? <span aria-hidden data-answer-ready className={`absolute rounded-full border-2 border-panel bg-blue-info ${place === 'menu' ? '-right-[4px] -top-[4px] h-[14px] w-[14px]' : '-right-[5px] -top-[4px] h-[12px] w-[12px]'}`} /> : null;
  const className = place === 'menu'
    ? `relative inline-flex min-h-11 shrink-0 items-center gap-[6px] rounded-control px-[14px] text-sub font-semibold max-[1179px]:px-[10px] ${BRAND}`
    : `${look} ${current ? 'font-semibold text-blue-info' : 'text-ink-3'}`;
  const inside = place === 'menu' ? (
    <>
      {icon}
      <span>Ask</span>
      {dot}
    </>
  ) : (
    <>
      {/* 28px in a row of 18px icons. On the phone it takes back 10px (8 above, 2 below), so it takes an icon's room:
          the bar keeps its height, the word stays on the others' line, and 5px of the bar shows above the tile. */}
      <span className={`relative grid h-[28px] w-[28px] shrink-0 place-items-center rounded-control ${place === 'bar' ? '-mb-[2px] -mt-[8px]' : ''} ${BRAND}`}>
        {icon}
        {dot}
      </span>
      <span {...(place === 'bar' ? { 'data-bar-label': 'Ask' } : { 'data-rail-label': '' })} className={word}>Ask</span>
    </>
  );
  if (beside) {
    return (
      <button type="button" data-count="ask-open" aria-label="Ask Lyra" aria-haspopup="dialog" onClick={() => openLauncher('chat')} className={className}>
        {inside}
      </button>
    );
  }
  return (
    <Link
      href={ASK_PATH}
      data-count="ask-open"
      aria-label={ready ? 'Ask Lyra, answer ready' : 'Ask Lyra'}
      aria-current={current ? 'page' : undefined}
      onClick={() => rememberPage(pathname, pageFigures)}
      className={className}
    >
      {inside}
    </Link>
  );
}
