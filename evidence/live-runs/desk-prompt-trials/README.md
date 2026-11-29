# Desk prompt trials, 2026-11-17

The desk agent's answers named sites by tool name (air_steward, clinic_steward). Two intermediate desk prompts were tried before the current one (desk-v2). With both, the 7B desk refused the patient-list question itself, in one model call, without asking the clinic, which defeats the point that the publisher's code decides. Those runs are kept here unedited. desk-v2 dropped the extra sentences and only tells the desk what to call the sites; with it the desk forwards the request and the clinic's code refuses the patient-ID grouping.

The 30-question evaluation ran before these changes, with the desk-v1 prompt (`../recorded-run-desk-v1.json` era). Site prompts were the same.

`detail-week-age-sex-all-hidden.json` is an earlier version of the third recorded question (by week, age band and sex). All 408 groups were too small, so nothing was released and complementary hiding never showed; the question was narrowed to week and age band.
