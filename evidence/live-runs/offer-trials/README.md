# Counter-offer trials with the local 7B model

Three live runs on the local three-origin preview with Ollama qwen2.5:7b (CPU only), recorded 2026-11-19 to see whether a site agent takes the publisher code's counter-offer by itself. Each file is the page's `window.__lastRun`: question, answer, each site's plan and release, and the full runtime trace.

| File | Question | Clinic site's instruction | What the clinic's agent did |
|---|---|---|---|
| `offer-own-question-list.json` | "Break down respiratory clinic visits in Datong by week and age band, or as finely as the clinic's terms allow." | may ask once more with an offer from the `counterOffers` list | one plan (week × age band), no second call |
| `offer-breakdown-first-offer.json` | the set breakdown question | call again with the first offer | one plan, no second call |
| `offer-breakdown-next-step.json` | the set breakdown question | do what the release's `nextStep` says (the code's offer as one plain next step) | one plan, no second call |

In all three, the release carried the offers (week alone first, then age band alone) and the agent answered from its first release. This model did not make a second tool call. The page takes the offer itself, in code, when it aligns the two sites. The current site instruction and the release's `nextStep` field are the third variant; the three set questions' recorded runs were made before it (see `../README.md`).
