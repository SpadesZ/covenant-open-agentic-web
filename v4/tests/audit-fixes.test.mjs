// Regression tests for the December 2026 audit findings (C-01, C-03, C-04, C-06, C-09).
// Each test was written first and failed on main @ 4a47339 before the fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseCsv, packSite } from '../tessera-pack/pack.mjs';

const v4 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const example = path.join(v4, 'tessera-pack/example');
const terms = JSON.parse(fs.readFileSync(path.join(example, 'library-loans.terms.json'), 'utf8'));
const rows = parseCsv(fs.readFileSync(path.join(example, 'library-loans.csv'), 'utf8'));

// C-01: MVP Profile 0.2 §3.3 lists links.json among the minimum public files.
test('C-01: every published site has a links.json whose networks match its manifest', () => {
  for (const site of ['main', 'air', 'clinic', 'library']) {
    const dir = path.join(v4, 'public', site);
    const file = path.join(dir, 'links.json');
    assert.ok(fs.existsSync(file), `${site}: links.json is missing`);
    const links = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(links.version, 1, `${site}: version 1`);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'agent-manifest.json'), 'utf8'));
    assert.deepEqual(Object.keys(links.networks).sort(), manifest.networks.map(network => network.name).sort(), `${site}: one entry per published network`);
    for (const bindings of Object.values(links.networks)) {
      assert.equal(typeof bindings, 'object');
      for (const url of Object.values(bindings)) assert.match(url, /^https:\/\//);
    }
  }
});

test('C-01: a site built with tessera-pack gets a links.json too', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-links-'));
  try {
    packSite({ name: 'library', terms, rows, out });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'links.json'), 'utf8')), { version: 1, networks: { library_steward: {} } });
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

// C-03: no third-party contact before the visitor approves it, and no test-only bypass in the shipped page.
test('C-03: the consent gate asks before the first contact and remembers only what was approved', async () => {
  const { createConsent } = await import('../main/consent.js');
  const asked = [];
  let answer = false;
  const consent = createConsent({ ask: request => { asked.push(request); return answer; } });
  assert.equal(await consent.allow(['https://a.example', 'https://b.example'], 'read terms'), false, 'declined');
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].origins, ['https://a.example', 'https://b.example']);
  assert.equal(asked[0].purpose, 'read terms');
  assert.equal(consent.approved('https://a.example'), false);
  answer = true;
  assert.equal(await consent.allow(['https://a.example', 'https://b.example'], 'read terms'), true);
  assert.equal(await consent.allow(['https://a.example'], 'run code'), true, 'an approved origin is not asked again in this visit');
  assert.equal(asked.length, 2);
  answer = false;
  assert.equal(await consent.allow(['https://c.example'], 'read terms'), false, 'a new origin is asked separately');
  assert.equal(asked.length, 3);
});

test('C-03: the desk page contacts no other site until the visitor agrees, and has no auto-consent switch', () => {
  const app = fs.readFileSync(path.join(v4, 'public/main/app.js'), 'utf8');
  assert.doesNotMatch(app, /__autoConsent/, 'no global that skips the consent dialog');
  assert.doesNotMatch(app, /^loadSites\(\)/m, 'peer terms are not fetched on page load');
  // Every function that fetches a peer origin goes through ensureSites() or askContact() first.
  for (const name of ['loadSites', 'checkPrivateReceipt', 'checkReceipt']) assert.match(app, new RegExp(`${name}[\\s\\S]{0,40}`));
  assert.match(app, /async function ensureSites\(/);
  assert.equal(fs.readFileSync(path.join(v4, 'main/consent.js'), 'utf8'), fs.readFileSync(path.join(v4, 'public/main/consent.js'), 'utf8'), 'the published copy is the tested one');
});

// C-04: a receipt never says "covered" for an answer the check flags; a recorded refusal must be re-derived as a refusal.
test('C-04: the receipt verdict reflects the answer check', async () => {
  const { receiptVerdict } = await import('../main/verify.js');
  const good = receiptVerdict({ figures: 4, unverified: 0, mislabeled: 0, wrongComparisons: 0 });
  assert.equal(good.passed, true);
  const bad = receiptVerdict({ figures: 4, unverified: 1, mislabeled: 0, wrongComparisons: 0 });
  assert.equal(bad.passed, false);
  assert.doesNotMatch(bad.text, /covered/);
  assert.match(bad.text, /1 figure/);
  assert.equal(receiptVerdict({ figures: 3, unverified: 0, mislabeled: 1, wrongComparisons: 0 }).passed, false);
  assert.equal(receiptVerdict({ figures: 3, unverified: 0, mislabeled: 0, wrongComparisons: 2 }).passed, false);
});

test('C-04: a release recorded as refused only matches a re-run that is refused too', async () => {
  const { releaseMatches } = await import('../main/verify.js');
  const released = { refused: false, groups: [{ district: 'Datong', count: 20 }], withheld: 1, withheldToPreventSubtraction: 0 };
  assert.equal(releaseMatches(released, structuredClone(released)), true);
  assert.equal(releaseMatches({ ...released, withheld: 2 }, released), false);
  assert.equal(releaseMatches({ refused: true, problems: ['x'] }, released), false, 'a refusal is not the same release');
  assert.equal(releaseMatches(released, { refused: true, problems: ['made up'] }), false, 'a forged refusal does not match a re-run that released');
  assert.equal(releaseMatches({ refused: true, problems: ['y'] }, { refused: true, problems: ['x'] }), true, 'both refused');
});

// C-06 + C-09: the private server.
async function privateServer(options = {}) {
  const { loadBundle, createServer } = await import('../tessera-pack/serve-private.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tessera-audit-'));
  packSite({ name: 'library', terms, rows, out });
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const server = createServer(await loadBundle(out), { budget: 20, signingKey: privateKey, ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (route, body, caller = 'agent-1') => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', 'x-caller-id': caller }, body: JSON.stringify(body) });
  return { url, post, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), close: () => { server.close(); fs.rmSync(out, { recursive: true, force: true }); } };
}

test('C-06: the signature covers the plan and the time, not only the release body', async () => {
  const { signedMessage } = await import('../main/verify.js');
  const { verifyRelease } = await import('../tessera-pack/query-site.mjs');
  const server = await privateServer();
  try {
    const plan = { groupBy: ['branch'], measures: [{ fn: 'count' }] };
    const response = await server.post('/plan', { plan });
    const body = await response.text();
    const entry = { plan, issuedAt: response.headers.get('x-tessera-issued-at'), body, signature: response.headers.get('x-tessera-signature') };
    assert.match(entry.issuedAt, /^\d{4}-\d\d-\d\dT/);
    assert.equal(typeof signedMessage({ route: '/plan', request: { plan }, issuedAt: entry.issuedAt, body }), 'string');
    assert.equal(verifyRelease(entry, server.publicKey), true, 'the untouched entry verifies');
    const otherPlan = { ...entry, plan: { ...plan, filters: [{ column: 'branch', op: '=', value: 'Old Town' }] } };
    assert.equal(verifyRelease(otherPlan, server.publicKey), false, 'a plan changed after signing no longer verifies');
    assert.equal(verifyRelease({ ...entry, issuedAt: '2020-01-01T00:00:00.000Z' }, server.publicKey), false, 'a changed time no longer verifies');
    assert.equal(verifyRelease({ ...entry, body: body.replace(/"count":(\d+)/, (_, n) => `"count":${Number(n) + 1}`) }, server.publicKey), false);
  } finally { server.close(); }
});

test('C-09: /trace answers only for groups this caller was released', async () => {
  const server = await privateServer();
  try {
    // Before any release, nothing can be traced.
    assert.equal((await server.post('/trace', { group: { branch: 'Central' }, filters: [] })).status, 403);
    const by = ['branch', 'month'];
    const plan = { groupBy: by, measures: [{ fn: 'count' }] };
    const release = await (await server.post('/plan', { plan })).json();
    assert.equal(release.refused, false);
    assert.ok(release.withheld > 0, 'this plan hides some small groups');
    const pick = group => Object.fromEntries(by.map(column => [column, group[column]]));
    const [shown] = release.groups;
    const ok = await server.post('/trace', { group: pick(shown), filters: [] });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).source, shown._source);
    // A group of the same plan that the code hid: the trace must not give its row count.
    const key = group => by.map(column => group[column]).join('|');
    const released = new Set(release.groups.map(key));
    const hidden = rows.map(pick).find(group => !released.has(key(group)));
    assert.ok(hidden, 'a hidden group with rows exists');
    const leak = await server.post('/trace', { group: hidden, filters: [] });
    assert.equal(leak.status, 403);
    assert.doesNotMatch(await leak.text(), /"rows"/);
    // Another caller cannot trace what agent-1 was released.
    assert.equal((await server.post('/trace', { group: pick(shown), filters: [] }, 'agent-2')).status, 403);
    // Extra filters, or a group with fewer columns, make a different group.
    assert.equal((await server.post('/trace', { group: pick(shown), filters: [{ column: 'age_group', op: '=', value: 'child' }] })).status, 403);
    assert.equal((await server.post('/trace', { group: { branch: shown.branch }, filters: [] })).status, 403);
  } finally { server.close(); }
});

test('C-06: the published sample receipt verifies with the clinic’s published key, the way the desk checks it, and a swapped plan fails', async () => {
  const { signedMessage } = await import('../main/verify.js');
  const receipt = JSON.parse(fs.readFileSync(path.join(v4, 'public/main/private-receipt-sample.json'), 'utf8'));
  const published = JSON.parse(fs.readFileSync(path.join(v4, 'public/clinic/.well-known/tessera-key'), 'utf8')).publicKey;
  assert.equal(receipt.format, 'tessera-private-receipt/v2');
  assert.equal(receipt.publicKey, published, 'the sample is signed with the key the clinic site publishes');
  const key = await crypto.webcrypto.subtle.importKey('spki', Buffer.from(published, 'base64'), { name: 'Ed25519' }, false, ['verify']);
  const verify = entry => crypto.webcrypto.subtle.verify({ name: 'Ed25519' }, key, Buffer.from(entry.signature, 'base64'), new TextEncoder().encode(signedMessage({ route: '/plan', request: { plan: entry.plan }, issuedAt: entry.issuedAt, body: entry.body })));
  for (const entry of receipt.releases) assert.equal(await verify(entry), true);
  const swapped = { ...receipt.releases[0], plan: { ...receipt.releases[0].plan, filters: [{ column: 'district', op: '=', value: 'Wanhua' }] } };
  assert.equal(await verify(swapped), false, 'the audit’s probe (a district filter added to the plan) no longer passes');
});
