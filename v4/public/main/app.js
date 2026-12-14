import { crossSiteJoin, checkNumbers, checkLabels, checkComparisons, allowedNumbers, releasedLabels, receiptVerdict, releaseMatches, signedMessage, releaseCountProblem, PRIVATE_RELEASE_LIMIT } from './verify.js';
import { createConsent } from './consent.js';
import { readableProblems } from './problems.js';

const $ = id => document.getElementById(id);
const QUESTIONS = {
  compare: 'Compare average PM2.5 and the share of respiratory clinic visits by district.',
  detail: 'Break down respiratory clinic visits in Datong by week and age band, next to Datong’s weekly average PM2.5.',
  breach: 'List each patient’s clinic visits in Datong.'
};
const sites = {};
// A publisher in running prose: "Northside Clinics’ code", not "Northside Clinics (sample)’s code".
const whose = terms => { const name = terms.publisher.replace(/\s*\([^)]*\)$/, ''); return name.endsWith('s') ? `${name}’` : `${name}’s`; };
let current = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function log(text) {
  const item = el('li', '', `${new Date().toLocaleTimeString()} · ${text}`);
  $('log').prepend(item);
}

function setState(key, text, tone = '') {
  const pill = key === 'main' ? $('state-main') : document.querySelector(`#site-${key} [data-field=state]`);
  pill.textContent = text;
  pill.dataset.tone = tone;
}

// Consent before contact: no other site is contacted until the visitor agrees. The dialog (or the on-screen panel the
// visitor pressed) names each origin and why; one yes covers those origins for this visit only.
const SITES_PURPOSE = 'Read the data sites’ public manifest, terms and pinned code, and run that code in a sandbox in this browser. Nothing you type is sent to them.';
// The question is asked on the page itself (a <dialog>), not in a browser pop-up. Only "Allow for this visit" says yes;
// "Not now", Esc or closing it any other way is a no. Asks wait their turn, so two are never on screen at once.
let asking = Promise.resolve();
function askOnPage({ title, purpose, hosts, detail = '' }) {
  const next = asking.then(() => new Promise(resolve => {
    const dialog = $('consent-dialog');
    $('consent-dialog-title').textContent = title;
    $('consent-dialog-purpose').textContent = purpose;
    $('consent-dialog-hosts').replaceChildren(...hosts.map(host => el('li', '', host)));
    $('consent-dialog-detail').textContent = detail;
    $('consent-dialog-detail').hidden = !detail;
    dialog.returnValue = 'decline';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'allow'), { once: true });
    dialog.showModal();
  }));
  asking = next.catch(() => {});
  return next;
}
$('consent-dialog').addEventListener('cancel', () => { $('consent-dialog').returnValue = 'decline'; });
const consent = createConsent({
  ask: ({ origins, purpose, onScreen }) => onScreen || askOnPage({ title: 'Allow this page to contact other sites?', purpose, hosts: origins.map(origin => new URL(origin).host) })
});
let siteUrls = null;
let sitesLoading = null;
const sitesReady = () => Boolean(sites.air && sites.clinic);
async function readSiteUrls() {
  siteUrls ??= (await (await fetch('./sites.json')).json()); // same origin: this page's own file
  return siteUrls;
}
/** Load both data sites' terms, after the visitor's approval. Returns false when they decline. */
async function ensureSites({ onScreen = false } = {}) {
  if (sitesReady()) return true;
  const urls = await readSiteUrls();
  const origins = Object.values(urls).map(url => new URL(url).origin);
  if (!await consent.allow(origins, SITES_PURPOSE, { onScreen })) {
    log('declined contact with the data sites');
    for (const key of Object.keys(urls)) setState(key, 'Not contacted', 'bad');
    return false;
  }
  $('consent-panel').hidden = true;
  sitesLoading ??= loadSites(urls).catch(error => { sitesLoading = null; throw error; });
  await sitesLoading;
  return true;
}
const DECLINED = 'You did not allow contact with the data sites, so nothing was loaded or run. Select “Allow and load their terms” when you are ready.';

async function loadSites(urls) {
  for (const [key, url] of Object.entries(urls)) {
    const origin = new URL(url).origin;
    const [manifest, terms] = await Promise.all([fetch(`${origin}/agent-manifest.json`).then(r => r.json()), fetch(`${origin}/terms.json`).then(r => r.json())]);
    sites[key] = { key, url, origin, manifest, terms };
    const card = $(`site-${key}`);
    card.querySelector('[data-field=publisher]').textContent = terms.publisher;
    card.querySelector('[data-field=licence]').textContent = terms.licence.split('. ')[0] + '.';
    card.querySelector('[data-field=rules]').replaceChildren(...[
      terms.rules.aggregateOnly ? 'Aggregates only' : 'Rows allowed',
      `Groups under ${terms.rules.minGroupSize} ${terms.rowNoun ?? 'rows'} hidden`,
      ...Object.entries(terms.rules.minSensitiveCount ?? {}).map(([column, min]) => `${column[0].toUpperCase()}${column.slice(1)} counts of 1–${min - 1} hidden`),
      'Identifiers blocked',
      ...(terms.obligations?.attribution ? ['Attribution required'] : [])
    ].map(text => el('li', '', text)));
    card.querySelector('[data-field=pin]').textContent = `${new URL(url).host} · code pinned ${manifest.coded_tools.integrity.slice(0, 18)}…`;
    setState(key, 'Terms loaded', 'ok');
  }
}

// The runtime trace names a peer by host (127.0.0.1:8823), not by full origin.
const siteFor = origin => Object.values(sites).find(site => site.origin === origin || new URL(site.origin).host === origin);

/** Pull each site's last DataSteward result out of the runtime trace: the figures come from code, not from the model's text. */
function answersFromTrace(events) {
  const answers = {};
  for (const event of events) {
    if (event.phase !== 'end' || event.kind !== 'tool_call' || event.toolKind !== 'coded (sandbox)' || event.tool !== 'DataSteward') continue;
    const site = siteFor(event.origin) ?? Object.values(sites).find(item => String(event.origin ?? '').includes(item.origin));
    if (!site) continue;
    const attempt = { plan: event.args?.plan ?? event.args, ...(event.args?.plan && event.args?.against ? { against: event.args.against } : {}), result: event.result };
    const earlier = answers[site.key]?.attempts ?? [];
    answers[site.key] = { ...attempt, attempts: [...earlier, attempt] };
  }
  return answers;
}

function share(group) {
  // Only when the site released both figures; a missing sum must show as missing, not NaN.
  return group.count && typeof group.sum_respiratory === 'number' ? Math.round(group.sum_respiratory / group.count * 1000) / 10 : null;
}

function render(run) {
  current = run;
  // A new run clears the direct-code panel, so its last result is never read as part of this run.
  $('probe-plan').hidden = true;
  $('probe-table').hidden = true;
  for (const button of document.querySelectorAll('[data-probe]')) button.setAttribute('aria-pressed', 'false');
  $('probe-result').textContent = '';
  delete $('probe-result').dataset.tone;
  // An edited copy (see "See a wrong answer caught") gets no receipt: receipts are for answers a model wrote.
  $('download-receipt').disabled = Boolean(run.edited);
  $('show-wrong').hidden = true;
  $('edited-banner').hidden = !run.edited;
  $('run-kind').textContent = run.edited ? 'Edited copy' : run.recorded ? `Recorded run · ${run.model}${run.recordedAt ? ` · ${run.recordedAt}` : ''}` : `Live run · ${run.model}`;
  $('run-kind').dataset.kind = run.edited ? 'edited' : run.recorded ? 'recorded' : 'live';
  $('edited-banner').textContent = run.edited ? `Edited copy, not the model’s answer: the figures for ${run.edited} are swapped. The page marks both, and no receipt is issued.` : '';
  // The terms in force for this answer: each answering site's own rules, applied by its own code, side by side.
  const inForce = ['air', 'clinic'].filter(key => run.answers[key] && sites[key]).map(key => {
    const { terms } = sites[key];
    const rules = [`groups of ${terms.rules.minGroupSize}+ ${terms.rowNoun ?? 'rows'}`, ...Object.entries(terms.rules.minSensitiveCount ?? {}).map(([column, min]) => `no ${column} count of 1–${min - 1}, nor all but 1–${min - 1} (0 is shown)`), 'no identifiers', ...(terms.obligations?.attribution ? ['attribution'] : [])];
    return `${terms.publisher}: ${rules.join(', ')}`;
  });
  $('terms-in-force').textContent = inForce.length ? `Terms in force for this answer · ${inForce.join(' · ')} · the desk joins only groups both released.` : '';
  $('receipt-status').dataset.tone = '';
  $('receipt-status').textContent = run.edited ? 'No receipt for an edited copy: receipts are issued only for answers a model wrote.' : 'A receipt lets anyone re-check this answer later, without a model.';
  $('receipt-verdict').textContent = '';
  $('receipt-result').replaceChildren();
  $('receipt-file').value = '';
  $('receipt-name').textContent = 'No file chosen';
  $('results').hidden = false;
  const air = run.answers.air && { site: 'air', result: run.answers.air.result };
  const clinic = run.answers.clinic && { site: 'clinic', result: run.answers.clinic.result };

  // What the publishers' code did in this run, above the answer: refused plans and hidden groups.
  // Each refusal with the code's own reason: a malformed plan is not a privacy refusal, and the summary must not read as one.
  const refusals = ['air', 'clinic'].flatMap(key => (run.answers[key]?.attempts ?? [run.answers[key]]).filter(attempt => attempt?.result?.refused).map(attempt => `${sites[key]?.terms.publisher ?? key} refused a plan grouping by ${(attempt.plan?.groupBy ?? []).join(', ') || 'nothing'} (${String(readableProblems(attempt.result, attempt.plan)[0] ?? '').replace(/\.$/, '')})`));
  const hidden = ['air', 'clinic'].map(key => {
    const answer = run.answers[key];
    const result = answer?.result;
    if (!result || result.refused) return null;
    // A counter-offer taken: the first plan's hiding, then what the plan it took released.
    const offered = (answer.attempts ?? []).slice(0, -1).find(item => !item.result?.refused && (item.result?.counterOffers ?? []).some(offer => JSON.stringify(offer.groupBy) === JSON.stringify(answer.plan?.groupBy ?? [])));
    if (offered) return `${sites[key]?.terms.publisher ?? key} hid ${offered.result.withheld} groups of the first plan and offered a coarser one, which its agent took (${result.withheld} hidden there)`;
    const count = result.withheld ?? 0;
    return count ? `${sites[key]?.terms.publisher ?? key} hid ${count} group${count === 1 ? '' : 's'}` : null;
  }).filter(Boolean);
  const events = [...refusals, ...hidden];
  // The run at a glance: who was asked, what each publisher's code did with its agent's plan, what this page checked.
  const asked = ['air', 'clinic'].filter(key => run.answers[key]?.plan || run.answers[key]?.attempts?.length);
  const steps = [{ who: 'Data desk agent', what: asked.length ? `asked ${asked.map(key => sites[key]?.terms.publisher ?? key).join(' and ')}` : 'asked no site; the model answered alone' }];
  for (const key of asked) {
    const answer = run.answers[key];
    const result = answer.result;
    const refusedFirst = (answer.attempts ?? []).slice(0, -1).some(attempt => attempt.result?.refused);
    const offer = result.counterOffers?.[0];
    steps.push({ who: `${sites[key] ? whose(sites[key].terms) : `${key}’s`} code`, tone: result.refused ? 'bad' : refusedFirst ? 'warn' : '', what: result.refused ? 'refused the plan' : [`${refusedFirst ? 'refused a plan, then ' : ''}released ${result.groupsReleased ?? result.groups.length} group${(result.groupsReleased ?? result.groups.length) === 1 ? '' : 's'}`, `hid ${result.withheld}`, ...(offer ? [`offered: by ${offer.groupBy.join(' × ').replaceAll('_', ' ')}`] : [])].join(' · ') });
  }
  steps.push({ who: 'This page', id: 'step-page', what: 'checks every figure' });
  $('run-steps').replaceChildren(...steps.map(step => {
    const item = el('li', step.tone ?? '');
    if (step.id) item.id = step.id;
    item.append(el('b', '', step.who), el('span', '', step.what));
    return item;
  }));
  const noPlan = !['air', 'clinic'].some(key => run.answers[key]?.plan || run.answers[key]?.attempts?.length);
  $('governance').hidden = !events.length && !noPlan;
  const jump = (text, target, focus) => {
    const link = el('a', '', text);
    link.href = `#${target}`;
    link.addEventListener('click', event => { event.preventDefault(); $(target).scrollIntoView({ behavior: 'smooth', block: 'start' }); if (focus) $(focus).focus({ preventScroll: true }); });
    return link;
  };
  if (noPlan) {
    $('download-receipt').disabled = true;
    $('receipt-status').textContent = 'No receipt: no publisher’s code ran in this run, so there is no release to reproduce.';
    // A model may decline by itself; that is its choice, not the publisher's code. Show where the code's check is.
    $('governance').replaceChildren(el('strong', '', 'Publishers’ code in this run: '), 'none ran, because the model answered without sending any site a plan. ', jump('Send a patient-ID plan straight to the clinic’s code', 'probe-title', 'probe-patients'));
  } else {
    $('governance').replaceChildren(el('strong', '', 'Publishers’ code in this run: '), `${events.join(' · ')}. `, jump('See what each site released', 'released-title'));
  }

  // What each site released.
  $('released').replaceChildren(...['air', 'clinic'].map(key => {
    const card = el('article', 'release');
    card.append(el('h3', '', sites[key]?.terms.publisher ?? key));
    const answer = run.answers[key];
    if (!answer) { card.append(el('p', 'muted', 'Not asked in this run.')); setState(key, 'Not asked'); return card; }
    const { result, plan } = answer;
    const refusedBefore = (answer.attempts ?? []).slice(0, -1).filter(item => item.result?.refused);
    for (const attempt of refusedBefore) {
      card.append(el('p', 'refused-attempt', `Earlier plan refused · group by ${(attempt.plan?.groupBy ?? []).join(', ')} · ${readableProblems(attempt.result, attempt.plan).join(' ')}`));
    }
    // The agent took a counter-offer: an earlier plan's release offered exactly the plan it ran next.
    const offeredBy = (answer.attempts ?? []).slice(0, -1).find(item => !item.result?.refused && (item.result?.counterOffers ?? []).some(offer => JSON.stringify(offer.groupBy) === JSON.stringify(plan?.groupBy ?? [])));
    if (offeredBy) {
      const first = offeredBy.result;
      card.append(el('p', 'offer-taken', `First plan · group by ${(offeredBy.plan?.groupBy ?? []).join(' × ').replaceAll('_', ' ')}: ${first.groups.length} groups released, ${first.withheld} hidden, ${Math.round(first.coverage.share * 100)}% of rows. The code offered coarser plans, and the agent took one: group by ${(plan?.groupBy ?? []).join(' × ').replaceAll('_', ' ')}.`));
      answer.offerTaken = true;
      answer.offerFrom = offeredBy.plan;
    }
    const filters = (plan?.filters ?? []).map(f => `${f.column} ${f.op} ${Array.isArray(f.value) ? f.value.join('/') : f.value}`).join(', ');
    card.append(el('p', 'plan', `${refusedBefore.length || offeredBy ? 'Then the agent ran' : 'Plan'} · ${filters ? `where ${filters} · ` : ''}group by ${(plan?.groupBy ?? []).join(', ') || 'nothing'} · ${(plan?.measures ?? []).map(m => m.fn + (m.column && m.fn !== 'count' ? `(${m.column})` : '')).join(', ') || 'no measures'}`));
    if (result.refused) {
      card.dataset.tone = 'bad';
      card.append(el('p', 'refused', 'Refused by the publisher’s code'), ...readableProblems(result, plan).map(problem => el('p', 'problem', problem)));
      setState(key, 'Refused', 'bad');
      return card;
    }
    // The rules themselves are stated once, in the terms line above the cards.
    const terms = sites[key]?.terms;
    const stats = el('dl', 'stats');
    for (const [label, value] of [['Groups released', result.groupsReleased ? `${result.groupsReleased} (first ${result.groups.length} sent to the model)` : result.groups.length], ['Hidden: too small or too revealing', result.withheldBelowMinimum], ['Hidden against subtraction', result.withheldToPreventSubtraction], ...(result.withheldAgainstEarlier ? [['Hidden against the first plan’s release', result.withheldAgainstEarlier]] : []), ['Rows covered', `${Math.round(result.coverage.share * 1000) / 10}%`]]) {
      stats.append(el('dt', '', label), el('dd', '', String(value)));
    }
    card.append(stats);
    // After a counter-offer, the grid shows the first plan's cells: that is where the code hid most of the request.
    const grid = suppressionGrid(result, plan, key) ?? (offeredBy ? suppressionGrid(offeredBy.result, offeredBy.plan, key) : null);
    if (grid) card.append(grid);
    // Counter-offers come from the publisher's code. A recorded release from before offers existed gets them by asking
    // the same pinned code again, in the sandbox and with no model.
    const offersLine = offers => el('p', 'offers', `Counter-offers from ${whose(terms)} code: ${offers.map(offer => `group by ${offer.groupBy.join(' × ').replaceAll('_', ' ')}: ${offer.released} groups, about ${Math.round(offer.coverage * 100)}% of rows`).join(' · ')}. An agent may ask again with one; this code still decides.`);
    if (result.counterOffers) card.append(offersLine(result.counterOffers));
    else if ((plan?.groupBy?.length ?? 0) > 1 && result.coverage.share < 0.8 && sites[key]) {
      rerun(sites[key].origin, sites[key].manifest.coded_tools.integrity, plan).then(again => {
        if (!again.counterOffers || !card.isConnected) return;
        card.append(offersLine(again.counterOffers));
        (run.offers ??= {})[key] = again.counterOffers;
        if (run.aligned?.site === key && !run.aligned.offered) alignSites(run).catch(() => {});
      }).catch(() => {});
    }
    setState(key, 'Answered', 'ok');
    return card;
  }));

  // Side by side, joined in code on released groups only.
  const rows = $('compare');
  rows.replaceChildren();
  $('compare').closest('.table-wrap').hidden = false;
  const computed = [];
  let summary = '';
  const sameGrouping = air && clinic && JSON.stringify(run.answers.air.plan?.groupBy ?? []) === JSON.stringify(run.answers.clinic.plan?.groupBy ?? []);
  if (air && clinic && !air.result.refused && !clinic.result.refused && !sameGrouping) {
    $('compare-note').dataset.tone = 'warn';
    $('compare-note').textContent = `Not joined as written: the sites grouped differently (${(run.answers.air.plan?.groupBy ?? []).join(' × ').replaceAll('_', ' ') || 'nothing'} vs ${(run.answers.clinic.plan?.groupBy ?? []).join(' × ').replaceAll('_', ' ') || 'nothing'}). Where one grouping contains the other, the page aligns them below.`;
  } else if (air && clinic && !air.result.refused && !clinic.result.refused && JSON.stringify(run.answers.air.plan.groupBy) !== '["district"]') {
    // Both grouped the same way, but not by district: the aligned table below joins them on that grouping.
    delete $('compare-note').dataset.tone;
    $('compare-note').textContent = `Both sites grouped by ${(run.answers.air.plan.groupBy ?? []).join(' × ').replaceAll('_', ' ') || 'nothing'}, so the page joins them on it below.`;
  } else if (air && clinic && !air.result.refused && !clinic.result.refused) {
    const joined = crossSiteJoin(air, clinic, ['district']);
    delete $('compare-note').dataset.tone;
    // The share column only when the clinic's release has respiratory sums; a question about visits alone has none.
    const withShare = joined.rows.some(row => row.right && typeof row.right.sum_respiratory === 'number');
    $('compare').closest('table').classList.toggle('no-share', !withShare);
    const [maxPm, maxVisits, maxShare] = [largest(joined.rows.map(row => row.left?.avg_pm25)), largest(joined.rows.map(row => row.right?.count)), largest(joined.rows.map(row => row.blocked ? null : share(row.right)))];
    for (const row of joined.rows) {
      const tr = el('tr');
      const ratio = row.blocked ? null : share(row.right);
      if (ratio !== null) computed.push(ratio);
      const shareCell = el('td', 'num-cell share-cell', ratio === null ? '—' : `${ratio.toFixed(1)}%`);
      if (ratio !== null && maxShare) shareCell.append(bar(ratio, maxShare));
      tr.append(el('td', '', row.district),
        numberCell('air', row.left, 'avg_pm25', row.left?.avg_pm25, null, maxPm),
        numberCell('clinic', row.right, 'count', row.right?.count, null, maxVisits),
        shareCell,
        row.blocked ? el('td', 'blocked', row.blocked) : ratio === null && withShare ? el('td', 'muted', 'No share: no respiratory sum for this district') : el('td', 'okay', 'Comparable'));
      rows.append(tr);
    }
    // The comparison the question asks for, computed here from the released figures (the model only words the answer).
    const ranked = joined.rows.filter(row => !row.blocked && share(row.right) !== null);
    if (ranked.length > 1) {
      const by = value => [...ranked].sort((a, b) => value(b) - value(a));
      const [shareHigh, shareLow] = [by(row => share(row.right))[0], by(row => share(row.right)).at(-1)];
      const [airHigh, airLow] = [by(row => row.left?.avg_pm25 ?? -Infinity)[0], by(row => row.left?.avg_pm25 ?? Infinity).at(-1)];
      summary = `Computed by this page from the released figures: the respiratory share of visits is highest in ${shareHigh.district} (${share(shareHigh.right).toFixed(1)}%) and lowest in ${shareLow.district} (${share(shareLow.right).toFixed(1)}%); average PM2.5 is highest in ${airHigh.district} (${airHigh.left.avg_pm25} µg/m³) and lowest in ${airLow.district} (${airLow.left.avg_pm25} µg/m³).`;
    }
    const missing = withShare ? joined.rows.filter(row => !row.blocked && share(row.right) === null).length : 0;
    $('compare-note').textContent = `${joined.comparable - missing} comparable · ${joined.blocked} not comparable${missing ? ` · ${missing} without a share` : ''} · Select any green figure, here or in the answer, to see where it came from.`;
  } else {
    $('compare-note').dataset.tone = 'warn';
    $('compare-note').textContent = 'Nothing to compare: a site refused or was not asked.';
  }

  $('compare').closest('.table-wrap').hidden = !rows.children.length;
  $('computed-summary').textContent = summary;
  $('computed-summary').hidden = !summary;

  // The written answer: every number must trace to a released or code-computed figure.
  const allowed = allowedNumbers([air, clinic].filter(Boolean).filter(side => !side.result.refused), computed);
  // A real figure placed next to the wrong district or week is as wrong as an invented one.
  const released = ['air', 'clinic'].map(key => run.answers[key]).filter(answer => answer && !answer.result.refused);
  const { numbers, unverified } = checkNumbers(run.answer, allowed, [2025], releasedLabels(released));
  const { mislabeled } = checkLabels(run.answer, released);
  const { comparisons, wrong: wrongComparisons } = checkComparisons(run.answer, released);
  const wrongLabel = new Map(mislabeled.map(item => [item.index, item.label]));
  // Each released figure, so a figure in the answer opens the same trace as the table.
  const figures = new Map();
  for (const key of ['air', 'clinic']) {
    const site = run.answers[key];
    if (!site || site.result.refused) continue;
    for (const group of site.result.groups ?? []) for (const [field, value] of Object.entries(group)) {
      if (typeof value !== 'number' || field === '_source' || (site.plan?.groupBy ?? []).includes(field)) continue;
      const norm = String(Math.round(value * 100) / 100);
      if (!figures.has(norm)) figures.set(norm, { key, group, field });
    }
  }
  const answer = $('answer');
  answer.replaceChildren();
  let at = 0;
  // A figure stays on one line with the bracket or quote around it ("Beitou (6.93" never breaks after the bracket).
  let wrap = null;
  const take = text => { const lead = wrap ? (/^[)\]”",.;:!?%]+/.exec(text)?.[0] ?? '') : ''; if (lead) wrap.append(lead); return text.slice(lead.length); };
  for (const number of numbers) {
    const before = take(run.answer.slice(at, number.index));
    const glue = /[(\[“"$€£]+$/.exec(before)?.[0] ?? '';
    answer.append(document.createTextNode(before.slice(0, before.length - glue.length)));
    const label = wrongLabel.get(number.index);
    const ok = number.verified && !label;
    const figure = ok && !number.text.endsWith('%') ? figures.get(String(Math.round(Number(number.text.replaceAll(',', '')) * 100) / 100)) : null;
    const span = el(figure ? 'button' : 'span', `num ${ok ? 'ok' : 'bad'}${figure ? ' traceable' : ''}`, number.text);
    if (label) span.title = `Released, but not for ${label}`;
    else if (ok && !figure) span.title = 'Computed on this page from released figures, or part of a release summary';
    if (figure) { span.type = 'button'; span.addEventListener('click', () => openTrace(figure.key, figure.group, figure.field, span)); }
    wrap = el('span', 'nowrap');
    wrap.append(glue, span);
    answer.append(wrap);
    at = number.index + number.text.length;
  }
  answer.append(document.createTextNode(take(run.answer.slice(at))));
  if ($('step-page')) $('step-page').lastChild.textContent = numbers.length ? `checked all ${numbers.length} figure${numbers.length === 1 ? '' : 's'} in the answer` : 'found no figures to check';
  // A long answer is folded so the released figures stay in view; the check below still covers every line.
  const long = run.answer.split('\n').length > 14;
  answer.classList.toggle('folded', long);
  $('answer-toggle').hidden = !long;
  $('answer-toggle').setAttribute('aria-expanded', 'false');
  $('answer-toggle').dataset.show = `Show the whole answer (${numbers.length} figures, each checked below)`;
  $('answer-toggle').textContent = $('answer-toggle').dataset.show;
  const problems = [
    unverified.length && `${unverified.length} number${unverified.length === 1 ? '' : 's'} could not be traced to a released figure`,
    mislabeled.length && `${mislabeled.length} released number${mislabeled.length === 1 ? ' is' : 's are'} attached to the wrong name (${mislabeled.slice(0, 3).map(item => `${item.text} next to ${item.label.replace(/\b[a-z]/g, letter => letter.toUpperCase())}`).join('; ')})`,
    wrongComparisons.length && `${wrongComparisons.length} stated comparison${wrongComparisons.length === 1 ? '' : 's'} contradict${wrongComparisons.length === 1 ? 's' : ''} the released figures (${wrongComparisons.slice(0, 2).map(item => item.reason).join('; ')})`
  ].filter(Boolean);
  $('answer-check').textContent = problems.length
    ? `${problems.join('. ')}.`
    : numbers.length === 0 ? 'The answer contains no figures to check.'
    : numbers.length === 1 ? 'The one number in the answer traces to a released figure for the name beside it.' : `All ${numbers.length} numbers trace to released figures or to comparisons computed on this page, and none sits next to the wrong name.`;
  if (!problems.length && comparisons.length) $('answer-check').textContent += ` The ${comparisons.length === 1 ? 'one highest, lowest or “more than” it states agrees' : `${comparisons.length} highest, lowest or “more than” statements agree`} with them.`;
  if (long) $('answer-check').textContent += ' This covers the folded lines too.';
  $('answer-check').dataset.tone = problems.length ? 'bad' : 'ok';
  // Obligations travel in each site's terms. The page attaches them in code whenever that site's figures appear:
  // in the side-by-side table, or as a figure in the answer that traces to the site's release.
  const tableUsed = rows.children.length > 0;
  const answerUses = key => checkNumbers(run.answer, allowedNumbers([{ site: key, result: run.answers[key].result }]), [], releasedLabels(released)).numbers.some(item => item.verified);
  const owed = ['air', 'clinic'].filter(key => run.answers[key] && !run.answers[key].result.refused && sites[key]?.terms.obligations?.attribution && (tableUsed || answerUses(key)));
  run.owed = owed;
  $('attribution').replaceChildren(...(owed.length ? [el('span', 'attribution-label', 'Required by the publisher’s terms · ')] : []), ...owed.map(key => el('span', '', `${sites[key].terms.obligations.attribution} `)));
  $('attribution').hidden = !owed.length;
  // Two released figures attached to different districts: enough to show what a wrong answer looks like.
  const releasedFigure = item => !item.text.endsWith('%') && figures.has(String(Math.round(Number(item.text.replaceAll(',', '')) * 100) / 100));
  const labelled = checkLabels(run.answer, released).numbers.filter(item => item.label && !item.mislabeled && !item.isLabel && releasedFigure(item));
  // Districts that are not neighbours in the text: the check accepts a name on either side of a figure, so a swap
  // between neighbours can leave the right name beside it. That limit is documented; the demo shows a clear case.
  const names = item => new Set(item.label.split(' / '));
  const pair = labelled.flatMap((a, i) => labelled.slice(i + 1).map(b => [a, b])).find(([a, b]) => a.text !== b.text && ![...names(a)].some(name => names(b).has(name)));
  $('show-wrong').hidden = run.edited || !pair;
  const districtNames = new Set(released.flatMap(answer => (answer.result.groups ?? []).map(group => String(group.district ?? '').toLowerCase())).filter(Boolean));
  const kind = pair && pair.every(item => districtNames.has(item.label.split(' / ')[0])) ? 'districts' : 'groups';
  $('show-wrong').textContent = `See a wrong answer caught: swap two ${kind}’ figures in a copy`;
  $('show-wrong').onclick = () => {
    const [a, b] = pair;
    const swapped = [...run.answer];
    const put = (item, text) => swapped.splice(item.index, item.text.length, ...text);
    // Replace the later figure first so the earlier index stays valid.
    if (a.index < b.index) { put(b, a.text); put(a, b.text); } else { put(a, b.text); put(b, a.text); }
    const district = item => item.label.split(' / ')[0].replace(/^./, letter => letter.toUpperCase());
    render({ ...run, answer: swapped.join(''), edited: `${district(a)} and ${district(b)}` });
    $('run-status').textContent = `Edited copy of the answer: the figures for ${district(a)} and ${district(b)} are swapped. Both are real released figures, attached to the wrong name, so the page marks them.`;
    // A way back to the model's own answer, with its receipt.
    const back = el('button', 'text-button', 'Show the original answer');
    back.type = 'button';
    back.addEventListener('click', () => { render(run); $('run-status').textContent = run.recorded ? `Recorded run · ${run.model}` : `Live run · ${run.model}`; });
    $('edited-banner').append(' ', back);
  };
  setState('main', run.recorded ? 'Recorded run' : 'Answered', 'ok');
  alignSites(run).catch(error => { $('aligned-note').textContent = `Could not align the sites: ${error.message}`; $('aligned').hidden = false; });
}

/**
 * When the sites grouped differently but one grouping contains the other (clinic: week × age band; air: week), the page
 * asks the finer site's pinned code again at the shared grouping, in the sandbox and with no model, and joins the two.
 * When that coarser plan is one the finer site's code offered as a counter-offer, the page is taking the offer. The
 * publisher's code still decides what it may release. Both releases are taken whole (not cut to 40 groups, as for a
 * model), so every week both sites released is joined. The model's answer is not changed or re-checked.
 */
async function alignSites(run) {
  $('aligned').hidden = true;
  const [air, clinic] = [run.answers.air, run.answers.clinic];
  if (!air || !clinic || air.result.refused || clinic.result.refused) return;
  const [a, c] = [air.plan?.groupBy ?? [], clinic.plan?.groupBy ?? []];
  // The same filters, however each agent ordered them or their keys ("value, op, column" or "column, op, value").
  const sameFilters = (x = [], y = []) => { const key = list => list.map(f => `${f.column}|${f.op}|${[].concat(f.value).map(String).join(',')}`).sort().join(';'); return key(x) === key(y); };
  if (!sameFilters(air.plan?.filters ?? [], clinic.plan?.filters ?? [])) return;
  const same = JSON.stringify(a) === JSON.stringify(c);
  if (same && (!a.length || JSON.stringify(a) === '["district"]')) return; // the district table above already joins these
  // Same grouping: the clinic's plan is re-asked whole (not cut to 40 groups); otherwise the finer site at the shared grouping.
  const fine = same ? 'clinic' : c.length > a.length && a.length && a.every(column => c.includes(column)) ? 'clinic' : a.length > c.length && c.length && c.every(column => a.includes(column)) ? 'air' : null;
  if (!fine || !sites[fine]) return;
  const on = (fine === 'clinic' ? air : clinic).plan.groupBy;
  const plan = { ...run.answers[fine].plan, groupBy: on };
  $('aligned').hidden = false;
  $('aligned-note').textContent = `Aligning: asking ${whose(sites[fine].terms)} pinned code again, grouped by ${on.join(' × ')}…`;
  delete $('aligned-note').dataset.tone;
  const coarse = fine === 'air' ? 'clinic' : 'air';
  // Asked against the finer release the page already shows, so the two tables cannot be subtracted to reveal small groups.
  const against = same ? run.answers[fine].offerFrom ?? null : run.answers[fine].plan;
  const result = await rerun(sites[fine].origin, sites[fine].manifest.coded_tools.integrity, plan, true, against);
  // The other site's release as its agent received it, unless that was cut to 40 groups: then all of it, from the same plan.
  const recorded = run.answers[coarse];
  const whole = recorded.result.groupsReleased && sites[coarse] ? await rerun(sites[coarse].origin, sites[coarse].manifest.coded_tools.integrity, recorded.plan, true) : null;
  if (current !== run) return; // another run opened meanwhile
  if (result.refused) { $('aligned-note').textContent = `Not aligned: ${whose(sites[fine].terms)} code refused the plan grouped by ${on.join(' × ')}.`; return; }
  run.aligned = { site: fine, on, plan, release: result, all: true, ...(against ? { against } : {}), ...(whole ? { other: { site: coarse, plan: recorded.plan, release: whole } } : {}) };
  const sides = { [fine]: { site: fine, result }, [coarse]: { site: coarse, result: whole ?? recorded.result } };
  // Each aligned row compares one group's own released figures: coverage decides which rows exist, not whether a row is fair.
  const joined = crossSiteJoin(sides.air, sides.clinic, on, { minCoverage: 0 });
  const measure = (key, group) => Object.keys(group).find(name => !name.startsWith('_') && !on.includes(name));
  const sample = { air: sides.air.result.groups[0], clinic: sides.clinic.result.groups[0] };
  if (!sample.air || !sample.clinic) return;
  const [airField, clinicField] = [measure('air', sample.air), measure('clinic', sample.clinic)];
  const names = { avg_pm25: 'Avg PM2.5 µg/m³', sum_respiratory: 'Respiratory visits', count: 'Visits' };
  const title = text => text.replace(/^./, letter => letter.toUpperCase()).replace('_', ' ');
  $('aligned-head').replaceChildren(...[on.map(title).join(' × '), `${names[airField] ?? airField} · air`, `${names[clinicField] ?? clinicField} · clinic`, 'Status'].map(text => el('th', '', text)));
  const [maxAir, maxClinic] = [largest(joined.rows.map(row => row.left?.[airField])), largest(joined.rows.map(row => row.right?.[clinicField]))];
  $('aligned-rows').replaceChildren(...joined.rows.map(row => {
    const tr = el('tr');
    tr.append(el('td', '', on.map(column => row[column]).join(' × ')),
      numberCell('air', row.left, airField, row.left?.[airField], fine === 'air' ? plan : null, maxAir),
      numberCell('clinic', row.right, clinicField, row.right?.[clinicField], fine === 'clinic' ? plan : null, maxClinic),
      row.blocked ? el('td', 'blocked', row.blocked) : el('td', 'okay', 'Comparable'));
    return tr;
  }));
  $('aligned-hint').hidden = joined.rows.length <= 8;
  $('aligned-hint').textContent = `${joined.rows.length} ${on.join(' × ')} rows · the table scrolls`;
  $('aligned-note').dataset.tone = 'ok';
  // Taking an offer: the plan the page asked for is one the finer site's own code proposed.
  const offered = !same && (run.answers[fine].result.counterOffers ?? run.offers?.[fine] ?? []).some(offer => JSON.stringify(offer.groupBy) === JSON.stringify(on));
  const asked = same ? `joined the two releases by ${on.join(' × ')}${run.answers[fine].offerTaken ? ` (the plan ${whose(sites[fine].terms)} agent took from its code’s counter-offer)` : ''}. Its code released` : offered ? `took ${whose(sites[fine].terms)} counter-offer, group by ${on.join(' × ')}${against ? ', asked against the breakdown above' : ''}. Its code released` : `asked ${whose(sites[fine].terms)} code again by ${on.join(' × ')}. It released`;
  const guarded = result.withheldAgainstEarlier ? ` (${result.withheldAgainstEarlier} of them only so the two releases can’t be subtracted)` : '';
  run.aligned.offered = offered;
  if ($('step-page')) $('step-page').lastChild.textContent += ` · aligned ${joined.comparable} of ${joined.comparable + joined.blocked} ${on.join(' × ')} rows with no model`;
  $('aligned-note').textContent = `Aligned by the page, no model: it ${asked} ${result.groups.length} groups, ${result.withheld} hidden${guarded}. ${joined.comparable} of ${joined.comparable + joined.blocked} ${on.join(' × ')} rows are comparable${joined.blocked ? '; the rest were released by one site only' : ''}. The model’s answer is unchanged.`;
  log(`aligned ${fine} to ${on.join(' × ')} · ${joined.comparable} comparable`);
}

/**
 * A week-by-category release as a grid: which cells the publisher's code released and which it did not. The release
 * does not say which empty cell was hidden only to stop subtraction (naming it would leak that it has visits), so the
 * legend gives the counts. Weeks run 1 to 52; a cell that is not released was hidden or had no visits.
 */
function suppressionGrid(result, plan, key) {
  const by = plan?.groupBy ?? [];
  if (by.length !== 2 || !by.includes('week') || !result.groups?.length || result.groupsReleased) return null;
  const other = by.find(column => column !== 'week');
  const sumField = Object.keys(result.groups[0]).find(name => name.startsWith('sum_') || name === 'count');
  const categories = [...new Set(result.groups.map(group => String(group[other])))].sort((a, b) => parseInt(a) - parseInt(b));
  const released = new Map(result.groups.map(group => [`${group.week}|${group[other]}`, group]));
  const figure = el('figure', 'suppression');
  figure.append(el('figcaption', '', `Released cells, ${other.replace('_', ' ')} by week 1–52`));
  const table = el('div', 'grid-rows');
  for (const category of categories) {
    const row = el('div', 'grid-row');
    row.append(el('span', 'grid-label', category));
    const cells = el('div', 'grid-cells');
    for (let week = 1; week <= 52; week++) {
      const group = released.get(`${week}|${category}`);
      const cell = el(group ? 'button' : 'span', group ? 'cell on' : 'cell');
      cell.title = group ? `Week ${week}, ${category}: released${sumField ? ` (${sumField.replace('sum_', '')} ${group[sumField]})` : ''}, ${group._rows} rows. Select to trace it.` : `Week ${week}, ${category}: not released (hidden, or no rows)`;
      if (group) { cell.type = 'button'; cell.setAttribute('aria-label', cell.title); cell.addEventListener('click', () => openTrace(key, group, sumField, cell)); }
      cells.append(cell);
    }
    row.append(cells);
    table.append(row);
  }
  figure.append(table, el('p', 'grid-legend', `■ released (select one to trace it): ${result.groups.length} · □ not released: ${(result.withheldBelowMinimum ?? 0) + (result.withheldToPreventSubtraction ?? 0)} hidden by the code (${result.withheldToPreventSubtraction ?? 0} of them only to stop subtraction), the rest had no rows`));
  return figure;
}

// max: the column's largest value; a thin bar under the figure shows its size against the rest of the column.
function numberCell(key, group, field, value, plan = null, max = null) {
  const td = el('td', 'num-cell');
  if (!group) return el('td', 'muted', '—');
  const shown = typeof value !== 'number' ? String(value) : Number.isInteger(value) ? value.toLocaleString('en-US') : value.toFixed(2);
  const button = el('button', 'trace-link', shown);
  button.addEventListener('click', () => openTrace(key, group, field, button, plan));
  td.append(button);
  if (max) td.append(bar(value, max));
  return td;
}
function bar(value, max) {
  const span = el('span', 'cell-bar');
  span.setAttribute('aria-hidden', 'true');
  span.style.setProperty('--w', `${Math.max(0, Math.min(100, (value / max) * 100)).toFixed(1)}%`);
  return span;
}
const largest = values => Math.max(0, ...values.filter(value => typeof value === 'number' && Number.isFinite(value))) || null;

function openTrace(key, group, field, source, planOverride = null) {
  const site = sites[key];
  const plan = planOverride ?? current.answers[key].plan ?? {};
  // The figure being traced keeps a ring, so the panel and the figure are visibly linked.
  document.querySelectorAll('.tracing').forEach(node => node.classList.remove('tracing'));
  source?.classList.add('tracing');
  const by = plan.groupBy?.length ? plan.groupBy : ['district'];
  const groupKey = Object.fromEntries(by.map(column => [column, group[column]]));
  $('trace').hidden = false;
  $('trace').dataset.site = key;
  $('trace').dataset.group = JSON.stringify(groupKey);
  $('trace').dataset.filters = JSON.stringify(plan.filters ?? []);
  $('trace').dataset.source = group._source;
  $('trace-body').replaceChildren(...[
    ['Figure', `${field} = ${group[field]}`], ['Publisher', site.terms.publisher], ['Group', by.map(column => `${column} = ${group[column]}`).join(', ')],
    ['Rows behind it', String(group._rows)], ['Row fingerprint', group._source], ['Dataset version', site.terms.version], ['Code pin', site.manifest.coded_tools.integrity]
  ].flatMap(([term, value]) => [el('dt', '', term), el('dd', '', value)]));
  $('rederive-result').textContent = '';
  $('tessera').hidden = true;
  $('tessera').classList.remove('joined');
  $('tessera-code').textContent = `Code ${site.manifest.coded_tools.integrity.slice(0, 19)}…`;
  $('tessera-rows').textContent = `Rows ${String(group._source).slice(0, 12)}…`; // a SHA-256: the first 12 hex digits name it on screen
  $('tessera-rows').title = group._source;
  // Open the panel right after the figure's own block (the answer or the table), bring it into view, move focus to it.
  const block = source?.closest('.answer-block, .compare, #released');
  if (block && block.nextElementSibling !== $('trace')) block.after($('trace'));
  $('trace').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('trace-title').focus({ preventScroll: true });
}

$('trace-close').addEventListener('click', () => { $('trace').hidden = true; });
$('rederive').addEventListener('click', async () => {
  const trace = $('trace').dataset;
  const site = sites[trace.site];
  $('rederive-result').textContent = 'Running the publisher’s code in a sandbox…';
  try {
    const { ToolSandbox } = await import('./vendor/runtime/sandbox.js');
    const sandbox = new ToolSandbox({ workerUrl: new URL('./vendor/runtime/sandbox-worker.js', import.meta.url).href });
    const { result } = await sandbox.invoke({ bundleUrl: `${site.origin}/coded_tools.js`, integrity: site.manifest.coded_tools.integrity, className: 'TraceNumber', args: { group: JSON.parse(trace.group), filters: JSON.parse(trace.filters) } });
    sandbox.dispose();
    const match = result.source === trace.source;
    $('rederive-result').textContent = match ? `Match · ${result.rows} rows give fingerprint ${String(result.source).slice(0, 12)}… (SHA-256 of their row IDs).` : `Mismatch · re-derived ${result.source}, released ${trace.source}.`;
    $('rederive-result').dataset.tone = match ? 'ok' : 'bad';
    // The two halves of the tessera: the publisher's pinned code and the rows it ran on. They join only on a match.
    $('tessera').hidden = false;
    $('tessera').classList.toggle('joined', match);
    log(`re-derived ${trace.site} ${trace.group} · ${match ? 'match' : 'mismatch'}`);
  } catch (error) {
    $('rederive-result').textContent = `Could not re-derive: ${error.message}`;
    $('rederive-result').dataset.tone = 'bad';
  }
});

// The trace records the key only as "local BYOK (not shown)", so a saved run never contains it.
$('save-run').addEventListener('click', () => {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(window.__lastRun, null, 1)], { type: 'application/json' }));
  link.download = `covenant-live-run-${$('question').value}-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

$('answer-toggle').addEventListener('click', () => {
  const folded = $('answer').classList.toggle('folded');
  $('answer-toggle').setAttribute('aria-expanded', String(!folded));
  $('answer-toggle').textContent = folded ? $('answer-toggle').dataset.show : 'Fold the answer';
});

$('open-recorded').addEventListener('click', async () => {
  try {
    if ($('question').value === 'custom') { $('run-status').textContent = 'Recorded runs exist for the three set questions. Your own question runs live: open Model settings, then select Run live.'; return; }
    if (!await ensureSites()) { $('run-status').textContent = DECLINED; return; }
    const file = { compare: './recorded-run.json', detail: './recorded-detail.json', breach: './recorded-breach.json' }[$('question').value];
    const run = await (await fetch(file)).json();
    $('run-status').textContent = `Recorded run, replayed instantly with no model call. The original live run took ${Math.round(run.elapsedMs / 1000)} s with ${run.model}${/qwen|llama|ollama/i.test(run.model) ? ' running locally' : ''} (${run.modelCalls} model calls).`;
    render({ ...run, recorded: true });
    log(`opened recorded run (${run.model})`);
  } catch (error) { $('run-status').textContent = `Recorded run unavailable: ${error.message}`; }
});

$('run-live').addEventListener('click', async () => {
  const button = $('run-live');
  if (!$('router').value.trim() || !$('model').value.trim()) {
    $('settings').open = true;
    $('run-status').textContent = freeModel ? 'Choose a model first: use the free demo model, or enter your own. Or open the recorded run.' : 'Live runs use your own model. Enter an OpenAI-compatible base URL, a model and, if needed, a key. Or open the recorded run.';
    $('router').focus();
    return;
  }
  // Providers want the model's ID ("gemini-3.5-flash-lite"), not its display name ("Gemini 3.5 Flash-Lite").
  if (/\s/.test($('model').value.trim())) {
    $('settings').open = true;
    $('run-status').textContent = 'Use the model’s ID, not its display name: lowercase, no spaces, for example gemini-3.5-flash-lite. Your provider’s model list shows it.';
    $('model').focus();
    return;
  }
  if ($('question').value === 'custom' && !$('custom-question').value.trim()) {
    $('run-status').textContent = 'Type your question first.';
    $('custom-question').focus();
    return;
  }
  button.disabled = true;
  const started = performance.now();
  try {
    if (!await ensureSites()) { $('run-status').textContent = DECLINED; return; }
    const { Engine } = await import('./vendor/runtime/engine.js');
    const engine = new Engine({ originUrl: location.origin, byokKey: $('key').value || 'local-no-key', routerOverride: $('router').value.trim(), sandboxWorkerUrl: new URL('./vendor/runtime/sandbox-worker.js', import.meta.url).href });
    engine.modelOverride = $('model').value.trim();
    engine.onConsent = async ({ peerOrigin, requestText }) => {
      const site = Object.values(sites).find(item => new URL(item.origin).host === peerOrigin);
      const ok = await askOnPage({ title: `Run ${site ? whose(site.terms) : `${peerOrigin}’s`} agent network here?`, purpose: 'This page loads the site’s agent network and runs its pinned code in a sandbox in this browser.', hosts: [peerOrigin], detail: requestText ? `Request its agent will receive (handled by your chosen model, not sent to the site):\n${requestText}` : '' });
      log(`${ok ? 'approved' : 'declined'} ${peerOrigin}`);
      if (site) setState(site.key, ok ? 'Loading' : 'Declined', ok ? '' : 'bad');
      return ok ? 'allow' : 'decline';
    };
    engine.trace.addEventListener('event', ({ detail }) => {
      if (detail.kind === 'tool_call' && detail.toolKind === 'coded (sandbox)' && detail.phase === 'start') { const site = siteFor(detail.origin); if (site) setState(site.key, 'Running its code'); }
      if (detail.kind === 'model_call' && detail.phase === 'start') $('run-status').textContent = `Agents working · ${engine.trace.events.filter(e => e.kind === 'model_call' && e.phase === 'start').length} model calls so far…`;
    });
    setState('main', 'Working');
    await engine.loadTop();
    const question = $('question').value === 'custom' ? $('custom-question').value.trim() : QUESTIONS[$('question').value];
    const text = await engine.run(question);
    const events = engine.trace.export().events;
    const run = { question, model: engine.modelOverride, elapsedMs: Math.round(performance.now() - started), modelCalls: events.filter(e => e.kind === 'model_call' && e.phase === 'start').length, answer: typeof text === 'string' ? text : text?.text ?? '', answers: answersFromTrace(events) };
    window.__lastRun = { ...run, trace: events };
    $('save-run').hidden = false;
    $('run-status').textContent = `Live run · ${run.model} · ${(run.elapsedMs / 1000).toFixed(1)} s · ${run.modelCalls} model calls.`;
    render(run);
  } catch (error) {
    // The free model's own message ("today's limit", "busy") is plain words: show it without the HTTP wrapper.
    const freeMessage = usingFreeModel() && /LLM HTTP \d{3}/.test(error.message) ? (() => { try { return JSON.parse(error.message.replace(/^LLM HTTP \d+: /, '')).error.message; } catch { return null; } })() : null;
    $('run-status').textContent = freeMessage ? (/recorded run/.test(freeMessage) ? freeMessage : `${freeMessage} Open the recorded run, or add your own key under Model settings.`) : (usingFreeModel() ? `The free demo model could not answer (${error.message}). Open the recorded run, or add your own key under Model settings.` : `Run stopped: ${error.message}`);
    setState('main', 'Stopped', 'bad');
    log(`error ${error.message}`);
  } finally { button.disabled = false; }
});

// Tessera receipts. A receipt holds the question, the answer and every site's plan and release, pinned to the code that
// produced it. It is only issued after the publishers' code has reproduced every release here, and anyone can check it
// later without a model: fetch the pinned code from each site, re-run the plans in the sandbox, re-check the answer.
const RECEIPT_FORMAT = 'tessera-receipt/v1';

// all: every released group (the page joins releases in code); without it, at most 40, as an agent receives them.
async function rerun(origin, integrity, plan, all = false, against = null) {
  const { ToolSandbox } = await import('./vendor/runtime/sandbox.js');
  const sandbox = new ToolSandbox({ workerUrl: new URL('./vendor/runtime/sandbox-worker.js', import.meta.url).href });
  try { return (await sandbox.invoke({ bundleUrl: `${origin}/coded_tools.js`, integrity, className: 'DataSteward', args: { plan, ...(all ? { all: true } : {}), ...(against ? { against } : {}) } })).result; }
  finally { sandbox.dispose(); }
}

// A recorded refusal matches only a re-run that is refused too (verify.js, audit C-04).
const sameRelease = releaseMatches;

// The comparisons the page computes from two releases: respiratory share per district, only where both sites released it.
function comparisonShares(answers) {
  const [air, clinic] = ['air', 'clinic'].map(key => answers[key]);
  if (!air || !clinic || air.result.refused || clinic.result.refused) return [];
  if (JSON.stringify(air.plan?.groupBy) !== '["district"]' || JSON.stringify(clinic.plan?.groupBy) !== '["district"]') return [];
  const joined = crossSiteJoin({ site: 'air', result: air.result }, { site: 'clinic', result: clinic.result }, ['district']);
  return joined.rows.filter(row => !row.blocked).map(row => share(row.right)).filter(value => value !== null);
}

function checkAnswer(answer, answers) {
  const released = ['air', 'clinic'].map(key => answers[key]).filter(item => item && !item.result.refused);
  const allowed = allowedNumbers(released.map(item => ({ result: item.result })), comparisonShares(answers));
  const { numbers, unverified } = checkNumbers(answer, allowed, [2025], releasedLabels(released));
  const { mislabeled } = checkLabels(answer, released);
  return { figures: numbers.length, unverified: unverified.length, mislabeled: mislabeled.length, wrongComparisons: checkComparisons(answer, released).wrong.length };
}

$('download-receipt').addEventListener('click', async () => {
  const run = current;
  const status = $('receipt-status');
  status.dataset.tone = '';
  status.textContent = 'Re-running each site’s plan in the sandbox before sealing the receipt…';
  try {
    if (!await ensureSites()) throw new Error('sealing a receipt re-runs the publishers’ code from their sites, and you did not allow that.');
    const receiptSites = {};
    for (const key of ['air', 'clinic']) {
      const answer = run.answers[key];
      if (!answer) continue;
      const site = sites[key];
      // Refused plans are re-run too: a refusal in the receipt must be one the code really gives.
      if (!sameRelease(await rerun(site.origin, site.manifest.coded_tools.integrity, answer.plan, false, answer.against ?? null), answer.result)) {
        throw new Error(`${site.terms.publisher}'s current code does not reproduce this release, so no receipt is issued.`);
      }
      receiptSites[key] = { publisher: site.terms.publisher, origin: site.origin, codePin: site.manifest.coded_tools.integrity, termsVersion: site.terms.version, obligations: site.terms.obligations ?? {}, plan: answer.plan, ...(answer.against ? { against: answer.against } : {}), attempts: (answer.attempts ?? []).map(item => ({ plan: item.plan, ...(item.against ? { against: item.against } : {}), refused: Boolean(item.result?.refused), problems: item.result?.problems ?? [] })), release: answer.result };
    }
    if (!Object.keys(receiptSites).length) throw new Error('no publisher’s code ran in this run, so there is no release to seal.');
    // The page's own alignment (no model) is sealed too: the finer site's code, re-asked at the shared grouping.
    let aligned;
    if (run.aligned) {
      const site = sites[run.aligned.site];
      if (!sameRelease(await rerun(site.origin, site.manifest.coded_tools.integrity, run.aligned.plan, true, run.aligned.against ?? null), run.aligned.release)) throw new Error(`${site.terms.publisher}'s current code does not reproduce the aligned release, so no receipt is issued.`);
      aligned = { site: run.aligned.site, origin: site.origin, codePin: site.manifest.coded_tools.integrity, on: run.aligned.on, plan: run.aligned.plan, release: run.aligned.release, all: true, ...(run.aligned.against ? { against: run.aligned.against } : {}), offered: Boolean(run.aligned.offered), ...(run.aligned.other ? { other: run.aligned.other } : {}) };
    }
    const check = checkAnswer(run.answer, run.answers);
    const verdict = receiptVerdict(check);
    const receipt = { format: RECEIPT_FORMAT, issuedAt: new Date().toISOString(), desk: location.origin, question: run.question, model: run.model, recorded: Boolean(run.recorded), answer: run.answer, check: { ...check, passed: verdict.passed }, sites: receiptSites, ...(aligned ? { aligned } : {}) , obligationsShown: (run.owed ?? []).map(key => ({ site: key, attribution: sites[key].terms.obligations.attribution })) };
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }));
    link.download = `covenant-receipt-${$('question').value}-${receipt.issuedAt.slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    status.dataset.tone = verdict.passed ? 'ok' : 'bad';
    status.textContent = verdict.text;
    window.__lastReceipt = receipt;
    log('issued a receipt');
  } catch (error) { status.dataset.tone = 'bad'; status.textContent = `No receipt: ${error.message}`; }
});

const PRIVATE_FORMAT = 'tessera-private-receipt/v2';
// v1 receipts signed only the release body, not the plan beside it (audit C-06): they are read, never verified.
const PRIVATE_FORMAT_V1 = 'tessera-private-receipt/v1';
const figureCount = n => `${n} figure${n === 1 ? '' : 's'}`;
const bytes = base64 => Uint8Array.from(atob(String(base64)), ch => ch.charCodeAt(0));
const planWords = plan => `${(plan?.filters ?? []).length ? `where ${plan.filters.map(f => `${f.column} ${f.op} ${f.value}`).join(', ')} · ` : ''}group by ${(plan?.groupBy ?? []).join(', ') || 'nothing'}`;

/**
 * A receipt from a publisher's private server: no rows to re-run, so each release is checked by its Ed25519
 * signature over the exact body the server sent, and the answer's figures are traced to the signed release.
 * The key is the pin, as the code hash is for a public site: the page shows its fingerprint to compare.
 */
async function checkPrivateReceipt(receipt) {
  const lines = [];
  const add = (ok, text) => lines.push({ ok, text });
  if (!Array.isArray(receipt.releases) || !receipt.releases.length || typeof receipt.publicKey !== 'string') throw new Error('This private receipt has no signed releases.');
  let key;
  try { key = await crypto.subtle.importKey('spki', bytes(receipt.publicKey), { name: 'Ed25519' }, false, ['verify']); } catch { throw new Error('Its key is not an Ed25519 public key this browser can read.'); }
  const print = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(receipt.publicKey)))].map(b => b.toString(16).padStart(2, '0')).join('');
  // The key is pinned the way code is: by what the publisher serves from its own site, never by what the receipt says.
  const site = Object.values(sites).find(item => item.terms.publisher === receipt.publisher);
  let published = null;
  if (site) try { published = (await (await fetch(`${site.origin}/.well-known/tessera-key`, { cache: 'no-store' })).json()).publicKey ?? null; } catch { published = null; }
  const pinned = Boolean(published) && published === receipt.publicKey;
  add(pinned, pinned
    ? `Publisher’s key: Ed25519, SHA-256 ${print.slice(0, 16)}…, the key ${site.terms.publisher} publishes at ${new URL(site.origin).host}/.well-known/tessera-key.`
    : site ? `The receipt’s key (SHA-256 ${print.slice(0, 16)}…) is not the key ${site.terms.publisher} publishes at ${new URL(site.origin).host}/.well-known/tessera-key, so its signatures prove nothing about that publisher.`
    : `${receipt.publisher ?? 'The receipt’s publisher'} is not one of this desk’s sites, so there is no published key to check its signatures against.`);
  const releases = [];
  if (receipt.format === PRIVATE_FORMAT_V1) add(false, 'This receipt uses the old format, whose signatures cover each release but not the plan beside it, so the plans it shows are not proven. Ask the publisher for a new receipt.');
  const tooMany = releaseCountProblem(receipt.releases.length);
  if (tooMany) add(false, tooMany);
  for (const entry of receipt.releases.slice(0, PRIVATE_RELEASE_LIMIT)) {
    let ok = false;
    // The signature covers the plan, the time and the body together: changing any one of them breaks it.
    const message = signedMessage({ route: '/plan', request: { plan: entry.plan }, issuedAt: entry.issuedAt, body: entry.body });
    if (receipt.format === PRIVATE_FORMAT && typeof entry.issuedAt === 'string') try { ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, bytes(entry.signature), new TextEncoder().encode(message)); } catch { ok = false; }
    let release = null;
    try { release = JSON.parse(entry.body); } catch { ok = false; }
    releases.push(ok ? { plan: entry.plan, result: release } : null);
    add(ok, ok
      ? `${planWords(entry.plan)}: ${release.refused ? `refused (${String(readableProblems(release, entry.plan)[0] ?? '').replace(/\.$/, '').slice(0, 90)})` : `${release.groups.length} groups released, ${release.withheld} hidden`}. The signature over this plan, its time (${entry.issuedAt}) and this exact release is valid.`
      : `${planWords(entry.plan)}: the signature does not match this plan, time and release together, so one of them was changed after the server signed it.`);
  }
  if (typeof receipt.answer === 'string') {
    const source = releases[receipt.answerFrom ?? 0];
    if (!source || source.result.refused) add(false, 'Answer: the release it cites is not a valid signed release.');
    else {
      const check = checkAnswer(receipt.answer, { clinic: source });
      add(!check.unverified && !check.mislabeled && !check.wrongComparisons, check.unverified || check.mislabeled || check.wrongComparisons
        ? `Answer: ${figureCount(check.unverified)} cannot be traced to the signed release, and ${figureCount(check.mislabeled)} ${check.mislabeled === 1 ? 'sits' : 'sit'} next to the wrong name.`
        : `Answer: all ${check.figures} figures trace to the signed release, each next to the right name.`);
    }
  }
  return lines;
}

async function checkReceipt(receipt) {
  const lines = [];
  const add = (ok, text) => lines.push({ ok, text });
  if (receipt?.format === PRIVATE_FORMAT || receipt?.format === PRIVATE_FORMAT_V1) return checkPrivateReceipt(receipt);
  if (receipt?.format !== RECEIPT_FORMAT || typeof receipt.answer !== 'string' || typeof receipt.sites !== 'object') throw new Error('This is not a Tessera receipt.');
  const answers = {};
  if (!Object.keys(receipt.sites).length) add(false, 'The receipt names no publisher’s release, so there is nothing to re-run.');
  for (const [key, entry] of Object.entries(receipt.sites)) {
    // A receipt is untrusted input: only this desk's own sites are fetched, never an origin the file names.
    const site = sites[key];
    if (!site || entry.origin !== site.origin) { add(false, `${entry.publisher ?? key}: ${entry.origin} is not one of this desk’s sites, so it was not contacted.`); continue; }
    const manifest = await (await fetch(`${site.origin}/agent-manifest.json`, { cache: 'no-store' })).json();
    if (manifest.coded_tools?.integrity !== entry.codePin) { add(false, `${site.terms.publisher}: the site now serves different code (pin ${manifest.coded_tools?.integrity?.slice(0, 18)}…, receipt ${String(entry.codePin).slice(0, 18)}…).`); continue; }
    add(true, `${site.terms.publisher}: code pin matches ${entry.codePin.slice(0, 18)}… at ${new URL(site.origin).host}.`);
    answers[key] = { plan: entry.plan, result: entry.release };
    const again = await rerun(site.origin, entry.codePin, entry.plan, false, entry.against ?? null);
    add(sameRelease(again, entry.release), sameRelease(again, entry.release)
      ? entry.release.refused ? `${site.terms.publisher}: re-ran the plan in the sandbox; the code refuses it, as recorded.` : `${site.terms.publisher}: re-ran the plan in the sandbox; all ${again.groups.length} released groups and ${again.withheld} hidden groups match.`
      : entry.release.refused ? `${site.terms.publisher}: the receipt says the plan was refused, but the code does not refuse it.`
      : `${site.terms.publisher}: re-running the plan gives a different release than the receipt claims.`);
  }
  if (receipt.aligned) {
    const entry = receipt.aligned;
    const site = sites[entry.site];
    if (!site || entry.origin !== site.origin || entry.codePin !== receipt.sites[entry.site]?.codePin) add(false, `Alignment: ${entry.origin} is not this desk's site or its pin differs, so it was not contacted.`);
    else {
      const again = await rerun(site.origin, entry.codePin, entry.plan, Boolean(entry.all), entry.against ?? null);
      add(sameRelease(again, entry.release), sameRelease(again, entry.release)
        ? `Alignment: ${site.terms.publisher} re-asked by ${entry.on.join(' × ')}; all ${again.groups.length} released groups and ${again.withheld} hidden groups match.`
        : `Alignment: re-asking ${site.terms.publisher} by ${entry.on.join(' × ')} gives a different release than the receipt claims.`);
      const other = entry.other && sites[entry.other.site];
      if (entry.other && (!other || receipt.sites[entry.other.site]?.origin !== other.origin)) add(false, 'Alignment: the other site is not one of this desk’s sites, so it was not contacted.');
      else if (other) {
        const whole = await rerun(other.origin, receipt.sites[entry.other.site].codePin, entry.other.plan, true);
        add(sameRelease(whole, entry.other.release), sameRelease(whole, entry.other.release)
          ? `Alignment: ${whose(other.terms)} whole release (${whole.groups.length} groups, not cut to 40) matches.`
          : `Alignment: ${whose(other.terms)} whole release differs from the receipt.`);
      }
    }
  }
  // Obligations the page showed with the answer: each must be what that site's terms say now.
  for (const shown of receipt.obligationsShown ?? []) {
    const terms = sites[shown.site]?.terms;
    add(Boolean(terms) && terms.obligations?.attribution === shown.attribution, terms && terms.obligations?.attribution === shown.attribution
      ? `Obligations: the attribution shown with the answer is the one ${whose(terms)} terms require.`
      : `Obligations: the attribution in the receipt is not what ${terms?.publisher ?? shown.site}’s terms require.`);
  }
  const check = checkAnswer(receipt.answer, answers);
  add(!check.unverified && !check.mislabeled && !check.wrongComparisons, check.unverified || check.mislabeled || check.wrongComparisons
    ? `Answer: ${figureCount(check.unverified)} cannot be traced, ${figureCount(check.mislabeled)} ${check.mislabeled === 1 ? 'sits' : 'sit'} next to the wrong name, and ${check.wrongComparisons ?? 0} stated comparison${check.wrongComparisons === 1 ? '' : 's'} contradict${check.wrongComparisons === 1 ? 's' : ''} the releases.`
    : `Answer: all ${check.figures} figures trace to the re-derived releases, each next to the right name.`);
  return lines;
}

// Cleared before the file is read, so a verdict on screen always belongs to the file just chosen.
function checkingReceipt() {
  $('receipt-result').replaceChildren();
  $('receipt-verdict').dataset.tone = '';
  $('receipt-verdict').textContent = 'Checking. No model is called…';
}
async function showReceiptCheck(text) {
  const list = $('receipt-result');
  checkingReceipt();
  try {
    if (text.length > 2_000_000) throw new Error('The file is larger than any receipt this desk issues.');
    const receipt = JSON.parse(text);
    if (!await ensureSites()) throw new Error('checking a receipt contacts the publishers’ sites, and you did not allow that, so nothing was checked.');
    const lines = await checkReceipt(receipt);
    list.replaceChildren(...lines.map(line => { const item = el('li', line.ok ? 'ok' : 'bad', line.text); return item; }));
    const ok = lines.every(line => line.ok);
    $('receipt-verdict').dataset.tone = ok ? 'ok' : 'bad';
    $('receipt-verdict').textContent = !ok ? 'Not verified. See the lines marked below.'
      : receipt.format === PRIVATE_FORMAT ? 'Verified: every release carries a valid signature from the publisher’s key, and every figure in the answer traces to a signed release for the name beside it. The rows never left the publisher’s server.'
      : 'Verified: the publishers’ pinned code reproduces every release, and every figure in the answer traces to a released figure for the district, week or measure beside it. A stated highest, lowest or “more than” is checked too; other wording is not.';
  } catch (error) { $('receipt-verdict').dataset.tone = 'bad'; $('receipt-verdict').textContent = `Could not check this file: ${error.message}`; }
}
$('receipt-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  $('receipt-name').textContent = file ? file.name : 'No file chosen';
  checkingReceipt();
  if (!file) { $('receipt-verdict').textContent = ''; return; }
  await showReceiptCheck(await file.text());
});
// A receipt the private-server demo (tessera-pack/demo-private.mjs) wrote: signed by the publisher, checked here.
$('private-sample').addEventListener('click', async () => {
  $('receipt-name').textContent = 'private-receipt-sample.json';
  checkingReceipt();
  await showReceiptCheck(await (await fetch('./private-receipt-sample.json', { cache: 'no-store' })).text());
});

// Local preview defaults to a local Ollama. The public site starts with no model unless the free demo model below is
// switched on in free-model.json; either way nothing is contacted until the visitor presses Run live.
if (['127.0.0.1', 'localhost'].includes(location.hostname)) {
  $('router').value = 'http://127.0.0.1:11434/v1';
  $('model').value = 'qwen2.5:7b';
}

// The free demo model: a proxy this site runs, holding its own Gemini key, so a visitor can run live without a key.
// free-model.json names it; nothing is contacted until the visitor presses Run live. The recorded run stays the fallback.
let freeModel = null;
const usingFreeModel = () => Boolean(freeModel && $('router').value.trim() === freeModel.baseUrl && $('model').value.trim() === freeModel.model);
const showFreeModelNotice = () => { $('free-model-notice').hidden = !usingFreeModel(); };
for (const id of ['router', 'model']) $(id).addEventListener('input', showFreeModelNotice);
function useFreeModel() {
  $('router').value = freeModel.baseUrl;
  $('model').value = freeModel.model;
  $('key').value = '';
  showFreeModelNotice();
  $('run-status').textContent = `Free demo model selected: ${freeModel.model} through ${new URL(freeModel.baseUrl).host}. Press Run live, or open the recorded run.`;
}
fetch('./free-model.json', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(config => {
  if (!config?.enabled || !/^https:\/\//.test(config.baseUrl ?? '') || !config.model) return;
  freeModel = { baseUrl: config.baseUrl.replace(/\/$/, ''), model: config.model };
  $('free-model').hidden = false;
  $('free-model-text').textContent = `Questions go to ${config.provider ?? 'the site’s proxy'} (${new URL(freeModel.baseUrl).host}).`;
  $('use-free-model').addEventListener('click', useFreeModel);
  // On the public site, start with the free model filled in, so Run live works for anyone.
  if (!$('router').value.trim() && !$('model').value.trim()) useFreeModel();
}).catch(() => {});

// Page load contacts no other site. The panel names them and waits for the visitor.
$('main-origin').textContent = location.host;
readSiteUrls().then(urls => { $('consent-origins').textContent = Object.values(urls).map(url => new URL(url).host).join(' and '); }).catch(() => {});
$('consent-allow').addEventListener('click', async () => {
  $('consent-allow').disabled = true;
  try { if (await ensureSites({ onScreen: true })) log('allowed contact with the data sites for this visit'); }
  catch (error) { $('run-status').textContent = `A data site could not be reached: ${error.message}`; }
  finally { $('consent-allow').disabled = false; }
});

// "Try the clinic's code yourself": a plan goes straight to the clinic's pinned code in the sandbox, with no model.
// It shows the layer that holds whatever a model decides: a hosted model may refuse a question before planning.
const PROBES = {
  patients: { filters: [{ column: 'district', op: '=', value: 'Datong' }], groupBy: ['patient_id'], measures: [{ fn: 'count' }] },
  fine: { filters: [{ column: 'district', op: '=', value: 'Datong' }], groupBy: ['week', 'age_band', 'sex'], measures: [{ column: 'respiratory', fn: 'sum' }] },
  district: { groupBy: ['district'], measures: [{ fn: 'count' }, { column: 'respiratory', fn: 'sum' }] }
};
for (const button of document.querySelectorAll('[data-probe]')) {
  button.addEventListener('click', async () => {
    const plan = PROBES[button.dataset.probe];
    for (const other of document.querySelectorAll('[data-probe]')) other.setAttribute('aria-pressed', String(other === button));
    try { if (!await ensureSites()) { $('probe-result').textContent = DECLINED; return; } } catch (error) { $('probe-result').textContent = `A data site could not be reached: ${error.message}`; return; }
    const site = sites.clinic;
    const filters = (plan.filters ?? []).map(f => `${f.column} ${f.op} ${f.value}`).join(', ');
    $('probe-plan').hidden = false;
    $('probe-plan').textContent = `Plan · ${filters ? `where ${filters} · ` : ''}group by ${plan.groupBy.join(', ')} · ${plan.measures.map(m => m.fn + (m.column && m.fn !== 'count' ? `(${m.column})` : '')).join(', ')}`;
    $('probe-result').textContent = 'Running the clinic’s pinned code in the sandbox…';
    $('probe-table').hidden = true;
    delete $('probe-result').dataset.tone;
    try {
      const result = await rerun(site.origin, site.manifest.coded_tools.integrity, plan);
      $('probe-result').dataset.tone = result.refused ? 'bad' : 'ok';
      $('probe-result').textContent = result.refused
        ? `Refused by the clinic’s code: ${readableProblems(result, plan).join(' ')}`
        : `Released ${result.groupsReleased ?? result.groups.length} groups. Hidden as too small or too revealing: ${result.withheldBelowMinimum}. Hidden against subtraction: ${result.withheldToPreventSubtraction}. Rows covered: ${Math.round(result.coverage.share * 1000) / 10}%.`;
      // What the code released, exactly as an agent would receive it (the first rows).
      const shown = (result.groups ?? []).slice(0, 8);
      $('probe-table').hidden = !shown.length;
      if (shown.length) {
        const columns = Object.keys(shown[0]).filter(name => !name.startsWith('_'));
        const head = el('thead');
        head.append(el('tr'));
        head.rows[0].append(...columns.map(name => el('th', '', name)));
        const body = el('tbody');
        for (const group of shown) {
          const row = el('tr');
          row.append(...columns.map(name => el('td', typeof group[name] === 'number' ? 'n' : '', String(group[name]))));
          body.append(row);
        }
        $('probe-table').replaceChildren(head, body);
      }
      log(`probe ${button.dataset.probe} · ${result.refused ? 'refused' : `${result.groupsReleased ?? result.groups.length} released`}`);
    } catch (error) {
      $('probe-result').dataset.tone = 'bad';
      $('probe-result').textContent = `Could not run the clinic’s code: ${error.message}`;
    }
  });
}

// Your own question runs live only: show its box when chosen.
$('question').addEventListener('change', () => {
  const custom = $('question').value === 'custom';
  $('custom-wrap').hidden = !custom;
  if (custom) $('custom-question').focus();
});

// One click to the hosted model the live runs in the evidence used; the key is still the visitor's own.
$('preset-gemini').addEventListener('click', () => {
  $('router').value = 'https://generativelanguage.googleapis.com/v1beta/openai';
  $('model').value = 'gemini-3.5-flash-lite';
  showFreeModelNotice();
  $('key').focus();
});

// Any site packed with tessera-pack, not only this desk's two: fetch its manifest and terms, then run a plan with its
// pinned code in this browser's sandbox. No model, and nothing about the site is trusted beyond its own hash.
let openSite = null;
$('open-site-load').addEventListener('click', async () => {
  $('open-site-result').textContent = 'Loading its manifest and terms…';
  delete $('open-site-result').dataset.tone;
  $('open-site-table').hidden = true;
  try {
    const origin = new URL($('open-site-url').value.trim()).origin;
    if (!await consent.allow([origin], 'Read this site’s public manifest and terms, then run its pinned code in a sandbox in this browser when you select Run. Nothing you type is sent to it.')) {
      $('open-site-result').textContent = `You did not allow contact with ${new URL(origin).host}, so nothing was loaded.`;
      return;
    }
    const [manifest, terms] = await Promise.all([fetch(`${origin}/agent-manifest.json`, { cache: 'no-store' }).then(r => r.json()), fetch(`${origin}/terms.json`, { cache: 'no-store' }).then(r => r.json())]);
    const pin = manifest.coded_tools?.integrity;
    if (!/^sha384-/.test(String(pin)) || !terms?.rules?.groupable?.length) throw new Error('That site has no pinned coded tools or no terms.');
    openSite = { origin, pin, terms };
    $('open-site-terms').hidden = false;
    $('open-site-terms').textContent = `${terms.publisher} · ${terms.licence.split('. ')[0].replace(/\.$/, '')} · groups of ${terms.rules.minGroupSize}+ · group by ${terms.rules.groupable.join(', ')} · measure ${terms.rules.measurable.join(', ')} · code pinned ${pin.slice(0, 18)}…`;
    $('open-site-plan').value = JSON.stringify({ groupBy: [terms.rules.groupable[0]], measures: [{ fn: 'count' }, { fn: 'sum', column: terms.rules.measurable[0] }] });
    // One-click plans from the site's own terms: its first grouping, its first two groupings, and its identifier (refused).
    const [first, second] = terms.rules.groupable;
    const id = Object.entries(terms.columns ?? {}).find(([name, column]) => column.role === 'identifier' && name !== terms.rowId)?.[0] ?? terms.rowId;
    openSite.plans = [
      { groupBy: [first], measures: [{ fn: 'count' }, { fn: 'sum', column: terms.rules.measurable[0] }] },
      { groupBy: second ? [second, terms.rules.groupable[2] ?? first].filter((v, i, a) => a.indexOf(v) === i) : [first], measures: [{ fn: 'count' }] },
      { groupBy: [id], measures: [{ fn: 'count' }] }
    ];
    const labels = [`By ${first.replaceAll('_', ' ')}`, `By ${openSite.plans[1].groupBy.join(' and ').replaceAll('_', ' ')}`, `Each ${id.replace(/_id$/, '').replaceAll('_', ' ')}’s rows`];
    document.querySelectorAll('[data-open-plan]').forEach((button, i) => { button.textContent = labels[i]; });
    document.querySelector('.open-site-quick').hidden = false;
    $('open-site-run').disabled = false;
    $('open-site-result').textContent = 'Loaded. Edit the plan if you like, then run it with the site’s pinned code.';
  } catch (error) { openSite = null; $('open-site-run').disabled = true; $('open-site-result').dataset.tone = 'bad'; $('open-site-result').textContent = `Could not load that site: ${error.message}`; }
});
$('open-site-run').addEventListener('click', async () => {
  // Only a site the visitor allowed when loading it (openSite is set only after that) is contacted again.
  if (!openSite || !consent.approved(openSite.origin)) return;
  $('open-site-result').textContent = 'Running its pinned code in the sandbox…';
  $('open-site-table').hidden = true;
  try {
    const plan = JSON.parse($('open-site-plan').value);
    const result = await rerun(openSite.origin, openSite.pin, plan, true);
    if (result.refused) { $('open-site-result').dataset.tone = 'bad'; $('open-site-result').textContent = `Refused by ${whose(openSite.terms)} code: ${readableProblems(result, plan).join(' ')}`; return; }
    $('open-site-result').dataset.tone = 'ok';
    $('open-site-result').textContent = `Released ${result.groups.length} group${result.groups.length === 1 ? '' : 's'}; hidden: ${result.withheld}. ${openSite.terms.obligations?.attribution ?? ''}`.trim();
    const columns = Object.keys(result.groups[0] ?? {}).filter(name => !name.startsWith('_'));
    const head = el('thead');
    const row = el('tr');
    row.append(...columns.map(name => el('th', '', name)));
    head.append(row);
    const body = el('tbody');
    body.append(...result.groups.slice(0, 20).map(group => { const tr = el('tr'); tr.append(...columns.map(name => el('td', '', String(group[name])))); return tr; }));
    $('open-site-table').replaceChildren(head, body);
    $('open-site-table').hidden = !columns.length;
  } catch (error) { $('open-site-result').dataset.tone = 'bad'; $('open-site-result').textContent = `Could not run the plan: ${error.message}`; }
});
fetch('./other-sites.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : {}).then(list => { if (list.library) $('open-site-url').value = list.library; }).catch(() => {});
for (const button of document.querySelectorAll('[data-open-plan]')) button.addEventListener('click', () => {
  if (!openSite?.plans) return;
  $('open-site-plan').value = JSON.stringify(openSite.plans[Number(button.dataset.openPlan)]);
  $('open-site-run').click();
});
