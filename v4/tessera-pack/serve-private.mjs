#!/usr/bin/env node
// The same evaluator, kept private. A publisher whose rows must not be published runs its packed coded-tool bundle
// here, behind its own server, instead of putting the bundle on its site. Agents send the same query plans and get
// the same releases and fingerprints; the rows never leave this process.
//   node tessera-pack/serve-private.mjs --site <folder with coded_tools.js> [--port 8830] [--origin https://desk.example] [--budget 200]
// POST /plan  {"plan": {...}}                     → the release the browser sandbox would have produced
// POST /trace {"group": {...}, "filters": [...]}  → rows and fingerprint behind one figure this caller was released
//   (only a group of a plan this caller was released, with that plan's filters: a hidden group's row count is the very
//   figure the minimum-size rule protects, so it is never traced; 403 otherwise)
// Each caller gets a query budget (--budget, default 200 a day). The caller id comes from the x-caller-id header, which
// the publisher's own authentication gateway must set: the header alone proves nothing.
// The server also remembers what each caller was released, and refuses a release that, subtracted from an earlier one,
// would single out a few rows (a "differencing" attack: Datong weeks 1–10 minus Datong weeks 1–9 is week 10).
// ponytail: budgets and release history live in memory and reset on restart; a real deployment keeps them in its database.
import fs from 'node:fs';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { signedMessage } from '../main/verify.js';

/** Load a packed site's bundle: the same file whose SHA-384 the public manifest would pin. */
export async function loadBundle(siteDir) {
  const tools = await import(pathToFileURL(path.resolve(siteDir, 'coded_tools.js')).href);
  const termsFile = path.resolve(siteDir, 'terms.json');
  const minSensitive = fs.existsSync(termsFile) ? JSON.parse(fs.readFileSync(termsFile, 'utf8')).rules?.minSensitiveCount ?? {} : {};
  return { steward: new tools.DataSteward(), trace: new tools.TraceNumber(), minSensitive };
}

const describe = plan => `group by ${(plan.groupBy ?? []).join(', ') || 'nothing'}${(plan.filters ?? []).length ? ` where ${plan.filters.map(f => `${f.column} ${f.op} ${Array.isArray(f.value) ? f.value.join('/') : f.value}`).join(' and ')}` : ''}`;

/**
 * Would this release, subtracted from one the same caller already has, single out a few rows? Releases with the same
 * grouping are compared group by group. Whether one plan's rows contain the other's is checked on the rows themselves,
 * through the bundle's own trace tool (it counts the rows matching both plans' filters). When they do, the difference is
 * a group of its own, and it must meet the same minimum size and sensitive-count rules as any released group.
 * ponytail: pairs of releases only; a combination of three or more is not searched, and differently grouped releases
 * (a total against a breakdown) are left to each release's own complementary hiding.
 */
export function singlesOut({ trace, minSensitive = {} }, earlier, plan, release) {
  const by = plan.groupBy ?? [];
  const grouping = JSON.stringify([...by].sort());
  const key = group => JSON.stringify(by.map(column => group[column]));
  for (const old of earlier) {
    if (JSON.stringify([...(old.plan.groupBy ?? [])].sort()) !== grouping) continue;
    const before = new Map(old.release.groups.map(group => [key(group), group]));
    for (const group of release.groups) {
      const prior = before.get(key(group));
      if (!prior) continue;
      const values = Object.fromEntries(by.map(column => [column, group[column]]));
      const both = trace.invoke({ group: values, filters: [...(old.plan.filters ?? []), ...(plan.filters ?? [])] }).rows;
      const [big, small] = both === group._rows ? [prior, group] : both === prior._rows ? [group, prior] : [];
      if (!big) continue;
      const rows = big._rows - small._rows;
      const where = Object.entries(values).map(([column, value]) => `${column} ${value}`).join(', ') || 'the whole table';
      // The refusal names where, never how many: the count of the difference is the figure it protects.
      if (rows > 0 && rows < release.minGroupSize) return `Subtracted from what you were released earlier (${describe(old.plan)}), this would single out a group smaller than ${release.minGroupSize} in ${where}.`;
      for (const [column, least] of Object.entries(minSensitive)) {
        const field = `sum_${column}`;
        if (typeof big[field] !== 'number' || typeof small[field] !== 'number') continue;
        const yes = big[field] - small[field];
        if ((yes > 0 && yes < least) || (rows - yes > 0 && rows - yes < least)) return `Subtracted from what you were released earlier (${describe(old.plan)}), this would reveal a small ${column} count in ${where}.`;
      }
    }
  }
  return null;
}

/**
 * signingKey: an Ed25519 private key (node:crypto KeyObject). Every answer then carries x-tessera-issued-at and
 * x-tessera-signature, the signature of signedMessage({ route, request, issuedAt, body }) (main/verify.js): the route, the
 * plan (or trace request) it answered, the time and the exact body. GET /.well-known/tessera-key gives the public key. A
 * caller that pinned the key can prove later that this server released this body, for this plan, at this time,
 * unchanged: the rows stay private, the release does not stay deniable, and the plan beside it cannot be swapped.
 */

/** Was this exact group, under these exact filters, released to this caller? Group keys must be the plan's grouping. */
export function wasReleased(earlier, group, filters) {
  if (!group || typeof group !== 'object' || Array.isArray(group)) return false;
  const columns = Object.keys(group).sort();
  const wanted = JSON.stringify(filters ?? []);
  return earlier.some(({ plan, release }) => {
    const by = [...(plan.groupBy ?? [])].sort();
    if (JSON.stringify(by) !== JSON.stringify(columns) || JSON.stringify(plan.filters ?? []) !== wanted) return false;
    return release.groups.some(shown => by.every(column => shown[column] === group[column]));
  });
}
export function createServer({ steward, trace, minSensitive = {} }, { origin = null, maxBytes = 65536, budget = 200, windowMs = 86400000, now = () => Date.now(), signingKey = null } = {}) {
  const publicKey = signingKey ? crypto.createPublicKey(signingKey).export({ type: 'spki', format: 'der' }).toString('base64') : null;
  const used = new Map(); // caller → { since, count }
  const released = new Map(); // caller → [{ plan, release }]
  // Each plan is a release; bounding how many one caller gets bounds how many releases it can combine.
  const spend = caller => {
    const entry = used.get(caller);
    const current = entry && now() - entry.since < windowMs ? entry : { since: now(), count: 0 };
    if (current.count >= budget) return false;
    used.set(caller, { ...current, count: current.count + 1 });
    return true;
  };
  return http.createServer((req, res) => {
    let request = null; // what this answer answers: { plan } for /plan, { group, filters } for /trace
    const reply = (status, body) => {
      const text = JSON.stringify(body);
      const issuedAt = new Date(now()).toISOString();
      const signature = signingKey && status === 200 ? crypto.sign(null, Buffer.from(signedMessage({ route: req.url, request, issuedAt, body: text })), signingKey).toString('base64') : null;
      res.writeHead(status, { 'content-type': 'application/json', ...(signature ? { 'x-tessera-signature': signature, 'x-tessera-issued-at': issuedAt } : {}), ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin', 'access-control-expose-headers': 'x-tessera-signature, x-tessera-issued-at' } : {}) });
      res.end(text);
    };
    if (req.method === 'GET' && req.url === '/.well-known/tessera-key') return publicKey ? reply(200, { alg: 'Ed25519', publicKey }) : reply(404, { error: 'This server does not sign its releases.' });
    if (req.method === 'OPTIONS' && origin) { res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, x-caller-id' }); return res.end(); }
    if (req.method !== 'POST' || !['/plan', '/trace'].includes(req.url)) return reply(405, { error: 'POST /plan or /trace.' });
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > maxBytes) { reply(413, { error: 'Request too large.' }); req.destroy(); }
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      let args;
      try { args = JSON.parse(body); } catch { return reply(400, { error: 'Send JSON.' }); }
      const caller = String(req.headers['x-caller-id'] ?? '');
      if (!caller) return reply(401, { error: 'Set x-caller-id (your gateway sets it after authenticating the caller).' });
      request = req.url === '/plan' ? { plan: args.plan } : { group: args.group, filters: args.filters ?? [] };
      if (req.url === '/plan' && !spend(caller)) return reply(429, { error: `Query budget used: ${budget} plans per caller per day.` });
      try {
        if (req.url === '/trace') {
          // Audit C-09: trace only what this caller was released. A trace of a hidden group would give its exact row count.
          if (!wasReleased(released.get(caller) ?? [], args.group, args.filters ?? [])) return reply(403, { error: 'Only a group you were released, with the same filters as its plan, can be traced.' });
          return reply(200, trace.invoke({ group: args.group, filters: args.filters ?? [] }));
        }
        const release = steward.invoke({ plan: args.plan });
        if (release.refused) return reply(200, release);
        const earlier = released.get(caller) ?? [];
        const problem = singlesOut({ trace, minSensitive }, earlier, args.plan, release);
        if (problem) return reply(200, { refused: true, problems: [problem], publisher: release.publisher, dataset: release.dataset });
        released.set(caller, [...earlier, { plan: args.plan, release }]);
        reply(200, release);
      } catch (error) { reply(400, { error: error.message }); }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? fallback : process.argv[at + 1]; };
  const site = arg('site');
  if (!site) { console.error('Usage: node tessera-pack/serve-private.mjs --site <folder with coded_tools.js> [--port 8830] [--origin https://desk.example]'); process.exit(2); }
  // --key: the publisher's Ed25519 private key (PEM). Without one, a key is made for this run and its public half printed.
  const keyFile = arg('key', null);
  const signingKey = keyFile ? crypto.createPrivateKey(fs.readFileSync(keyFile)) : crypto.generateKeyPairSync('ed25519').privateKey;
  const server = createServer(await loadBundle(site), { origin: arg('origin', null), budget: Number(arg('budget', 200)), signingKey });
  const port = Number(arg('port', 8830));
  server.listen(port, '127.0.0.1', () => console.log(`Serving ${path.resolve(site)} privately on http://127.0.0.1:${port} (POST /plan, POST /trace)`));
}
