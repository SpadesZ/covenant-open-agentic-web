# Can another browser reproduce the release?

Start at [the data desk](https://covenant-data-desk.pages.dev/#ask-title). Select **Open recorded run** and check the two hosts in the consent prompt. Choose **Allow for this visit**. Select a green figure and re-derive it. Now try **See a wrong answer caught**. The same numbers turn red when they move to the wrong districts.

## Alternative website-action build (isolated)

The same three publishers can expose a read-only website action. On 14 December 2026 the unmodified [upstream builder and runtime](https://github.com/cognizant-ai-labs/agentic-web/tree/bbd9712293abd9cb47142a9da3a5a60f4d977c56) built and checked all four temporary sites. Chrome used the upstream action registry and cross-origin bridge to run the original pinned publisher code.

| Publisher | Released groups | Identifier query | Altered bundle |
|---|---:|---|---|
| Air | 7 | Refused | Integrity check failed as expected |
| Clinic | 7 | Refused | Integrity check failed as expected |
| Library | 4 | Refused | Integrity check failed as expected |

Use a local checkout of the upstream revision above. With Playwright available to Node and Chrome installed, run the following from the Covenant repository root.

~~~sh
node v4/tests/website-action.cjs /path/to/agentic-web/skills/agentify-website
~~~

The test creates a temporary edition, changes the agent's tool to website_data_steward, registers one read-only action per publisher and limits callers to the test desk. Each action still uses the original SHA-384 pin and worker. The browser serves the files under separate .test origins with Playwright routing. The check exercises action dispatch directly, without an LLM. It removes its temporary directory after the run.

**Deployment boundary.** This edition hands the query plan to a publisher-origin iframe. The live desk keeps plans in its own sandbox. Switching the live desk would require new consent wording, an updated receipt trace and a live model evaluation. The production builder results below still apply.

## Two different compatibility tests

The desk builds with the unmodified upstream static builder. The three publishers use the optional coded-tool profile. The builder rejects their DataSteward class. A client without support for that profile cannot execute these publishers. The browser test below uses the real worker to check what clients with support receive.

| Check on 14 December 2026 | Desk | Air | Clinic | Library |
|---|---|---|---|---|
| Files agree with manifest and source network | Pass | Pass | Pass | Pass |
| Upstream static builder, bundled and bbd9712 | Pass | Class rejected | Class rejected | Class rejected |
| Count groups returned by deployed worker | Host | 7 districts | 7 districts | 4 branches |
| Group by identifier | Host | Refused | Refused | Refused |
| Deliberately incorrect SHA-384 pin | Host | Rejected | Rejected | Rejected |

### Minimal static check

From the repository root, run the first command for the standalone desk. The second checks the files and publisher pins for all four sites. The third runs the upstream builder on every original HOCON file and returns a failure code if any site fails. No tool is removed for these checks.

~~~sh
node app/vendor/scripts/build_network.mjs v4/public/main/data_desk.hocon --manifest v4/public/main/agent-manifest.json --runtime v4/public/main/vendor/runtime --check
node v4/scripts/check-profile.mjs
node v4/scripts/check-profile.mjs --builder app/vendor/scripts/build_network.mjs
~~~

To compare against the [December upstream revision](https://github.com/cognizant-ai-labs/agentic-web/tree/bbd9712293abd9cb47142a9da3a5a60f4d977c56), supply its skills/agentify-website/scripts/build_network.mjs as the builder path. Keep the upstream checkout intact. The expected message for each publisher is “toolbox/class tools cannot run in a static browser bundle”. The discovery generator writes agent_mcp and linking directly from the actual manifest, following NetworkBuilder.addDiscoveryFiles. It never rewrites a network.

### Run the smallest live example

With Chrome installed and Playwright available to Node, run `node v4/tests/profile-browser.cjs`. The test contacts the three named public demo sites. No inference key is needed. It reads each manifest and network, fetches the declared bundle and runs the declared class in the worker. It checks an allowed count, an identifier request and a bad pin. It prints only counts and outcomes.

## Specification and limits

The [November MVP Profile 0.2](https://github.com/cognizant-ai-labs/agentic-web/blob/e4a8727d5c6807233b8976f28494bbdac7bc1c6e/docs/worldwide_agentic_web_mvp_spec.md) accompanies the runtime used here. The [December specification](https://github.com/cognizant-ai-labs/agentic-web/blob/bbd9712293abd9cb47142a9da3a5a60f4d977c56/docs/worldwide_agentic_web_mvp_spec.md) retains optional coded tools.

| Scope | What to inspect |
|---|---|
| 2.1 and 2.2, network and portable artifacts | Each network describes its front agent and tools. The publisher manifest names a separate bundle and digest. |
| 3.1 and 3.2, peer execution | The desk asks before fetching a peer. The runtime verifies its digest before invoking the worker. |
| 3.3 and 3.4, files and origins | Each site serves its manifest, network JSON and links.json. Cross-origin reads are tested from the desk. The worker response forbids network connections and nested workers. |
| 4, inference | The recorded run requires no key. Live inference uses the visitor’s configured provider. The probe tests no model. |
| 5, privacy | These demo bundles contain public rows. Anyone can read them directly. The restrictions govern what cooperating agents receive. Keep private rows on the publisher’s server and verify signed releases instead. |

The tests cover these behaviors only. They do not certify all optional features, formal privacy, data accuracy or competition eligibility.
