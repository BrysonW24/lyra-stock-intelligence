import { ItemRows } from '@/components/ai-system/Detail';
import { Frame } from '@/components/ai-system/Frame';
import { MAP, PARTS_AT, RULES, TESTS_AT } from '@/components/ai-system/groups';
import { ListCard, PlainRow, kitLabelClass } from '@/components/ScreenKit';
import askTest from '@/lib/ai/system-map/ask-test.json';
import { MEASURES } from '@/lib/ai/system-map/limits';
import { MODEL_NAMES } from '@/lib/ai/system-map/parts';
import { writtenDay } from '@/lib/local-day';

export const metadata = { title: "How Lyra's AI is tested" };
export const dynamic = 'force-dynamic';

export default function TestsPage() {
  return (
    <Frame narrow foot={false} title="How it is tested" sub="How Lyra's AI works" backHref={MAP}>
      <ListCard title="Tested today" titleLook="label">
        <PlainRow tall chevron name="On every change" second="Good answers pass, bad ones fail" href="/transparency/parts/watches/tests" />
        <PlainRow tall chevron name="Every week" second="The free models answer made-up questions" href="/transparency/parts/watches/weekly-test" />
        <PlainRow tall chevron name="As you open Rules and checks" second="The safety and quality checks run again" href={RULES} />
      </ListCard>
      <ListCard
        title="Questions passed in Ask's last test"
        titleLook="label"
        foot={[
          `${writtenDay(askTest.day)}, ${askTest.questions} made-up questions.`,
          'Each model was marked on different ones, so this is not a ranking.',
          ...(askTest.since ? [askTest.since] : []),
        ]}
      >
        {askTest.models.map((model) => (
          <PlainRow key={model.id} tall strong chevron name={Object.values(MODEL_NAMES).find((one) => one.id === model.id)!.name} value={`${model.passed} of ${model.marked}`} href={`${PARTS_AT}/models/${model.id}`} />
        ))}
      </ListCard>
      <section aria-label="What nobody can say yet" className="grid gap-[8px]">
        <h2 className={kitLabelClass}>What nobody can say yet</h2>
        {/* The questions alone: each one's own page says what is not built yet. */}
        <ItemRows items={MEASURES.map((one) => ({ ...one, later: undefined }))} at={TESTS_AT} />
      </section>
    </Frame>
  );
}
