// Second review of the free demo model: limits one person cannot use up, the judging window, and plain messages.
// Run: node --test v4/tests/free-model-limits.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest, readConfig, takeFrom, giveBack, visitorKey, networkOf, limitsAt, MESSAGES } from '../free-model/proxy.mjs';

const v4 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://covenant-data-desk.pages.dev';
const store = () => { const map = new Map(); const storage = { get: async k => map.get(k), put: async (k, v) => { map.set(k, v); } }; return { map, take: (keys, limits) => takeFrom(storage, keys, limits), giveBack: keys => giveBack(storage, keys) }; };
const ok = async () => new Response('data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const chat = (ip, body = { model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }] }) => new Request('https://proxy.example/v1/chat/completions', { method: 'POST', headers: { Origin: SITE, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const BEFORE = Date.parse('2026-12-20T03:00:00Z');
const JUDGING = Date.parse('2027-01-14T03:00:00Z');

test('IPv6 visitors are counted by their /64 network', async () => {
  assert.equal(networkOf('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(networkOf('2001:db8:1:2:ffff:ffff:ffff:ffff'), '2001:db8:1:2::/64');
  assert.equal(networkOf('2001:0db8:0001:0002::5'), '2001:db8:1:2::/64');
  assert.equal(networkOf('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(networkOf('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(networkOf('203.0.113.9'), '203.0.113.9');
  assert.equal(await visitorKey('2001:db8:1:2::a', '2027-01-14'), await visitorKey('2001:db8:1:2::b', '2027-01-14'));
  const counter = store();
  const config = readConfig({ GEMINI_API_KEY: 'k', PER_VISITOR_DAILY: '3', GLOBAL_DAILY: '100', GLOBAL_HOURLY: '100' });
  const codes = [];
  for (let i = 1; i <= 5; i++) codes.push((await handleRequest(chat(`2001:db8:1:2::${i}`), config, { counter, fetchImpl: ok, now: BEFORE })).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429], 'changing the last 64 bits does not give a new allowance');
});

test('one network cannot use up the day: an hourly limit for everyone refills each hour', async () => {
  const counter = store();
  const config = readConfig({ GEMINI_API_KEY: 'k', PER_VISITOR_DAILY: '1000', GLOBAL_DAILY: '800', GLOBAL_HOURLY: '50' });
  let served = 0;
  for (let i = 0; i < 80; i++) if ((await handleRequest(chat(`198.51.100.${i}`), config, { counter, fetchImpl: ok, now: BEFORE })).status === 200) served++;
  assert.equal(served, 50, 'an abuser gets at most one hour’s share');
  const blocked = await handleRequest(chat('192.0.2.1'), config, { counter, fetchImpl: ok, now: BEFORE });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error.message, MESSAGES.hourAll);
  assert.equal((await handleRequest(chat('192.0.2.1'), config, { counter, fetchImpl: ok, now: BEFORE + 3600_000 })).status, 200, 'the next hour has room for others');
});

test('the judging window (Taipei 1/12 02:00 to 1/19 09:00) uses its own, higher limits', () => {
  const config = readConfig({ GEMINI_API_KEY: 'k' });
  assert.equal(config.judgingStart, Date.parse('2027-01-11T18:00:00Z'));
  assert.equal(config.judgingEnd, Date.parse('2027-01-19T01:00:00Z'));
  const normal = limitsAt(config, BEFORE);
  const judging = limitsAt(config, JUDGING);
  assert.equal(judging.judging, true);
  assert.equal(normal.judging, false);
  assert.ok(judging.perVisitor > normal.perVisitor, 'judges get more runs each');
  assert.ok(judging.hourly >= normal.hourly);
  assert.equal(limitsAt(config, config.judgingEnd).judging, false, 'the window ends on time');
  assert.equal(limitsAt(config, config.judgingStart).judging, true);
});

test('an upstream outage or network error does not use up anyone’s allowance (a malformed request does, see review 3)', async () => {
  const counter = store();
  const config = readConfig({ GEMINI_API_KEY: 'k', PER_VISITOR_DAILY: '2', GLOBAL_DAILY: '10', GLOBAL_HOURLY: '10' });
  for (const fail of [async () => new Response('x', { status: 500 }), async () => { throw new Error('network'); }, async () => new Response('{}', { status: 503 })]) {
    assert.notEqual((await handleRequest(chat('192.0.2.7'), config, { counter, fetchImpl: fail, now: BEFORE })).status, 200);
  }
  assert.ok([...counter.map.values()].every(value => value === 0), 'all counts back to zero');
  assert.equal((await handleRequest(chat('192.0.2.7'), config, { counter, fetchImpl: ok, now: BEFORE })).status, 200);
  assert.equal((await handleRequest(chat('192.0.2.7'), config, { counter, fetchImpl: ok, now: BEFORE })).status, 200);
});

test('Google’s daily free quota running out is not called "busy, wait a minute"', async () => {
  const config = readConfig({ GEMINI_API_KEY: 'k' });
  const perDay = async () => new Response(JSON.stringify([{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }]), { status: 429 });
  const perMinute = async () => new Response(JSON.stringify([{ error: { code: 429, details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }] } }]), { status: 429 });
  const day = await handleRequest(chat('192.0.2.8'), config, { counter: store(), fetchImpl: perDay, now: BEFORE });
  assert.equal(day.status, 429);
  const dayText = (await day.json()).error.message;
  assert.equal(dayText, MESSAGES.dailyAll);
  assert.doesNotMatch(dayText, /minute/);
  assert.doesNotMatch(MESSAGES.dailyAll + MESSAGES.dailyVisitor + MESSAGES.hourAll, /wait a minute/i);
  assert.equal((await (await handleRequest(chat('192.0.2.9'), config, { counter: store(), fetchImpl: perMinute, now: BEFORE })).json()).error.message, MESSAGES.busy);
});

test('a negative or odd max_tokens becomes the cap, not an upstream error', async () => {
  const calls = [];
  const capture = async (url, init) => { calls.push(JSON.parse(init.body)); return ok(); };
  for (const value of [-5, 0, 1.5, 'x']) await handleRequest(chat('192.0.2.10', { model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }], max_tokens: value }), readConfig({ GEMINI_API_KEY: 'k' }), { counter: store(), fetchImpl: capture, now: BEFORE });
  assert.deepEqual(calls.map(body => body.max_tokens), [2048, 2048, 2048, 2048]);
});

test('the page: any free-model failure points to the recorded run, and the data notice is visible outside Model settings', () => {
  const app = fs.readFileSync(path.join(v4, 'public/main/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(v4, 'public/main/index.html'), 'utf8');
  assert.match(app, /usingFreeModel\(\) \? `The free demo model could not answer \(\$\{error\.message\}\)\. Open the recorded run/);
  const settingsStart = html.indexOf('<details class="settings"');
  const notice = html.indexOf('id="free-model-notice"');
  assert.ok(notice !== -1 && notice < settingsStart, 'the notice sits above the collapsed settings');
  assert.match(html, /id="free-model-notice"[^>]*hidden[\s\S]*?do not type personal information/);
  assert.match(app, /\$\('free-model-notice'\)\.hidden = !usingFreeModel\(\)/);
  assert.doesNotMatch(app, /the public site starts empty so nobody/);
});

test('free-model.json stays switched off in this commit', () => {
  const free = JSON.parse(fs.readFileSync(path.join(v4, 'public/main/free-model.json'), 'utf8'));
  assert.equal(free.enabled, false);
});
