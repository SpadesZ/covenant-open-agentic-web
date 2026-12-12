#!/usr/bin/env node
// Private mode end to end, in one terminal: serve a packed site's bundle with a small query budget, then act as an
// agent: a district total is released, a patient-ID plan is refused, a figure is traced, a plan that could be
// subtracted from the first to single out a few visits is refused, and the budget runs out (429).
//   node tessera-pack/demo-private.mjs [--site public/clinic] [--budget 4] [--receipt receipt.json]
// --receipt: also write what the agent received as a private receipt: each signed release with its exact body and
// signature, the server's public key, and a one-line answer from the first release. The desk's "Check a proof receipt"
// verifies it in the browser, with no server and no model.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { loadBundle, createServer } from './serve-private.mjs';
import { verifyRelease, verifySigned } from './query-site.mjs';
import { signedMessage } from '../main/verify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? fallback : process.argv[at + 1]; };
const site = arg('site', path.join(here, '..', 'public', 'clinic'));
const budget = Number(arg('budget', 4));
// The publisher's key. The clinic site publishes its public half at /.well-known/tessera-key, so a receipt signed with it
// can be checked against the key the publisher stands behind. --key <pem> for your own; this demo key is for the demo only.
const keyFile = arg('key', path.join(here, 'example', 'demo-publisher-key.pem'));
const privateKey = fs.existsSync(keyFile) ? crypto.createPrivateKey(fs.readFileSync(keyFile)) : crypto.generateKeyPairSync('ed25519').privateKey;
const server = createServer(await loadBundle(site), { budget, signingKey: privateKey });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const { publicKey } = await (await fetch(`${base}/.well-known/tessera-key`)).json();
const post = async (route, body) => {
  const response = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json', 'x-caller-id': 'agent-1' }, body: JSON.stringify(body) });
  const text = await response.text();
  const signature = response.headers.get('x-tessera-signature');
  const issuedAt = response.headers.get('x-tessera-issued-at');
  // The signature covers the route, the request, the time and the body together.
  const signed = route === '/plan' ? verifyRelease({ plan: body.plan, issuedAt, body: text, signature }, publicKey)
    : verifySigned(signedMessage({ route, request: { group: body.group, filters: body.filters ?? [] }, issuedAt, body: text }), signature, publicKey);
  if (signed && route === '/plan') kept.push({ plan: body.plan, issuedAt, body: text, signature });
  return { status: response.status, body: JSON.parse(text), signed };
};
const kept = []; // the signed plan releases, for --receipt
// Refusals and errors are printed whole; a release is cut short.
const say = (label, { status, body, signed }) => console.log(`${label}\n  ${status}${signed ? ' (signed by the publisher\'s key)' : ''} ${body.refused || body.error ? JSON.stringify(body.problems ?? body.error) : `${JSON.stringify(body).slice(0, 150)}…`}`);

console.log(`Serving ${path.relative(process.cwd(), site) || site} privately on ${base}, budget ${budget} plans per caller.\n`);
const district = await post('/plan', { plan: { groupBy: ['district'], measures: [{ fn: 'count' }, { column: 'respiratory', fn: 'sum' }] } });
say('1. Plan: visits by district', district);
say('2. Plan: visits grouped by patient_id', await post('/plan', { plan: { filters: [{ column: 'district', op: '=', value: 'Datong' }], groupBy: ['patient_id'], measures: [{ fn: 'count' }] } }));
const first = district.body.groups?.[0];
if (first) say(`3. Trace: the row count and fingerprint behind ${first.district}'s figure (does not spend the budget)`, await post('/trace', { group: { district: first.district }, filters: [] }));
const datong = [{ column: 'district', op: '=', value: 'Datong' }];
say('4. Plan: Datong visits by age band, all weeks', await post('/plan', { plan: { filters: datong, groupBy: ['age_band'], measures: [{ fn: 'count' }] } }));
say('5. Plan: the same, all weeks but week 1 (subtracting gives week 1 by age band, groups the code hides)', await post('/plan', { plan: { filters: [...datong, { column: 'week', op: '!=', value: 1 }], groupBy: ['age_band'], measures: [{ fn: 'count' }] } }));
say('6. Plan: visits by district again', await post('/plan', { plan: { groupBy: ['district'], measures: [{ fn: 'count' }] } }));
server.close();
const receiptFile = arg('receipt', null);
if (receiptFile) {
  const first = JSON.parse(kept[0].body);
  const [a, b] = first.groups;
  const answer = `${a.district} had ${a.count.toLocaleString('en-US')} visits, ${a.sum_respiratory} of them respiratory; ${b.district} had ${b.count.toLocaleString('en-US')}, ${b.sum_respiratory} respiratory.`;
  const receipt = { format: 'tessera-private-receipt/v2', issuedAt: new Date().toISOString(), publisher: first.publisher, server: base, publicKey, note: 'Each body is exactly what the server sent. Its signature covers the plan, the time (issuedAt) and that body together, so none of them can be changed alone.', answer, answerFrom: 0, releases: kept };
  fs.writeFileSync(receiptFile, JSON.stringify(receipt, null, 2) + '\n');
  console.log(`\nWrote a private receipt (${kept.length} signed releases) to ${path.relative(process.cwd(), receiptFile)}.`);
}
