// Third review of the free demo model (e609047). Run: node --test v4/tests/free-model-review3.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest, readConfig, takeFrom, giveBack, limitsAt, groupOf } from '../free-model/proxy.mjs';

const v4 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://covenant-data-desk.pages.dev';
const JUDGING = Date.parse('2027-01-14T03:00:00Z');
const BEFORE = Date.parse('2026-12-20T03:00:00Z');
const store = () => { const map = new Map(); const storage = { get: async k => map.get(k), put: async (k, v) => { map.set(k, v); } }; return { map, take: (keys, limits) => takeFrom(storage, keys, limits), giveBack: keys => giveBack(storage, keys) }; };
const ok = async () => new Response('data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const body = (extra = {}) => ({ model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }], ...extra });
const chat = (ip, data = body()) => new Request('https://proxy.example/v1/chat/completions', { method: 'POST', headers: { Origin: SITE, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const wrangler = () => Object.fromEntries([...fs.readFileSync(path.join(v4, 'free-model/wrangler.toml'), 'utf8').matchAll(/^(\w+) = "([^"]*)"/gm)].map(m => [m[1], m[2]]));

test('review 3.1: in the judging window one visitor cannot take the whole hour', async () => {
  const shipped = readConfig({ GEMINI_API_KEY: 'k', ...wrangler() });
  for (const now of [BEFORE, JUDGING]) {
    const limits = limitsAt(shipped, now);
    assert.ok(limits.perVisitor * 3 <= limits.hourly, `per visitor ${limits.perVisitor} leaves room in an hour of ${limits.hourly}`);
  }
  // Even a setting that would let one visitor take the hour is held to a third of it.
  const risky = readConfig({ GEMINI_API_KEY: 'k', JUDGING_PER_VISITOR_DAILY: '150', JUDGING_GLOBAL_HOURLY: '150' });
  assert.equal(limitsAt(risky, JUDGING).perVisitor, 50);
  const counter = store();
  let served = 0;
  for (let i = 0; i < 200; i++) if ((await handleRequest(chat('203.0.113.50'), risky, { counter, fetchImpl: ok, now: JUDGING })).status === 200) served++;
  assert.equal(served, 50);
  assert.equal((await handleRequest(chat('203.0.113.51'), risky, { counter, fetchImpl: ok, now: JUDGING })).status, 200, 'other judges still get answers that hour');
});

test('review 3.1: one IPv6 /48 has its own daily cap, so swapping /64s does not multiply the allowance', async () => {
  assert.equal(groupOf('2001:db8:aa:1::1'), '2001:db8:aa::/48');
  assert.equal(groupOf('2001:db8:aa:ffff::1'), '2001:db8:aa::/48');
  assert.equal(groupOf('203.0.113.9'), null, 'IPv4 has no group: shared networks behind one address are common');
  const config = readConfig({ GEMINI_API_KEY: 'k', PER_VISITOR_DAILY: '10', GLOBAL_HOURLY: '1000', GLOBAL_DAILY: '1000' });
  const counter = store();
  let served = 0;
  for (let net = 0; net < 10; net++) for (let i = 0; i < 10; i++) if ((await handleRequest(chat(`2001:db8:aa:${net.toString(16)}::${i + 1}`), config, { counter, fetchImpl: ok, now: BEFORE })).status === 200) served++;
  assert.equal(served, 30, 'a /48 gets three visitors’ worth a day');
});

test('review 3.2: a request Google rejects as malformed is counted; only outages and Google’s rate limit are refunded', async () => {
  const config = readConfig({ GEMINI_API_KEY: 'k', PER_VISITOR_DAILY: '2', GLOBAL_HOURLY: '100', GLOBAL_DAILY: '100' });
  let upstreamCalls = 0;
  const rejects = async () => { upstreamCalls++; return new Response('{"error":"bad"}', { status: 400 }); };
  const counter = store();
  for (let i = 0; i < 20; i++) await handleRequest(chat('198.51.100.20'), config, { counter, fetchImpl: rejects, now: BEFORE });
  assert.equal(upstreamCalls, 2, 'bad requests stop at the visitor’s limit');
  for (const [status, label] of [[500, '5xx'], [503, '5xx'], [429, 'rate limit']]) {
    const fresh = store();
    for (let i = 0; i < 5; i++) await handleRequest(chat('198.51.100.21'), config, { counter: fresh, fetchImpl: async () => new Response('{}', { status }), now: BEFORE });
    // Since review 4 (D2), a Google rate limit refunds only the shared hour and day totals; see free-model-review4.test.mjs.
    const shared = [...fresh.map.entries()].filter(([key]) => status !== 429 || key.startsWith('h:') || key.startsWith('all:'));
    assert.ok(shared.every(([, value]) => value === 0), `${label} is refunded`);
  }
});

test('review 3.2: request settings are checked before anything goes to Google', async () => {
  const config = readConfig({ GEMINI_API_KEY: 'k' });
  let calls = 0;
  const count = async (url, init) => { calls++; return ok(); };
  const bad = [
    body({ temperature: 99 }), body({ temperature: -1 }), body({ temperature: 'hot' }),
    body({ stream: 'yes' }), body({ tool_choice: 'everything' }), body({ tools: 'x' }),
    body({ tools: Array.from({ length: 40 }, (_, i) => ({ type: 'function', function: { name: `t${i}` } })) }),
    { model: 'gemini-3.5-flash-lite', messages: [{ role: 'wizard', content: 'Q' }] },
    { model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 5 }] },
    { model: 'gemini-3.5-flash-lite', messages: Array.from({ length: 200 }, () => ({ role: 'user', content: 'Q' })) }
  ];
  for (const data of bad) assert.equal((await handleRequest(chat('198.51.100.30', data), config, { counter: store(), fetchImpl: count, now: BEFORE })).status, 400, JSON.stringify(data).slice(0, 80));
  assert.equal(calls, 0);
  // What the desk really sends still passes.
  const real = body({ stream: true, temperature: 0, tool_choice: 'auto', tools: [{ type: 'function', function: { name: 'air_steward', parameters: { type: 'object' } } }], messages: [
    { role: 'system', content: 'S' }, { role: 'user', content: 'Q' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'air_steward', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', name: 'air_steward', content: 'R' }] });
  assert.equal((await handleRequest(chat('198.51.100.31', real), config, { counter: store(), fetchImpl: count, now: BEFORE })).status, 200);
  assert.equal(calls, 1);
});

test('review 3.4: a mistyped judging window is reported, not silently ignored', async () => {
  const broken = readConfig({ GEMINI_API_KEY: 'k', JUDGING_START: '2027-01-11T18:00:00Zz' });
  assert.ok(broken.problems.some(p => /JUDGING_START/.test(p)));
  const health = await (await handleRequest(new Request('https://proxy.example/health'), broken, { counter: store() })).json();
  assert.equal(health.ok, false);
  assert.match(health.problems.join(' '), /JUDGING_START/);
  assert.equal((await handleRequest(chat('198.51.100.40'), broken, { counter: store(), fetchImpl: ok, now: BEFORE })).status, 503, 'a broken setup does not run');
  const good = await (await handleRequest(new Request('https://proxy.example/health'), readConfig({ GEMINI_API_KEY: 'k', ...wrangler() }), { counter: store(), now: JUDGING })).json();
  assert.equal(good.ok, true);
  assert.equal(typeof good.judging, 'boolean');
});

test('review 3.3 and 3.5: README wording, and plain page text for every free-model error', () => {
  const readme = fs.readFileSync(path.join(v4, 'free-model/README.md'), 'utf8');
  assert.doesNotMatch(readme, /cannot use up the whole day/);
  const app = fs.readFileSync(path.join(v4, 'public/main/app.js'), 'utf8');
  assert.match(app, /\/LLM HTTP \\d\{3\}\/\.test\(error\.message\)/, 'any HTTP status from the free model is read as its plain message');
  assert.match(app, /\/recorded run\/\.test\(freeMessage\)/, 'and the recorded run is always offered');
});
