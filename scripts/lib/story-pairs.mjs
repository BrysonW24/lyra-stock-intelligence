/**
 * How well the copy rule (src/lib/market-story/distinct-reports.ts) tells one story from two, on the 100 made-up pairs in
 * tests/story-pairs.json. A pair is joined when the reader would see one row for it. `group` is the rule itself.
 */
export const TARGET = { precision: 0.95, recall: 0.9 };

const describe = (report) => report;

/** What a reader would see for one pair: its rows, and every address those rows open. */
function seen(group, reports) {
  const rows = group(reports, describe);
  return { rows: rows.length, addresses: rows.flatMap(({ primary, headlineLinks }) => [primary.url, ...headlineLinks.map(({ url }) => url)]) };
}

/** One pair through the rule, in both orders: the order stories arrive in must not change what is shown. */
export function judge(group, { a, b, ...pair }) {
  const [one, other] = [seen(group, [a, b]), seen(group, [b, a])];
  const faults = [];
  if (one.rows !== other.rows) faults.push('the order they arrive in changes what is shown');
  if (one.rows === 0 || other.rows === 0) faults.push('neither report is shown');
  const given = [a.url, b.url];
  if ([...one.addresses, ...other.addresses].some((url) => !given.includes(url))) faults.push('a row opens an address no report gave');
  const joined = Math.min(one.rows, other.rows) === 1;
  if (joined && a.publisher !== b.publisher && given.some((url) => !one.addresses.includes(url) || !other.addresses.includes(url))) faults.push("an outlet's own link is lost");
  return { ...pair, titles: [a.title, b.title], joined, faults };
}

/** Precision: of the pairs joined, how many are one story. Recall: of the pairs that are one story, how many were joined. */
export function score(results) {
  const joined = results.filter((pair) => pair.joined);
  const same = results.filter((pair) => pair.same);
  const right = joined.filter((pair) => pair.same).length;
  return {
    pairs: results.length, same: same.length, joined: joined.length, right,
    precision: joined.length ? right / joined.length : 0,
    recall: same.length ? right / same.length : 0,
    wrong: joined.filter((pair) => !pair.same),
    missed: same.filter((pair) => !pair.joined),
    faulty: results.filter((pair) => pair.faults.length > 0),
  };
}

const percent = (part) => `${Math.round(part * 1000) / 10}%`;
const list = (title, pairs, say) => (pairs.length ? ['', `### ${title}`, '', ...pairs.map((pair) => `- ${pair.id}, ${pair.kind}: ${say(pair)}`)] : []);

/** The run's page. A target that is missed says so on its own line, whatever colour the run is. */
export function report(result) {
  const met = (value, target) => (value >= target ? 'met' : 'NOT MET');
  const titles = (pair) => pair.titles.map((title) => `"${title}"`).join(' / ');
  return [
    '## One story or two: the 100-pair replay', '',
    `| Measure | Result | Target | |`, '| --- | --- | --- | --- |',
    `| Precision | ${result.right} of ${result.joined} joined, ${percent(result.precision)} | ${percent(TARGET.precision)} | ${met(result.precision, TARGET.precision)} |`,
    `| Recall | ${result.right} of ${result.same} joined, ${percent(result.recall)} | ${percent(TARGET.recall)} | ${met(result.recall, TARGET.recall)} |`,
    '', 'The pairs are made up and were labelled by hand, so this measures the rule and not the live news.',
    ...list('Joined and should not be', result.wrong, titles),
    ...list('One story, shown twice', result.missed, titles),
    ...list('Shown wrongly', result.faulty, (pair) => pair.faults.join(', ')),
    '',
  ].join('\n');
}
