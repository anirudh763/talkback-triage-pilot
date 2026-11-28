# CueReport failure modes and data handling

## Current static app

| Area | Failure or limit | User impact / handling |
|---|---|---|
| Rule checker | Pattern rules can miss unusual wording or match text that is not evidence. | Review the original report and draft; a complete checklist does not mean the issue is reproducible or correct. |
| Input size | Checks use at most 64,000 report characters. | The app marks truncation; copy or download the draft and check long source material before filing. |
| Local draft | Guest tab recovery stores title/body in session storage as readable text. Explicitly saved local profiles use browser storage. Browser-profile access can expose it; browser storage can be blocked or full. | Do not enter passwords, tokens, or private details. Reset saved draft or erase both fields; empty fields clear the saved copy. Storage errors are shown. |
| Share URL | Only an unchanged public sample ID is shared. | Legacy inbound text links are scrubbed from the current address after import. Copies outside the current page can retain that text. |
| GitHub import | Only public issue URLs are supported. Network, rate-limit, malformed-response, timeout, or size failures can stop import. | The user initiates the call to `api.github.com`; it has a 10-second timeout and 256 KiB response cap. The report is not sent to CueReport. Retry or paste text manually. |
| GitHub issue draft | The draft opens a bare issue form for a validated public repository. | Paste the Markdown yourself and review it before submitting. |
| Cached model results | One saved research run, quick setting; exact model version unavailable. | Results are exploratory and not accuracy evidence. They remain unchanged by UI or plan proposals. |
| Claude availability | Interactive calls work only in the Claude app runtime; CLI reruns need a user-supplied key and actual network access. | Elsewhere the app presents saved results. Missing engine, permission, rate-limit, or malformed response must not be represented as a fresh result. |
| Human labels | Independent labels are incomplete. | Do not claim agreement with people or validated triage performance. |
| Issue rights | The dataset contains public third-party issue text. | Public availability does not mean the text is owned by CueReport or licensed under the code licence. Preserve issue attribution and original context. |

See [hosted QA proposals](proposals/HOSTED_QA.md) for proposed service failure modes.
