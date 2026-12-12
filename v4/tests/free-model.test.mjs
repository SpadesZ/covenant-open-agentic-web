// The free demo model proxy (C-02): it answers only the Covenant site, only for its one model, within daily limits,
// and the Gemini key never leaves the proxy. Run: node --test v4/tests/free-model.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest, readConfig, takeFrom, visitorKey, MESSAGES, UPSTREAM } from '../free-model/proxy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://covenant-data-desk.pages.dev';
const KEY = 'test-secret-key-123';
const config = (extra = {}) => readConfig({ GEMINI_API_KEY: KEY, PER_VISITOR_DAILY: '3', GLOBAL_DAILY: '5', ...extra });
const memoryCounter = () => { const store = new Map(); return { store, take: (keys, limits) => takeFrom({ get: async k => store.get(k), put: async (k, v) => { store.set(k, v); } }, keys, limits) }; };
const sse = 'data: {"model":"gemini-3.5-flash-lite","choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n';
const upstreamOk = calls => async (url, init) => { calls.push({ url, init }); return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }); };
const chat = (body = { model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }], stream: true }, { origin = SITE, ip = '203.0.113.7', method = 'POST', auth = 'Bearer local-no-key', path: p = '/v1/chat/completions' } = {}) =>
  new Request(`https://covenant-free-model.example.workers.dev${p}`, { method, headers: { Origin: origin, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json', Authorization: auth }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });

test('forwards an allowed request to Gemini with the site key only, and streams the answer back', async () => {
  const calls = [];
  const response = await handleRequest(chat(), config(), { counter: memoryCounter(), fetchImpl: upstreamOk(calls) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(await response.text(), sse);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, UPSTREAM);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`, 'the site key goes upstream');
  assert.ok(!JSON.stringify(calls[0].init).includes('local-no-key'), 'the visitor’s own Authorization is not passed on');
});

test('the key never appears in any response, including errors', async () => {
  const cases = [
    chat(undefined, { origin: 'https://evil.example' }),
    chat({ model: 'gpt-5', messages: [{ role: 'user', content: 'x' }] }),
    chat('not json')
  ];
  for (const request of cases) {
    const response = await handleRequest(request, config(), { counter: memoryCounter(), fetchImpl: upstreamOk([]) });
    assert.ok(!(await response.text()).includes(KEY));
  }
  const failing = async () => new Response(`upstream error mentioning ${KEY}`, { status: 500 });
  const response = await handleRequest(chat(), config(), { counter: memoryCounter(), fetchImpl: failing });
  assert.equal(response.status, 502);
  assert.ok(!(await response.text()).includes(KEY), 'upstream error text is not passed through');
});

test('answers only the Covenant site, only on the chat path, only by POST', async () => {
  const deps = { counter: memoryCounter(), fetchImpl: upstreamOk([]) };
  assert.equal((await handleRequest(chat(undefined, { origin: 'https://evil.example' }), config(), deps)).status, 403);
  assert.equal((await handleRequest(chat(undefined, { origin: '' }), config(), deps)).status, 403);
  assert.equal((await handleRequest(chat(undefined, { path: '/v1/models' }), config(), deps)).status, 404);
  assert.equal((await handleRequest(chat(undefined, { method: 'GET' }), config(), deps)).status, 405);
  const preflight = await handleRequest(chat(undefined, { method: 'OPTIONS' }), config(), deps);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
});

test('refuses another model, bad JSON, no messages and an oversized body', async () => {
  const deps = { counter: memoryCounter(), fetchImpl: upstreamOk([]) };
  assert.equal((await handleRequest(chat({ model: 'gemini-3.5-pro', messages: [{ role: 'user', content: 'x' }] }), config(), deps)).status, 400);
  assert.equal((await handleRequest(chat('{oops'), config(), deps)).status, 400);
  assert.equal((await handleRequest(chat({ model: 'gemini-3.5-flash-lite', messages: [] }), config(), deps)).status, 400);
  const big = { model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'x'.repeat(300_000) }] };
  assert.equal((await handleRequest(chat(big), config(), deps)).status, 413);
});

test('passes on only chat fields and caps the answer length', async () => {
  const calls = [];
  const body = { model: 'gemini-3.5-flash-lite', messages: [{ role: 'user', content: 'Q' }], stream: true, tools: [{ type: 'function', function: { name: 't' } }], tool_choice: 'auto', max_tokens: 999_999, n: 50, user: 'someone', extra_body: { x: 1 } };
  await handleRequest(chat(body), config(), { counter: memoryCounter(), fetchImpl: upstreamOk(calls) });
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(sent).sort(), ['max_tokens', 'messages', 'model', 'stream', 'tool_choice', 'tools']);
  assert.equal(sent.max_tokens, 2048);
});

test('daily limits per visitor and for everyone, reset the next day', async () => {
  const counter = memoryCounter();
  const calls = [];
  const day1 = Date.parse('2027-01-05T10:00:00Z');
  const run = (ip, now = day1) => handleRequest(chat(undefined, { ip }), config(), { counter, fetchImpl: upstreamOk(calls), now });
  for (let i = 0; i < 3; i++) assert.equal((await run('198.51.100.1')).status, 200);
  const fourth = await run('198.51.100.1');
  assert.equal(fourth.status, 429);
  assert.equal((await fourth.json()).error.message, MESSAGES.dailyVisitor);
  assert.equal((await run('198.51.100.2')).status, 200);
  assert.equal((await run('198.51.100.3')).status, 200);
  const sixth = await run('198.51.100.4');
  assert.equal(sixth.status, 429);
  assert.equal((await sixth.json()).error.message, MESSAGES.dailyAll);
  assert.equal(calls.length, 5, 'refused requests never reach Gemini');
  assert.equal((await run('198.51.100.1', day1 + 24 * 3600 * 1000)).status, 200, 'a new day starts fresh');
  assert.ok(![...counter.store.keys()].some(key => key.includes('198.51.100')), 'no IP address is stored');
});

test('Gemini’s own rate limit becomes a plain "busy" message', async () => {
  const limited = async () => new Response('{"error":"quota"}', { status: 429 });
  const response = await handleRequest(chat(), config(), { counter: memoryCounter(), fetchImpl: limited });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.message, MESSAGES.busy);
});

test('switched off, or no key set: a plain 503, nothing sent', async () => {
  const calls = [];
  assert.equal((await handleRequest(chat(), config({ FREE_MODEL_ENABLED: 'false' }), { counter: memoryCounter(), fetchImpl: upstreamOk(calls) })).status, 503);
  assert.equal((await handleRequest(chat(), readConfig({}), { counter: memoryCounter(), fetchImpl: upstreamOk(calls) })).status, 503);
  assert.equal(calls.length, 0);
});

test('visitor keys are hashed and change every day', async () => {
  const a = await visitorKey('203.0.113.7', '2027-01-05');
  assert.ok(!a.includes('203.0.113.7'));
  assert.notEqual(a, await visitorKey('203.0.113.7', '2027-01-06'));
});

test('no key or secret is published: page config, page code, proxy code and Worker settings', () => {
  const free = JSON.parse(fs.readFileSync(path.join(root, 'public/main/free-model.json'), 'utf8'));
  assert.deepEqual(Object.keys(free).sort(), ['baseUrl', 'enabled', 'model', 'provider']);
  assert.ok(free.baseUrl === '' || free.baseUrl.startsWith('https://'));
  for (const file of ['public/main/free-model.json', 'public/main/app.js', 'free-model/proxy.mjs', 'free-model/worker.mjs', 'free-model/wrangler.toml']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20,}/, `${file} holds no Google API key`);
    assert.doesNotMatch(text, /GEMINI_API_KEY\s*=/, `${file} sets no key value`);
  }
});

test('the page keeps the recorded run and shows the free model only when it is switched on', () => {
  const app = fs.readFileSync(path.join(root, 'public/main/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'public/main/index.html'), 'utf8');
  assert.match(html, /id="open-recorded"/);
  assert.match(html, /id="free-model" class="free-model" hidden/);
  assert.match(app, /if \(!config\?\.enabled \|\| !\/\^https:/);
});
