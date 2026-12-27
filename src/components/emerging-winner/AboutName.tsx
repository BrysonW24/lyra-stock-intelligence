import { ArrowUpRight } from 'lucide-react';
import { ICON, ListCard, NOTICE_LINK, PlainRow } from '@/components/ScreenKit';
import { themeIcon } from '@/components/themes/theme-icons';
import type { EWAbout, EWTheme } from '@/lib/emerging-winner/types';

/**
 * What an opened name's company does and where it is listed, each with its source, then the theme it is in
 * (explore-emerging-winners-b-v3.html). The words are ones Lyra already stores: with none for a name there is no card.
 */
export function AboutName({ about, theme }: { about?: EWAbout | 'unread' | null; theme?: EWTheme }) {
  if (!about) return null;
  return (
    <ListCard title="What it does">
      <li className="border-b border-line pb-[12px] last:border-b-0">
        {about === 'unread' ? (
          <p className="text-sub text-ink-2">Data unavailable just now.</p>
        ) : (
          <>
            <p className="break-words text-body text-ink">{about.text}</p>
            {about.listed ? <p className="mt-[4px] text-small text-ink-3">{about.listed}</p> : null}
            <p className={`text-small text-ink-3${about.listed ? '' : ' mt-[4px]'}`}>
              {about.href ? (
                <a href={about.href} target="_blank" rel="noopener noreferrer" className={NOTICE_LINK}>
                  {about.source}
                  <ArrowUpRight aria-hidden size={12} strokeWidth={ICON.stroke} className="ml-[2px] inline align-[-1px]" />
                </a>
              ) : (
                about.source
              )}
            </p>
          </>
        )}
      </li>
      {theme ? <PlainRow name={theme.name} second="The Lyra theme it is in" icon={themeIcon(theme.slug)} group="research" chevron href={`/themes/${theme.slug}`} /> : null}
    </ListCard>
  );
}
