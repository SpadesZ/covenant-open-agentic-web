// Review 4 (D1 to D4): fixes asked for before the free model is switched on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleRequest, readConfig, takeFrom, giveBack, limitsAt, BUSY_GRACE } from '../free-model/proxy.mjs';

const SITE = 'https://covenant-data-desk.pages.dev';
const JUDGING = Date.parse('2027-01-14T03:00:00Z');
const NORMAL = Date.parse('2026-12-20T03:00:00Z');
const toml = fs.readFileSync(new URL('../free-model/wrangler.toml', import.meta.url), 'utf8');
const shipped = Object.fromEntries([...toml.matchAll(/^(\w+) = "([^"]*)"/gm)].map(m => [m[1], m[2]]));
const store = () => { const map = new Map(); const s = { get: async k => map.get(k), put: async (k, v) => { map.set(k, v); } }; return { map, take: (k, l) => takeFrom(s, k, l), giveBack: k => giveBack(s, k) }; };
const ok = async () => new Response('data: [DONE]\n\n', { status: 200 });
const chat = ip => new Request('https://p.example/v1/chat/completions', { method: 'POST', headers: { Origin: SITE, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }] }) });
const health = config => handleRequest(new Request('https://p.example/health'), config, { counter: store(), fetchImpl: ok, now: NORMAL }).then(r => r.json());

test('review 4 D1: one IPv6 /48 cannot take half of a judging hour, so other judges are still served', async () => {
  const config = readConfig({ GEMINI_API_KEY: 'k', ...shipped });
  for (const now of [JUDGING, NORMAL]) { const l = limitsAt(config, now); assert.ok(l.perGroup * 2 < l.hourly, `perGroup ${l.perGroup} vs hourly ${l.hourly}`); }
  const counter = store();
  let attacker = 0;
  for (const sub of ['1', '2', '3', '4', '5']) for (let i = 0; i < 100; i++) if ((await handleRequest(chat(`2001:db8:aa:${sub}::1`), config, { counter, fetchImpl: ok, now: JUDGING })).status === 200) attacker++;
  assert.ok(attacker * 2 < 150, `the /48 got ${attacker}`);
  let judges = 0;
  for (const ip of ['198.51.100.1', '198.51.100.2']) for (let i = 0; i < 30; i++) if ((await handleRequest(chat(ip), config, { counter, fetchImpl: ok, now: JUDGING })).status === 200) judges++;
  assert.equal(judges, 60);
});

test('review 4 D2: when Google rate-limits, only the shared counters are refunded, so one visitor cannot loop on the key', async () => {
  const config = readConfig({ GEMINI_API_KEY: 'k', ...shipped });
  const counter = store();
  let upstream = 0;
  const limited = async () => { upstream++; return new Response('{"error":{"code":429}}', { status: 429 }); };
  for (let i = 0; i < 500; i++) await handleRequest(chat('2001:db8:bb:1::1'), config, { counter, fetchImpl: limited, now: JUDGING });
  // Since review 5 (E2), the visitor's own count also comes back BUSY_GRACE times a day, then no more.
  assert.equal(upstream, limitsAt(config, JUDGING).perVisitor + BUSY_GRACE);
  const counts = [...counter.map.entries()];
  assert.ok(counts.filter(([k]) => k.startsWith('h:') || k.startsWith('all:')).every(([, v]) => v === 0), 'hour and day totals refunded');
  assert.ok(counts.filter(([k]) => k.startsWith('v:') || k.startsWith('g:')).every(([, v]) => v === limitsAt(config, JUDGING).perVisitor), 'own counters kept');
  // A judge on another network is not charged for Google being busy.
  assert.equal((await handleRequest(chat('198.51.100.9'), config, { counter, fetchImpl: ok, now: JUDGING })).status, 200);
});

test('review 4 D3: a mistyped number, switch or origin is reported and switches the proxy off', async () => {
  for (const [name, value] of [['GLOBAL_HOURLY', '1OO'], ['GLOBAL_DAILY', '8OO'], ['PER_VISITOR_DAILY', '-5'], ['JUDGING_GLOBAL_HOURLY', '1.5e2'], ['MAX_TOKENS', ''], ['FREE_MODEL_ENABLED', 'False'], ['ALLOWED_ORIGINS', 'https://covenant-data-desk.pages.dev/'], ['GLOBAL_HOURLY', '2']]) {
    const config = readConfig({ GEMINI_API_KEY: 'k', ...shipped, [name]: value });
    assert.ok(config.problems.some(p => p.includes(name)), `${name}=${JSON.stringify(value)} not reported: ${config.problems}`);
    const h = await health(config);
    assert.equal(h.ok, false);
    assert.equal((await handleRequest(chat('192.0.2.1'), config, { counter: store(), fetchImpl: ok, now: NORMAL })).status, 503);
  }
  const good = await health(readConfig({ GEMINI_API_KEY: 'k', ...shipped }));
  assert.equal(good.ok, true);
  assert.deepEqual(good.problems, []);
  assert.deepEqual(Object.keys(good.limits).sort(), ['judging', 'normal']);
  assert.equal(good.limits.judging.perVisitor, 50);
  // Unset values still fall back to safe defaults.
  assert.deepEqual(readConfig({ GEMINI_API_KEY: 'k' }).problems, []);
});

test('review 4 D4: no comment still says one network can use a whole hour, or that there are three counters', () => {
  const proxy = fs.readFileSync(new URL('../free-model/proxy.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(toml, /one network can use at most one hour/);
  assert.doesNotMatch(proxy, /Three counters/);
  assert.doesNotMatch(proxy, /at most one hour's share/);
});
