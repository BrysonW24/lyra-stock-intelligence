'use client';

import { FactorMeters } from '@/components/ScreenKitCards';
import { HelpDrawer, type HelpTerm } from '@/components/education/HelpDrawer';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { crowdingWord, newsWord, type Theme } from '@/lib/world-radar';

/**
 * What each stage word means, in the words the page shows under a theme's name (Early, Scaling, Mature).
 * The research's own word for the stage is one tap deeper, under More about the idea.
 */
const THEME_STAGES: HelpTerm[] = [
  { term: 'Early', what: 'The theme is taking shape: the first signs of adoption or investment are visible, and evidence is still limited.' },
  { term: 'Scaling', what: 'Evidence of adoption and investment is building.' },
  { term: 'Mature', what: 'Many investors already favour the theme, leaving it more exposed if sentiment turns.' },
  { term: 'Bubble risk', what: 'Expectations may have run ahead of the evidence.' },
  { term: 'Cooling', what: 'Interest and investment are slowing.' },
];

/** What each score means, one sentence each. On the theme list's head until its render left the "?" off; here they sit by the six readings. */
const TERMS: HelpTerm[] = [
  { term: 'Confidence', what: 'How convincing the written case for a theme was, and the figure Highest score sorts the themes by.' },
  { term: 'Price momentum', what: 'How strongly prices and participation were building across the companies.' },
  { term: 'Capital going in', what: 'How much money was moving into the theme through funds, investment and deals.' },
  { term: 'Policy support', what: 'How much government funding or regulation helped the theme.' },
  { term: 'Room for small companies', what: 'How much of the opportunity was still open to smaller companies.', moduleId: 'market-cap' },
  { term: 'Crowding', what: 'How widely the same view was shared: Low at 40 or under, High at 70 or over, and Least crowded puts the lowest first.' },
  { term: 'News', what: 'How fast coverage of the theme was growing: Quiet at 40 or under, Rising at 70 or over.' },
  { term: 'Stage', what: 'Where the theme was in its development when the research was written.' },
  ...THEME_STAGES,
  { term: 'Bottlenecks', what: 'Inputs or suppliers that are hard to replace and could slow down the whole supply chain.' },
];

/** How a theme scores: its six readings, one bar each, on its own page and beside the list of themes on a laptop. */
export function ThemeScores({ theme }: { theme: Theme }) {
  const readings: { label: string; value: number; word?: string }[] = [
    { label: 'Price momentum', value: theme.momentum },
    { label: 'Capital going in', value: theme.capitalFlow },
    { label: 'Policy support', value: theme.policySupport },
    { label: 'Room for small companies', value: theme.smallCapOpportunity },
    { label: 'Crowding', value: theme.crowdingRisk, word: crowdingWord(theme.crowdingRisk) },
    { label: 'News', value: theme.newsVelocity, word: newsWord(theme.newsVelocity) },
  ];
  // The render's card (.fac): each reading's name with its figure beside it, and a bar under them, one to a row.
  return (
    <section aria-label="How it scores" className="terminal-panel rounded-panel">
      <div className="flex items-center justify-between gap-3 px-[16px] pt-[12px]">
        <h2 className="text-body font-[650] text-ink">How it scores</h2>
        <HelpDrawer title="What the scores mean" ariaLabel="What the theme scores mean" terms={TERMS}
          intro={`These research scores run from 0 to 100 and were written up to ${RESEARCH_AS_OF}.`}
          footnote="Only the momentum part of a company score comes from the scanner." />
      </div>
      {/* Crowding and News read in words, as drawn; the bar keeps the level, in the kit's one colour, so Crowding is not drawn as a score. */}
      <FactorMeters label="The six readings" factors={readings.map(({ label, value, word }) => ({ name: label, reading: word ?? String(value), share: value / 100 }))} />
      <p className="px-[16px] pb-[12px] text-xs text-ink-3">{`Research scores, written ${RESEARCH_AS_OF}`}</p>
    </section>
  );
}
