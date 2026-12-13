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
  const problems = [];
  // A setting that is set but mistyped (such as "1OO" with letter O) is reported and switches the proxy off, so a deploy
  // never runs on a silently different limit. A setting left out uses its default.
  const number = (name, fallback) => {
    if (env[name] === undefined) return fallback;
    if (!/^\d+$/.test(String(env[name]).trim())) { problems.push(`${name} must be a whole number of 0 or more, not ${JSON.stringify(env[name])}.`); return fallback; }
    return Number.parseInt(env[name], 10);
  };
  const enabledText = String(env.FREE_MODEL_ENABLED ?? 'true');
  if (!['true', 'false'].includes(enabledText)) problems.push(`FREE_MODEL_ENABLED must be "true" or "false", not ${JSON.stringify(enabledText)}.`);
  const origins = String(env.ALLOWED_ORIGINS || 'https://covenant-data-desk.pages.dev').split(',').map(item => item.trim()).filter(Boolean);
  for (const origin of origins) {
    let parsed = null; try { parsed = new URL(origin).origin; } catch { /* reported below */ }
    if (parsed !== origin) problems.push(`ALLOWED_ORIGINS has ${JSON.stringify(origin)}; each entry must be like https://covenant-data-desk.pages.dev (no path or ending slash).`);
  }
  const time = (name, fallback) => {
    const value = Date.parse(env[name] || fallback);
    if (Number.isNaN(value)) problems.push(`${name} is not a valid time (use the form 2027-01-11T18:00:00Z).`);
    return value;
  };
  const judgingStart = time('JUDGING_START', '2027-01-11T18:00:00Z');
  const judgingEnd = time('JUDGING_END', '2027-01-19T01:00:00Z');
  if (Number.isFinite(judgingStart) && Number.isFinite(judgingEnd) && judgingEnd <= judgingStart) problems.push('JUDGING_END must be after JUDGING_START.');
  const config = {
    problems,
    enabled: enabledText === 'true',
    key: env.GEMINI_API_KEY || '',
    model: env.MODEL || 'gemini-3.5-flash-lite',
    origins: new Set(origins),
    perVisitorDaily: number('PER_VISITOR_DAILY', 30),
    globalDaily: number('GLOBAL_DAILY', 800),
    globalHourly: number('GLOBAL_HOURLY', 100),
    // The judging window (rules: free and unrestricted until judging ends). Default: Taipei 1/12 02:00 to 1/19 09:00.
    judgingStart,
    judgingEnd,
    judgingPerVisitorDaily: number('JUDGING_PER_VISITOR_DAILY', 50),
    judgingGlobalHourly: number('JUDGING_GLOBAL_HOURLY', 150),
    maxBodyBytes: number('MAX_BODY_BYTES', 200_000),
    maxTokens: number('MAX_TOKENS', 2048)
  };
  // With fewer than 3 calls an hour, the one-third rule leaves every visitor with 0 calls.
  for (const name of ['GLOBAL_HOURLY', 'JUDGING_GLOBAL_HOURLY']) if (env[name] !== undefined && /^\d+$/.test(String(env[name]).trim()) && Number(env[name]) < 3) problems.push(`${name} must be 3 or more, or every visitor gets 0 calls.`);
  if (config.maxTokens < 1) problems.push('MAX_TOKENS must be 1 or more.');
  // A 0 here would tell every visitor they had used up their runs. To switch the model off, use FREE_MODEL_ENABLED.
  for (const [name, value] of [['PER_VISITOR_DAILY', config.perVisitorDaily], ['JUDGING_PER_VISITOR_DAILY', config.judgingPerVisitorDaily], ['GLOBAL_DAILY', config.globalDaily]]) {
    if (value < 1) problems.push(`${name} must be 1 or more; to switch the free model off, set FREE_MODEL_ENABLED to "false".`);
  }
  if (config.maxBodyBytes < 10_000) problems.push('MAX_BODY_BYTES must be 10000 or more, or ordinary questions are refused as too large.');
  return config;
}

/** The limits in force in normal times and in the judging window, shown on /health so a deploy can be checked at a glance. */
export function limitsSummary(config) {
  const pick = ({ perVisitor, perGroup, hourly, daily }) => ({ perVisitor, perGroup, hourly, daily });
  return { normal: pick(limitsAt(config, config.judgingStart - 1)), judging: pick(limitsAt(config, config.judgingStart)) };
}

/**
 * How many times a day one visitor (or one IPv6 /48) gets their own count back when Google answers "busy" (429).
 * A judge who meets Google's per-minute limit keeps their runs; someone looping on it reaches Google at most this many
 * extra times. The shared hour and day totals are always given back.
 */
export const BUSY_GRACE = 10;

const ROLES = new Set(['system', 'user', 'assistant', 'tool']);
/** Check the request's settings here, so a request Google would reject never reaches it with the site's key. */
export function checkFields(body) {
  if (body.messages.length > 100) return 'too many messages.';
  for (const message of body.messages) {
    if (!message || typeof message !== 'object' || !ROLES.has(message.role)) return 'a message has an unknown role.';
    const content = message.content;
    if (!(typeof content === 'string' || content === null || (Array.isArray(content) && content.every(part => part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string')))) return 'a message has content that is not text.';
    if (message.role === 'assistant' && message.content === null && !Array.isArray(message.tool_calls)) return 'an empty message.';
  }
  if ('stream' in body && typeof body.stream !== 'boolean') return 'stream must be true or false.';
  if ('temperature' in body && !(typeof body.temperature === 'number' && body.temperature >= 0 && body.temperature <= 2)) return 'temperature must be a number from 0 to 2.';
  if ('tools' in body && !(Array.isArray(body.tools) && body.tools.length <= 20 && body.tools.every(tool => tool?.type === 'function' && typeof tool.function?.name === 'string'))) return 'tools must be up to 20 functions.';
  if ('tool_choice' in body && !(['auto', 'none', 'required'].includes(body.tool_choice) || (body.tool_choice?.type === 'function' && typeof body.tool_choice.function?.name === 'string'))) return 'tool_choice is not one the model accepts.';
  return null;
}

const today = now => new Date(now).toISOString().slice(0, 10);
const thisHour = now => new Date(now).toISOString().slice(0, 13);

/** The limits that hold at a moment: higher per visitor, and per hour, during the judging window. */
export function limitsAt(config, now) {
  const judging = now >= config.judgingStart && now < config.judgingEnd;
  const hourly = judging ? Math.max(config.judgingGlobalHourly, config.globalHourly) : config.globalHourly;
  // One visitor may never take more than a third of an hour, whatever the settings say, so others always get answers.
  const perVisitor = Math.min(judging ? config.judgingPerVisitorDaily : config.perVisitorDaily, Math.floor(hourly / 3));
  // An IPv6 /48 gets three visitors' worth, but always under half the hour, so other judges are still answered.
  return { judging, perVisitor, perGroup: Math.min(perVisitor * 3, Math.ceil(hourly / 2) - 1), hourly, daily: config.globalDaily };
}

/**
 * The network a visitor is counted by. IPv6 users usually get a whole /64, so counting single addresses would let
 * one person take a new allowance with every address; IPv4 addresses (and IPv4 written as IPv6) count as they are.
 */
export function networkOf(ip) {
  const text = String(ip || '').trim().toLowerCase().replace(/%.*$/, '');
  if (!text.includes(':')) return text || 'unknown';
  const [head, tail = ''] = text.split('::');
  const left = head ? head.split(':') : [];
  let right = text.includes('::') && tail ? tail.split(':') : [];
  // A dotted IPv4 ending (::ffff:192.0.2.9) stands for the last two groups.
  const dotted = (right.length ? right : left).at(-1)?.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  const hex = n => Number(n).toString(16);
  const lastTwo = dotted ? [hex(dotted[1] * 256 + Number(dotted[2])), hex(dotted[3] * 256 + Number(dotted[4]))] : null;
  const leftGroups = dotted && !right.length ? [...left.slice(0, -1), ...lastTwo] : left;
  if (dotted && right.length) right = [...right.slice(0, -1), ...lastTwo];
  const groups = (text.includes('::') ? [...leftGroups, ...Array(Math.max(0, 8 - leftGroups.length - right.length)).fill('0'), ...right] : leftGroups)
    .map(group => (group.replace(/^0+(?=.)/, '') || '0'));
  // An IPv4-mapped address (::ffff:a.b.c.d, in any spelling) is that IPv4 address.
  if (groups.length === 8 && groups.slice(0, 5).every(group => group === '0') && groups[5] === 'ffff') {
    const a = Number.parseInt(groups[6], 16), b = Number.parseInt(groups[7], 16);
    if (a <= 0xffff && b <= 0xffff) return [a >> 8, a & 255, b >> 8, b & 255].join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The larger network an IPv6 visitor belongs to (/48, often one site or customer), so swapping /64s inside it does not
 * multiply the allowance. IPv4 has none: many people can share one IPv4 address or block.
 */
export function groupOf(ip) {
  const network = networkOf(ip);
  if (!network.endsWith('::/64')) return null;
  return `${network.slice(0, -5).split(':').slice(0, 3).join(':')}::/48`;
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

  if (url.pathname === '/health') return new Response(JSON.stringify({ ok: !config.problems?.length, enabled: config.enabled && Boolean(config.key) && !config.problems?.length, model: config.model, judging: limitsAt(config, now).judging, limits: limitsSummary(config), problems: config.problems ?? [] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(allowed ? cors(origin) : {}) } });
  if (url.pathname !== '/v1/chat/completions') return error(404, 'Not found.');
  // A mistyped setting switches the proxy off for everyone, with the plain "switched off" text the page can show, even
  // when the mistake is in ALLOWED_ORIGINS. The answer holds no data, so it may be read from any page.
  if (config.problems?.length) return request.method === 'OPTIONS' ? new Response(null, { status: 204, headers: cors(origin) }) : error(503, MESSAGES.off, cors(origin));
  if (!allowed) return error(403, 'This free demo model only answers the Covenant site.');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== 'POST') return error(405, 'Use POST.', cors(origin));
  if (!config.enabled || !config.key || config.problems?.length) return error(503, MESSAGES.off, cors(origin));

  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > config.maxBodyBytes) return error(413, 'The request is too large for the free demo model.', cors(origin));
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > config.maxBodyBytes) return error(413, 'The request is too large for the free demo model.', cors(origin));
  let body;
  try { body = JSON.parse(raw); } catch { return error(400, 'The request is not valid JSON.', cors(origin)); }
  if (!body || typeof body !== 'object' || !Array.isArray(body.messages) || !body.messages.length) return error(400, 'The request has no messages.', cors(origin));
  const invalid = checkFields(body);
  if (invalid) return error(400, `The free demo model cannot take this request: ${invalid}`, cors(origin));
  if (body.model !== config.model) return error(400, `The free demo model is ${config.model}. Use that model ID, or your own key for another model.`, cors(origin));

  // Only the fields a chat request needs go on, with a cap on the answer length.
  const forward = Object.fromEntries(ALLOWED_FIELDS.filter(name => name in body).map(name => [name, body[name]]));
  const asked = Number(body.max_tokens);
  forward.max_tokens = Number.isInteger(asked) && asked > 0 ? Math.min(asked, config.maxTokens) : config.maxTokens;

  // Counters: this visitor's network today, its IPv6 /48 today, everyone this hour, everyone today. One visitor gets at
  // most a third of an hour and one /48 under half, so others are still answered that hour.
  const day = today(now);
  const limits = limitsAt(config, now);
  const visitor = await visitorKey(request.headers.get('CF-Connecting-IP'), day);
  const hour = `h:${thisHour(now)}`;
  const all = `all:${day}`;
  const ip = request.headers.get('CF-Connecting-IP');
  const group = groupOf(ip) ? `g:${day}:${(await sha256(`${day}|${groupOf(ip)}`)).slice(0, 32)}` : null;
  const keys = [visitor, ...(group ? [group] : []), hour, all];
  const taken = await counter.take(keys, { [visitor]: limits.perVisitor, ...(group ? { [group]: limits.perGroup } : {}), [hour]: limits.hourly, [all]: limits.daily });
  if (!taken.ok) return error(429, taken.key === visitor || taken.key === group ? MESSAGES.dailyVisitor : taken.key === hour ? MESSAGES.hourAll : MESSAGES.dailyAll, { ...cors(origin), 'Retry-After': taken.key === hour ? '600' : '3600' });
  // A call Google could not serve (outage, network) is not counted against anyone. When Google rate-limits, the shared
  // hour and day totals are refunded, and the visitor's own counters only BUSY_GRACE times a day, so nobody can loop on
  // the site's key.
  // A request Google rejects as malformed is counted in full.
  const refundKeys = async list => { try { await counter.giveBack?.(list); } catch { /* counting is best effort */ } };
  const refund = () => refundKeys(keys);

  let upstream;
  try {
    // The visitor's own Authorization header is never passed on; only the site's key goes to Google.
    upstream = await fetchImpl(UPSTREAM, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` }, body: JSON.stringify(forward) });
  } catch { await refund(); return error(502, MESSAGES.upstream, cors(origin)); }
  if (upstream.status === 429) {
    await refundKeys([hour, all]);
    try {
      const grace = `r:${group ?? visitor}`;
      if ((await counter.take([grace], { [grace]: BUSY_GRACE })).ok) await refundKeys(group ? [visitor, group] : [visitor]);
    } catch { /* counting is best effort */ }
    // Google's free tier has per-minute and per-day quotas; only the per-minute one is worth waiting for.
    const detail = await upstream.text().catch(() => '');
    return /PerDay/i.test(detail) ? error(429, MESSAGES.dailyAll, { ...cors(origin), 'Retry-After': '3600' }) : error(429, MESSAGES.busy, { ...cors(origin), 'Retry-After': '60' });
  }
  if (!upstream.ok) { if (upstream.status >= 500) await refund(); return error(502, MESSAGES.upstream, cors(origin)); }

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
