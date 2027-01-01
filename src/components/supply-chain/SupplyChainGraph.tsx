'use client';

import { useState } from 'react';
import Link from 'next/link';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { ListCard, SourceLine, TickerRow } from '@/components/ScreenKit';
import { ChartKeys } from '@/components/ScreenKitCharts';
import { Chips, PageHeader } from '@/components/ScreenKitForms';
import { RangeBar } from '@/components/ScreenKitPlan';
import { Sentences } from '@/components/Sentences';
import { useRowCloses } from '@/components/radar/useRowCloses';
import { MoreRelationships, RelationshipCheck } from '@/components/themes/ResearchCheck';
import type { TwoSteps } from '@/lib/findings/supply-records';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { plainThemeName, themeChipLabel } from '@/lib/small-caps-view';
import { getTheme, getThemes, themeTie, type ThemeCompany } from '@/lib/world-radar';
import { asSentence, averageOf, chainHref, chainOf, companiesAtTightest, linkHref, linkPage, readingHref, type ChainLink } from './chain';
import { pricesNotRead, TightestCompanies } from './TightestCompanies';
import { TwoStepsWayIn } from './TwoSteps';
import type { Known } from './two-step-words';

/**
 * What a company at a link does, where the research says, and its tie to its theme in the words the theme page uses. The
 * tie names the theme, as "it" would read as the link. A note on a company from another theme has that theme before it.
 */
function companyLine(company: ThemeCompany, themeSlug: string): string {
  const theme = plainThemeName(getTheme(company.theme)?.name ?? company.theme);
  const tie = themeTie(company, theme);
  return [company.name, company.whatItDoes, company.themeTieNote && company.theme !== themeSlug ? `${theme}: ${tie}` : tie].filter(Boolean).join(' · ');
}

const CARD = 'terminal-panel rounded-panel px-[16px] pb-[12px] pt-[12px]';
const CARD_TITLE = 'text-body font-[650] text-ink';
const CARD_LINE = 'text-xs text-ink-3';

/** The research is written, and when. The prices beside it are not, so they are named once they are on the page. */
const sourceWords = (priced: boolean) => `Written research, ${RESEARCH_AS_OF}, not a live feed${priced ? ' · Prices: Yahoo Finance' : ''}`;

/** The first card's title: the tightest link by name. Two tied at the top are both named, and more are counted. */
function tightestTitle(links: ChainLink[]): string {
  if (links.length > 2) return `${links.length} links tied tightest`;
  return `${links.length === 2 ? 'Tied tightest' : 'Tightest'}: ${links.map((link) => link.node.name).join(', ')}`;
}

/** A link's name and score over its bar. The tightest is in ink and the rest in the first series colour. */
function LinkBar({ link: { node, tightest } }: { link: ChainLink }) {
  return (
    <li>
      <Link href={linkHref(node.id)} className="-mx-[8px] block rounded-control px-[8px] py-[6px] transition hover:bg-well">
        <RangeBar
          bare
          head={{ name: node.name, figure: String(node.bottleneck) }}
          fills={[{ name: node.name, share: node.bottleneck / 100, tone: tightest ? 'ink' : 'own' }]}
          label={tightest ? 'Out of 100, the tightest' : 'Out of 100'}
        />
      </Link>
    </li>
  );
}

/**
 * A theme's supply chain, as explore-supply-chain-v3.html's first frame: the tightest link in the first card's title,
 * a bar for each link from demand down, then the companies at the tightest one, each with its price and its 30 days.
 * They sit side by side on a laptop. A bar opens its link (SupplyChainLink). The thesis and what the words mean sit
 * behind How it works.
 */
export function SupplyChainGraph({ initialSlug }: { initialSlug?: string } = {}) {
  const themes = getThemes();
  const [slug, setSlug] = useState(themes.find((t) => t.slug === initialSlug)?.slug ?? themes[0]?.slug ?? '');
  const theme = themes.find((t) => t.slug === slug) ?? themes[0];
  const chain = theme ? chainOf(theme.slug) : [];
  const companies = theme ? companiesAtTightest(chain, theme.slug) : [];
  const closes = useRowCloses(companies.map(({ symbol }) => symbol));
  if (!theme) return null;

  const tightest = chain.filter((link) => link.tightest);
  const several = tightest.length > 1;
  const pick = (next: string) => {
    setSlug(next);
    // The address follows the chip, so Back from an opened link returns to this theme.
    window.history.replaceState(null, '', chainHref(next));
  };

  return (
    <div className="space-y-[12px]">
      <PageHeader title="Supply chains" sub={plainThemeName(theme.name)} backFallback="/" />
      <Chips oneRow label="Choose a theme" options={themes.map((t) => ({ value: t.slug, label: themeChipLabel(t.slug, t.name) }))} value={theme.slug} onChange={pick} />
      <div className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
        <section aria-label="Links in this chain" className={`${CARD} min-w-0`}>
          <h2 className={CARD_TITLE}>{tightestTitle(tightest)}</h2>
          <p className={`${CARD_LINE} pb-[6px]`}>
            <span className="block">How tight each link is, out of 100, from demand down</span>{' '}
            <span className="block">{`Scored by hand in ${RESEARCH_AS_OF}`}</span>
          </p>
          <ul>
            {chain.map((link) => <LinkBar key={link.node.id} link={link} />)}
          </ul>
          <div className="pt-[6px]">
            <ChartKeys label="Bar colours" keys={[{ name: several ? 'The tightest links' : 'The tightest link', slot: 'ink' }]} />
          </div>
        </section>
        <div className="min-w-0 space-y-[12px]">
          <TightestCompanies title={several ? 'Who sits at those links' : 'Who sits at that link'} companies={companies} closes={closes} />
          <SourceLine source={sourceWords(companies.some(({ symbol }) => closes.rows[symbol]))} href={readingHref(theme.slug)} />
        </div>
      </div>
    </div>
  );
}

/** How a link stands in its chain: the tightest, tied for it, or which link is. */
function standing(link: ChainLink, chain: ChainLink[]): string {
  if (link.tied) return 'Tied tightest in this chain';
  if (link.tightest) return 'The tightest link in this chain';
  const top = chain.filter((each) => each.tightest);
  return `The tightest here: ${top.map((each) => each.node.name).join(', ')}, ${top[0]!.node.bottleneck}`;
}

/**
 * One link opened as its own screen, as explore-supply-chain-v3.html's third frame: how tight it is beside its chain's
 * average, the companies at it with their prices, and what would break it - the chain's falsifier first, then the
 * link's own risks.
 */
export function SupplyChainLink({ id, twoSteps }: { id: string; /** The supplies that meet here, read by the page. */ twoSteps?: { path: TwoSteps; known: Known } }) {
  const page = linkPage(id);
  const closes = useRowCloses(page?.companies.map(({ symbol }) => symbol) ?? []);
  if (!page) return null;
  const { link, chain, theme, companies } = page;
  const score = link.node.bottleneck;
  const average = averageOf(chain);
  const priced = companies.some(({ symbol }) => closes.rows[symbol]);

  return (
    <div className="space-y-[12px]">
      <PageHeader title={link.node.name} sub={`${plainThemeName(theme.name)} · link ${link.place} of ${chain.length} · ${link.tier}`} backFallback={chainHref(theme.slug)} />
      <section aria-label="How tight this link is" className={CARD}>
        <h2 className={CARD_TITLE}>{`${score} out of 100`}</h2>
        <p className={`${CARD_LINE} pb-[12px]`}><span>{standing(link, chain)}</span> · <span>Scored by hand in {RESEARCH_AS_OF}</span></p>
        <div className="grid gap-[12px]">
          <RangeBar bare head={{ name: 'This link', figure: String(score) }} fills={[{ name: 'This link', share: score / 100, tone: 'ink' }]} label="Out of 100" />
          <RangeBar bare head={{ name: 'The chain on average', figure: String(average) }} fills={[{ name: 'The chain on average', share: average / 100, tone: 'own' }]} label="Out of 100" />
        </div>
      </section>
      {twoSteps ? <TwoStepsWayIn link={id} {...twoSteps} /> : null}
      {companies.length > 0 ? (
        <ListCard
          title="Companies at this link"
          sub={(
            <>
              <span className="block">A shared link does not establish a contract between these companies.</span>
              {priced ? <span className="block">Last close, and that day&apos;s move</span> : null}
            </>
          )}
        >
          {/* TickerRow draws its own <li>: a second one around it is invalid nesting and breaks hydration. */}
          {companies.map((company) => {
            const price = closes.rows[company.symbol]?.price;
            return (
              <TickerRow
                key={company.symbol}
                symbol={company.symbol}
                company={companyLine(company, theme.slug)}
                value={price?.value}
                sub={price?.sub}
                subTone={price?.tone ?? 'flat'}
                href={`/tickers/${company.symbol}`}
                prefetch={false}
              />
            );
          })}
        </ListCard>
      ) : null}
      {closes.status === 'failed' ? <p role="status" className={CARD_LINE}>{pricesNotRead(priced)}</p> : null}
      <RetryPrices again={closes.again} />
      <RelationshipCheck id={id} inputs={link.node.commodities} />
      <MoreRelationships id={id} />
      <section aria-label="What would break this" className={CARD}>
        <h2 className={`${CARD_TITLE} pb-[4px]`}>What would break this</h2>
        <p className="text-sub text-ink-2">
          <Sentences headline={theme.falsifier} lines={link.node.risks.map(asSentence)} headlineClassName="text-ink" />
        </p>
      </section>
      <SourceLine source={sourceWords(priced)} href={readingHref(theme.slug)} />
    </div>
  );
}
