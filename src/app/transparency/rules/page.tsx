import type { Metadata } from 'next';
import { HeadlineFigure, ListCard, Notice } from '@/components/ScreenKit';
import { CheckDots } from '@/components/ScreenKitCharts';
import { OpeningRow } from '@/components/ScreenKitForms';
import { CARD_COLUMNS, CARD_SIDE, CardPage, CardSource, ChecksNotRun, LinkRow, MeasureRow, RuleRow } from '@/components/transparency/CardRows';
import { checkedAt, failingHeadline, mayLines, measuresOf, neverLines, passCount, passWords, type Measure } from '@/components/transparency/cardWords';
import { readCard } from '@/components/transparency/readCard';
import { WIRED_AI_AGENT_NAMES } from '@/lib/ai/policy';
import { renderSystemCardMarkdown } from '@/lib/ai/system-card';

export const metadata: Metadata = {
  title: "Rules and checks for Lyra's AI",
  description:
    "Lyra's AI system card: what the AI may and may never do, its guardrails, what each helper can use, and checks run as the page opens.",
};

// Runs the eval gates (no network) so the card reflects the current state.
export const dynamic = 'force-dynamic';

const CHECKS = 'Checks, run as this page opened';

/** The answer first: how many checks pass, a dot a check, then the two that matter most and the way to all six. */
function ChecksCard({ measures }: { measures: Measure[] }) {
  const count = passCount(measures);
  const [safety, quality] = measures;
  return (
    <section aria-label={CHECKS} className="terminal-panel rounded-panel px-[16px]">
      <div className="pb-[8px] pt-[16px]">
        <HeadlineFigure label={CHECKS} value={passWords(count)} />
        <span className="mt-[8px] flex"><CheckDots passed={count.passed} total={count.total} quiet /></span>
      </div>
      <ul>
        {safety ? <MeasureRow measure={safety} brief /> : null}
        {quality ? <MeasureRow measure={quality} brief /> : null}
        <LinkRow name="All six measures" second="One is a score with no pass line" href="/transparency/measures" />
      </ul>
    </section>
  );
}

/**
 * Public AI system card, as transparency-v3.html draws it, one tap down from the map of the AI (/transparency). The card is assembled from code as the page
 * opens, and the same data is served at /api/ai/system-card. Public by design (see middleware
 * PUBLIC_PREFIXES). The checks are run on every load, and a failing one is shown as failing, with a
 * notice at the top. The six measures and the helpers' tools are a page each; the rules in full, the
 * doctrine and the limits are in "The full text". When the checks cannot run, the rules are still here and no result is.
 */
export default function RulesPage() {
  const { rules, card } = readCard();
  const measures = card ? measuresOf(card.evaluations) : [];
  const failing = measures.filter((measure) => measure.ok === false);

  return (
    <CardPage title="Rules and checks" sub="How Lyra's AI works" backHref="/transparency" wide>
      {failing.length > 0 ? (
        <Notice
          kind="caution"
          headline={failingHeadline(failing)}
          lines={['Lyra shows this rather than a green tick.']}
          facts={[`Checked ${checkedAt(new Date())}`]}
        />
      ) : null}
      {card ? null : <ChecksNotRun />}

      <div className={CARD_COLUMNS}>
        <div className={CARD_SIDE}>
          {card ? <ChecksCard measures={measures} /> : null}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-[12px] xl:grid-cols-2 xl:items-start xl:gap-[8px]">
            <ListCard title="The AI may">
              {mayLines(rules).map((line) => (
                <RuleRow key={line} text={line} allowed />
              ))}
            </ListCard>
            <ListCard title="The AI never">
              {neverLines(rules).map((line) => (
                <RuleRow key={line} text={line} allowed={false} />
              ))}
            </ListCard>
          </div>
        </div>

        <div className={CARD_SIDE}>
          <ListCard label="More about the card">
            <LinkRow name="What each helper can use" second={`${WIRED_AI_AGENT_NAMES.length} helpers, each with a short list`} href="/transparency/helpers" />
            <OpeningRow name="Guardrails" second={`${rules.guardrails.guards.length} rules`} chevron="right">
              <p className="text-xs text-ink-3">Guard set v{rules.guardrails.version}</p>
              <p className="font-mono text-xs leading-relaxed">{rules.guardrails.guards.join(', ')}</p>
            </OpeningRow>
            {/* Both of these carry the checks' results, so neither is offered when there are none. */}
            {card ? (
              <>
                <OpeningRow name="The full text" chevron="right">
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-ink-2">{renderSystemCardMarkdown(card)}</pre>
                </OpeningRow>
                <LinkRow name="For machines" second="/api/ai/system-card" href="/api/ai/system-card" plain />
              </>
            ) : null}
          </ListCard>
          <CardSource href="/support" />
        </div>
      </div>
    </CardPage>
  );
}
