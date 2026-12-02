# CueReport

[![CI](https://github.com/anirudh763/talkback-triage-pilot/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/anirudh763/talkback-triage-pilot/actions/workflows/checks.yml)

CueReport helps Android accessibility reporters and maintainers find missing reproduction details and prepare a Markdown draft. CueReport is the tool. TalkBack Triage Pilot is the study it came from.

[Open CueReport](https://talkback-triage-pilot.vercel.app/overview)

![CueReport Workbench with the report editor and its checks](assets/verification/one-route-per-screen/after-workbench-1440x900.png)

## The problem

A maintainer needs to recreate what the reporter did before deciding what broke. “TalkBack doesn't work” can describe several failures that look the same in a ticket. The app version, Android version, affected screen, gesture and spoken result help the maintainer follow the same steps. When those details are absent, the report can spend days in a comment thread before anyone can test it.

## The idea

The checker is deterministic: fixed pattern rules, with no model. It looks for cues in the report text and shows the passages it recognized. It runs in the browser without sending pasted text to a provider. The same rules can run on a GitHub issue when its repository installs the workflow. A reporter can inspect the matches and supply the missing details from their own device.

## How it works

```mermaid
flowchart LR
    Report["Paste a report in the browser"] --> Checker["Deterministic checker"]
    Action["Check a labelled issue through GitHub Actions"] --> Checker
    Checker --> Gaps["Show recognized details and gaps"]
    Gaps --> Draft["Review and export a Markdown draft"]
    Gaps --> Comment["Update one GitHub issue reminder"]
```

1. Paste a report into Workbench or load a public example.
2. Read the checks and add what you observed. The prepared draft marks remaining gaps.
3. Review the draft in the same Workbench page. Copy it or download Markdown for your existing issue process.
4. On a GitHub repository with the workflow, a matching issue receives one reminder while details are missing. Edits update the same comment. Resolving the gaps removes the reminder.

## Try it

Use Node.js 22, the version CI tests on, and run this from the repository root.

```sh
npm start
```

Open the Workbench address printed in the terminal. You should see a sample, the checks, and the draft farther down the same page. Choose **Compare steps** to see how removing TalkBack steps changes the rules check, or open **Examples** to browse the source reports. Use the [demo walkthrough](handbook/DEMO_WALKTHROUGH.md) to follow the process from report to export.

To install the issue checker, save this file as `.github/workflows/accessibility-report-check.yml` in your repository.

```yaml
name: Accessibility report check
on:
  issues:
    types: [opened, edited, labeled]
permissions:
  issues: write
jobs:
  check:
    uses: anirudh763/talkback-triage-pilot/.github/workflows/talkback-triage.yml@dba1f61fd4c8a421b3fae65f71f7fc2af78d0740
    with:
      source_ref: dba1f61fd4c8a421b3fae65f71f7fc2af78d0740
      label: accessibility
```

The workflow uses the default GitHub token and makes no AI calls. Tag an issue with your chosen label to run the check. To update the pin, review a newer CueReport commit and replace both SHAs with that full commit SHA.

## The study

The archive includes 75 public accessibility issues, not only bug reports. It also includes requests such as [AntennaPod issue 8145](https://github.com/AntennaPod/AntennaPod/issues/8145). The saved model run covered 53 reports and produced 187 answers. Removing TalkBack steps shifted 12 of 32 paired reports toward “needs more evidence” and one the other way. The exact two-sided McNemar p-value was 0.0034, unadjusted. This was a single run. The model version was unrecorded, and there were no human labels. The result measures how the model's judgments changed when details were removed. These figures come from that earlier model study. They do not measure the current checker, which uses fixed rules and calls no model. [Study methods and data](handbook/REFERENCE.md)

## Design decisions

- We chose rules over a model for the checker because people can inspect the evidence each rule found. The cost is that the checker misses phrases and formats it was never written to recognize.
- We chose browser storage over a hosted draft database because reports can contain private details. The cost is that a browser reset or a different device can leave a reporter without the draft unless they exported it.
- We chose one editable issue reminder over a new comment on each edit because maintainers need to see what still needs work. The cost is that old versions of the reminder are harder to reconstruct from the issue thread.

## Limits and next steps

The checker finds missing sections only. A report with all the details can still require follow-up, as in [AntennaPod issue 6598](https://github.com/AntennaPod/AntennaPod/issues/6598). The tool has no user validation yet. The browser checker uses English evidence patterns. A missing match can mean a detail is absent or that the rule did not recognize the wording.

I would next ask reporters and maintainers to try the same workflow on real reports with permission. I would first measure how often a maintainer can start reproducing without a follow-up question, then examine where the checker missed a detail the maintainer found.

## How this was built

The code and documentation were written with AI assistance. The saved study run used Claude (Anthropic) in its Quick setting. The code is under the [MIT License](LICENSE). See the [handbook](handbook/README.md) for provenance and source attribution.
