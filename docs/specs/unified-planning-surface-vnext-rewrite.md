# Rewritten Plan: WonderByWandering vNext (From-Scratch, Production-Ready)

## Brief Summary
Rebuild WonderByWandering as a domain-first system with a thin React client, explicit workflow state machines, provider adapters, and first-class provenance.
Goal: preserve the same user journey (multi-lane exploration -> lane plans -> unified synthesis) while making the system reliable, auditable, collaboration-ready, and scalable.

## Scope and Goals
- Primary goal: deliver a robust planning platform for solo users now, with clean expansion path to teams.
- Preserve core product behavior:
  - one topic-centered workspace
  - multiple model lanes
  - Socratic branching
  - manual promotion to lane plans
  - unified synthesis from best lane outputs
- Improve:
  - correctness under async/race conditions
  - traceability/provenance
  - provider portability
  - offline/online resilience
  - operational observability

## Non-Goals (for this rewrite phase)
- Full enterprise RBAC and SSO.
- Native PM tool integrations (Jira/Linear/Asana) in initial release.
- Autonomous full-auto planning without human review.

---

## Architecture (Target)

### 1) System Shape
- `web-client` (React/TypeScript): UI, local optimistic state, offline queue.
- `api-gateway` (TypeScript): command validation, auth, idempotency.
- `orchestrator` service: workflow/state-machine transitions, policy enforcement.
- `provider-worker` service: model calls through adapter interface.
- `event-store` + `read-model projections`: source of truth + query models.
- `job-queue`: async generation, retries, dead-letter handling.

### 2) Architectural Principles
- Event-sourced domain model for auditability.
- Command/Query separation.
- Stateful workflow through explicit finite-state machines.
- Model providers behind strict adapter contracts.
- Every synthesized artifact must include evidence references.

### 3) Data Flow
1. Client sends command (e.g., `PromoteNode`).
2. API validates + appends event.
3. Orchestrator triggers side effects (if needed) via queued jobs.
4. Workers call provider adapters; results return as events.
5. Projections update; client receives deltas via SSE/WebSocket.
6. UI re-renders from projection state.

---

## Important Public APIs / Interfaces / Types

### Domain Commands
- `CreateSession`
- `SetChallengeDepth`
- `CreateLaneRootExploration`
- `GenerateNodeAnswer`
- `GenerateNodeBranches`
- `PromoteNode`
- `DraftLanePlan`
- `StartUnifiedSynthesis`
- `AcceptUnifiedPlanRevision`

### Domain Events
- `session.created`
- `lane.root_generated`
- `node.answer_generated`
- `node.branches_generated`
- `node.promoted`
- `lane_plan.drafted`
- `unified_plan.synthesis_started`
- `unified_plan.synthesized`
- `job.failed`

### Key Public Types
- `Session`, `Lane`, `ExplorationNode`, `Promotion`, `LanePlan`, `UnifiedPlan`
- `EvidenceRef`:
  - `sourceType: "node" | "lane_plan" | "model_output"`
  - `sourceId: string`
  - `quote?: string`
  - `confidence: number`
- `JobStatus`: `queued | running | retrying | succeeded | failed`

### HTTP API Surface (vNext)
- `POST /v2/sessions`
- `GET /v2/sessions/:id`
- `POST /v2/sessions/:id/commands`
- `GET /v2/sessions/:id/projections/canvas`
- `GET /v2/sessions/:id/projections/plans`
- `POST /v2/sessions/:id/synthesis-jobs`
- `GET /v2/jobs/:jobId`

### CLI Surface
- `wbw session create --topic "..."`
- `wbw cmd promote-node --session <id> --node <id> --reason <enum>`
- `wbw cmd draft-lane-plan --session <id> --lane <id>`
- `wbw cmd start-synthesis --session <id>`
- `wbw replay --session <id>`

---

## State Machines (Decision-Complete)

### Session FSM
- `exploring -> lane_planning -> synthesis_ready -> synthesized`
- Guard rules:
  - `synthesis_ready` requires `>= 3` completed lane plans.
  - `synthesized` requires successful synthesis job + validation pass.

### Node FSM
- `idle -> generating -> resolved | failed`
- Retries allowed only in `failed`.
- Promotion allowed only in `resolved`.

### Job FSM
- `queued -> running -> succeeded | retrying | failed`
- Retry backoff: `1s, 2s, 4s`, max 3 attempts.
- After max retries: move to `failed` + dead-letter record.

---

## Error Handling and Recovery

### Failure Categories
- Provider transient (`429`, network timeout).
- Provider fatal (invalid auth/config).
- Schema validation failures.
- Event append conflicts/idempotency collisions.
- Projection lag/corruption.

### Recovery Strategy
- Idempotency keys on all mutation commands.
- Hard schema gates (reject invalid model payloads).
- Automatic retries for transient provider failures.
- Dead-letter queue + operator diagnostics for repeated failures.
- Projection rebuild from event-store replay.
- User-visible degraded mode with actionable recovery steps.

---

## Security / Privacy / Compliance Defaults
- API keys never stored in client projection payloads.
- Secrets in server-side vault/env only.
- PII tagging support in prompts/logs (redaction hooks).
- Structured audit logs for command/event history.

---

## Implementation Roadmap (Prioritized)

### Phase 0: Domain Contracts and Platform Skeleton
- Define command/event schema registry.
- Implement event store + projection framework.
- Implement basic API gateway and auth stub.
- Deliverable: commands append and replay successfully.

### Phase 1: Exploration Vertical Slice
- Implement lane root generation, answer generation, branch generation.
- Implement canvas projection and live updates.
- Deliverable: full exploration loop on one lane in new architecture.

### Phase 2: Multi-Lane + Promotion + Lane Plans
- Add lane isolation, promotion rules, lane plan drafting.
- Deliverable: complete per-lane planning workflow.

### Phase 3: Unified Synthesis with Provenance
- Add synthesis job orchestration and evidence binding.
- Deliverable: unified plan with traceable references to source artifacts.

### Phase 4: Reliability and Observability
- Add retries, DLQ, metrics, tracing, projection rebuild tooling.
- Deliverable: operational readiness with SLO dashboards.

### Phase 5: Collaboration Readiness
- Add shared sessions and conflict-safe editing model (CRDT-backed plan editor).
- Deliverable: multi-user beta path without core redesign.

Dependencies:
- Phase 0 required for all.
- Phase 2 depends on Phase 1.
- Phase 3 depends on Phase 2.
- Phase 4 starts in parallel late Phase 2.
- Phase 5 depends on stable Phase 3/4.

---

## Test Cases and Scenarios

### Functional
- Create session with lane defaults.
- Generate branches from question/answer.
- Promote resolved node and draft lane plan.
- Block synthesis under 3 lane plans.
- Synthesize unified plan at 3+ plans.

### Reliability
- Duplicate command submissions produce single state transition.
- Provider 429 retries and succeeds.
- Provider fatal error moves job to failed + user notification.
- Projection rebuild from events reproduces exact view state.

### Data Integrity
- Every unified plan section has at least one `EvidenceRef`.
- All persisted entities validate against runtime schemas.
- Cross-lane contamination prevented by lane-scoped IDs/queries.

### UX Acceptance
- User can complete end-to-end flow without leaving workspace.
- Error states expose clear retry/discard options.
- Provenance is visible in 1 click from any unified plan section.

---

## Assumptions and Defaults
- Backend introduction is acceptable for long-term architecture quality.
- Solo-first UX remains default; collaboration comes later.
- Human-in-the-loop promotion remains mandatory.
- Unified synthesis remains user-triggered (not auto-run).
- Minimum quality gate for synthesis remains `>=3` lane plans.
