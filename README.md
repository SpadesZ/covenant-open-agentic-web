# Covenant

An open agentic web where each data site's terms travel with its data. The model only asks: each publisher's code, pinned by hash, runs every agent's query plan in the visitor's browser sandbox and decides what is released (aggregates only, small groups hidden, identifiers refused). The page then checks every figure in the agent's answer against what the sites released, and the answer leaves with a receipt anyone can re-check without a model.

Built for the Open Agentic Web Challenge.

- **Live:** https://covenant-data-desk.pages.dev (the data desk), with its data sites on their own origins: https://covenant-air-site.pages.dev, https://covenant-clinic-site.pages.dev and the example library https://covenant-library-site.pages.dev (each data site's address opens a short page with its terms, code pin and public files)
- **Video:** https://youtu.be/Bz4FbKyeNTc

## Try it in two minutes, no model needed

1. Open the data desk. It contacts no other site until you select **Allow and load their terms**, which names the two data sites and why. The cards then show each site's publisher, terms and the SHA-384 hash pinning its code.
2. Keep the first question and select **Open recorded run** (recorded live with gemini-3.5-flash-lite). Every figure in the answer is checked; select a green figure, then **Re-derive in the publisher's sandbox**: your browser fetches that site's code, checks its hash, re-runs the plan and gets the same row fingerprint.
3. **See a wrong answer caught** swaps two districts' figures in a copy of the answer: both turn red, and the copy gets no receipt.
4. **Try the clinic's code yourself** sends three plans straight to the clinic's pinned code: a patient list is refused, a week × age band × sex split hides every group, district totals are released.
5. **Check a proof receipt** verifies a downloaded receipt by re-running the pinned code, or the private server's sample receipt by the clinic's Ed25519 key published at `/.well-known/tessera-key`.
6. **Ask any Tessera site** loads the library site by its address and runs a plan with its own pinned code.

For a live run, select **Run live**. When the free demo model is switched on, no key is needed: a note on the page says so, and asks you not to type personal information, because Google may use free-tier requests to improve its products. Each visitor has a daily limit; the recorded run always works. To use your own key instead, open **Model settings**, select **Fill in Google's Gemini API** and paste it (any OpenAI-compatible provider works). Your key stays in the page's memory and is sent only to your provider.

## Repository

| Path | What it is |
|---|---|
| `v4/public/main` | The data desk as deployed: page, coordinator network, shared checks (`verify.js`), the organisers' browser runtime |
| `v4/public/air`, `clinic`, `library` | The data sites as deployed: agent network, manifest, terms and the pinned coded-tool bundle |
| `v4/tessera-pack` | Pack a CSV and a terms file into a site (`pack.mjs`); query any site from Node with the pin checked (`query-site.mjs`); run the same bundle behind a private server with signed releases (`serve-private.mjs`, `demo-private.mjs`) |
| `v4/scripts` | Builds all sites (`build-all.mjs`), prepares the air data (`prepare_air.py`) |
| `v4/steward` | The data steward that enforces each publisher's terms (`evaluate.js`, inlined into every site's pinned bundle) and the planning guidance shared by site agents |
| `v4/main` | The desk's caller-side checks (`verify.js`): code computes every derived number and checks each figure in the answer |
| `v4/tests` | Unit tests (`node --test v4/tests/*.test.mjs`, 111 tests) and browser checks |
| `v4/data` | Air-quality source data and its preparation notes |
| `v4/eval`, `evidence/` | The 30-question evaluation (contract, questions, runs, scores) and live-run traces |
| `app/vendor` | The organisers' browser runtime and build script, with original licences and `UPSTREAM_CHANGES.md` |

## Run it locally

```bash
node v4/scripts/build-all.mjs          # no arguments: local three-origin preview on 127.0.0.1:8821-8824
python v4/serve.py                     # serves the sites, with the CORS and sandbox CSP headers the runtime needs
node --test v4/tests/*.test.mjs
```

`v4/build-origins.json` records the production build. To deploy elsewhere, build with your own origins (`--main`, `--air`, `--clinic`, `--library`, `--model`); each site must be on its own origin, and the desk's `vendor/runtime/sandbox-worker.js` must be served with `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`. The build writes a `_headers` file per site for Cloudflare Pages.

Free demo model: `v4/free-model/` is a small Cloudflare Worker that holds the site's own Gemini key, so visitors can run live without a key, within daily limits. The desk shows it only when `v4/public/main/free-model.json` is switched on; the recorded run stays available. Setup is in `v4/free-model/README.md`.

Private rows: `node v4/tessera-pack/serve-private.mjs --site v4/public/clinic --port 8830 --budget 20` serves the same bundle with Ed25519-signed releases and a per-caller budget. Each signature covers the plan, the time and the release together, and `/trace` answers only for groups that caller was released. `demo-private.mjs` generates a fresh demo key when none is given; the key behind the clinic's `/.well-known/tessera-key` and `v4/public/main/private-receipt-sample.json` is not in this repository. `evidence/private-receipt-sample.json` is the earlier v1 receipt, kept as a record; the desk now reads it as an old format whose plans are not covered by the signature.

## Data

- **Air quality:** Taiwan Ministry of Environment, 2025 hourly monitoring data for Taipei's seven stations, under the Open Government Data License, version 1 (source: Ministry of Environment). Daily means are computed by this demo; it is not an official service. Raw file and preparation: `v4/data/`.
- **Clinic visits:** synthetic, 14,300 visits generated with a fixed seed and no link to air quality. It keeps a `patient_id` column on purpose, so the code's refusal of identifier plans can be seen. Real records with identifiers belong behind the private server, never in a public bundle.
- **Library loans:** synthetic example for tessera-pack.

## Limits

The organisers' builder (`build_network.mjs --check`) reports the data sites' coded tools as an error ("toolbox/class tools cannot run in a static browser bundle"), although the spec allows them (MVP Profile 0.3, §2.2 and §3.2: coded-tool bundles are optional and allowed). The latest upstream builder (13 Dec 2026) gives the same error. The coded tool is the publisher's pinned code, the core of this design, so it stays; `v4/scripts/discovery-files.mjs` runs the builder on a copy without it to write the data sites' discovery files, and the desk itself passes the builder as is. The terms govern well-behaved agents; they are not access control: each site's bundle is public. Suppression rules are standard heuristics, not a formal privacy guarantee. A receipt proves an answer is reproducible from the publishers' code as pinned, not that the data is true. More in the submission text.

## Licence

Covenant's own code is licensed under Apache-2.0 (`LICENSE`). The browser runtime and build script in `app/vendor` come from cognizant-ai-labs/agentic-web; see `NOTICE`.
