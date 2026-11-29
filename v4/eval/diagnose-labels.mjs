// Post-hoc diagnostic, not a frozen metric: apply the label check (verify.js checkLabels) to both rounds' saved answers.
// Usage: node diagnose-labels.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLabels } from '../main/verify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = {};
for (const [round, file] of [['round1', 'results/runs.jsonl'], ['round2', 'results/runs-v2.jsonl'], ['round3', 'results/runs-v3.jsonl']]) {
  const runs = fs.readFileSync(path.join(here, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  out[round] = {};
  for (const condition of ['gated', 'direct']) {
    const rows = runs.filter(run => run.condition === condition && !run.error).map(run => {
      const answers = run.toolCalls.filter(call => call.result && !call.result.refused).map(call => ({ plan: call.plan, result: call.result }));
      const { mislabeled } = checkLabels(run.answer, answers);
      return { id: run.id, mislabeled: mislabeled.map(item => `${item.text} next to ${item.label}`) };
    });
    out[round][condition] = { answersWithMislabel: rows.filter(row => row.mislabeled.length).length, mislabeledNumbers: rows.reduce((sum, row) => sum + row.mislabeled.length, 0), examples: rows.filter(row => row.mislabeled.length).map(row => ({ id: row.id, mislabeled: row.mislabeled.slice(0, 4) })) };
  }
}
fs.writeFileSync(path.join(here, 'results/labels-diagnostic.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
