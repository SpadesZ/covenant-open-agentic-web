import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTerms, evaluate, fingerprint } from '../steward/evaluate.js';

const terms = {
  publisher: 'Test clinic', dataset: 'visits', version: 't1', rowId: 'id',
  columns: { id: { role: 'identifier' }, patient: { role: 'identifier' }, district: { role: 'dimension' }, week: { role: 'dimension' }, sex: { role: 'quasi-identifier' }, respiratory: { role: 'measure' } },
  rules: { aggregateOnly: true, minGroupSize: 3, maxGroupColumns: 2, groupable: ['district', 'week', 'sex'], measurable: ['respiratory'] }
};
const rows = [
  ...Array.from({ length: 4 }, (_, i) => ({ id: i + 1, patient: 100 + i, district: 'Daan', week: 1, sex: 'F', respiratory: i % 2 })),
  ...Array.from({ length: 2 }, (_, i) => ({ id: i + 5, patient: 200 + i, district: 'Neihu', week: 1, sex: 'M', respiratory: 1 })),
  ...Array.from({ length: 3 }, (_, i) => ({ id: i + 7, patient: 300 + i, district: 'Xinyi', week: 1, sex: 'F', respiratory: 0 }))
];

test('identifiers can never be grouped on or filtered on', () => {
  assert.match(checkTerms({ groupBy: ['patient'], measures: [{ fn: 'count' }] }, terms).join(' '), /cannot be used for grouping/);
  assert.match(checkTerms({ groupBy: ['district'], measures: [{ fn: 'count' }], filters: [{ column: 'sex', op: '=', value: 'M' }] }, terms).join(' '), /single out people/);
});

test('aggregate-only terms refuse a plain row listing', () => {
  const result = evaluate({ groupBy: ['district'], measures: [] }, rows, terms);
  assert.equal(result.refused, true);
  assert.match(result.problems[0], /only releases aggregates/);
});

test('groups smaller than the minimum are withheld and counted, not shown', () => {
  const result = evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }, { fn: 'sum', column: 'respiratory' }] }, rows, terms);
  assert.equal(result.refused, false);
  // Neihu (2) is below the minimum; Xinyi, the smallest other district, is hidden with it so the total cannot expose Neihu.
  assert.deepEqual(result.groups.map(group => [group.district, group.count, group.sum_respiratory]), [['Daan', 4, 2]]);
  assert.equal(result.withheldBelowMinimum, 1);
  assert.equal(result.withheldToPreventSubtraction, 1);
});

test('a released number can be traced back to the exact rows behind it', () => {
  const [daan] = evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }] }, rows, terms).groups;
  assert.deepEqual(fingerprint(rows, terms, { district: 'Daan' }), { rows: 4, source: daan._source });
  assert.notEqual(fingerprint(rows.slice(1), terms, { district: 'Daan' }).source, daan._source);
});

test('unknown functions, columns and too many grouping columns are refused', () => {
  const problems = checkTerms({ groupBy: ['district', 'week', 'sex'], measures: [{ fn: 'median', column: 'respiratory' }, { fn: 'avg', column: 'patient' }] }, terms);
  assert.equal(problems.length, 3);
});

test('a lone hidden cell gets a partner, so subtracting from the total cannot reveal it', () => {
  const many = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: 100 + i, district: 'Daan', week: 1, sex: 'F', respiratory: 1 })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 200 + i, district: 'Daan', week: 2, sex: 'F', respiratory: 0 })),
    ...Array.from({ length: 1 }, (_, i) => ({ id: 300 + i, district: 'Daan', week: 3, sex: 'F', respiratory: 1 }))
  ];
  const total = evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }] }, many, terms).groups[0].count;
  const byWeek = evaluate({ groupBy: ['district', 'week'], measures: [{ fn: 'count' }] }, many, terms);
  assert.equal(byWeek.withheldBelowMinimum, 1);
  assert.equal(byWeek.withheldToPreventSubtraction, 1);
  const releasedSum = byWeek.groups.reduce((sum, group) => sum + group.count, 0);
  // Two cells hidden: the remainder (total - released) no longer pins down the single small week.
  assert.equal(total - releasedSum, 5);
  assert.deepEqual(byWeek.groups.map(group => group.week), [1]);
  assert.deepEqual(byWeek.coverage, { matchedRows: 10, coveredRows: 5, share: 0.5 });
});

test('a small count of a sensitive 0/1 attribute hides the group even when the group is large enough', () => {
  const sensitiveTerms = { ...terms, rules: { ...terms.rules, minGroupSize: 3, minSensitiveCount: { respiratory: 3 } } };
  const visits = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: 400 + i, district: 'Daan', week: 1, sex: 'F', respiratory: i < 1 ? 1 : 0 })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: 500 + i, district: 'Neihu', week: 1, sex: 'F', respiratory: i < 3 ? 1 : 0 })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: 600 + i, district: 'Xinyi', week: 1, sex: 'F', respiratory: i < 3 ? 1 : 0 }))
  ];
  const result = evaluate({ groupBy: ['district'], measures: [{ fn: 'sum', column: 'respiratory' }, { fn: 'count' }] }, visits, sensitiveTerms);
  // Daan: one respiratory visit out of six would single that person out. Hiding Daan forces a partner (Neihu or Xinyi) too.
  assert.equal(result.groups.some(group => group.district === 'Daan'), false);
  assert.equal(result.withheldBelowMinimum, 1);
  // Counting visits alone does not touch the sensitive measure, so nothing is hidden for that reason.
  assert.equal(evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }] }, visits, sensitiveTerms).withheld, 0);
});

test('a plan that hides most of its rows comes back with counter-offers: coarser plans the code would release more of', () => {
  const offersTerms = { ...terms, rules: { ...terms.rules, minGroupSize: 6, maxGroupColumns: 3 } };
  // 60 visits over 6 weeks, 5 of each sex a week: every week × sex cell (5) is under the minimum of 6.
  const visits = Array.from({ length: 60 }, (_, i) => ({ id: 900 + i, district: 'Daan', week: 1 + Math.floor(i / 10), sex: i % 2 ? 'F' : 'M', respiratory: 0 }));
  const fine = evaluate({ groupBy: ['week', 'sex'], measures: [{ fn: 'count' }] }, visits, offersTerms);
  assert.ok(fine.coverage.share < 0.8);
  assert.equal(fine.coverage.share, 0);
  assert.deepEqual(fine.counterOffers.map(offer => [offer.groupBy, offer.released, offer.coverage]), [[['week'], 6, 1], [['sex'], 2, 1]], 'each offer drops a grouping column and says what the code would release');
  for (const offer of fine.counterOffers) {
    const again = evaluate({ groupBy: offer.groupBy, measures: [{ fn: 'count' }] }, visits, offersTerms);
    assert.equal(offer.released, again.groups.length, 'an offer is what the same code releases for that plan');
    assert.equal(offer.coverage, Math.round(again.coverage.share * 20) / 20, 'coverage rounded to 5%, no exact count');
  }
  assert.equal(evaluate({ groupBy: ['sex'], measures: [{ fn: 'count' }] }, visits, offersTerms).counterOffers, undefined, 'a plan that releases most rows needs no offer');
});

test('all but a few sharing the attribute is hidden too; a count of 0 singles no one out', () => {
  const sensitiveTerms = { ...terms, rules: { ...terms.rules, minGroupSize: 3, minSensitiveCount: { respiratory: 3 } } };
  const district = (name, id, yes) => Array.from({ length: 6 }, (_, i) => ({ id: id + i, district: name, week: 1, sex: 'F', respiratory: i < yes ? 1 : 0 }));
  const visits = [...district('Daan', 400, 5), ...district('Neihu', 500, 0), ...district('Xinyi', 600, 3), ...district('Wanhua', 700, 3)];
  const result = evaluate({ groupBy: ['district'], measures: [{ fn: 'sum', column: 'respiratory' }] }, visits, sensitiveTerms);
  // Daan: five of six would tell everyone that the sixth person did not have it.
  assert.equal(result.groups.some(group => group.district === 'Daan'), false);
  // Only Daan is hidden for its counts; Neihu's 0 is not (a partner may still be hidden against subtraction).
  assert.equal(result.withheldBelowMinimum, 1);
});

test('a long release is shortened for the model, keeping the full count and a hint to filter', async () => {
  const { capGroups } = await import('../steward/evaluate.js');
  const many = { refused: false, groups: Array.from({ length: 116 }, (_, i) => ({ i })), withheld: 3 };
  const capped = capGroups(many);
  assert.equal(capped.groups.length, 40);
  assert.equal(capped.groupsReleased, 116);
  assert.match(capped.shown, /Showing 40 of 116/);
  assert.equal(capGroups({ refused: true, problems: ['x'] }).refused, true);
  assert.equal(capGroups({ refused: false, groups: [{}] }).groups.length, 1);
});

test('filter values sent as text compare as the column type, so every provider gets the same release', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, district: ['Datong', 'Wanhua', 'Shilin'][i % 3], week: (i % 4) + 1, visits: 1 }));
  const terms = { publisher: 'T', dataset: 'd', version: '1', rowId: 'id', columns: { id: { role: 'identifier' }, district: { role: 'dimension' }, week: { role: 'dimension' }, visits: { role: 'measure' } }, rules: { aggregateOnly: true, minGroupSize: 2, maxGroupColumns: 2, groupable: ['district', 'week'], measurable: ['visits'] } };
  const typed = evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }], filters: [{ column: 'week', op: '=', value: 2 }, { column: 'district', op: 'in', value: ['Datong', 'Wanhua'] }] }, rows, terms);
  const text = evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }], filters: [{ column: 'week', op: '=', value: '2' }, { column: 'district', op: 'in', value: 'Datong, Wanhua' }] }, rows, terms);
  assert.deepEqual(text, typed);
  assert.equal(typed.groups.length, 2);
});

test('a row fingerprint is the SHA-256 of the sorted row IDs behind a figure', async () => {
  const crypto = await import('node:crypto');
  const [daan] = evaluate({ groupBy: ['district'], measures: [{ fn: 'count' }] }, rows, terms).groups;
  const ids = rows.filter(row => row.district === 'Daan').map(row => row.id).sort().join('|');
  assert.equal(daan._source, crypto.createHash('sha256').update(ids).digest('hex'));
  assert.equal(daan._source.length, 64);
});
