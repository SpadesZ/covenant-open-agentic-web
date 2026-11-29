# Review Relay runtime changes

The runtime originates from cognizant-ai-labs/agentic-web commit `e4a8727d5c6807233b8976f28494bbdac7bc1c6e`.

`runtime/kernel.js` was changed on 2026-11-14. `validateNetwork` now rejects a network-level or agent-level `max_steps` value unless it is an integer from 1 through 12. `Engine._compile` already calls this validator for the top network and every loaded peer before inference. This closes an excessive-loop budget accepted by the upstream runtime.

`app/peer.js` is application code. Its UI entry creates the same composition limits as the upstream `Engine.runTurn`, consumes the first peer admission, and passes the budget through `Session.invoke`. The 90-second deadline governs admission checks. It does not cancel a fetch or model call already in flight.

Other runtime files and the bundled optional LangChain runner remain unmodified. Original notices and licenses are retained.

`runtime/llm.js` was changed on 2026-11-17 for Covenant. The streamed reply was assembled by `tool_calls[].index` alone. Gemini's OpenAI-compatible endpoint sends parallel calls as whole chunks that all carry index 0 with different ids, so two calls were merged into one unknown tool name and the provider rejected the next turn. A different id at an index already in use now starts a new call, and `extra_content` (Gemini's thought signature) is kept so it is sent back with the call. OpenAI-style streaming is assembled exactly as before. `v4/tests/llm-stream.test.mjs` covers both styles.
