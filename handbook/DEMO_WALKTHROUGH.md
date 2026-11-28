# CueReport in 90 seconds

From the repository root run `npm start` and open the Workbench URL it prints. This uses the checked-in build and serves it on loopback. Press Ctrl+C to stop the server. [GitHub Pages](https://anirudh763.github.io/talkback-triage-pilot/) is the public static demo and may show an earlier build.

| Time | Action | What you should see |
| --- | --- | --- |
| 0–20 s | In **Workbench**, open **Sample scenario**, choose **Steps removed**, and press **Run Interactive Demo**. If you see a replacement prompt, confirm it in a fresh demo tab. | CueReport loads the step-removed variant of public WordPress issue #20770. The offline checker finds **4 of 6** required details. |
| 20–45 s | In **Checks**, find **TalkBack steps**, enter the demo text below, and press its **Add to report** button. | The TalkBack steps appear under their own heading in the report. The live status announces the repair and the checker updates. This text is supplied for the demo. For a real report use gestures the reporter actually performed. |
| 45–65 s | In **Report tools**, choose **Draft**. Review the added section and any remaining `[ADD: ...]` prompts. | The Markdown draft retains the report’s details and makes missing information visible. |
| 65–90 s | Choose **Download Markdown**. Open `talkback-report-draft.md` and find the added TalkBack section. | The browser downloads a local file. The offline workflow sends no report or model request. |

```text
Turn on TalkBack.
Open the post list.
Swipe right toward the post's three-dot menu.
```

## Explain the research

The archived comparison shows how Claude’s evidence judgment changed when steps were removed from copies of the same reports. In the controlled run, removing steps led 12 of 32 paired reports to switch toward “needs more evidence.” One switched in the opposite direction. The exact two-sided McNemar p-value was 0.00341796875, unadjusted. Human-label accuracy was unmeasured. The run used Claude Quick, with the exact model version and prompt revision unrecorded.

- [Controlled copy isolation](../src/core.js#L186) and [variant construction](../src/core.js#L275).
- [Exact McNemar calculation](../src/core.js#L364) and [independent archive check](../test/paired-evidence.test.cjs#L29).
- [Draft regression](../test/product-repair.e2e.cjs#L31). The previous test tried to click a link hidden by the canonical layout. It now uses the visible **Draft** link and still checks the bare GitHub handoff and Markdown contents.

## Accessibility check

In fresh Chromium contexts at 320, 768 and 1440 px, the local demo exercised the named controls with the keyboard, visible focus and error focus, the repair status region, Draft focus and Markdown download. The sample and Draft states were checked for axe violations and page overflow. This was browser automation. A human screen-reader pass remains open.
