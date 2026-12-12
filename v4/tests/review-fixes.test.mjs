// Fixes for the independent review's small findings on the audit fixes (commit 341df2c).
// Run: node --test v4/tests/review-fixes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const v4 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(v4, file), 'utf8');

// Review item 1: a private receipt with more releases than the desk checks must not pass.
test('review 1: a private receipt with more releases than the desk checks fails', async () => {
  const { releaseCountProblem, PRIVATE_RELEASE_LIMIT } = await import('../main/verify.js');
  assert.equal(PRIVATE_RELEASE_LIMIT, 20);
  assert.equal(releaseCountProblem(20), null);
  assert.match(releaseCountProblem(21), /21 releases.*at most 20/);
  const app = read('public/main/app.js');
  assert.match(app, /const tooMany = releaseCountProblem\(receipt\.releases\.length\);\s*if \(tooMany\) add\(false, tooMany\);/);
  assert.match(app, /receipt\.releases\.slice\(0, PRIVATE_RELEASE_LIMIT\)/);
  assert.equal(read('main/verify.js'), read('public/main/verify.js'), 'the published copy is the tested one');
});

// Review item 2: the clinic's published key file must not point to a key file that is not in the repository.
test('review 2: the clinic key note matches the repository', () => {
  const key = JSON.parse(read('public/clinic/.well-known/tessera-key'));
  assert.equal(key.publicKey, 'MCowBQYDK2VwAyEA3F/uc7NPi8xm7TmADT69kcsFlKKQDefydzd6JhlVlwY=', 'the key itself is unchanged');
  assert.doesNotMatch(key.note, /\.pem/);
  assert.match(key.note, /not in (this|the) repository/);
});

// Review item 3: a real check that page load and every click that reaches the data sites asks first.
test('review 3: nothing at top level contacts a data site, and every handler that does asks first', () => {
  const app = read('public/main/app.js');
  const lines = app.split('\n');
  // Top-level code (column 0) may fetch only this site's own files.
  for (const line of lines.filter(l => /^\S/.test(l) && /\bfetch\(/.test(l))) assert.match(line, /fetch\('\.\//, `top-level fetch is same-origin: ${line.slice(0, 80)}`);
  for (const line of lines.filter(l => /^\S/.test(l))) assert.doesNotMatch(line, /^(await )?(loadSites|rerun|checkReceipt|checkPrivateReceipt|realign)\(/, `no peer call at top level: ${line.slice(0, 80)}`);
  // Each click handler that reaches a data site asks for consent before its first peer call.
  const handlers = [...app.matchAll(/\$\('([\w-]+)'\)\.addEventListener\('click', async \(\) => \{([\s\S]*?)\n\}\);/g)];
  assert.ok(handlers.length >= 5, 'handlers found');
  const peerCall = /\b(loadSites|rerun|checkReceipt|realign)\(|fetch\(`\$\{/;
  let guarded = 0;
  for (const [, id, body] of handlers) {
    const first = body.search(peerCall);
    if (first === -1) continue;
    const ask = body.search(/ensureSites\(|consent\.allow\(|consent\.approved\(/);
    assert.ok(ask !== -1 && ask < first, `#${id} asks before it contacts a data site`);
    guarded++;
  }
  assert.ok(guarded >= 2, 'at least the live run and the receipt download are checked');
  // Receipt checks reach the sites through showReceiptCheck, which asks first.
  const show = app.match(/async function showReceiptCheck\([\s\S]*?\n\}/)[0];
  assert.ok(show.search(/ensureSites\(/) !== -1 && show.search(/ensureSites\(/) < show.search(/checkReceipt\(/));
});

// Review item 4: the download button does not call a failed answer a proof.
test('review 4: the receipt button is not labelled "proof"', () => {
  const html = read('public/main/index.html');
  assert.match(html, /<button id="download-receipt" class="secondary">Download receipt<\/button>/);
});
