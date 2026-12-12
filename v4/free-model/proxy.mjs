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
    maxBodyBytes: number(env.MAX_BODY_BYTES, 200_000),
    maxTokens: number(env.MAX_TOKENS, 2048)
  };
}

const today = now => new Date(now).toISOString().slice(0, 10);

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** A visitor's counter key: the address is hashed with the day, so the store never holds an IP address. */
export async function visitorKey(ip, day) { return `v:${day}:${(await sha256(`${day}|${ip || 'unknown'}`)).slice(0, 32)}`; }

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
  forward.max_tokens = Math.min(Number(body.max_tokens) || config.maxTokens, config.maxTokens);

  const day = today(now);
  const visitor = await visitorKey(request.headers.get('CF-Connecting-IP'), day);
  const taken = await counter.take([`all:${day}`, visitor], { [`all:${day}`]: config.globalDaily, [visitor]: config.perVisitorDaily });
  if (!taken.ok) return error(429, taken.key === visitor ? MESSAGES.dailyVisitor : MESSAGES.dailyAll, { ...cors(origin), 'Retry-After': '3600' });

  let upstream;
  try {
    // The visitor's own Authorization header is never passed on; only the site's key goes to Google.
    upstream = await fetchImpl(UPSTREAM, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` }, body: JSON.stringify(forward) });
  } catch { return error(502, MESSAGES.upstream, cors(origin)); }
  if (upstream.status === 429) return error(429, MESSAGES.busy, { ...cors(origin), 'Retry-After': '60' });
  if (!upstream.ok) return error(502, MESSAGES.upstream, cors(origin));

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
