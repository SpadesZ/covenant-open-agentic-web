// Planning guidance shared by every site agent prompt (published networks and the evaluation's comparison condition).
// A 7B planner otherwise grabs the biggest table it can and ignores what the question names.

export const PLANNING_GUIDANCE = [
  'Use the fewest grouping columns the request needs.',
  'If the request names a district, station, week, age band or sex, add it as a filter instead of grouping by everything.',
  'If the reply says only part of the groups are shown, call again with filters for what the request asked about.'
].join(' ');

export function examplePlans(measurable) {
  const measures = measurable.slice(0, 1).map(column => ({ fn: column === 'pm25' ? 'avg' : 'sum', column })).concat([{ fn: 'count' }]);
  return [
    { groupBy: ['district'], measures, filters: [] },
    { groupBy: ['district'], measures, filters: [{ column: 'district', op: '=', value: 'Datong' }, { column: 'week', op: '<=', value: 10 }] }
  ];
}
