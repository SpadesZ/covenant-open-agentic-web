// Caller-side checks for the main site. Code computes every derived number; the model only writes prose around them.

/**
 * Join two sites' released aggregates on shared grouping columns. A row only gets derived values when both sides
 * released that group and each answer covered enough of its matching rows; otherwise it says why it is blank.
 */
export function crossSiteJoin(left, right, on, { minCoverage = 0.9 } = {}) {
  const key = group => JSON.stringify(on.map(column => group[column]));
  const rightGroups = new Map(right.result.groups.map(group => [key(group), group]));
  const lowCoverage = [left, right].filter(side => side.result.coverage.share < minCoverage).map(side => side.site);
  const leftKeys = new Set(left.result.groups.map(key));
  const rows = left.result.groups.map(group => {
    const match = rightGroups.get(key(group));
    const row = { ...Object.fromEntries(on.map(column => [column, group[column]])), left: group, right: match ?? null };
    if (!match) row.blocked = `${right.site} withheld or has no group for this ${on.join(' and ')}.`;
    else if (lowCoverage.length) row.blocked = `${lowCoverage.join(' and ')} covered too few rows (below ${minCoverage * 100}%) to compare fairly.`;
    return row;
  });
  // A group only the right site released is a row too, so the table and its counts agree.
  for (const group of right.result.groups.filter(item => !leftKeys.has(key(item)))) {
    rows.push({ ...Object.fromEntries(on.map(column => [column, group[column]])), left: null, right: group, blocked: `${left.site} withheld or has no group for this ${on.join(' and ')}.` });
  }
  rows.sort((a, b) => on.map(column => String(a[column]).localeCompare(String(b[column]), undefined, { numeric: true })).find(Boolean) ?? 0);
  return { on, rows, comparable: rows.filter(row => !row.blocked).length, blocked: rows.filter(row => row.blocked).length, coverage: { [left.site]: left.result.coverage, [right.site]: right.result.coverage } };
}

const NUMBER = /(?<![\w.])-?\d+(?:,\d{3})*(?:\.\d+)?%?/g;

/**
 * Every number in a written answer must be one the program can vouch for: a released figure, a group size,
 * or a value computed by code. Years, weeks and list markers are allowed only when listed in `context`.
 */
export function checkNumbers(text, allowed, context = [], labels = []) {
  text = dashes(text);
  const known = new Set([...allowed, ...context].map(value => normalise(value)));
  const found = [];
  for (const match of maskLabels(text, labels).matchAll(NUMBER)) {
    const value = normalise(match[0]);
    found.push({ text: match[0], index: match.index, verified: known.has(value) });
  }
  return { numbers: found, unverified: found.filter(item => !item.verified) };
}

function normalise(value) {
  const number = Number(String(value).replaceAll(',', '').replace('%', ''));
  return Number.isFinite(number) ? String(Math.round(number * 100) / 100) : String(value);
}

const SKIP = new Set(['_rows', '_source']);

// The labels a released group stands for: its grouping values plus any equality filter the plan applied.
function groupLabels(group, plan) {
  const labels = new Set();
  const keys = plan?.groupBy ?? Object.keys(group).filter(key => typeof group[key] === 'string');
  for (const key of keys) if (group[key] !== undefined) labels.add(key === 'week' ? `week ${group[key]}` : String(group[key]).toLowerCase());
  for (const filter of plan?.filters ?? []) if (filter.op === '=' && filter.value !== undefined) labels.add(filter.column === 'week' ? `week ${filter.value}` : String(filter.value).toLowerCase());
  return labels;
}

/**
 * A number next to a name must have been released for that name. "Beitou: 13.65" fails when 13.65 was released
 * for week 1, even though 13.65 is a real released figure. The nearest label written before the number (within the
 * same line, up to 80 characters back) is the one it claims. Numbers with no label nearby are left to checkNumbers.
 * ponytail: nearest-label heuristic on each side; a name far from its number (another clause) is not linked.
 */
function nearestLabel(window, vocabulary, side) {
  let label = null;
  let at = side === 'last' ? -1 : Infinity;
  const better = found => side === 'last' ? found > at : found < at;
  for (const word of vocabulary) {
    const found = side === 'last' ? window.lastIndexOf(word) : window.indexOf(word);
    if (found !== -1 && better(found) && !/[a-z0-9]/.test(window[found - 1] ?? ' ') && !/[a-z]/.test(window[found + word.length] ?? ' ')) { label = word; at = found; }
  }
  for (const week of window.matchAll(/\bweek\s+(\d+)\b/g)) if (better(week.index)) { label = `week ${week[1]}`; at = week.index; }
  return label;
}

// The words a measure column is written with: sum_respiratory is "respiratory", avg_pm25 is "pm25" or "pm2.5".
// A plain count has none, because "visits" also describes respiratory visits.
const FUNCTIONS = new Set(['sum', 'avg', 'mean', 'count', 'min', 'max', 'median']);
const measureWords = key => key.split('_').filter(part => part && !FUNCTIONS.has(part)).flatMap(part => /^pm\d\d$/.test(part) ? [part, `${part.slice(0, 3)}.${part.slice(3)}`] : [part]);

export function checkLabels(text, answers) {
  text = dashes(text);
  const byValue = new Map();
  const vocabulary = new Set();
  const measures = new Set();
  for (const answer of answers) {
    for (const group of answer.result?.groups ?? []) {
      const labels = groupLabels(group, answer.plan);
      labels.forEach(label => { if (!label.startsWith('week ') && label.length > 1) vocabulary.add(label); });
      for (const [key, value] of Object.entries(group)) {
        if (typeof value !== 'number' || SKIP.has(key) || (answer.plan?.groupBy ?? []).includes(key)) continue;
        const norm = normalise(value);
        const words = measureWords(key);
        words.forEach(word => measures.add(word));
        if (!byValue.has(norm)) byValue.set(norm, []);
        byValue.get(norm).push({ labels, words });
      }
    }
  }
  const lower = text.toLowerCase();
  const results = [];
  for (const match of text.matchAll(NUMBER)) {
    // Digits that are part of a label, not a figure: age bands (0-17, 18-39, 65+) and the N in "week N".
    const next2 = text.slice(match.index + match[0].length, match.index + match[0].length + 2);
    const prev6 = text.slice(Math.max(0, match.index - 6), match.index);
    if (/^(-\d|\+)/.test(next2) || /\d-$/.test(prev6) || /week\s+$/i.test(prev6)) { results.push({ text: match[0], index: match.index, label: null, mislabeled: false, isLabel: true }); continue; }
    const candidates = byValue.get(normalise(match[0]));
    const end = match.index + match[0].length;
    const lineStart = lower.lastIndexOf('\n', match.index - 1) + 1;
    const lineEnd = lower.indexOf('\n', end) === -1 ? lower.length : lower.indexOf('\n', end);
    const nextNumber = text.slice(end).search(/\d/);
    const before = lower.slice(Math.max(lineStart, match.index - 80), match.index);
    const after = lower.slice(end, Math.min(lineEnd, end + 30, nextNumber === -1 ? Infinity : end + nextNumber + 4));
    // Writers put the name either before ("Beitou: 6.93") or after ("6.93 in week 2") the number: accept either side.
    // A name after a closing bracket, comma or semicolon starts the next item ("Beitou (14.66), Datong (6.93)"), so it
    // does not vouch for this number; without that rule a swap between neighbours would pass.
    const right = nearestLabel(after, vocabulary, 'first');
    // So does a name after a comparison word ("14.66, higher than Datong"): it is the other side of the comparison.
    const rightOwn = right && !/[),;]|\b(than|while|whereas|but|versus|vs|compared)\b/.test(after.slice(0, after.indexOf(right.startsWith('week ') ? 'week' : right)));
    const labels = [nearestLabel(before, vocabulary, 'last'), rightOwn ? right : null].filter(Boolean);
    // The measure a figure claims is the one named right after it, before the next figure or clause
    // ("420 respiratory visits"). A figure must have been released for its name and its measure together.
    // ponytail: only the words after the number are read; "respiratory visits: 2,112" is not bound to its measure.
    const unit = after.slice(0, (after.search(/(?<![\w.])\d|[,;:()\n]|\.\s/) + 1 || after.length + 1) - 1);
    const measure = [...measures].find(word => new RegExp(`(?<![a-z0-9])${word.replace('.', '\\.')}(?![a-z0-9])`).test(unit)) ?? null;
    const fits = candidate => (!labels.length || labels.some(label => candidate.labels.has(label))) && (!measure || candidate.words.includes(measure));
    // "Datong was not 14.66" denies a figure: it is wrong exactly when 14.66 is Datong's own, and fine otherwise.
    const negated = /\b(?:not|never|isn['’]t|wasn['’]t|aren['’]t|weren['’]t|rather than|instead of)\s+(?:[a-z]+\s+){0,2}$/.test(lower.slice(Math.max(lineStart, match.index - 30), match.index));
    const mislabeled = Boolean(candidates && (labels.length || measure) && (negated ? candidates.some(fits) : !candidates.some(fits)));
    results.push({ text: match[0], index: match.index, label: labels.length || measure ? `${negated ? 'not ' : ''}${[...labels, ...(measure ? [measure] : [])].join(' / ')}` : null, mislabeled, ...(negated ? { negated } : {}) });
  }
  return { numbers: results, mislabeled: results.filter(item => item.mislabeled) };
}

// Words that state an extreme or an order between two names.
const MAX = /\bthe (?:highest|most|largest|greatest)\b|\b(?:highest|maximum)\b/;
const MIN = /\bthe (?:lowest|fewest|least|smallest)\b|\b(?:lowest|minimum)\b/;
const COMPARATIVE = /\b(higher|more|greater|larger|lower|fewer|less|smaller)\b(?=[^.;]*\bthan\b)/;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A stated extreme or order must agree with the released figures: "Datong had the highest PM2.5" is checked against
 * every district's released PM2.5, and "Datong had more respiratory visits than Beitou" against those two figures.
 * Only releases grouped by one column are used, and a clause is checked only when its measure and names are clear.
 * ponytail: clause-level heuristic; shares and other computed values are left to the page's own table.
 */
export function checkComparisons(text, answers) {
  const fields = [];
  for (const answer of answers) {
    const by = answer.plan?.groupBy ?? [];
    if (by.length !== 1 || answer.result?.refused) continue;
    const label = group => by[0] === 'week' ? `week ${group.week}` : String(group[by[0]]).toLowerCase();
    const keys = new Set((answer.result?.groups ?? []).flatMap(group => Object.keys(group)).filter(key => !SKIP.has(key) && key !== by[0]));
    for (const key of keys) {
      const values = new Map((answer.result.groups ?? []).filter(group => typeof group[key] === 'number').map(group => [label(group), group[key]]));
      fields.push({ key, words: key === 'count' ? ['visits'] : measureWords(key), values });
    }
  }
  const has = (clause, word) => new RegExp(`(?<![a-z0-9])${escape(word)}(?![a-z0-9])`).test(clause);
  // A clause's measure: a named one ("respiratory", "pm2.5") first; plain "visits" means the count.
  const measureOf = clause => {
    const named = fields.filter(field => field.key !== 'count' && field.words.some(word => has(clause, word)));
    if (named.length) return named.length === 1 ? named[0] : null;
    const counts = fields.filter(field => field.key === 'count');
    return counts.length === 1 && has(clause, 'visits') ? counts[0] : null;
  };
  const results = [];
  for (const sentence of dashes(text).toLowerCase().split(/(?<=[.!?])\s+|\n+/)) {
    const sentenceMeasure = measureOf(sentence);
    for (const clause of sentence.split(/,\s*(?:and|while|whereas|but)\b|;|\b(?:while|whereas)\b/)) {
      const field = measureOf(clause) ?? sentenceMeasure;
      if (!field) continue;
      const named = [...field.values.keys()].map(name => ({ name, at: clause.search(new RegExp(`(?<![a-z0-9])${escape(name)}(?![a-z0-9])`)) })).filter(item => item.at !== -1).sort((a, b) => a.at - b.at);
      const comparative = clause.match(COMPARATIVE);
      if (comparative) {
        const than = clause.indexOf('than', comparative.index);
        if (named.length === 2 && named[0].at < than && named[1].at > than) {
          const [a, b] = named.map(item => field.values.get(item.name));
          const ok = /higher|more|greater|larger/.test(comparative[1]) ? a > b : a < b;
          results.push({ text: clause.trim(), ok, reason: `${named[0].name} ${comparative[1]} than ${named[1].name} (${field.key}: ${a} vs ${b})` });
        }
        continue;
      }
      const max = MAX.test(clause), min = MIN.test(clause);
      if (max === min || named.length !== 1) continue;
      const all = [...field.values.values()];
      const value = field.values.get(named[0].name);
      const ok = value === (max ? Math.max(...all) : Math.min(...all));
      results.push({ text: clause.trim(), ok, reason: `${named[0].name} as the ${max ? 'highest' : 'lowest'} ${field.key} (${value})` });
    }
  }
  return { comparisons: results, wrong: results.filter(item => !item.ok) };
}

/** The numbers a report may cite: every released measure and group size, plus code-computed join values. */
// Group names that contain digits ("65+", "18-39", "week 12") are labels, not figures: checkNumbers skips them.
export function releasedLabels(answers) {
  const labels = new Set();
  for (const answer of answers) {
    for (const group of answer.result.groups ?? []) for (const [column, value] of Object.entries(group)) {
      if (column === 'week') labels.add(`week ${value}`);
      else if (typeof value === 'string' && /\d/.test(value)) labels.add(value);
    }
    for (const filter of answer.plan?.filters ?? []) if (filter.op === '=' && /\d/.test(String(filter.value))) labels.add(filter.column === 'week' ? `week ${filter.value}` : String(filter.value));
  }
  return [...labels];
}

// Blank out label text, keeping every other character at its index so highlights still line up.
// Models write ranges with en dashes, minus signs and the like ("0–17"). Each becomes a hyphen, one character for one,
// so the positions of highlighted numbers stay where they were.
const dashes = text => text.replace(/[‐-―−]/g, '-');

function maskLabels(text, labels) {
  let masked = text;
  for (const label of labels) {
    const pattern = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/-/g, '\\s*-\\s*').replace(/ /g, '\\s+');
    masked = masked.replace(new RegExp(`(?<![\\w.])${pattern}(?![\\w.])`, 'gi'), match => ' '.repeat(match.length));
  }
  return masked;
}

export function allowedNumbers(answers, computed = []) {
  const values = [...computed];
  for (const answer of answers) {
    const { result } = answer;
    for (const group of result.groups ?? []) {
      for (const [name, value] of Object.entries(group)) if (typeof value === 'number' && name !== '_source') values.push(value);
    }
    // The release summary is published by the same code: how many groups, how many hidden, and coverage (also as a percent).
    const coverage = result.coverage ?? {};
    for (const value of [result.groups?.length, result.groupsReleased, result.withheld, result.withheldBelowMinimum, result.withheldToPreventSubtraction, coverage.matchedRows, coverage.coveredRows]) if (typeof value === 'number') values.push(value);
    if (typeof coverage.share === 'number') values.push(coverage.share, Math.round(coverage.share * 1000) / 10, Math.round(coverage.share * 100));
  }
  return values;
}

/**
 * The receipt's verdict on its own answer (audit C-04). A receipt is issued for any model answer whose releases the
 * publishers' code reproduces, so a wrong answer can still be shown to be wrong later; but its status says "traced" only
 * when every figure traces, and otherwise names what does not. check: the result of the desk's answer check.
 */
export function receiptVerdict(check) {
  const figures = n => `${n} figure${n === 1 ? '' : 's'}`;
  const problems = [
    check.unverified ? `${figures(check.unverified)} cannot be traced to a release` : '',
    check.mislabeled ? `${figures(check.mislabeled)} ${check.mislabeled === 1 ? 'sits' : 'sit'} next to the wrong name` : '',
    check.wrongComparisons ? `${check.wrongComparisons} stated comparison${check.wrongComparisons === 1 ? '' : 's'} ${check.wrongComparisons === 1 ? 'contradicts' : 'contradict'} the releases` : ''
  ].filter(Boolean);
  return problems.length
    ? { passed: false, text: `Receipt issued, and it records that this answer fails the check: ${problems.join('; ')}. Anyone checking the receipt sees the same.` }
    : { passed: true, text: `Receipt issued: every release was reproduced by the publishers’ pinned code, and all ${figures(check.figures)} in the answer trace to a release.` };
}

/**
 * Does a re-run of a plan give the release a receipt recorded? A recorded refusal matches only a re-run that is refused
 * too (audit C-04: otherwise a receipt could claim "refused" for a plan the code would release, and skip the re-run).
 */
export function releaseMatches(again, recorded) {
  if (!again || !recorded) return false;
  if (recorded.refused || again.refused) return Boolean(recorded.refused) && Boolean(again.refused);
  return JSON.stringify(again.groups) === JSON.stringify(recorded.groups) && again.withheld === recorded.withheld && again.withheldToPreventSubtraction === recorded.withheldToPreventSubtraction;
}

/**
 * The exact bytes a private Tessera server signs (audit C-06): the route, the request it answered (the plan), the time
 * it answered and the body it sent. A receipt that keeps these four can be checked later; changing the plan beside a
 * release, or its time, breaks the signature, not only changing the release.
 */
export function signedMessage({ route, request, issuedAt, body }) {
  return JSON.stringify({ format: 'tessera-signed/v2', route, request, issuedAt, body: String(body) });
}

/** A private receipt is checked release by release, up to this many; a receipt with more does not pass. */
export const PRIVATE_RELEASE_LIMIT = 20;
export function releaseCountProblem(count, limit = PRIVATE_RELEASE_LIMIT) {
  return count > limit ? `This receipt holds ${count} releases; the desk checks at most ${limit}, so it cannot vouch for the rest and does not pass the receipt.` : null;
}
