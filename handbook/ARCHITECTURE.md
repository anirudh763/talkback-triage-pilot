---
name: cuereport
type: architecture-spine
purpose: build-substrate
altitude: feature
paradigm: build-time single-file bundle; functional core, imperative shell; host capabilities declared by the server
scope: the CueReport web app (src/, scripts/build.js, docs/, scripts/serve.js, tools/http_server.py) and how its screens, storage and hosts fit together
status: final
created: '2026-12-02'
updated: '2026-12-02'
sources: [README.md, handbook/DESIGN.md, AGENTS.md, scripts/build.js, scripts/serve.js, vercel.json, tools/http_server.py, src/app.html, src/server-workspace.js]
---

# CueReport architecture

The spine below fixes the rules that keep changes consistent. It was derived from the code as it stands on 2 December 2026. The sections after it are the earlier narrative description and still apply where they do not conflict.

## Design paradigm

- **Build:** a pipes-and-filters build. `scripts/build.js` reads `src/` (HTML template, CSS, scripts), `data/` and `results/` and writes one self-contained `docs/index.html` plus fonts, icons, manifest and service worker. Every inline script is listed by SHA-256 in the page's Content Security Policy.
- **Runtime:** functional core, imperative shell. `src/checker.js` and `src/core.js` are pure and deterministic (report text in, findings out). The shell in `src/app.html` and the `src/*.js` add-ons reads the DOM, calls the core, renders, and owns storage and routing.
- **Hosts:** the same `docs/` bundle runs on static hosts (Vercel, GitHub Pages, `scripts/serve.js`) and on the optional local Python server. The host tells the page what it can do through `<meta>` tags; the page never guesses.

```mermaid
flowchart LR
  subgraph Build
    SRC[src/ template, CSS, shell scripts] --> B[scripts/build.js]
    CORE[src/checker.js, src/core.js] --> B
    DATA[data/, results/] --> B
    B --> DOCS[docs/index.html + assets]
  end
  subgraph Hosts
    DOCS --> STATIC[Static: Vercel, GitHub Pages, scripts/serve.js]
    DOCS --> PY[Local server: tools/http_server.py]
  end
  PY -. injects meta cuereport-local-runtime, server-persistence .-> PAGE
  STATIC --> PAGE[Browser page]
  PAGE -->|report text| CHECK[Checker core]
  CHECK -->|findings| PAGE
  PAGE -->|explicit copy or download| USER[Reporter]
  PAGE -->|user-started fetch, public issue only| GH[api.github.com]
  PAGE -->|explicit save, server host only| API[/api on local server/]
```

## Invariants and rules

### AD-1 — The checker core is a study artefact [ADOPTED]

- **Binds:** `src/checker.js`, `src/core.js`, `data/`, `results/`.
- **Prevents:** interface work silently changing the rules or the study numbers.
- **Rule:** UI changes call the core and never edit it. A core change needs a failing unit test that proves a rule defect, and `test/redos.test.js` must still pass.

### AD-2 — `src/` is the source; `docs/` is generated and committed [ADOPTED]

- **Binds:** everything under `docs/`.
- **Prevents:** a hand edit to the served page that the next build erases, or a CSP hash that no longer matches.
- **Rule:** edit `src/`, run `node scripts/build.js`, commit both. `git diff --exit-code -- docs/` must be clean after a rebuild.

### AD-3 — One route table per host, and the page links only to routes its host serves [ADOPTED]

- **Binds:** `scripts/serve.js` `appRoutes`, `vercel.json` rewrites, `tools/http_server.py` `ROUTES`, every `href` in `src/`.
- **Prevents:** links that 404 on one host and work on another.
- **Rule:** the canonical screens are `/overview`, `/workbench`, `/reports` and `/settings`, with `?tool=` and `?view=` for sub-views; legacy hash routes normalise to them. A link to a route that only one host serves (such as `/system`, served only by the local Python server) is rendered only when that host's capability meta tag is present.

### AD-4 — Host capabilities gate controls and copy

- **Binds:** every control, link or message that depends on a server, an endpoint or a configured service (server saves, diagnostics, early-access delivery, cloud sync).
- **Prevents:** controls that do nothing, forms that cannot deliver, and messages that name buttons the host does not have.
- **Rule:** read the capability once from the host (`meta[name="server-persistence"]`, `meta[name="cuereport-local-runtime"]`, `meta[name="early-access-endpoint"]`, `WorkspaceStore.state.enabled`). When it is absent, hide the control and word messages so they name only controls that exist on this host.

### AD-5 — Private report text leaves the browser only by an explicit user action [ADOPTED]

- **Binds:** URLs, share links, GitHub hand-off, imports, telemetry.
- **Prevents:** report text leaking through an address bar, a referrer or a background request.
- **Rule:** URLs carry only unchanged public dataset IDs. Text leaves only through Copy, Download, an explicit server save on a server host, or text the user pastes into GitHub. GitHub import is an inbound, user-started `GET` to `api.github.com`, bounded to 10 s and 256 KiB. The CSP `connect-src` stays `'self' https://api.github.com`.

### AD-6 — Storage scopes are fixed and never merged silently [ADOPTED]

- **Binds:** `sessionStorage`, `localStorage`, the server workspace.
- **Prevents:** one tab overwriting another, or old drafts reappearing without the user asking.
- **Rule:** the working draft lives in the tab (`sessionStorage`). Named saves, profiles, theme and sound settings live in `localStorage` under keys prefixed `cuereport_` or `cuereport:`. Two older keys remain without that prefix: saved runs (`tbt-runs`) and older guest labels (`tbt-labels`, read and merged into `cuereport_guest_labels_v2`). Both go through `store`, so with a profile active they sit under `cuereport_profiles_v1:<id>:`; they are not renamed, because a rename would need a migration and a test of its own. Server records exist only through `WorkspaceStore` on a server host. Moving text between scopes is an explicit user action that keeps the source copy.

### AD-7 — One visual system and one primary action per screen [ADOPTED]

- **Binds:** `src/*.css`, screen markup and copy.
- **Prevents:** stray colours, fonts or components, and screens where several actions compete.
- **Rule:** use the existing tokens (cascade order in `build.js`: `ui.css`, then `app.css`, `product.css`, `pwa.css`, `routes.css`, `server-workspace.css`). Add no colour, font or dependency. Light is the default. Each screen has at most one `.primary` action (checked on static hosts by `test/usable.e2e.cjs`). Copy follows the owner rule in `AGENTS.md`: labels, factual status and actionable errors, with nothing that narrates the interface.

### AD-8 — The main flow is linear and is the acceptance gate

- **Binds:** Overview, Workbench (report, checks, draft) and `test/usable.e2e.cjs`.
- **Prevents:** a release where the reporter cannot get from first load to a finished draft.
- **Rule:** first load, then Open Workbench, paste or edit a report, add each missing detail, Go to draft, and Copy or Download Markdown. All of it must work by keyboard at 320, 390 and 1440 px, in light and dark, with no console error, no 404, no duplicate visible link, no page-level sideways scroll and zero axe violations. `test/usable.e2e.cjs` enforces this and runs in `npm run test:e2e`.

## Consistency conventions

| Concern | Convention |
| --- | --- |
| Element IDs | Existing IDs are part of the test contract; rename only with the tests that use them. |
| Status messages | One `role="status"` element per area, set through `setStatus`; sentence case that keeps proper nouns such as Android and TalkBack. |
| Errors | Name the field and the fix; focus the field; keep the user's text. |
| Accessibility | Native controls, visible labels, 44 px targets for every control that stands on its own (links inside a sentence keep the line height; `test/usable.e2e.cjs` measures this), H1 focus on route change. Automated axe results are not a screen-reader study. |
| Tests | Each bug fix gets a test that fails first. Assertions are never loosened; changed assertions are listed in the PR. |

## Stack

| Name | Version |
| --- | --- |
| Node.js (build, static server, tests) | 22, as in CI (the locked Playwright needs 20 or later) |
| Playwright (browser tests) | 1.65.0 locked (`package.json` range ^1.47.0) |
| axe-core | ^4.10.0 |
| Python (optional local server) | 3.13 in CI |

## Deferred

- **Hosted backend:** no deployed API, queue or account service; the Python server is local only. The decision waits for real reporter use.
- **Cloud sync and early-access delivery:** the code exists but is unconfigured. It stays hidden until an endpoint is configured (AD-4).
- **Checker coverage beyond English patterns:** waits for study evidence (AD-1).
- **Human screen-reader verification:** needs a person; automation does not replace it.

## Earlier description

## Running system

CueReport is a static browser application that can be served from GitHub Pages or the local hardened HTTP serving process. `scripts/build.js` combines the HTML/CSS/JavaScript in `src/` with repository data and cached results into `docs/index.html`. The optional local server provides private SQLite saved work, durable Beaker guest/account sessions, Argon2 password verification, logical workspace snapshots, process health and HTTP metrics. It provides no model API, hosted queue or deployed AWS service. Retained browser profiles are explicitly separate from server accounts.

The browser runs the deterministic report checker in `src/checker.js`. Its seven composer rows are steps, screen-reader steps when relevant, app version, device/Android version, expected versus actual behavior, screen or element, and optional screen-reader settings. The separate research ablation checklist has six measured features; these counts must not be conflated.

The public study dataset contains 75 GitHub issues. The current clean cached run contains 53 eligible reports and 187 model answers. These are saved study artifacts, not a live model service or a measurement of accuracy. The cached model setting is recorded as “quick”; the exact model version was not exposed by that runtime. Human labels remain incomplete.

The browser can import a public GitHub issue only after a user action. It calls `api.github.com` directly, without CueReport credentials, times out after 10 seconds, and limits the response to 256 KiB. Imported text stays in the browser until explicit Save current run uploads it to the owned server workspace. Current tab recovery is principal-scoped on server hosts; retained old browser/encrypted copies require explicit import. Private report bodies are excluded from share and GitHub URLs; users copy/download Markdown and open the bare GitHub issue form to paste and review it.

Live Claude access in the page exists only when the page runs in the Claude app runtime. The command-line runner can use a user-supplied API key. Neither is part of a deployed CueReport backend; the cached research results remain available without either engine.

Future hosted workflows are documented in [Proposal, not deployed](proposals/HOSTED_QA.md).

## Constraints

The current service is a report-preparation aid, not triage automation. It has no service-level agreement, response-time guarantee, security certification, or measured accuracy claim. Existing third-party issue text remains subject to its authors' rights and GitHub context; the code's MIT licence does not relicense those reports.

## Editorial entry and local saved drafts

On static Pages, the root opens the product entry. The local server root opens Overview. `#/login` and `#/signup` manage optional local profiles; `#/saved` and `#/profile` show saved work. `#/app` opens the report screen; `/app/check`, `/app/draft`, `/app/examples`, `/app/research`, `/app/research/labels` and `/app/research/methods` alias the existing hash routes. Legacy explicit report/share/study routes retain their meaning. All tools remain free and guest accessible.

Canonical `src/product.js`, `src/product.css` and `src/local-profile.js` are included by the existing single-file build and its script-hash CSP. No framework or backend is added. Product navigation uses native disclosures; preview selection has manual controls, persistent pause, focus/hover pause and reduced-motion handling. The report adapter captures explicit bounded text and resets volatile state on identity changes. Password hashing does not encrypt reports; see SECURITY.md for the browser-local trust boundary.

## Portable work and optional cloud reference

`encrypted-backup.js` and `backup-ui.js` export explicitly saved drafts, validate app/version/structure before restore, and require a new-profile or merge confirmation. Unsaved editor text and session credentials are excluded. Cancellation and quota failure preserve existing work. See ENCRYPTED_BACKUP.md.

`sync-provider.js` and `sync-ui.js` implement an explicit Supabase Auth/RLS connector with owner-derived authorization, conditional revisions, conflict review and deletion tombstones. It ships unconfigured; no hosted project or live cross-device sync was verified. See CLOUD_SYNC.md for schema and configuration boundaries. Neither browser-local namespacing nor password verification isolates apps sharing an origin.

Platform-specific report rules live separately in `platform-checks.js`; the original Android research checker/data/results are preserved. CSV/JSON imports are memory-only bounded local collections. The bot view is a deterministic preview with no repository write, installed workflow or token collection.

## Direct routes and observability

```mermaid
flowchart LR
  Browser[Browser tab] -->|exact route or asset| Server[Local HTTP process]
  Server --> Bundle[docs static bundle]
  Browser -->|system reads only| Health[healthz / readyz / api/system / metrics]
  Bundle --> Checker[Existing browser checker]
  Bundle --> Study[Existing study core and frozen archive]
  Checker --> Local[Browser draft / local profile]
```

The local servers serve the documented application routes and assets. Unknown paths remain 404. Legacy hash navigation stays client side and Pages-compatible. Share URLs identify only unchanged public samples. Incoming legacy report-text links are imported and scrubbed from the current address. Each tab owns its route and current editor state; existing local saved drafts remain explicitly shared browser storage.

The System page performs four bounded five-second GET requests. Endpoint failures remain visible with Refresh; it does not assume health. Prometheus data measures the serving process, not browser checker execution, research validity, historical workload, or model performance. The archived run lacks an exact model version and prompt revision, so its condition comparisons cannot support a controlled cross-model comparison. No AWS service was added for these routes.


## Implemented private server mode

Four product routes (`/overview`, `/workbench`, `/reports`, `/settings`) expose actual workflows and stored evidence. Optional server persistence uses SQLite WAL on a private UID10001 volume, opaque durable Beaker sessions and Argon2 accounts. Origin/CSRF/owner checks, quotas and idempotent saves are enforced by the server. No reconnect upload, private signing-key storage or private API caching occurs. Snapshots stay on the same local volume; they are not an independent device backup. See [server workspaces](SERVER_WORKSPACES.md) for contracts, launch, limits and recovery. AWS diagrams elsewhere remain proposals.
