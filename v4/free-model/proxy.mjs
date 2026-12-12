// Covenant's free demo model: a small proxy so judges and visitors can run a live question without a key.
//
// The browser sends an OpenAI-compatible chat request here. This proxy checks where it came from, which model
// it asks for and how much has been used today, then forwards it to Google's Gemini API with the site's own key.
// The key lives only in the Worker's secrets; it is never in the page, the repo or any response.
// Question text and answers are never logged or stored. Only hashed per-visitor counts are kept, for one day.

export const UPSTREAM = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const ALLOWED_FIELDS = ['model', 'messages', 'stream', 'tools', 'tool_choice', 'temperature', 'max_tokens'];

export const MESSAGES = {
  dailyVisitor: 'You have used today’s free demo runs. Open the recorded run, or add your own key under Model settings.',
  dailyAll: 'The free demo model has reached today’s limit for everyone. Open the recorded run, or add your own key under Model settings.',
  hourAll: 'The free demo model has reached this hour’s limit for everyone. Try again next hour, or open the recorded run.',
  busy: 'The free demo model is busy right now. Wait a minute and try again, or open the recorded run.',
  off: 'The free demo model is switched off. Open the recorded run, or add your own key under Model settings.',
  upstream: 'The free demo model could not answer just now. Try again, or open the recorded run.'
};

/** Read the Worker's settings, with safe defaults. */
export function readConfig(env = {}) {
  const number = (value, fallback) => { const n = Number.parseInt(value, 10); return Number.isFinite(n) && n >= 0 ? n : fallback; };
  return {
    enabled: String(env.FREE_MODEL_ENABLED ?? 'true') !== 'false',
    key: env.GEMINI_API_KEY || '',
    model: env.MODEL || 'gemini-3.5-flash-lite',
    origins: new Set(String(env.ALLOWED_ORIGINS || 'https://covenant-data-desk.pages.dev').split(',').map(item => item.trim()).filter(Boolean)),
    perVisitorDaily: number(env.PER_VISITOR_DAILY, 60),
    globalDaily: number(env.GLOBAL_DAILY, 800),
    globalHourly: number(env.GLOBAL_HOURLY, 100),
    // The judging window (rules: free and unrestricted until judging ends). Default: Taipei 1/12 02:00 to 1/19 09:00.
    judgingStart: Date.parse(env.JUDGING_START || '2027-01-11T18:00:00Z'),
    judgingEnd: Date.parse(env.JUDGING_END || '2027-01-19T01:00:00Z'),
    judgingPerVisitorDaily: number(env.JUDGING_PER_VISITOR_DAILY, 150),
    judgingGlobalHourly: number(env.JUDGING_GLOBAL_HOURLY, 150),
    maxBodyBytes: number(env.MAX_BODY_BYTES, 200_000),
    maxTokens: number(env.MAX_TOKENS, 2048)
  };
}

const today = now => new Date(now).toISOString().slice(0, 10);
const thisHour = now => new Date(now).toISOString().slice(0, 13);

/** The limits that hold at a moment: higher per visitor, and per hour, during the judging window. */
export function limitsAt(config, now) {
  const judging = now >= config.judgingStart && now < config.judgingEnd;
  return {
    judging,
    perVisitor: judging ? config.judgingPerVisitorDaily : config.perVisitorDaily,
    hourly: judging ? Math.max(config.judgingGlobalHourly, config.globalHourly) : config.globalHourly,
    daily: config.globalDaily
  };
}

/**
 * The network a visitor is counted by. IPv6 users usually get a whole /64, so counting single addresses would let
 * one person take a new allowance with every address; IPv4 addresses (and IPv4 written as IPv6) count as they are.
 */
export function networkOf(ip) {
  const text = String(ip || '').trim().toLowerCase();
  const mapped = text.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!text.includes(':')) return text || 'unknown';
  const [head, tail = ''] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = text.includes('::') && tail ? tail.split(':') : [];
  const groups = text.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${groups.slice(0, 4).map(group => (group.replace(/^0+(?=.)/, '') || '0')).join(':')}::/64`;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** A visitor's counter key: the address is hashed with the day, so the store never holds an IP address. */
export async function visitorKey(ip, day) { return `v:${day}:${(await sha256(`${day}|${networkOf(ip)}`)).slice(0, 32)}`; }

function cors(origin) {
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600', Vary: 'Origin' };
}

function error(status, message, headers = {}) {
  return new Response(JSON.stringify({ error: { message } }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}

/**
 * Handle one request.
 * counter.take(keys, limits) must count one use against every key atomically and return
 * { ok: true } or { ok: false, key } naming the first key that is full.
 */
export async function handleRequest(request, config, { counter, fetchImpl = fetch, now = Date.now() } = {}) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const allowed = config.origins.has(origin);

  if (url.pathname === '/health') return new Response(JSON.stringify({ ok: true, enabled: config.enabled && Boolean(config.key), model: config.model }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(allowed ? cors(origin) : {}) } });
  if (url.pathname !== '/v1/chat/completions') return error(404, 'Not found.');
  if (!allowed) return error(403, 'This free demo model only answers the Covenant site.');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== 'POST') return error(405, 'Use POST.', cors(origin));
  if (!config.enabled || !config.key) return error(503, MESSAGES.off, cors(origin));

  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > config.maxBodyBytes) return error(413, 'The request is too large for the free demo model.', cors(origin));
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > config.maxBodyBytes) return error(413, 'The request is too large for the free demo model.', cors(origin));
  let body;
  try { body = JSON.parse(raw); } catch { return error(400, 'The request is not valid JSON.', cors(origin)); }
  if (!body || typeof body !== 'object' || !Array.isArray(body.messages) || !body.messages.length) return error(400, 'The request has no messages.', cors(origin));
  if (body.model !== config.model) return error(400, `The free demo model is ${config.model}. Use that model ID, or your own key for another model.`, cors(origin));

  // Only the fields a chat request needs go on, with a cap on the answer length.
  const forward = Object.fromEntries(ALLOWED_FIELDS.filter(name => name in body).map(name => [name, body[name]]));
  const asked = Number(body.max_tokens);
  forward.max_tokens = Number.isInteger(asked) && asked > 0 ? Math.min(asked, config.maxTokens) : config.maxTokens;

  // Three counters: this visitor's network today, everyone this hour, everyone today. The hourly one means a single
  // network can use at most one hour's share, and the next hour has room for others again.
  const day = today(now);
  const limits = limitsAt(config, now);
  const visitor = await visitorKey(request.headers.get('CF-Connecting-IP'), day);
  const hour = `h:${thisHour(now)}`;
  const all = `all:${day}`;
  const keys = [visitor, hour, all];
  const taken = await counter.take(keys, { [visitor]: limits.perVisitor, [hour]: limits.hourly, [all]: limits.daily });
  if (!taken.ok) return error(429, taken.key === visitor ? MESSAGES.dailyVisitor : taken.key === hour ? MESSAGES.hourAll : MESSAGES.dailyAll, { ...cors(origin), 'Retry-After': taken.key === hour ? '600' : '3600' });
  // A call Google did not answer is not counted against anyone.
  const refund = async () => { try { await counter.giveBack?.(keys); } catch { /* counting is best effort */ } };

  let upstream;
  try {
    // The visitor's own Authorization header is never passed on; only the site's key goes to Google.
    upstream = await fetchImpl(UPSTREAM, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` }, body: JSON.stringify(forward) });
  } catch { await refund(); return error(502, MESSAGES.upstream, cors(origin)); }
  if (upstream.status === 429) {
    await refund();
    // Google's free tier has per-minute and per-day quotas; only the per-minute one is worth waiting for.
    const detail = await upstream.text().catch(() => '');
    return /PerDay/i.test(detail) ? error(429, MESSAGES.dailyAll, { ...cors(origin), 'Retry-After': '3600' }) : error(429, MESSAGES.busy, { ...cors(origin), 'Retry-After': '60' });
  }
  if (!upstream.ok) { await refund(); return error(502, MESSAGES.upstream, cors(origin)); }

  return new Response(upstream.body, { status: 200, headers: { 'Content-Type': upstream.headers.get('Content-Type') || 'text/event-stream', 'Cache-Control': 'no-store', 'X-Nsdeploy-LLM-Route': 'covenant-free-demo', 'Access-Control-Expose-Headers': 'X-Nsdeploy-LLM-Route', ...cors(origin) } });
}

/** Count uses in any key-value store with async get/put/delete (a Durable Object's storage, or a Map in tests). */
export async function takeFrom(storage, keys, limits) {
  const counts = await Promise.all(keys.map(async key => Number(await storage.get(key)) || 0));
  const full = keys.findIndex((key, i) => counts[i] >= limits[key]);
  if (full !== -1) return { ok: false, key: keys[full] };
  await Promise.all(keys.map((key, i) => storage.put(key, counts[i] + 1)));
  return { ok: true };
}

/** Undo one take for each key (used when Google did not answer). Never goes below zero. */
export async function giveBack(storage, keys) {
  await Promise.all(keys.map(async key => storage.put(key, Math.max(0, (Number(await storage.get(key)) || 0) - 1))));
}
