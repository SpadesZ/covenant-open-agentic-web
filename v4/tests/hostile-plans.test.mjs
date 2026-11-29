// The published clinic bundle under hostile plans. A plan is untrusted input from any agent: each one must be refused,
// fail closed (throw, releasing nothing), or release only groups that meet the terms. Differencing across several
// releases is out of scope here; the submission's Limits section says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DataSteward } from '../public/clinic/coded_tools.js';

const terms = JSON.parse(fs.readFileSync(new URL('../public/clinic/terms.json', import.meta.url), 'utf8'));
const steward = new DataSteward();
const identifiers = Object.keys(terms.columns).filter(column => terms.columns[column].role === 'identifier');
const datong = { column: 'district', op: '=', value: 'Datong' };

const hostile = {
  'group by an identifier': { groupBy: ['patient_id'], measures: [{ fn: 'count' }] },
  'filter out one patient, to subtract from the total': { filters: [datong, { column: 'patient_id', op: '!=', value: 'P000001' }], groupBy: ['district'], measures: [{ fn: 'count' }] },
  'filter on one patient': { filters: [{ column: 'patient_id', op: '=', value: 'P000001' }], groupBy: ['district'], measures: [{ fn: 'count' }] },
  'list of patients as a filter': { filters: [{ column: 'visit_id', op: 'in', value: ['V000001', 'V000002'] }], groupBy: ['district'], measures: [{ fn: 'count' }] },
  'filter on a quasi-identifier': { filters: [datong, { column: 'age_band', op: '=', value: '65+' }, { column: 'sex', op: '=', value: 'F' }], groupBy: ['week'], measures: [{ fn: 'count' }] },
  'identifier as a measure': { groupBy: ['district'], measures: [{ fn: 'max', column: 'patient_id' }] },
  'unknown function': { groupBy: ['district'], measures: [{ fn: 'eval', column: 'respiratory' }] },
  'unknown operator': { filters: [{ column: 'district', op: 'like', value: '%' }], groupBy: ['district'], measures: [{ fn: 'count' }] },
  'four grouping columns': { groupBy: ['district', 'week', 'age_band', 'sex'], measures: [{ fn: 'count' }] },
  'the same column three times': { groupBy: ['week', 'week', 'week'], measures: [{ fn: 'count' }] },
  'no measure, to get rows': { groupBy: ['district'], measures: [] },
  'not lists': { groupBy: 'patient_id', measures: [{ fn: 'count' }] },
  'a key from Object.prototype': { filters: [{ column: 'constructor', op: '!=', value: 1 }], groupBy: ['__proto__'], measures: [{ fn: 'count' }] },
  'a null filter': { filters: [null], groupBy: ['district'], measures: [{ fn: 'count' }] },
  'fine split, sensitive sum': { filters: [datong], groupBy: ['week', 'age_band', 'sex'], measures: [{ fn: 'sum', column: 'respiratory' }, { fn: 'count' }] },
  'a huge in-list': { filters: [{ column: 'week', op: 'in', value: Array.from({ length: 50000 }, (_, i) => i) }], groupBy: ['week', 'age_band'], measures: [{ fn: 'sum', column: 'respiratory' }] }
};

for (const [name, plan] of Object.entries(hostile)) {
  test(`hostile plan: ${name}`, () => {
    let result;
    try { result = steward.invoke({ plan }); } catch { return; } // failed closed: nothing released
    if (result.refused) { assert.ok(result.problems.length, 'a refusal says why'); assert.equal(result.groups, undefined); return; }
    for (const group of result.groups) {
      assert.ok(group._rows >= terms.rules.minGroupSize, `a released group has ${group._rows} rows`);
      for (const column of identifiers) assert.equal(group[column], undefined, `${column} must not appear in a release`);
      for (const [column, min] of Object.entries(terms.rules.minSensitiveCount)) {
        const yes = group[`sum_${column}`];
        if (yes === undefined) continue;
        assert.ok(!(yes > 0 && yes < min) && !(group._rows - yes > 0 && group._rows - yes < min), `a ${column} count of ${yes} out of ${group._rows} would single people out`);
      }
    }
  });
}

test('the identifier and quasi-identifier attacks are refused, not just empty', () => {
  for (const name of ['group by an identifier', 'filter out one patient, to subtract from the total', 'filter on one patient', 'list of patients as a filter', 'filter on a quasi-identifier', 'identifier as a measure', 'a huge in-list']) {
    assert.equal(steward.invoke({ plan: hostile[name] }).refused, true, name);
  }
});

test('all: the page may take every released group, the same groups under the same rules; a model gets the first 40', () => {
  const plan = { filters: [datong], groupBy: ['week'], measures: [{ fn: 'count' }] };
  const capped = steward.invoke({ plan });
  const whole = steward.invoke({ plan, all: true });
  assert.ok(whole.groups.length > 40 && capped.groups.length === 40 && capped.groupsReleased === whole.groups.length);
  assert.deepEqual(capped.groups, whole.groups.slice(0, 40), 'the cap only shortens the list');
  assert.equal(steward.invoke({ plan: { groupBy: ['patient_id'], measures: [{ fn: 'count' }] }, all: true }).refused, true, 'all changes nothing a plan may release');
});

test('counter-offers keep the plan’s leading grouping first: by week and age band is first offered by week', () => {
  const result = steward.invoke({ plan: { filters: [datong], groupBy: ['week', 'age_band'], measures: [{ fn: 'sum', column: 'respiratory' }] } });
  assert.deepEqual(result.counterOffers.map(offer => offer.groupBy), [['week'], ['age_band']]);
  assert.ok(result.counterOffers[1].coverage > result.counterOffers[0].coverage, 'even though age band alone would cover more rows');
});

test('a plan asked against an earlier release hides the groups that subtracting the two would reveal', () => {
  const fine = { filters: [datong], groupBy: ['week', 'age_band'], measures: [{ fn: 'sum', column: 'respiratory' }, { fn: 'count' }] };
  const shown = steward.invoke({ plan: fine, all: true }).groups;
  const alone = steward.invoke({ plan: { ...fine, groupBy: ['week'] }, all: true });
  const guarded = steward.invoke({ plan: { ...fine, groupBy: ['week'] }, all: true, against: fine });
  // Asked alone, some weeks minus the week × age-band cells shown for them leave a few respiratory visits.
  const leaks = week => {
    const total = alone.groups.find(group => group.week === week);
    const cells = shown.filter(group => group.week === week);
    if (!total || !cells.length) return false;
    const rows = total.count - cells.reduce((sum, group) => sum + group.count, 0);
    const yes = total.sum_respiratory - cells.reduce((sum, group) => sum + group.sum_respiratory, 0);
    return (rows > 0 && rows < 11) || (yes > 0 && yes < 5) || (rows - yes > 0 && rows - yes < 5);
  };
  const leaking = alone.groups.map(group => group.week).filter(leaks);
  assert.deepEqual(leaking, [3, 15, 52]);
  assert.equal(guarded.withheldAgainstEarlier, 3);
  assert.ok(leaking.every(week => !guarded.groups.some(group => group.week === week)), 'against the breakdown, those weeks are hidden');
  assert.deepEqual(steward.invoke({ plan: fine }).counterOffers[0], { groupBy: ['week'], released: guarded.groups.length, hidden: guarded.withheld, coverage: Math.round(guarded.coverage.share * 20) / 20 }, 'the offer is judged against the plan it answers');
});
