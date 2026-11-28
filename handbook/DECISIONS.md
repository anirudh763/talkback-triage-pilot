# CueReport decisions

Current decisions are recorded here. See [hosted QA proposals](proposals/HOSTED_QA.md) for future work.

| Decision | State | Reason |
|---|---|---|
| Keep the live checker static and usable offline. | Current | The checker, 75 public examples, and cached research results run in the browser; the public static app needs no backend. An optional private server supports explicit saves. |
| Keep checker output deterministic and label it as completeness guidance. | Current | Seven composer details indicate what the rules find, not reproducibility, impact, correctness, or triage accuracy. |
| Keep the six-feature research ablation checklist separate from the seven-row composer. | Current | The instruments answer different questions and use different feature definitions. |
| Keep the saved clean study run unchanged. | Current | It represents 53 eligible reports and 187 answers from one cached run; a new model result would be a separate run. |
| Show Claude actions only where the actual Claude engine is present. | Current | Interactive page calls require the Claude app runtime; the CLI runner supports a user-supplied API key. Other contexts show cached results. |
| Use direct bounded public GitHub issue import. | Current | User-initiated request to `api.github.com`, 10-second timeout, 256 KiB response cap, no CueReport credentials. |
| Store drafts locally as readable text with a reset action and disclosure. | Current | Drafts survive reload without a server. Users should not enter secrets or private details. |

## Evidence boundary

The current clean cached run is 53 reports / 187 answers, with the “quick” model setting and no exact model version from the original runtime. It does not establish model accuracy, confidence calibration, production readiness, or a new 13/32 outcome. Human-label work remains incomplete. Historical output may be discussed only with its saved run and prompt/model context; the superseded run is not a replacement for the current results.
