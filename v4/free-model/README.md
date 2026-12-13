# Free demo model (Covenant)

A small Cloudflare Worker that lets anyone run a live question on the Covenant desk without their own model key.
The page sends its OpenAI-compatible chat request here; the Worker checks it and forwards it to Google's Gemini API
with the site's own key.

What it enforces (`proxy.mjs`, tested in `v4/tests/free-model.test.mjs`):

- Only the desk's origin (`ALLOWED_ORIGINS`) and only `POST /v1/chat/completions`.
- Only one model (`MODEL`); only chat fields are passed on; answers capped at `MAX_TOKENS`.
- Limits, counted in model calls (one question is about 3 to 6 calls):
  - per visitor per day (`PER_VISITOR_DAILY`). A visitor is their IPv4 address, or their IPv6 /64 network, since one
    IPv6 user usually holds a whole /64. It is stored only as a hash with the day; no address, question or answer is
    stored or logged.
  - per IPv6 /48 per day: three visitors' worth but always under half the hourly limit, so swapping /64s inside one /48 does not
    multiply the allowance and other visitors are still answered that hour.
  - for everyone per hour (`GLOBAL_HOURLY`). One visitor is held to at most a third of an hour, so others always get
    answers that hour. Someone using many separate networks for many hours can still use up a day; the recorded run
    stays free for everyone when that happens.
  - for everyone per day (`GLOBAL_DAILY`). Keep it under the free tier's daily limit for the model.
  - During the judging window (`JUDGING_START` to `JUDGING_END`, default Taipei 1/12 02:00 to 1/19 09:00) each
    visitor gets `JUDGING_PER_VISITOR_DAILY` and the hourly limit is `JUDGING_GLOBAL_HOURLY`.
  - A call Google could not serve (an outage or a network error) is not counted. When Google rate-limits ("busy"), the
    shared hour and day totals are given back, and the visitor's own count too, up to 10 times a day per visitor or
    IPv6 /48. So a judge who meets Google's per-minute limit keeps their runs, and no one can loop on the key. A request Google
    rejects as malformed is counted, and the proxy checks the request's settings before anything goes to Google. When Google's own daily free quota runs out, the page says so
    instead of "try again in a minute".
- No Turnstile or judge code: either would add a step (or a third-party script and a contact with another site
  before consent) for judges, and the rules ask for access "without any restriction". The hourly limit and the
  per-network limit keep the free model usable without it.
- The key is a Worker secret. It is never in the page, this repository or any response.
- `FREE_MODEL_ENABLED = "false"` switches it off at once; the page then shows a plain message and the recorded run.

## Setup

1. Create a Gemini API key in Google AI Studio, in a Google Cloud project **without billing**, so it stays on the
   free tier and cannot be charged.
2. From this folder: `npx wrangler login`, then `npx wrangler secret put GEMINI_API_KEY` (paste the key when asked),
   then `npx wrangler deploy`. Wrangler prints the Worker's address, for example
   `https://covenant-free-model.<your-subdomain>.workers.dev`.
3. Check it: open `<that address>/health`; it should say `"ok":true`, `"enabled":true` and no `problems`
   (any mistyped setting, such as a number with a letter in it, a limit of 0 or the judging window, is listed there
   and switches the proxy off; to switch the model off on purpose, set `FREE_MODEL_ENABLED` to "false"). `limits` there shows the per-visitor, per-/48, hourly and daily limits for normal times and judging.
4. In `v4/public/main/free-model.json`, set `"enabled": true` and `"baseUrl": "<that address>/v1"`, then deploy the desk.

## Moving to a paid key later

Only with the owner's agreement, because it spends money: replace the secret with a key from a project that has
billing, keep `GLOBAL_DAILY` as the hard stop, and set a budget alert in Google Cloud (alerts do not stop spending;
the Worker's daily limit does).
