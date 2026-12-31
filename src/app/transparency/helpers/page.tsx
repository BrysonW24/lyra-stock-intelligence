import type { Metadata } from 'next';
import { ListCard } from '@/components/ScreenKit';
import { OpeningRow } from '@/components/ScreenKitForms';
import { CardPage, CardSource, RuleRow } from '@/components/transparency/CardRows';
import { helperName, neverGivenWords, toolNote, toolWords } from '@/components/transparency/cardWords';
import { AGENT_TOOL_MATRIX, FORBIDDEN_TOOLS, WIRED_AI_AGENT_NAMES, type AiAgentName } from '@/lib/ai/policy';

export const metadata: Metadata = {
  title: 'What each helper can use',
  description: "What each of Lyra's AI helpers is allowed to use, and what no helper is ever given.",
};

/** The helper a reader talks to: its card is open, and the rest are one tap down. */
const FIRST = 'portfolio_assistant';

/** A helper's tools in plain words, each with a tick. */
const toolRows = (agent: AiAgentName) => AGENT_TOOL_MATRIX[agent].map((tool) => <RuleRow key={tool} text={toolWords(tool)} second={toolNote(agent, tool)} allowed />);

/**
 * What each helper can use, as transparency-v3.html draws it: Ask's card, the other helpers in the same shape behind one
 * row, then the tools no helper may have. Read from the policy that enforces the grants, the same
 * lists the system card carries. Only helpers that do work today are listed: one the policy declares
 * but nothing calls (the alert writer) is not shown as a helper Lyra has.
 */
export default function HelpersPage() {
  const rest = WIRED_AI_AGENT_NAMES.filter((agent) => agent !== FIRST);
  return (
    <CardPage title="What each helper can use" sub="Each gets only what its job needs" backHref="/transparency/rules">
      <ListCard title={helperName(FIRST)}>{toolRows(FIRST)}</ListCard>
      <ListCard label="The other helpers">
        <OpeningRow name={`${rest.length} more helpers`} chevron="right">
          <div className="grid gap-[12px]">
            {rest.map((agent) => (
              <section key={agent} aria-label={helperName(agent)}>
                <h2 className="pb-[4px] text-body font-[650] text-ink">{helperName(agent)}</h2>
                <ul>{toolRows(agent)}</ul>
              </section>
            ))}
          </div>
        </OpeningRow>
      </ListCard>
      <ListCard title="Never given to any helper">
        {FORBIDDEN_TOOLS.map((tool) => (
          <RuleRow key={tool} text={neverGivenWords(tool)} allowed={false} />
        ))}
      </ListCard>
      <CardSource href="/transparency" />
    </CardPage>
  );
}
