// From the pinned repository root, run node scripts/replay-radar-score29.mjs /path/to/score29/expected.json
// Read-only. Source comes from the identified commit even if the working tree has edits.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const pin = '9ea62f579097be34f8289bf1388883400e14c6a6';
const digest = '3dfb20815aa6cba3fa056e17eebca0ce3b3d210ce8db692bd71c27a5505d0279';
const input = process.argv[2];
assert.ok(input, 'Supply the original score29/expected.json');
const bytes = readFileSync(input);
const { sessions } = JSON.parse(bytes);
assert.ok(Array.isArray(sessions) && sessions.length === 30, 'All 30 snapshots are required');
sessions.forEach((s, index) => {
  assert.equal(s?.day, index, 'Missing or repeated snapshot at index ' + index);
  assert.equal(s.rows?.length, 6, 'Incomplete snapshot ' + index);
  assert.equal(new Set(s.rows.map(r => r.symbol)).size, 6, 'Duplicate symbol on ' + index);
  assert.equal(s.expected?.length, 6, 'Missing expected order on ' + index);
});
assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, 'Frozen fixture changed');

// Extract the pinned memo callbacks themselves, before any UI code runs. Missing declarations fail closed.
function source(file) {
  const raw = execFileSync('git', ['show', pin + ':src/' + file], { encoding: 'utf8' });
  const tree = ts.createSourceFile(file, raw, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0, file);
  return name => {
    const found = [];
    function visit(node) {
      if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name?.getText() === name) found.push(node);
      ts.forEachChild(node, visit);
    }
    visit(tree);
    assert.equal(found.length, 1, file + ' must have one ' + name);
    return found[0];
  };
}
function memo(find) {
  const call = find('rows').initializer;
  assert.ok(ts.isCallExpression(call) && call.expression.getText() === 'useMemo');
  assert.ok(ts.isArrowFunction(call.arguments[0]));
  return call.arguments[0].getText();
}
const radar = source('components/radar/RadarList.tsx');
const table = source('components/SignalTable.tsx');
const words = source('lib/score-words.ts');
const comparable = source('components/radar/comparable-score.ts');
const code = [
  ...['isKnown', 'byScoreDesc', 'knownDesc', 'changeText'].map(name => words(name).getText()),
  ...['FIRST_SCAN', 'NO_SCORE_YET', 'NO_CHANGE'].map(name => 'const ' + words(name).getText() + ';'),
  comparable('hasComparableScore').getText(),
  'const ' + radar('KEEPS').getText() + ';',
  // Only score order, no personalisation, and (on all-null day zero only) the rise filter.
  'export function rank(signals, only = "any") {',
  '  const show = "all", sort = "score", prime = false, band = null, solo = false;',
  '  return (' + memo(radar) + ')();',
  '}',
  'export function tableRank(signals) {',
  '  const filter = "all", sort = "score", search = "";',
  '  return (' + memo(table) + ')();',
  '}',
].join('\n');
const output = ts.transpileModule(code, {
  reportDiagnostics: true,
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
assert.equal(output.diagnostics.length, 0);
const api = {};
Function('exports', output.outputText)(api);
const names = rows => rows.map(row => row.symbol);
const difference = (a, b) => a.filter(symbol => !b.includes(symbol));
const ties = [], changes = [], ranks = [];
let partial = 0;
for (const { day, rows, expected } of sessions) {
  rows.forEach(Object.freeze);
  Object.freeze(rows);
  const actual = names(api.rank(rows));
  assert.deepEqual(actual, expected, 'Radar order on ' + day);
  assert.deepEqual(names(api.tableRank(rows)), expected, 'SignalTable order on ' + day);
  const known = rows.filter(r => r.score !== null).map(r => r.score);
  if (known.length < rows.length) partial++;
  const tied = new Set(known).size !== known.length;
  if (tied) ties.push(day);
  // The frozen ties happen to arrive alphabetically. Reverse a copy to distinguish the two policies.
  const reversed = rows.slice().reverse();
  assert.deepEqual(names(api.rank(reversed)), expected, 'Radar reversed input on ' + day);
  const stable = names(api.tableRank(reversed));
  const scoresInOrder = new Set(expected.map(symbol => rows.find(r => r.symbol === symbol).score));
  const byInput = [...scoresInOrder].flatMap(score => names(reversed.filter(row => row.score === score)));
  assert.deepEqual(stable, byInput, 'SignalTable reversed input on ' + day);
  if (tied) assert.notDeepEqual(stable, actual, 'Tie control not discriminating on ' + day);
  if (day) {
    const added = difference(actual, ranks.at(-1));
    const removed = difference(ranks.at(-1), actual);
    assert.deepEqual(added, difference(expected, sessions[day-1].expected));
    assert.deepEqual(removed, difference(sessions[day-1].expected, expected));
    assert.equal(added.length, 1);
    assert.equal(removed.length, 1);
    changes.push({ day, added: added[0], removed: removed[0] });
  }
  ranks.push(actual);
}
assert.deepEqual(ties, [0, 3, 9, 15, 18, 21, 24]);
assert.equal(partial, 25);
assert.equal(changes.length, 29);
const first = sessions[0].rows;
assert.ok(first.every(r => r.scoreDelta === null));
assert.equal(api.rank(first, 'score_up').length, 0);
const wording = first.map(r => api.changeText(r.scoreDelta, r.score));
assert.deepEqual(wording, ['no score yet', ...Array(5).fill('first scan')]);
const reversedFirst = first.slice().reverse();
console.log(JSON.stringify({
  pin, snapshots: ranks.length, partial, ties, changes, ranks, dayZero: wording,
  reversedDayZero: { radar: names(api.rank(reversedFirst)), table: names(api.tableRank(reversedFirst)) },
}));
