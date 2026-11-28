# Hosted QA

**Proposal, not deployed**

The optional [private server workspace](../SERVER_WORKSPACES.md) and [unconfigured reference connector](../CLOUD_SYNC.md) are documented separately. Future hosted accounts, team permissions and deployment remain proposals.

The proposed QA workflow is:

```text
Public GitHub issue
        │ user-selected, bounded import
        ▼
CueReport report composer ── deterministic completeness check
        │                                  │
        │ optional future request          └── local draft / public issue draft
        ▼
AWS Step Functions (proposed orchestration)
        │
        ├── Amazon Bedrock (proposed model adapter)
        └── Human review queue (proposed; approve, edit, or reject)
```

The diagram describes a design direction only. Step Functions, Bedrock, the queue and the associated hosted persistence, authentication, team permissions, audit events and API are proposals. No report is currently sent to AWS. Any future model result must remain visibly separate from deterministic completeness findings and require a human decision before public feedback is posted.

### Proposed integration boundaries

- GitHub issue text is untrusted input. A future backend would need authenticated authorization, request-size limits, per-repository access checks, idempotency, rate controls, and explicit data retention before accepting it.
- Model prompts and versions must be pinned and recorded for each run. A cached result cannot be relabelled as a fresh inference.
- Human reviewers must be able to edit or reject a suggestion. The system must not invent confidence or treat completeness as correctness.
- Credentials belong in a backend secret store. The static app must not receive AWS credentials or retain a BYOK secret in local storage, URLs, logs, or analytics.
- Public comments, labels, or issue creation require a separate user action and explicit repository permissions. A private report must not be sent to a public issue form by default.

## Planning decisions

| Decision | State | Reason |
|---|---|---|
| Price Indie at $29/month and QA Team at $149/month. | Proposed | Included usage, tax, support, margins, and willingness to pay are not validated. Do not present these as purchasable plans. |
| Use Step Functions, Bedrock, and a human review queue. | Proposed | Architecture direction only; no resources or integrations are deployed. It needs data-retention, authorization, cost, and operational review first. |
| Allow model suggestions to post automatically. | Not adopted | Public changes need human review and an explicit user action; current app has no team service or posting backend. |

## Proposed failure modes

Step Functions, Bedrock, a human review queue, accounts, team permissions, database, and backend are proposals. They have no live availability or current operational telemetry. If implemented, likely failure cases include workflow retries creating duplicate comments, model/API throttling, stale prompt or model versions, queue backlog, reviewer edits being lost, cross-repository authorization errors, excess token usage, and accidental retention of sensitive issue text. Required controls include idempotency, bounded payloads and retries, per-repository authorization, audit records, deletion/retention rules, human approval, and a tested fallback to the deterministic checker.

No AWS outage, capacity, price, SLA, or certification claim can be made for an undeployed design. Do not describe a proposed control as operational.
