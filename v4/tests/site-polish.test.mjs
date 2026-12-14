// Fixes found in the submission check of 2026-12-14 (judge's view of the live site):
// 1. A refusal read "\"undefined\" is not a released measure" when the plan named a sum with no column.
// 2. The three data sites' home pages returned 404.
// 3. Consent was a native browser pop-up (confirm), not part of the page.
// 4. "Required by the publisher's terms ·" sat in the page before any run (a CSS ::before on a hidden element).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const v4 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(v4, file), 'utf8');

test('a refusal for a measure with no column reads as plain words, not "undefined"', async () => {
  const { readableProblem, readableProblems } = await import('../main/problems.js');
  const plan = { groupBy: ['district'], measures: [{ fn: 'count' }, { fn: 'sum' }] };
  const text = readableProblem('"undefined" is not a released measure.', plan);
  assert.doesNotMatch(text, /undefined/);
  assert.match(text, /sum/);
  assert.match(text, /no column/i);
  // Other problems pass through unchanged.
  assert.equal(readableProblem('"patient_id" cannot be used for grouping.', plan), '"patient_id" cannot be used for grouping.');
  assert.equal(readableProblem('"pm10" is not a released measure.', plan), '"pm10" is not a released measure.');
  // Each function reads as English, and a measure with neither function nor column still makes a sentence (review 7, L1).
  assert.match(readableProblem('"undefined" is not a released measure.', { measures: [{ fn: 'avg' }] }), /an average/);
  assert.doesNotMatch(readableProblem('"undefined" is not a released measure.', { measures: [{ fn: 'avg' }] }), /\ba avg\b/);
  assert.doesNotMatch(readableProblem('"undefined" is not a released measure.', { measures: [{}] }), /plan but/);
  // With no plan at hand, still no "undefined".
  assert.doesNotMatch(readableProblem('"undefined" is not a released measure.'), /undefined/);
  assert.deepEqual(readableProblems({ problems: ['a.', '"undefined" is not a released measure.'] }, plan).length, 2);
  assert.deepEqual(readableProblems({}, plan), []);
  assert.deepEqual(readableProblems(null, plan), []);
});

test('the recorded runs show no "undefined" in any refusal', async () => {
  const { readableProblems } = await import('../main/problems.js');
  let refusals = 0;
  for (const file of ['recorded-run.json', 'recorded-detail.json', 'recorded-breach.json']) {
    const run = JSON.parse(read(`public/main/${file}`));
    for (const answer of Object.values(run.answers ?? {})) {
      for (const attempt of answer.attempts ?? [answer]) {
        if (!attempt?.result?.refused) continue;
        refusals++;
        for (const problem of readableProblems(attempt.result, attempt.plan)) assert.doesNotMatch(problem, /undefined/, `${file}: ${problem}`);
      }
    }
  }
  assert.ok(refusals >= 1, 'the recorded run includes the refusal this fix is about');
});

test('the desk shows every refusal through readableProblems, and ships the tested copy', () => {
  const app = read('public/main/app.js');
  assert.match(app, /import \{[^}]*readableProblems?[^}]*\} from '\.\/problems\.js'/);
  assert.doesNotMatch(app, /\.problems(\?\.\[0\]|\.join\(|\.map\()/, 'no refusal text is shown raw');
  assert.equal(read('main/problems.js'), read('public/main/problems.js'), 'the published copy is the tested one');
  assert.match(read('scripts/build-main.mjs'), /main\/problems\.js/, 'the build copies it');
});

test('consent is asked on the page, never in a browser pop-up', () => {
  const app = read('public/main/app.js');
  const html = read('public/main/index.html');
  assert.doesNotMatch(app, /(^|[^.\w])confirm\(/m, 'no native confirm()');
  assert.doesNotMatch(app, /window\.confirm|alert\(|prompt\(/);
  assert.match(html, /<dialog[^>]*id="consent-dialog"/);
  for (const id of ['consent-dialog-title', 'consent-dialog-purpose', 'consent-dialog-hosts', 'consent-dialog-allow', 'consent-dialog-decline']) assert.match(html, new RegExp(`id="${id}"`), id);
  // Both places that used confirm() now ask through the page's dialog.
  assert.match(app, /createConsent\(\{\s*ask: [^\n]*askOnPage\(/);
  assert.match(app, /engine\.onConsent = async [\s\S]{0,400}askOnPage\(/);
  // Closing the dialog any other way (Esc) is a "no".
  assert.match(app, /addEventListener\('cancel'/);
});

test('no stray text before a run: the attribution label is written by the page with the attribution', () => {
  const css = read('public/main/style.css');
  assert.doesNotMatch(css, /\.attribution::before/);
  assert.match(read('public/main/app.js'), /Required by the publisher’s terms · /);
});

test('each data site has a home page that names it and links its public files', async () => {
  const { sitePage, notFoundPage, deskNotFoundPage } = await import('../scripts/site-pages.mjs');
  const origins = JSON.parse(read('build-origins.json'));
  for (const site of ['air', 'clinic', 'library']) {
    const terms = JSON.parse(read(`public/${site}/terms.json`));
    const manifest = JSON.parse(read(`public/${site}/agent-manifest.json`));
    const html = read(`public/${site}/index.html`);
    assert.equal(html, sitePage({ terms, manifest, desk: origins.main, askAnySite: site === 'library' }), `${site}: index.html is what the build writes`);
    assert.ok(html.includes(terms.publisher.replaceAll('&', '&amp;')), `${site}: names the publisher`);
    for (const file of ['agent-manifest.json', 'terms.json', 'links.json', 'coded_tools.js']) assert.match(html, new RegExp(`href="\\./${file.replace('.', '\\.')}"`), `${site}: links ${file}`);
    assert.ok(html.includes(manifest.coded_tools.integrity), `${site}: shows the code pin`);
    // The library's button opens the desk at the panel it names (review 8, L3).
    assert.ok(html.includes(site === 'library' ? `href="${origins.main}/#open-site-title"` : `href="${origins.main}/"`), `${site}: links back to the desk`);
    assert.doesNotMatch(html, /<script/i, `${site}: a static page, no script`);
    // Without a 404.html, Cloudflare Pages answers every missing path with index.html and HTTP 200 (review 7, M1).
    const missing = read(`public/${site}/404.html`);
    assert.equal(missing, notFoundPage({ terms }), `${site}: 404.html is what the build writes`);
    assert.match(missing, /not found/i);
    assert.match(missing, /href="\/"/, `${site}: links to the site root, so a nested missing path does not lead to another 404 (review 8, L1)`);
    assert.doesNotMatch(missing, /<script/i, `${site}: 404 page has no script`);
  }
  // The library is not one of the desk's question sites: its button says where on the desk to try it (review 7, L3).
  assert.match(read('public/library/index.html'), /Ask any Tessera site/);
  assert.doesNotMatch(read('public/air/index.html'), /Ask any Tessera site/);
  assert.match(read('public/main/index.html'), /id="open-site-title"/, 'the panel the library button opens');
  // The desk gets a 404 page too (review 8, L2).
  const deskMissing = read('public/main/404.html');
  assert.equal(deskMissing, deskNotFoundPage());
  assert.match(deskMissing, /not found/i);
  assert.match(deskMissing, /href="\/"/);
  assert.doesNotMatch(deskMissing, /<script/i);
  assert.match(read('scripts/build-all.mjs'), /site-pages\.mjs/, 'the full build rewrites them');
});

test('public build code has English comments only (review 7, L4)', () => {
  for (const file of ['scripts/build-main.mjs', 'scripts/build-all.mjs', 'scripts/build-sites.mjs', 'scripts/site-pages.mjs', 'scripts/discovery-files.mjs']) {
    assert.doesNotMatch(read(file), /[\u4e00-\u9fff]/, file);
  }
});
