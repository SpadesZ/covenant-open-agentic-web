# tessera-pack: publish a table with its terms

tessera-pack turns a CSV table and a terms file into a publisher site for the open agentic web (MVP Profile 0.2). Agents on other sites can ask it questions; its own code decides what is released. Both data sites in Covenant are built with it.

```bash
node v4/tessera-pack/pack.mjs --name library --csv v4/tessera-pack/example/library-loans.csv --terms v4/tessera-pack/example/library-loans.terms.json --out public/library
```

The output folder is a static site: an agent network, a manifest, the terms, and `coded_tools.js`, one bundle holding the rows, the terms and the evaluator, pinned in the manifest with a SHA-384 hash. Host it on any origin that can send the headers in `_headers`.

## The terms file

```json
{
  "publisher": "Westbrook Libraries (example)",
  "dataset": "loans-2026h1", "version": "2026.06-example", "rowId": "loan_id",
  "licence": "Synthetic example. Aggregates only; never attempt to identify a member.",
  "columns": {
    "loan_id": { "role": "identifier" }, "member_id": { "role": "identifier" },
    "branch": { "role": "dimension" }, "month": { "role": "dimension" },
    "age_group": { "role": "quasi-identifier" },
    "items": { "role": "measure", "unit": "items" }, "late": { "role": "measure", "unit": "late returns" }
  },
  "rules": {
    "aggregateOnly": true, "minGroupSize": 10, "minSensitiveCount": { "late": 3 }, "maxGroupColumns": 2,
    "groupable": ["branch", "month", "age_group"], "measurable": ["items", "late"]
  },
  "obligations": { "attribution": "Loan figures: Westbrook Libraries (synthetic example)." }
}
```

| Field | What the evaluator does with it |
|---|---|
| `role: identifier` | Never grouped on, filtered on or released. `rowId` must be one, and unique. |
| `role: quasi-identifier` | May be grouped on, but counts toward the small-group rules. |
| `minGroupSize` | Groups smaller than this are hidden. |
| `minSensitiveCount` | For a 0/1 measure: a group is hidden when few people have, or lack, the attribute. |
| `maxGroupColumns` | Plans that group by more columns are refused. |
| Complementary hiding | Always on: extra cells are hidden until no row or column of the table has exactly one hidden cell. |
| `obligations.attribution` | Text owed by anyone who shows this site's figures. It is inside the pinned bundle and comes back with every release from `query-site.mjs`; Covenant's page attaches it by code, not by a model. The publisher's code cannot make another caller show it. |

The tool refuses to build when the terms and the table disagree: a column without a role, a non-unique `rowId`, an identifier marked groupable, a non-numeric measure, or `aggregateOnly` not set.

## Real open data: the air site

The air site in Covenant is a real government dataset packed the same way. `v4/scripts/prepare_air.py` turns the Ministry of Environment's 2025 hourly readings for Taipei's seven stations (Open Government Data License v1) into 2,535 daily means, and `v4/scripts/build-sites.mjs` packs them with `packSite`, with terms that name the source as an obligation. Nothing in the data's structure had to change: one row per reading, a row ID, the dimensions it is grouped by, and the measure. The terms add what the licence asks for (attribution) and the minimum group size.

## Counter-offers

When a plan hides most of its rows (under 80% covered), the release carries `counterOffers`: the same plan with fewer grouping columns, each with the number of groups the code would release and its coverage rounded to 5%. They come from the same evaluator and the same rules, so an agent that takes one gets exactly that. The site agent's instructions allow one more call with an offer. A test checks that each offer matches what the code then releases for it.


Each offer is judged against the plan it answers: an `invoke({ plan, against })` call hides any group whose rows, minus those of the earlier release's visible groups inside it, would fall below the minimum group size or leave a small sensitive count. The offer's numbers are what that guarded call releases, and its `nextStep` asks the agent to pass `against`. A test checks the clinic's weekly offer against its week × age-band breakdown.

## Using a site from any agent

A site is not tied to Covenant's page. `query-site.mjs` is what any agent framework needs: it fetches the site's manifest, checks that the bundle matches its SHA-384 pin (and refuses to run it otherwise), then runs a query plan with that same code in a separate V8 context and prints the release, together with the obligations in the pinned terms (the air site's attribution, for example). The code cannot make a caller display them; a caller that shows the figures owes them, and Covenant's page is one caller that always does.

```bash
node v4/tessera-pack/query-site.mjs --site https://clinic.example --plan '{"groupBy":["district"],"measures":[{"fn":"count"}]}'
```

The same two functions make it a tool for a function-calling agent. A minimal handler (the tool's JSON schema takes `site` and `plan`):

```js
import { loadPinned, runPlan, pinnedObligations } from './query-site.mjs';

export async function queryTesseraSite({ site, plan }) {
  const { code } = await loadPinned(site);        // refuses a bundle that does not match its pin
  return { obligations: pinnedObligations(code), release: runPlan(code, plan) };
}
```

For a private server (below), `queryPrivate(serverUrl, plan, { caller, publicKey })` does the same over HTTP and refuses an answer that is not signed with the publisher's pinned Ed25519 key; the signed body it returns can be verified later by anyone holding that key (`verifySigned`).

The test serves a packed site, checks that the release equals the browser sandbox's, that an identifier plan is refused, that the obligations come from the pinned terms, and that a changed bundle is not run. `node:vm` keeps the bundle away from Node's globals but is not a security boundary against hostile code; the pin is what makes the code trustworthy.

## Keeping the rows private

A static site publishes the bundle, so anyone can read the rows; that suits data already published under conditions, and it is what lets a visitor re-derive any fingerprint in their own browser. A publisher whose rows must stay private runs the same bundle behind its own server instead:

```bash
node v4/tessera-pack/serve-private.mjs --site public/library --port 8830 --origin https://desk.example
```

To see it end to end in one terminal, `node v4/tessera-pack/demo-private.mjs` serves the clinic's bundle with a budget of 3 and acts as an agent: a district total is released, a patient-ID plan is refused, a figure is traced, and the next plan over budget gets 429.

`POST /plan` with a query plan returns exactly the release the browser sandbox would have produced, and `POST /trace` the row count and fingerprint behind one figure that caller was released, with that plan's own filters (any other group gets 403, because a hidden group's row count is the figure the minimum-size rule protects); the rows themselves never leave the server. With `--key`, each answer carries `x-tessera-issued-at` and an Ed25519 `x-tessera-signature` over the route, the request (the plan), that time and the exact body together, so a receipt cannot pair a signed release with a different plan. The test packs the example, serves it, and checks that the releases and fingerprints match the bundle's own. Two things change: visitors trust the publisher's server for fingerprints instead of re-deriving them, and agents need a tool that can call the server. In this challenge's browser runtime, coded tools have no network access, so Covenant's demo sites use the public bundle. It also keeps a query budget per caller (`--budget`, 200 plans a day by default; over it the server answers 429), which bounds how many releases one caller can combine. It also remembers what each caller was released and refuses a release that, subtracted from an earlier one, would single out a few rows: "Datong by age band, all weeks" followed by "the same, all weeks but week 1" would give week 1 by age band, groups the code hides, so the second is refused. The server checks this on the rows themselves, with the bundle's own trace tool, so the difference must meet the same minimum group size and sensitive-count rules as any released group. It compares pairs of releases with the same grouping; longer chains are bounded by the budget. A test builds a table where one branch has only 4 loans in one month and checks that "all months" then "all but that month" is refused for the same caller, served to a caller with no earlier release, and that a large enough difference with too few late returns is refused too. The caller id comes from an `x-caller-id` header that the publisher's own authentication gateway must set; the header alone proves nothing, so a real deployment puts authentication in front and keeps budgets in its database.

## Limits

In a static site the rows are public in the bundle. The terms govern agents that work through the network; they are not access control. Each release is checked on its own in the browser: combining several releases could still reveal a hidden cell. `serve-private.mjs` tracks releases per caller and refuses a release that singles out a small group together with one earlier release of the same grouping; chains of three or more are bounded only by the budget.

`node --test v4/tests/` includes a test that packs the example and checks that its bundle enforces the terms by itself.
