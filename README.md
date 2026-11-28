# CueReport

CueReport checks Android accessibility bug reports for missing reproduction details and turns them into Markdown drafts.

[Try CueReport](https://talkback-triage-pilot.vercel.app/)

![CueReport Workbench showing an issue and its completeness checks](assets/readme/workbench.png)

## Try it

Use Node.js 18 or later and start the app from the repository root.

```sh
npm start
```

Open the Workbench address printed in the terminal. Use a public sample or paste a report. The checklist updates as you edit, so you can see which details still need attention before you share it. Open Draft under Report tools to copy or download the result. This local path requires neither an account nor a model provider.

## What it does

### Report checker

- Checks for reproduction steps, TalkBack instructions when relevant, app and device information, expected and actual behavior, and the affected screen.
- Shows which passages support each check and leaves missing details for the reporter to supply in their own words.
- Compares a public sample as filed with a version that omits a specific detail so you can inspect how the checklist changes.
- Prepares a Markdown draft for an existing issue workflow and lets you choose when to copy or download it.

## How it works

A static browser app runs a deterministic checklist and builds the draft locally. The public demo uses the committed static build. Importing a public GitHub issue makes an explicit request to GitHub. The [architecture guide](handbook/ARCHITECTURE.md) describes browser state, the optional persistence server, and how they fit together.

## Evidence

- The study archive contains [75 public accessibility issues](data/issues.json). It describes its sources as “an accessibility-issue sample, not only bug reports,” with entries like [AntennaPod’s accessibility feature request](https://github.com/AntennaPod/AntennaPod/issues/8145).
- The analyzed run covers [53 reports](results/pilot_run2_summary.txt).
- In the paired comparison, [12 of 32 reports](results/pilot_run2_summary.txt) moved to “needs more evidence” after TalkBack steps were removed.

## Limits

- The checker finds missing sections only and has no user validation. It looks for English-language evidence. [AntennaPod #6598](https://github.com/AntennaPod/AntennaPod/issues/6598) shows how a detailed report can still require follow-up.
- The exploratory model run measures how judgments change when evidence is removed. Human-label accuracy remains unmeasured.
- The public demo handles drafts in the browser. Server-backed workspaces and operational diagnostics require the optional local server.

## More

Use the [demo walkthrough](handbook/DEMO_WALKTHROUGH.md) for a guided example and the [reference](handbook/REFERENCE.md) for the checker rules, study methods, result qualifications, and issue form. See the [handbook index](handbook/README.md) for data provenance, server setup, verification notes, and contribution guidance.

## How this was built

The code and documentation were written with AI assistance. The saved study run used Claude (Anthropic) in its Quick setting. See the [citation record](CITATION.cff) to credit the project.

The code uses the [MIT License](LICENSE). The [data guide](handbook/DATA.md) explains source attribution and reuse for the issue text.
