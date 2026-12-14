// The publishers' pinned code names a missing column or function as "undefined" (it quotes the plan's value, and the
// plan left it out). The bundles are pinned by hash, so their wording cannot change without breaking every recorded
// run and receipt. The page shows those few messages in plain words instead; every other message passes through as is.
const NAMES = { sum: 'a sum', avg: 'an average', min: 'a minimum', max: 'a maximum' };
const FIX = [
  [/^"undefined" is not a released measure\.?$/, plan => {
    const fn = (plan?.measures ?? []).find(measure => measure && measure.fn !== 'count' && !measure.column)?.fn;
    return `${fn ? `The plan asks for ${NAMES[fn] ?? `"${fn}"`}` : 'A measure in the plan asks for a value'} but names no column, so it matches no released measure.`;
  }],
  [/^Unsupported function "undefined"\.?$/, () => 'A measure in the plan names no function (count, sum, avg, min or max).'],
  [/^Unknown column "undefined"\.?$/, () => 'A grouping or filter in the plan names no column.'],
  [/^Unsupported operator "undefined"\.?$/, () => 'A filter in the plan names no operator.']
];

/** One problem from a publisher's code, in words a visitor can read. */
export function readableProblem(problem, plan) {
  const text = String(problem ?? '');
  for (const [pattern, words] of FIX) if (pattern.test(text)) return words(plan);
  return text.replaceAll('"undefined"', '(none named)');
}

/** All problems of one refused result, in readable words. */
export function readableProblems(result, plan) {
  return (result?.problems ?? []).map(problem => readableProblem(problem, plan));
}
