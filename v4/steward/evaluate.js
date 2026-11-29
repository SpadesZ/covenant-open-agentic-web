// Data steward: answers aggregate questions over one publisher's rows under that publisher's terms.
// Self-contained on purpose (no imports): it is inlined into the coded-tool bundle that runs in the caller's sandbox.

const FNS = ['count', 'sum', 'avg', 'min', 'max'];
const OPS = ['=', '!=', '<', '<=', '>', '>=', 'in'];
const MAX_IN = 100;

// SHA-256, written out because the bundle runs with no imports and no Web Crypto (which is async anyway). A row
// fingerprint is the SHA-256 of the sorted row IDs: a cryptographic commitment to exactly which rows were counted.
const SHA_K = [];
const SHA_H = [];
for (let n = 2, found = 0; found < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
  if (!prime) continue;
  if (found < 8) SHA_H[found] = (n ** (1 / 2) % 1) * 2 ** 32 | 0;
  SHA_K[found++] = (n ** (1 / 3) % 1) * 2 ** 32 | 0;
}

function sha256(text) {
  const bytes = Array.from(unescape(encodeURIComponent(text)), ch => ch.charCodeAt(0)); // UTF-8 without TextEncoder
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (bits >>> (i * 8)) & 0xff);
  const h = SHA_H.slice();
  const w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < bytes.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = (bytes[at + 4 * i] << 24) | (bytes[at + 4 * i + 1] << 16) | (bytes[at + 4 * i + 2] << 8) | bytes[at + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [k, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
    }
    [a, b, c, d, e, f, g, k].forEach((value, i) => { h[i] = (h[i] + value) | 0; });
  }
  return h.map(value => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Check a query plan against the terms. Returns a list of plain-language violations (empty when allowed). */
export function checkTerms(plan, terms) {
  const problems = [];
  const columns = terms.columns;
  const groupBy = plan.groupBy ?? [];
  const measures = plan.measures ?? [];
  const filters = plan.filters ?? [];
  if (!Array.isArray(groupBy) || !Array.isArray(measures) || !Array.isArray(filters)) return ['groupBy, measures and filters must be lists.'];
  if (terms.rules.aggregateOnly && !measures.length) problems.push('This publisher only releases aggregates. Ask for a count, sum or average.');
  for (const column of groupBy) {
    if (!columns[column]) problems.push(`Unknown column "${column}".`);
    else if (!terms.rules.groupable.includes(column)) problems.push(`"${column}" cannot be used for grouping (${columns[column].role}).`);
  }
  if (groupBy.length > terms.rules.maxGroupColumns) problems.push(`Group by at most ${terms.rules.maxGroupColumns} columns.`);
  for (const measure of measures) {
    if (!FNS.includes(measure.fn)) problems.push(`Unsupported function "${measure.fn}".`);
    if (measure.fn !== 'count' && !terms.rules.measurable.includes(measure.column)) problems.push(`"${measure.column}" is not a released measure.`);
  }
  for (const filter of filters) {
    if (!OPS.includes(filter.op)) problems.push(`Unsupported operator "${filter.op}".`);
    // Each row is compared with every listed value: a long list would tie up whoever runs the plan.
    if (filter.op === 'in' && (Array.isArray(filter.value) ? filter.value : String(filter.value).split(',')).length > MAX_IN) problems.push(`An "in" filter takes at most ${MAX_IN} values.`);
    if (!columns[filter.column]) problems.push(`Unknown column "${filter.column}".`);
    else if (columns[filter.column].role === 'identifier' || columns[filter.column].role === 'quasi-identifier') problems.push(`"${filter.column}" cannot be filtered on; it could single out people.`);
  }
  return problems;
}

function matches(row, filter) {
  const value = row[filter.column];
  // Some providers only let the model send filter values as text ("20", "Datong, Wanhua"): compare them as the column's type.
  const as = item => typeof value === 'number' && typeof item === 'string' && item.trim() !== '' && !Number.isNaN(Number(item)) ? Number(item) : item;
  const target = as(filter.value);
  switch (filter.op) {
    case '=': return value === target;
    case '!=': return value !== target;
    case '<': return value < target;
    case '<=': return value <= target;
    case '>': return value > target;
    case '>=': return value >= target;
    case 'in': return (Array.isArray(filter.value) ? filter.value : String(filter.value).split(',')).map(item => as(typeof item === 'string' ? item.trim() : item)).includes(value);
    default: return false;
  }
}

/**
 * Run an allowed plan. Groups smaller than the terms' minimum are withheld, never shown.
 * Every released group carries a fingerprint of the exact rows behind it, so a number can be traced back.
 */
// against: a plan whose release the caller already holds. A group whose rows, minus those of that release's visible
// groups inside it, would single out a few people is hidden too, so the two releases cannot be subtracted.
export function evaluate(plan, rows, terms, { offers = true, against = null, cellsOnly = false } = {}) {
  const problems = checkTerms(plan, terms);
  if (problems.length) return { refused: true, problems, publisher: terms.publisher, dataset: terms.dataset };
  const groupBy = plan.groupBy ?? [];
  const groups = new Map();
  for (const row of rows) {
    if (!(plan.filters ?? []).every(filter => matches(row, filter))) continue;
    const key = JSON.stringify(groupBy.map(column => row[column]));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  // Primary suppression: groups below the minimum size.
  // A 0/1 measure summed is a count of people with that attribute. Hide the group when that count, or its complement,
  // is small but not zero: either would single out the few people who have (or lack) it.
  // ponytail: threshold heuristic, not l-diversity; a group where everyone shares the attribute is still released.
  const sensitive = Object.entries(terms.rules.minSensitiveCount ?? {}).filter(([column]) => plan.measures.some(measure => measure.column === column));
  const revealing = members => sensitive.some(([column, min]) => {
    const yes = members.reduce((sum, row) => sum + row[column], 0);
    const no = members.length - yes;
    return (yes > 0 && yes < min) || (no > 0 && no < min);
  });
  const cells = [...groups].map(([key, members]) => ({ values: JSON.parse(key), members, hidden: members.length < terms.rules.minGroupSize || revealing(members) }));
  const primary = cells.filter(cell => cell.hidden).length;
  let differencing = 0;
  const earlier = against && !checkTerms(against, terms).length ? evaluate(against, rows, terms, { offers: false, cellsOnly: true }).filter(cell => !cell.hidden) : [];
  for (const cell of cells) {
    if (cell.hidden || !earlier.length) continue;
    const mine = new Set(cell.members);
    const inside = earlier.filter(other => other.members.every(row => mine.has(row)));
    if (!inside.length) continue;
    const covered = new Set(inside.flatMap(other => other.members));
    const rest = cell.members.filter(row => !covered.has(row));
    if (rest.length && (rest.length < terms.rules.minGroupSize || revealing(rest))) { cell.hidden = true; differencing++; }
  }
  // Complementary suppression: within any row of the table (all grouping columns fixed but one), a single hidden cell
  // could be recovered by subtracting the others from a total. Hide the smallest other cell too, until no row has exactly one.
  // ponytail: greedy per-row heuristic, not an optimal suppression pattern; good enough for small tables.
  for (let changed = true; changed;) {
    changed = false;
    for (let d = 0; d < Math.max(1, groupBy.length); d++) {
      const rows = new Map();
      for (const cell of cells) {
        const rowKey = JSON.stringify(cell.values.filter((_, i) => i !== d));
        if (!rows.has(rowKey)) rows.set(rowKey, []);
        rows.get(rowKey).push(cell);
      }
      for (const row of rows.values()) {
        if (row.filter(cell => cell.hidden).length !== 1) continue;
        const partner = row.filter(cell => !cell.hidden).sort((a, b) => a.members.length - b.members.length)[0];
        if (partner) { partner.hidden = true; changed = true; }
      }
    }
  }
  if (cellsOnly) return cells;
  const released = [];
  let coveredRows = 0;
  for (const cell of cells) {
    if (cell.hidden) continue;
    const { members } = cell;
    coveredRows += members.length;
    const out = Object.fromEntries(groupBy.map((column, i) => [column, cell.values[i]]));
    for (const measure of plan.measures) {
      const values = members.map(row => row[measure.column]);
      const name = measure.as ?? (measure.fn === 'count' ? 'count' : `${measure.fn}_${measure.column}`);
      out[name] = measure.fn === 'count' ? members.length
        : measure.fn === 'sum' ? values.reduce((a, b) => a + b, 0)
        : measure.fn === 'avg' ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100
        : measure.fn === 'min' ? Math.min(...values) : Math.max(...values);
    }
    out._rows = members.length;
    out._source = sha256(members.map(row => row[terms.rowId]).sort().join('|'));
    released.push(out);
  }
  const matchedRows = cells.reduce((sum, cell) => sum + cell.members.length, 0);
  const withheld = cells.length - released.length;
  const coverage = { matchedRows, coveredRows, share: matchedRows ? Math.round(coveredRows / matchedRows * 1000) / 1000 : 1 };
  released.sort((a, b) => groupBy.map(c => String(a[c]).localeCompare(String(b[c]), undefined, { numeric: true })).find(x => x) ?? 0);
  const result = { refused: false, publisher: terms.publisher, dataset: terms.dataset, version: terms.version, minGroupSize: terms.rules.minGroupSize, groups: released, withheld, withheldBelowMinimum: primary, withheldToPreventSubtraction: withheld - primary - differencing, ...(against ? { withheldAgainstEarlier: differencing } : {}), coverage };
  // A counter-offer: when a plan hides most of its rows, the code names the coarser plans (the same plan, fewer grouping
  // columns) it would release more of, judged by the same rules, so an agent can ask again instead of giving up.
  // Coverage is rounded to 5% so the offers add no exact count a caller could subtract.
  // ponytail: subsets of the grouping only; coarser value bands (weeks to months) would need the publisher to define them.
  if (offers && groupBy.length > 1 && coverage.share < 0.8) {
    const counterOffers = [];
    for (let mask = 1; mask < (1 << groupBy.length) - 1; mask++) {
      const fewer = groupBy.filter((_, i) => mask & (1 << i));
      // Judged against this plan's own release: an offer never releases what subtraction from it would reveal.
      const alternative = evaluate({ ...plan, groupBy: fewer }, rows, terms, { offers: false, against: plan });
      if (!alternative.refused && alternative.coverage.share > coverage.share) counterOffers.push({ groupBy: fewer, released: alternative.groups.length, hidden: alternative.withheld, coverage: Math.round(alternative.coverage.share * 20) / 20 });
    }
    // Most grouping columns first; then the plan's leading columns ("by week and age band" offers "by week" first),
    // then the most coverage.
    const lead = offer => offer.groupBy.map(column => groupBy.indexOf(column));
    const earlier = (a, b) => lead(a).map((at, i) => at - lead(b)[i]).find(Boolean) ?? 0;
    counterOffers.sort((a, b) => b.groupBy.length - a.groupBy.length || earlier(a, b) || b.coverage - a.coverage);
    if (counterOffers.length) {
      result.counterOffers = counterOffers.slice(0, 3);
      // The same offer as one plain next step, which a small model acts on more reliably than a list.
      const [first] = result.counterOffers;
      result.nextStep = `Most of this plan was hidden (${Math.round(coverage.share * 100)}% of rows released). This publisher's code offers group by ${first.groupBy.join(' and ')}: ${first.released} groups, about ${Math.round(first.coverage * 100)}% of rows. To take it, call data_steward again with the same filters and measures, groupBy ${JSON.stringify(first.groupBy)}, and against set to this plan.`;
    }
  }
  return result;
}

/** Re-derive one released group's fingerprint, so the caller can confirm a cited number came from these rows. */
export function fingerprint(rows, terms, groupValues, filters = []) {
  const members = rows.filter(row => filters.every(filter => matches(row, filter)) && Object.entries(groupValues).every(([column, value]) => row[column] === value));
  return { rows: members.length, source: sha256(members.map(row => row[terms.rowId]).sort().join('|')) };
}

/**
 * Keep a long release within what a model can read. The full counts stay; only the listed groups are shortened,
 * with a hint to filter. ponytail: a fixed 40; make it a terms setting if a publisher needs another limit.
 */
export function capGroups(result, max = 40) {
  if (result.refused || !result.groups || result.groups.length <= max) return result;
  return { ...result, groups: result.groups.slice(0, max), groupsReleased: result.groups.length, shown: `Showing ${max} of ${result.groups.length} released groups. Add filters for what the request asked about.` };
}
