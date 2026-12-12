#!/usr/bin/env node
// Any agent framework can use a Tessera site without this project's web page: fetch the site's manifest, check that its
// coded-tool bundle matches the SHA-384 pin, then run a query plan with that same code. Prints the release as JSON,
// with the obligations from the same pinned terms (an agent that shows the figures owes them).
//   node tessera-pack/query-site.mjs --site https://clinic.example --plan '{"groupBy":["district"],"measures":[{"fn":"count"}]}'
// The bundle runs in a separate V8 context with no require, process, fetch or file access. node:vm is not a security
// boundary against hostile code; the pin is what makes the code trustworthy, and a hostile publisher belongs in the
// browser sandbox or a container.
import crypto from 'node:crypto';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { signedMessage } from '../main/verify.js';

/** Fetch a site's pinned bundle, refusing it unless its SHA-384 matches the manifest. */
export async function loadPinned(siteUrl, fetchImpl = fetch) {
  const origin = new URL(siteUrl).origin;
  const manifest = await (await fetchImpl(`${origin}/agent-manifest.json`)).json();
  const { bundle = './coded_tools.js', integrity } = manifest.coded_tools ?? {};
  if (!/^sha384-/.test(integrity ?? '')) throw new Error('The manifest pins no coded-tool bundle.');
  const code = await (await fetchImpl(new URL(bundle, `${origin}/`).href)).text();
  const actual = `sha384-${crypto.createHash('sha384').update(code).digest('base64')}`;
  if (actual !== integrity) throw new Error(`The bundle does not match its pin (${actual.slice(0, 18)}… instead of ${integrity.slice(0, 18)}…), so it was not run.`);
  return { origin, integrity, code };
}

// Load the pinned code in a fresh context that has none of Node's globals.
function load(code) {
  const context = vm.createContext({});
  vm.runInContext(code.replace(/^export class /gm, 'class ') + '\nglobalThis.__steward = new DataSteward();\nglobalThis.__terms = TERMS;', context, { timeout: 5000 });
  return context;
}

/**
 * Ask a private Tessera server for a release, and check its Ed25519 signature against the publisher's key the caller
 * pinned (base64 SPKI, from /.well-known/tessera-key, checked once out of band). Returns the release and the signed
 * body, which anyone holding the same key can verify later.
 */
export async function queryPrivate(serverUrl, plan, { caller, publicKey, fetchImpl = fetch }) {
  const response = await fetchImpl(new URL('/plan', serverUrl).href, { method: 'POST', headers: { 'content-type': 'application/json', 'x-caller-id': caller }, body: JSON.stringify({ plan }) });
  const body = await response.text();
  const signature = response.headers.get('x-tessera-signature');
  const issuedAt = response.headers.get('x-tessera-issued-at');
  if (!response.ok) throw new Error(`The server answered ${response.status}: ${body}`);
  const signed = { plan, issuedAt, body, signature, publicKey };
  if (!verifyRelease(signed, publicKey)) throw new Error('The release is not signed with the pinned key, so it was not used.');
  return { release: JSON.parse(body), signed };
}

/**
 * True when entry ({ plan, issuedAt, body, signature }) is a /plan answer signed with the pinned key: the signature covers
 * the plan, the time and the exact body together (main/verify.js signedMessage), so none can be changed alone.
 */
export function verifyRelease(entry, publicKey) {
  if (!entry?.issuedAt) return false;
  return verifySigned(signedMessage({ route: '/plan', request: { plan: entry.plan }, issuedAt: entry.issuedAt, body: entry.body }), entry.signature, publicKey);
}

/** True when signature is the pinned key's Ed25519 signature of exactly these bytes. */
export function verifySigned(body, signature, publicKey) {
  if (!signature || !publicKey) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(body), key, Buffer.from(signature, 'base64'));
  } catch { return false; }
}

/** Run one plan with the pinned code. */
export function runPlan(code, plan) {
  return JSON.parse(JSON.stringify(load(code).__steward.invoke({ plan })));
}

/** The obligations (such as attribution) in the pinned code's own terms: whoever shows a release owes them. */
export function pinnedObligations(code) {
  return JSON.parse(JSON.stringify(load(code).__terms.obligations ?? {}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = name => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? null : process.argv[at + 1]; };
  try {
    if (!arg('site') || !arg('plan')) throw new Error('Usage: node tessera-pack/query-site.mjs --site <site URL> --plan <query plan as JSON>');
    const { origin, integrity, code } = await loadPinned(arg('site'));
    console.error(`${origin}: bundle matches ${integrity.slice(0, 26)}…`);
    console.log(JSON.stringify({ obligations: pinnedObligations(code), release: runPlan(code, JSON.parse(arg('plan'))) }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
