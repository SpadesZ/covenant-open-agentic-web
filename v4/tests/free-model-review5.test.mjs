// Review 5 (E1, E2) and the IPv4-mapped address forms noted in review 4 (B12).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleRequest, readConfig, takeFrom, giveBack, limitsAt, networkOf, groupOf, BUSY_GRACE } from '../free-model/proxy.mjs';

const SITE = 'https://covenant-data-desk.pages.dev';
const JUDGING = Date.parse('2027-01-14T03:00:00Z');
const NORMAL = Date.parse('2026-12-20T03:00:00Z');
const toml = fs.readFileSync(new URL('../free-model/wrangler.toml', import.meta.url), 'utf8');
const shipped = Object.fromEntries([...toml.matchAll(/^(\w+) = "([^"]*)"/gm)].map(m => [m[1], m[2]]));
const store = () => { const map = new Map(); const s = { get: async k => map.get(k), put: async (k, v) => { map.set(k, v); } }; return { map, take: (k, l) => takeFrom(s, k, l), giveBack: k => giveBack(s, k) }; };
const ok = async () => new Response('data: [DONE]\n\n', { status: 200 });
const busy = async () => new Response('{"error":{"code":429}}', { status: 429 });
const chat = ip => new Request('https://p.example/v1/chat/completions', { method: 'POST', headers: { Origin: SITE, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }] }) });
const health = config => handleRequest(new Request('https://p.example/health'), config, { counter: store(), fetchImpl: ok, now: NORMAL }).then(r => r.json());

test('review 5 E1: a limit of 0 (or a body limit too small for any question) is reported, not silently "used up"', async () => {
  for (const [name, value] of [['PER_VISITOR_DAILY', '0'], ['JUDGING_PER_VISITOR_DAILY', '0'], ['GLOBAL_DAILY', '0'], ['MAX_BODY_BYTES', '0'], ['MAX_BODY_BYTES', '500']]) {
    const config = readConfig({ GEMINI_API_KEY: 'k', ...shipped, [name]: value });
    assert.ok(config.problems.some(p => p.includes(name)), `${name}=${value} not reported`);
    assert.equal((await health(config)).ok, false);
    assert.equal((await handleRequest(chat('192.0.2.1'), config, { counter: store(), fetchImpl: ok, now: NORMAL })).status, 503);
  }
  assert.deepEqual(readConfig({ GEMINI_API_KEY: 'k', ...shipped }).problems, []);
  // Switching the model off on purpose is what FREE_MODEL_ENABLED is for.
  assert.equal((await health(readConfig({ GEMINI_API_KEY: 'k', ...shipped, FREE_MODEL_ENABLED: 'false' }))).ok, true);
});

test('review 5 E2: a judge who meets Google’s per-minute limit a few times keeps their whole allowance', async () => {
  const config = readConfig({ GEMINI_API_KEY: 'k', ...shipped });
  const counter = store();
  for (let i = 0; i < 10; i++) assert.equal((await handleRequest(chat('198.51.100.30'), config, { counter, fetchImpl: busy, now: JUDGING })).status, 429);
  let served = 0;
  for (let i = 0; i < 100; i++) if ((await handleRequest(chat('198.51.100.30'), config, { counter, fetchImpl: ok, now: JUDGING })).status === 200) served++;
  assert.equal(served, limitsAt(config, JUDGING).perVisitor);
});

test('review 5 E2: the busy refund is capped, so one visitor or one /48 still cannot loop on the key', async () => {
  assert.ok(Number.isInteger(BUSY_GRACE) && BUSY_GRACE >= 10 && BUSY_GRACE <= 20);
  const config = readConfig({ GEMINI_API_KEY: 'k', ...shipped });
  let upstream = 0;
  const counted = async () => { upstream++; return busy(); };
  const counter = store();
  for (let i = 0; i < 500; i++) await handleRequest(chat('203.0.113.40'), config, { counter, fetchImpl: counted, now: JUDGING });
  assert.equal(upstream, limitsAt(config, JUDGING).perVisitor + BUSY_GRACE);
  upstream = 0;
  const counter2 = store();
  for (let sub = 1; sub <= 50; sub++) for (let i = 0; i < 20; i++) await handleRequest(chat(`2001:db8:cc:${sub}::1`), config, { counter: counter2, fetchImpl: counted, now: JUDGING });
  assert.equal(upstream, limitsAt(config, JUDGING).perGroup + BUSY_GRACE);
  // The shared hour and day totals are still refunded, so other judges are not charged for Google being busy.
  assert.ok([...counter2.map.entries()].filter(([k]) => k.startsWith('h:') || k.startsWith('all:')).every(([, v]) => v === 0));
});

test('review 4 B12: every IPv4-mapped IPv6 form counts as that IPv4 address, not one shared bucket', () => {
  for (const form of ['::ffff:192.0.2.9', '::FFFF:192.0.2.9', '0:0:0:0:0:ffff:192.0.2.9', '::ffff:c000:209', '::ffff:c000:0209', '0000:0000:0000:0000:0000:ffff:c000:0209']) {
    assert.equal(networkOf(form), '192.0.2.9', form);
    assert.equal(groupOf(form), null, form);
  }
  assert.notEqual(networkOf('::ffff:c000:209'), networkOf('::ffff:c000:20a'));
  assert.equal(networkOf('2001:db8:1:2::1'), '2001:db8:1:2::/64');
});
