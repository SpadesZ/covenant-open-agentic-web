import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { parseCsv, checkTermsFile, packSite } from '../tessera-pack/pack.mjs';

const example = path.join(path.dirname(fileURLToPath(import.meta.url)), '../tessera-pack/example');
const terms = JSON.parse(fs.readFileSync(path.join(example, 'library-loans.terms.json'), 'utf8'));
const rows = parseCsv(fs.readFileSync(path.join(example, 'library-loans.csv'), 'utf8'));

test('CSV parsing handles quotes, doubled quotes, CRLF and numbers', () => {
  assert.deepEqual(parseCsv('a,b,c\r\n"x, y","say ""hi""",3\r\n'), [{ a: 'x, y', b: 'say "hi"', c: 3 }]);
  assert.equal(rows.length, 418);
  assert.equal(rows.find(row => row.branch === 'Old Town')?.branch, 'Old Town');
});

test('terms that would release identifiers or mismatch the table are refused before any site is built', () => {
  assert.deepEqual(checkTermsFile(terms, rows), []);
  const bad = structuredClone(terms);
  bad.rules.groupable.push('member_id');
  bad.rules.aggregateOnly = false;
  const problems = checkTermsFile(bad, rows);
  assert.ok(problems.some(problem => /member_id must be a dimension/.test(problem)));
  assert.ok(problems.some(problem => /aggregateOnly/.test(problem)));
  assert.ok(checkTermsFile(terms, rows.map(({ age_group, ...row }) => row)).some(problem => /age_group is in the terms but not in the table/.test(problem)));
  assert.ok(checkTermsFile(terms, [...rows, rows[0]]).some(problem => /must be unique/.test(problem)));
});

test('a packed site pins its bundle and its bundle enforces the terms on its own', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-pack-'));
  const { integrity } = packSite({ name: 'library', terms, rows, out });
  const bundle = fs.readFileSync(path.join(out, 'coded_tools.js'));
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'agent-manifest.json'), 'utf8'));
  assert.equal(manifest.coded_tools.integrity, `sha384-${crypto.createHash('sha384').update(bundle).digest('base64')}`);
  assert.equal(manifest.coded_tools.integrity, integrity);
  const { DataSteward } = await import(pathToFileURL(path.join(out, 'coded_tools.js')).href);
  const steward = new DataSteward();
  assert.equal(steward.invoke({ plan: { groupBy: ['member_id'], measures: [{ fn: 'count' }] } }).refused, true);
  const release = steward.invoke({ plan: { groupBy: ['branch', 'age_group'], measures: [{ fn: 'count' }, { column: 'late', fn: 'sum' }] } });
  assert.equal(release.refused, false);
  assert.ok(release.groups.every(group => group.count >= terms.rules.minGroupSize));
  assert.ok(release.withheld > 0, 'small groups in the example are hidden');
  fs.rmSync(out, { recursive: true, force: true });
});

test('a publisher can keep the rows private: the same bundle behind its own server gives the same releases', async () => {
  const { loadBundle, createServer } = await import('../tessera-pack/serve-private.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-private-'));
  packSite({ name: 'library', terms, rows, out });
  const tools = await loadBundle(out);
  const server = createServer(tools, { origin: 'https://desk.example', budget: 3 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (route, body, caller = 'desk-1') => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', ...(caller ? { 'x-caller-id': caller } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    const plan = { groupBy: ['branch', 'age_group'], measures: [{ fn: 'count' }, { column: 'late', fn: 'sum' }] };
    const response = await post('/plan', { plan });
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://desk.example');
    const release = await response.json();
    assert.deepEqual(release, tools.steward.invoke({ plan }), 'the same release the browser sandbox gives');
    assert.ok(!JSON.stringify(release).includes('"member_id"'), 'no identifier leaves the server');
    assert.equal((await (await post('/plan', { plan: { groupBy: ['member_id'], measures: [{ fn: 'count' }] } })).json()).refused, true);
    const [group] = release.groups;
    const traced = await (await post('/trace', { group: { branch: group.branch, age_group: group.age_group }, filters: [] })).json();
    assert.equal(traced.source, group._source, 'a released figure traces to the same rows');
    assert.equal((await post('/plan', 'not json')).status, 400);
    assert.equal((await fetch(url + '/plan')).status, 405);
    assert.equal((await post('/plan', { plan }, null)).status, 401, 'no caller, no release');
    assert.equal((await post('/plan', { plan })).status, 200, 'third plan for this caller');
    assert.equal((await post('/plan', { plan })).status, 429, 'over budget: no fourth release');
    assert.equal((await post('/plan', { plan }, 'desk-2')).status, 200, 'budgets are per caller');
    assert.equal((await post('/trace', { group: { branch: group.branch, age_group: group.age_group }, filters: [] })).status, 200, 'tracing a released figure does not spend the budget');
  } finally {
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('the private server refuses a release that, subtracted from an earlier one, would single out a few rows', async () => {
  const { createServer } = await import('../tessera-pack/serve-private.mjs');
  const table = { ...structuredClone(terms), rowId: 'loan_id', columns: { loan_id: { role: 'identifier' }, branch: { role: 'dimension' }, month: { role: 'dimension' }, late: { role: 'measure', unit: 'late returns' } } };
  table.rules = { aggregateOnly: true, minGroupSize: 10, minSensitiveCount: { late: 3 }, maxGroupColumns: 2, groupable: ['branch', 'month'], measurable: ['late'] };
  // Central: 15 + 15 loans in months 1 and 2, but only 4 in month 3. Harbour: 20 in each month, only 1 late in month 3.
  const make = (branch, month, n, late) => Array.from({ length: n }, (_, i) => ({ branch, month, late: i < late ? 1 : 0 }));
  const loans = [...make('Central', 1, 15, 5), ...make('Central', 2, 15, 5), ...make('Central', 3, 4, 0), ...make('Harbour', 1, 20, 5), ...make('Harbour', 2, 20, 5), ...make('Harbour', 3, 20, 1)].map((row, i) => ({ loan_id: i + 1, ...row }));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-diff-'));
  packSite({ name: 'loans', terms: table, rows: loans, out });
  const { loadBundle } = await import('../tessera-pack/serve-private.mjs');
  const server = createServer(await loadBundle(out), { budget: 20 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const ask = (plan, caller = 'agent-1') => fetch(`http://127.0.0.1:${server.address().port}/plan`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-caller-id': caller }, body: JSON.stringify({ plan }) }).then(response => response.json());
  const byBranch = filters => ({ groupBy: ['branch'], filters, measures: [{ fn: 'count' }, { column: 'late', fn: 'sum' }] });
  try {
    assert.equal((await ask(byBranch([]))).refused, false, 'all loans by branch');
    const minusMarch = await ask(byBranch([{ column: 'month', op: '!=', value: 3 }]));
    assert.equal(minusMarch.refused, true, 'the total minus months 1-2 would give Central month 3: 4 loans');
    assert.match(minusMarch.problems[0], /single out a group smaller than 10 in branch Central\.$/);
    assert.doesNotMatch(minusMarch.problems[0], /\b4\b/, 'the refusal does not say how many rows the difference holds');
    assert.equal((await ask(byBranch([{ column: 'month', op: '!=', value: 3 }]), 'agent-2')).refused, false, 'a caller with no earlier release gets it');
    assert.equal((await ask(byBranch([{ column: 'month', op: '!=', value: 1 }]))).refused, false, 'a difference of 15 and 20 loans is a large enough group');
    // Harbour: all months, then months 1-2. The 20 loans of month 3 are a large enough group, but only 1 of them was late.
    const harbour = [{ column: 'branch', op: '=', value: 'Harbour' }];
    assert.equal((await ask(byBranch(harbour), 'agent-3')).refused, false);
    const early = await ask(byBranch([...harbour, { column: 'month', op: '<', value: 3 }]), 'agent-3');
    assert.equal(early.refused, true);
    assert.match(early.problems[0], /reveal a small late count in branch Harbour\.$/);
    assert.doesNotMatch(early.problems[0], /\b(1|20)\b/, 'nor the sensitive count');
    assert.equal((await ask(byBranch([...harbour, { column: 'month', op: '!=', value: 1 }]), 'agent-3')).refused, false, 'month 1 differs: 20 loans, 5 late');
  } finally {
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('another agent can use a site with no web page: the pin is checked, then the same code runs the plan', async () => {
  const http = await import('node:http');
  const { loadPinned, runPlan, pinnedObligations } = await import('../tessera-pack/query-site.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-site-'));
  packSite({ name: 'library', terms, rows, out });
  let tamper = false;
  const server = http.createServer((req, res) => {
    const file = path.join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    let body = fs.readFileSync(file, 'utf8');
    if (tamper && file.endsWith('coded_tools.js')) body = body.replace('"minGroupSize":10', '"minGroupSize":1');
    res.writeHead(200); res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const site = `http://127.0.0.1:${server.address().port}/`;
    const { code } = await loadPinned(site);
    const plan = { groupBy: ['branch', 'age_group'], measures: [{ fn: 'count' }, { column: 'late', fn: 'sum' }] };
    const { DataSteward } = await import(pathToFileURL(path.join(out, 'coded_tools.js')).href);
    assert.deepEqual(runPlan(code, plan), JSON.parse(JSON.stringify(new DataSteward().invoke({ plan }))), 'the same release the browser sandbox gives');
    assert.equal(runPlan(code, { groupBy: ['member_id'], measures: [{ fn: 'count' }] }).refused, true);
    assert.deepEqual(pinnedObligations(code), terms.obligations, 'the obligations come from the pinned terms');
    tamper = true;
    await assert.rejects(loadPinned(site), /does not match its pin/, 'a changed bundle is not run');
  } finally {
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('a private server signs each release; a caller holding the pinned key can prove later it was released unchanged', async () => {
  const crypto = await import('node:crypto');
  const { loadBundle, createServer } = await import('../tessera-pack/serve-private.mjs');
  const { queryPrivate, verifySigned } = await import('../tessera-pack/query-site.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-signed-'));
  packSite({ name: 'library', terms, rows, out });
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const server = createServer(await loadBundle(out), { budget: 5, signingKey: privateKey });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const { publicKey } = await (await fetch(`${url}/.well-known/tessera-key`)).json();
    const plan = { groupBy: ['branch'], measures: [{ fn: 'count' }] };
    const { release, signed } = await queryPrivate(url, plan, { caller: 'agent-1', publicKey });
    assert.equal(release.refused, false);
    assert.equal(verifySigned(signed.body, signed.signature, publicKey), true, 'the signed body verifies later, without the server');
    assert.equal(verifySigned(signed.body.replace(/"count":(\d+)/, (_, n) => `"count":${Number(n) + 1}`), signed.signature, publicKey), false, 'a changed figure no longer verifies');
    const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    await assert.rejects(queryPrivate(url, plan, { caller: 'agent-1', publicKey: other }), /not signed with the pinned key/);
  } finally { server.close(); }
  const unsigned = createServer(await loadBundle(out), { budget: 1 });
  await new Promise(resolve => unsigned.listen(0, '127.0.0.1', resolve));
  try { assert.equal((await fetch(`http://127.0.0.1:${unsigned.address().port}/.well-known/tessera-key`)).status, 404); } finally { unsigned.close(); }
});
