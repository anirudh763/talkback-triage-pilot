# CueReport usability fixes: design and plan

**Goal:** a reporter can go from first load to a finished Markdown draft without meeting a dead link, a form that cannot deliver, copy that names missing controls, or screens where actions compete.

**Spine:** [handbook/ARCHITECTURE.md](../ARCHITECTURE.md). Each task names the AD it serves.

**Constraints:** no new dependency, colour, font or framework. The checker core, `data/` and `results/` stay unchanged (AD-1). Edit `src/`, rebuild and commit `docs/` (AD-2). Never loosen an assertion. Every changed assertion is listed in the PR.

## Design

Audit evidence from origin/main at 390 and 1440 px, light and dark, by keyboard. The main flow already completes. The defects sit around it.

| Defect | Evidence | AD |
| --- | --- | --- |
| Settings "Open service diagnostics" links to `/system` | 404 locally and on the live Vercel site; `#system-link` already shows it on the one host that serves it | AD-3 |
| "Team early access" opens an email form with no delivery endpoint | `early-access-endpoint` meta is absent on every static host | AD-4 |
| Import status says "Choose Save current run to upload" | that control exists only on the Python server host | AD-4 |
| Gap messages say "device and android version" | `label.toLowerCase()` | AD-7 |
| Two visible "CueReport" home links at 1000 px and wider; the breadcrumb text sits 10 px off its separator | screenshots and the crawl | AD-7, AD-8 |
| "Steps removed" sample, then Compare, reports "No steps removed" | Compare opens the current tab report, which already has no steps | AD-8 |
| Workbench narrates itself: "Run Interactive Demo", the "Pick a sample · Inspect…" guide with "Dismiss guide", and a made-up YAML block (`on: issues.opened`) that is not the real workflow | crawl text | AD-7 |
| Workbench shows two primary buttons (Run Interactive Demo and Copy draft) | DOM count | AD-7 |
| Settings range input uses the browser's blue; Settings buttons stretch the full card width | screenshots | AD-7 |

**Approaches considered.** (a) Gate or remove each defect where it is rendered, keeping IDs and routes, and prove each one in one crawl-style browser test. (b) Restructure Workbench into separate step screens. (c) Fix only the copy. Option (a) was taken: (b) breaks the ID and route contract that existing suites pin (AD-3, conventions), and (c) leaves the dead link and the undeliverable form.

**Not in scope:** the draft's repeated Android version (built in `src/checker.js`, AD-1), the Checks and Checklist overlap (both pinned by existing suites), and a human screen-reader pass.

## Tasks

Native execution in one session. Each task: extend `test/usable.e2e.cjs`, watch it fail, fix, rebuild, run it, commit.

### Task 1: acceptance walk (done first)

- `test/usable.e2e.cjs` crawls the nine canonical screens with every disclosure open (390 and 1440 px, light and dark) and walks the main flow by keyboard. It fails on console errors, non-200 same-origin links, duplicate visible links, sideways scroll, narration text, misaligned breadcrumb text, default-coloured range inputs, an early-access button without an endpoint, and axe violations. Appended to `npm run test:e2e`.

### Tasks 2–6 (done): dead link, early access gate, import copy, Android casing, single home link

One commit each, as in the table above.

### Task 7: Compare opens the public original after a sample loads (AD-8)

- Test: after "Steps removed" and Compare, `#ablation-check` must not say "No steps removed".
- Fix (revised after review): `renderAblation`, which every Compare path goes through, recognises a tab report that is a public report with its steps already removed and compares it with that public original. A first fix that only changed the Compare link missed the tab and reload paths.

### Task 8: Workbench copy and one primary action (AD-7)

- Test: no visible text matches `Pick a sample|Dismiss guide|Interactive Demo|issues\.opened`; at most one visible `.btn.primary` per screen, with disclosures open.
- Fix: rename the button "Load scenario", delete `#workflow-guide` and its handler, delete the made-up YAML `<pre>`, and drop `primary` from `#run-demo`. Update `DEMO_WALKTHROUGH.md` and any assertion that names the old text.

### Task 9: Settings controls use the design tokens (AD-7)

- Test: the range input's `accent-color` is not `auto`; no Settings button is wider than its label plus padding (width below 60% of its card).
- Fix: `accent-color: var(--accent)` on range inputs; buttons in Settings cards align to the start.

## Review focus

1. Server host (`test:canonical`): `#system-link` and "Save current run" must still appear there.
2. A configured `early-access-endpoint` must still show the button.
3. Running the scenario with "Original reproduction steps" and then Compare must still compare original and steps removed.
4. At 600–999 px the breadcrumb row is still shown and its text is aligned.
5. Dark theme: the range accent must keep contrast with the dark canvas.

### Tasks 10–13 (added after the user council and the finished-UI review)

- **Task 10 (council #2, AD-8):** each Add to report button carries `aria-describedby` pointing at its detail name. Test: the walk fails when two Add buttons share name and description.
- **Task 11 (council #4, AD-7):** tab labels stay on one line, and phone tabs share one row. Test: tab height at most 48 px; one tab row from 390 px.
- **Task 12 (AD-6):** Settings import reads only an earlier saved copy on static hosts, never this tab's working draft. Test: `test/usable-edges.e2e.cjs` "empty report" case.
- **Task 13 (AD-7):** with the wide-screen breadcrumb hidden, the main column keeps 32 px top space. Test: the H1 is at least 24 px from the top.
- **Edges (owner request):** `test/usable-edges.e2e.cjs` covers empty, huge and malformed input; old and unknown addresses; reload and Back/Forward; offline; and 320 px dark with reduced motion by keyboard. `test/smoke-live.cjs` checks a hosted build.
