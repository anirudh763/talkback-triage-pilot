# CueReport usability audit, 2 December 2026

Scope: the built app from origin/main (8c1dc75), served locally from `docs/` and checked against the live Vercel site. Chromium through Playwright, at 320, 390 and 1440 px, light and dark, by mouse and by keyboard. This is browser automation, not a human screen-reader session. Rules referred to as AD-n are in the [architecture spine](ARCHITECTURE.md).

## What the audit found on origin/main

The main flow worked. A keyboard user could go from Overview to a downloaded Markdown draft at 390 and 1440 px, with no console error, no axe violation and no sideways scroll. The problems sat around that flow.

| Finding | Evidence | Rule |
| --- | --- | --- |
| Settings "Open service diagnostics" went to `/system` | 404 locally and on https://talkback-triage-pilot.vercel.app/system | AD-3 |
| "Team early access" opened an email form with nowhere to send it | no `early-access-endpoint` on any static host | AD-4 |
| Importing a browser draft said "Choose Save current run to upload" | that button exists only on the local Python server | AD-4 |
| Importing a browser draft on a fresh visit "imported" the tab's own working copy | the import read the tab's live session key | AD-6 |
| Gap messages said "device and android version" | the label was lowercased whole | AD-7 |
| Two visible "CueReport" links to Overview on wide screens; breadcrumb text 10 px off its separator | crawl and screenshots | AD-7 |
| Running the "Steps removed" sample and then Compare said "No steps removed" | Compare used the tab's report, which had no steps left | AD-8 |
| Workbench copy narrated itself ("Run Interactive Demo", "Pick a sample · Inspect or modify the report…", "Dismiss guide") and showed a YAML block (`on: issues.opened`) that is not the real workflow | crawl text | AD-7 |
| Two primary buttons on Workbench | Run Interactive Demo and Copy draft | AD-7 |
| Settings volume slider in browser blue; Settings and Compare buttons stretched across the card | screenshots | AD-7 |

Screenshots before and after are in [assets/usable-20261202](assets/usable-20261202/).

## User council

Four people walked the same build, each with their own goal. The council was run by hand; it was not a study with real users.

**First-time visitor on a phone (390 × 844).** Overview has one card and one button, which is clear. On Workbench the tab labels broke onto two lines ("Compare / steps", 67 px tall). The report box starts 729 px down, below the sample controls, so the first screen shows tools before the report. The box is pre-filled with a sample, so pasting my own report needs Clear first.

**Daily expert.** It takes 11 Tab presses from the Workbench heading to the report text. Once there, adding details is quick: Add moves focus to the next gap, and the last one moves focus to Go to draft. "Run Interactive Demo" and the step guide are noise on every visit.

**Keyboard and screen-reader user.** Focus order and live status messages work. Each missing detail has an "Add to report" button, and all of them had the same name with nothing to tell them apart (seven identical buttons in one report). The Settings import message promised a button I could not find.

**Maintainer and reviewer.** The GitHub issue check showed a YAML block that does not match the real workflow, so I could not trust the preview beside it. The diagnostics link was dead on the hosted site. An early-access form that cannot send anything is a support problem waiting to happen.

### How users can use this conveniently (ranked)

1. **Nothing on screen should lead nowhere.** No dead link, no form that cannot deliver, no message naming a missing control. Done; AD-3, AD-4.
2. **Each Add button names its detail.** "Add to report" now carries the detail name as its description. Done; AD-8.
3. **Results should match what the button says.** Compare after the steps-removed sample now shows the original beside the version without steps. Done; AD-8.
4. **Tabs stay readable on a phone.** Tab labels stay on one line. Done; AD-7.
5. **Plain labels, one main action.** The narrating guide and fake YAML are gone; "Load scenario" is a normal button, so Copy draft is the only primary action. Done; AD-7.
6. **Proper nouns stay correct in messages.** "Added device and Android version." Done; AD-7.
7. **One home link on wide screens, aligned breadcrumb on phones.** Done; AD-7.
8. **Put the report box first on a phone, and start empty for someone with their own report.** Not done. The sample-first layout is documented in README and pinned by the `checker.e2e.js` and `routes.e2e.js` suites. Changing it is an owner decision.
9. **Fewer Tab stops before the report text.** Not done. Same reason as item 8.

## Council review of the finished UI

Recorded after the fixes, from the same four walks on the final branch build.

- **Phone visitor:** the tabs fit on one line at 390 px. At 320 px "Examples" moves to a second row, but each label stays whole. The report box is still below the sample tools (item 8).
- **Expert:** "Load scenario" reads as an ordinary action. Compare after the steps-removed sample now shows a real difference.
- **Screen-reader user:** each Add button is announced with its detail. Settings import now says "Opened in Workbench. The saved copy is kept.", or that no earlier draft exists.
- **Maintainer:** Settings links only to things the host serves. The early-access button appears only when an endpoint is configured.
