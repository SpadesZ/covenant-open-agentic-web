import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { crossSiteJoin, checkNumbers, checkLabels, allowedNumbers, releasedLabels } from '../main/verify.js';

const answer = (site, groups, share = 1) => ({ site, result: { groups, coverage: { matchedRows: 100, coveredRows: share * 100, share } } });

test('rows join only where both sites released the group', () => {
  const air = answer('air', [{ district: 'Datong', avg_pm25: 14.66 }, { district: 'Beitou', avg_pm25: 6.93 }]);
  const clinic = answer('clinic', [{ district: 'Datong', count: 2000, sum_respiratory: 450 }]);
  const joined = crossSiteJoin(air, clinic, ['district']);
  assert.equal(joined.comparable, 1);
  assert.match(joined.rows.find(row => row.district === 'Beitou').blocked, /withheld/);
});

test('low coverage on either side blocks every comparison and says why', () => {
  const air = answer('air', [{ district: 'Datong', avg_pm25: 14.66 }]);
  const clinic = answer('clinic', [{ district: 'Datong', count: 20 }], 0.47);
  const joined = crossSiteJoin(air, clinic, ['district']);
  assert.equal(joined.comparable, 0);
  assert.match(joined.rows[0].blocked, /clinic covered too few rows/);
});

test('numbers the program cannot vouch for are flagged in the written answer', () => {
  const allowed = allowedNumbers([answer('air', [{ district: 'Datong', avg_pm25: 14.66, _rows: 360 }])], [22.9]);
  const report = 'Datong averaged 14.66 µg/m³ over 360 days, and respiratory visits were 22.9% there, about 31% above Beitou.';
  const { unverified } = checkNumbers(report, allowed);
  assert.deepEqual(unverified.map(item => item.text), ['31%']);
});

test('formatting differences do not fail a correct number', () => {
  assert.equal(checkNumbers('A total of 2,000 visits.', [2000]).unverified.length, 0);
  assert.equal(checkNumbers('In 2025 there were 14.660 µg/m³.', [14.66], [2025]).unverified.length, 0);
});

test('a real figure attached to the wrong name is flagged as mislabelled', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const byWeek = { plan: { groupBy: ['week'], filters: [] }, result: { groups: [{ week: 1, avg_pm25: 13.65, _rows: 49 }, { week: 2, avg_pm25: 11.83, _rows: 49 }] } };
  const byDistrict = { plan: { groupBy: ['district'], filters: [] }, result: { groups: [{ district: 'Beitou', avg_pm25: 6.93, _rows: 359 }, { district: 'Datong', avg_pm25: 14.66, _rows: 360 }] } };
  const wrong = checkLabels('- Beitou: 13.65 µg/m³\n- Datong: 11.83 µg/m³', [byWeek, byDistrict]);
  assert.deepEqual(wrong.mislabeled.map(item => item.text), ['13.65', '11.83']);
  const right = checkLabels('Beitou (6.93 µg/m³), Datong (14.66 µg/m³), and in week 2 it was 11.83.', [byWeek, byDistrict]);
  assert.equal(right.mislabeled.length, 0);
});

test('an equality filter counts as the label of every group it produced', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const filtered = { plan: { groupBy: ['week'], filters: [{ column: 'district', op: '=', value: 'Datong' }] }, result: { groups: [{ week: 10, count: 38, _rows: 38 }] } };
  assert.equal(checkLabels('In Datong there were 38 visits in week 10.', [filtered]).mislabeled.length, 0);
  assert.equal(checkLabels('In Wanhua there were 38 visits.', [{ ...filtered, result: { groups: [{ week: 10, count: 38, _rows: 38 }] } }, { plan: { groupBy: ['district'] }, result: { groups: [{ district: 'Wanhua', count: 2036, _rows: 2036 }] } }]).mislabeled.length, 1);
});

test('digits inside labels (age bands, week numbers) are not treated as figures', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const weekly = { plan: { groupBy: ['week'], filters: [] }, result: { groups: [{ week: 30, sum_respiratory: 12, _rows: 50 }, { week: 2, sum_respiratory: 0, _rows: 40 }] } };
  const { numbers, mislabeled } = checkLabels('In week 30 the 0-17 and 65+ bands had 12 respiratory visits.', [weekly]);
  assert.equal(mislabeled.length, 0);
  assert.deepEqual(numbers.filter(item => item.isLabel).map(item => item.text), ['30', '0', '17', '65']);
});

test('a label written after the number is accepted', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const weekly = { plan: { groupBy: ['week'], filters: [] }, result: { groups: [{ week: 1, avg_pm25: 13.65, _rows: 49 }, { week: 2, avg_pm25: 11.83, _rows: 49 }] } };
  assert.equal(checkLabels('It was 13.65 µg/m³ in Week 1, 11.83 µg/m³ in Week 2.', [weekly]).mislabeled.length, 0);
  assert.equal(checkLabels('It was 11.83 µg/m³ in Week 1.', [weekly]).mislabeled.length, 1);
});

test('coverage and hidden-group counts from the release summary are traceable figures', () => {
  const allowed = allowedNumbers([{ site: 'clinic', result: { groups: [{ district: 'Datong', count: 12 }], withheld: 191, withheldBelowMinimum: 190, withheldToPreventSubtraction: 1, coverage: { matchedRows: 1956, coveredRows: 262, share: 0.134 } } }]);
  assert.equal(checkNumbers('Coverage was 13.4% (13%), with 191 groups hidden.', allowed).unverified.length, 0);
  assert.equal(checkNumbers('Coverage was 14.4%.', allowed).unverified.length, 1);
});

test('digits in released group names are labels, and a capped release still vouches for its full group count', () => {
  const answers = [{ site: 'clinic', plan: { filters: [{ column: 'district', op: '=', value: 'Datong' }] }, result: { groups: [{ week: 20, age_band: '40-64', sum_respiratory: 5 }, { week: 11, age_band: '65+', sum_respiratory: 5 }], groupsReleased: 51, coverage: { matchedRows: 10, coveredRows: 10, share: 1 } } }];
  const text = 'Week 20, Age Band 40-64: 5 visits. Week 11, Age Band 65+: 5 visits. Only 40 of 51 groups.';
  const { numbers, unverified } = checkNumbers(text, allowedNumbers(answers, [40]), [], releasedLabels(answers));
  assert.deepEqual(unverified.map(item => item.text), []);
  assert.deepEqual(numbers.map(item => item.text), ['5', '5', '40', '51'], 'labels are not counted as figures');
  assert.equal(checkNumbers('Age band 70+: 5', allowedNumbers(answers), [], releasedLabels(answers)).unverified.length, 1);
});

test('ranges written with en dashes are labels too (a hosted model wrote "Age Band 0–17")', () => {
  const runs = JSON.parse(fs.readFileSync(new URL('../evidence/hosted-gemini-runs.json', import.meta.url), 'utf8')).runs;
  const { answer, answers } = runs.detail;
  const released = Object.values(answers);
  const allowed = allowedNumbers(released.map(item => ({ result: item.result })));
  assert.deepEqual(checkNumbers(answer, allowed, [2025], releasedLabels(released)).unverified.map(item => item.text), []);
  assert.deepEqual(checkLabels(answer, released).mislabeled, []);
});

test('a swap between neighbouring districts is caught; a name after a comma or bracket belongs to the next figure', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const air = { plan: { groupBy: ['district'], filters: [] }, result: { groups: [{ district: 'Beitou', avg_pm25: 6.93, _rows: 359 }, { district: 'Datong', avg_pm25: 14.66, _rows: 359 }] } };
  assert.equal(checkLabels('Beitou (6.93 µg/m³), Datong (14.66 µg/m³).', [air]).mislabeled.length, 0);
  assert.equal(checkLabels('Beitou (14.66 µg/m³), Datong (6.93 µg/m³).', [air]).mislabeled.length, 2);
  assert.equal(checkLabels('It was 14.66 for Datong and 6.93 for Beitou.', [air]).mislabeled.length, 0, 'a name right after the number still counts');
});

test('a name after a comparison word is the other side of the comparison', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const air = { plan: { groupBy: ['district'], filters: [] }, result: { groups: [{ district: 'Beitou', avg_pm25: 6.93, _rows: 359 }, { district: 'Datong', avg_pm25: 14.66, _rows: 359 }] } };
  assert.equal(checkLabels('The level was 14.66 in Datong, higher than Beitou.', [air]).mislabeled.length, 0);
  assert.equal(checkLabels('The level was 14.66 versus Beitou at 6.93.', [air]).mislabeled.length, 0, 'Beitou is not the name of 14.66 here');
  assert.equal(checkLabels('Beitou had 14.66, while Datong had 6.93.', [air]).mislabeled.length, 2, 'a swap across a while-clause is still caught');
});

test('a stated highest, lowest or "more than" must agree with the released figures', async () => {
  const { checkComparisons } = await import('../main/verify.js');
  const air = { plan: { groupBy: ['district'] }, result: { groups: [{ district: 'Beitou', avg_pm25: 6.93, _rows: 359 }, { district: 'Datong', avg_pm25: 14.66, _rows: 359 }, { district: 'Shilin', avg_pm25: 9.79, _rows: 359 }] } };
  const clinic = { plan: { groupBy: ['district'] }, result: { groups: [{ district: 'Beitou', count: 2112, sum_respiratory: 466, _rows: 2112 }, { district: 'Datong', count: 1956, sum_respiratory: 447, _rows: 1956 }, { district: 'Shilin', count: 2139, sum_respiratory: 467, _rows: 2139 }] } };
  const right = checkComparisons('Datong had the highest PM2.5 (14.66), while Beitou had the lowest. Shilin had the most respiratory visits. Beitou had more visits than Datong.', [air, clinic]);
  assert.equal(right.comparisons.length, 4);
  assert.equal(right.wrong.length, 0);
  const wrong = checkComparisons('Beitou had the highest PM2.5. Datong had more respiratory visits than Shilin.', [air, clinic]);
  assert.deepEqual(wrong.wrong.map(item => item.ok), [false, false]);
  assert.equal(checkComparisons('Most groups were hidden in Datong. The share was highest in Datong.', [air, clinic]).comparisons.length, 0, 'no named measure, or a computed share: not checked');
});

test('a negated figure is wrong only when it is the name\'s own released value', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const air = { plan: { groupBy: ['district'], filters: [] }, result: { groups: [{ district: 'Beitou', avg_pm25: 6.93, _rows: 359 }, { district: 'Datong', avg_pm25: 14.66, _rows: 359 }] } };
  assert.equal(checkLabels("Datong's average was not 14.66.", [air]).mislabeled.length, 1, 'denies a released fact');
  assert.equal(checkLabels("Datong's average was not 6.93; that was Beitou.", [air]).mislabeled.length, 0, 'a true denial');
  assert.equal(checkLabels('Datong averaged 14.66, not 6.93.', [air]).mislabeled.length, 0);
});

test('a figure must also belong to the measure written after it', async () => {
  const { checkLabels } = await import('../main/verify.js');
  const clinic = { plan: { groupBy: ['district'], filters: [] }, result: { groups: [{ district: 'Beitou', count: 2112, sum_respiratory: 431, _rows: 2112 }] } };
  const air = { plan: { groupBy: ['district'], filters: [] }, result: { groups: [{ district: 'Beitou', avg_pm25: 6.93, _rows: 359 }] } };
  assert.equal(checkLabels('Beitou had 2,112 visits, 431 of them respiratory, and PM2.5 of 6.93 µg/m³.', [clinic, air]).mislabeled.length, 0);
  assert.equal(checkLabels('Beitou had 2,112 visits and 431 respiratory visits.', [clinic]).mislabeled.length, 0);
  const swapped = checkLabels('Beitou had 431 visits and 2,112 respiratory visits.', [clinic]);
  assert.deepEqual(swapped.mislabeled.map(item => item.text), ['2,112'], 'a total written as respiratory visits is caught');
  assert.equal(checkLabels('Beitou: 431 pm2.5', [clinic, air]).mislabeled.length, 1, 'a clinic figure written as PM2.5 is caught');
});

test('a group only one site released is a row of the join, so the table and its counts agree', async () => {
  const { crossSiteJoin } = await import('../main/verify.js');
  const side = (site, weeks) => ({ site, result: { coverage: { share: 1 }, groups: weeks.map(week => ({ week, value: week })) } });
  const joined = crossSiteJoin(side('air', [1, 2, 4]), side('clinic', [2, 3, 4]), ['week']);
  assert.deepEqual(joined.rows.map(row => [row.week, Boolean(row.blocked)]), [[1, true], [2, false], [3, true], [4, false]]);
  assert.equal(joined.comparable + joined.blocked, joined.rows.length);
  assert.match(joined.rows[2].blocked, /^air withheld/);
});
