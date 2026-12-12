# Free demo model (Covenant)

A small Cloudflare Worker that lets anyone run a live question on the Covenant desk without their own model key.
The page sends its OpenAI-compatible chat request here; the Worker checks it and forwards it to Google's Gemini API
with the site's own key.

What it enforces (`proxy.mjs`, tested in `v4/tests/free-model.test.mjs`):

- Only the desk's origin (`ALLOWED_ORIGINS`) and only `POST /v1/chat/completions`.
- Only one model (`MODEL`); only chat fields are passed on; answers capped at `MAX_TOKENS`.
- Daily limits per visitor (`PER_VISITOR_DAILY`) and for everyone (`GLOBAL_DAILY`), counted in model calls
  (one question is about 3 to 6 calls). Visitors are counted by a hash of their address and the day; no address,
  question or answer is stored or logged.
- The key is a Worker secret. It is never in the page, this repository or any response.
- `FREE_MODEL_ENABLED = "false"` switches it off at once; the page then shows a plain message and the recorded run.

## Setup

1. Create a Gemini API key in Google AI Studio, in a Google Cloud project **without billing**, so it stays on the
   free tier and cannot be charged.
2. From this folder: `npx wrangler login`, then `npx wrangler secret put GEMINI_API_KEY` (paste the key when asked),
   then `npx wrangler deploy`. Wrangler prints the Worker's address, for example
   `https://covenant-free-model.<your-subdomain>.workers.dev`.
3. Check it: open `<that address>/health`; it should say `"enabled":true`.
4. In `v4/public/main/free-model.json`, set `"enabled": true` and `"baseUrl": "<that address>/v1"`, then deploy the desk.

## Moving to a paid key later

Only with the owner's agreement, because it spends money: replace the secret with a key from a project that has
billing, keep `GLOBAL_DAILY` as the hard stop, and set a budget alert in Google Cloud (alerts do not stop spending;
the Worker's daily limit does).
