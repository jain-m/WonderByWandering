# Unified Planning Surface v0

## Executive Summary

### Problem
People use multiple AI models for brainstorming because each model brings different strengths, but today the workflow is fragmented:
- Explorations happen in separate chat tabs with no shared structure.
- Deep branches are hard to track and compare.
- Useful insights get lost when moving from exploration to planning.
- Final plans are manually stitched together and often biased toward the last model used.

The result is high cognitive overhead, weak traceability, and inconsistent planning quality.

### Solution
Build a single human-centered planning workspace where one user can:
1. Start from one core topic.
2. Explore that topic in four model lanes (Gemini live + three simulated model identities).
3. Run Socratic branching explorations with controllable challenge intensity.
4. Promote strong branches into lane-specific plans.
5. Synthesize 3-4 lane plans into one comprehensive unified plan.

### Why this is the right v0
This approach provides maximum learning signal with constrained implementation risk:
- **High value quickly**: users can compare multiple strategic framings in one place.
- **Traceable decisions**: every final plan section can reference source branches.
- **Low platform risk**: local-first persistence avoids backend complexity in v0.
- **Scalable architecture**: lane/entity model supports future multi-provider and collaboration features.

### v0 Success Criteria
- A user can complete full flow in one session: topic -> 4 explorations -> 3 lane plans -> unified plan.
- Every lane plan section is backed by promoted branch evidence.
- Unified plan synthesis is disabled until minimum evidence threshold is met (>=3 lane plans).
- Session restore works after refresh with no data loss.
- At least one real provider (Gemini) and three simulated personas produce clearly differentiated outputs.

### Non-goals for v0
- Multi-user real-time collaboration.
- Full server backend / cloud sync.
- Native integrations with Jira/Linear/Asana.
- Autonomous plan generation without human promotion decisions.

---

## Data Models

All domain entities are defined in TypeScript and mirrored with Zod schemas for runtime validation.

### Shared Primitives

```ts
import { z } from "zod";

export const ISODateTimeSchema = z.string().datetime({ offset: true });
export type ISODateTime = z.infer<typeof ISODateTimeSchema>;

export const UUIDSchema = z.string().uuid();
export type UUID = z.infer<typeof UUIDSchema>;

export const ChallengeDepthSchema = z.enum(["gentle", "balanced", "intense"]);
export type ChallengeDepth = z.infer<typeof ChallengeDepthSchema>;

export const LaneProviderSchema = z.enum(["gemini_live", "persona_simulated"]);
export type LaneProvider = z.infer<typeof LaneProviderSchema>;

export const PathTypeSchema = z.enum([
  "clarify",
  "go-deeper",
  "challenge",
  "apply",
  "connect",
  "surprise",
]);
export type PathType = z.infer<typeof PathTypeSchema>;
```

### Session

```ts
export const SessionStatusSchema = z.enum(["exploring", "lane_planning", "synthesized"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const PlanningSessionSchema = z.object({
  id: UUIDSchema,
  topic: z.string().min(10),
  createdAt: ISODateTimeSchema,
  updatedAt: ISODateTimeSchema,
  challengeDepth: ChallengeDepthSchema,
  activeLaneId: UUIDSchema,
  status: SessionStatusSchema,
  version: z.literal("v1"),
});
export type PlanningSession = z.infer<typeof PlanningSessionSchema>;
```

### Model Lane

```ts
export const ModelLaneSchema = z.object({
  id: UUIDSchema,
  sessionId: UUIDSchema,
  label: z.string().min(1),
  provider: LaneProviderSchema,
  personaId: z.string().min(1),
  personaPrompt: z.string().min(1),
  colorToken: z.string().min(1),
  sortOrder: z.number().int().nonnegative(),
  isEnabled: z.boolean().default(true),
  createdAt: ISODateTimeSchema,
  updatedAt: ISODateTimeSchema,
});
export type ModelLane = z.infer<typeof ModelLaneSchema>;
```

### Exploration Graph

```ts
export const NodeStateSchema = z.enum(["idle", "loading", "error", "resolved"]);
export type NodeState = z.infer<typeof NodeStateSchema>;

export const NodeTypeSchema = z.enum(["exploration", "model_plan", "unified_plan"]);
export type NodeType = z.infer<typeof NodeTypeSchema>;

export const AnswerSchema = z.object({
  summary: z.string().min(1),
  bullets: z.array(z.string().min(1)).min(1).max(8),
});
export type Answer = z.infer<typeof AnswerSchema>;

export const BranchQualitySchema = z.object({
  novelty: z.number().min(0).max(1),
  specificity: z.number().min(0).max(1),
  challenge: z.number().min(0).max(1),
});
export type BranchQuality = z.infer<typeof BranchQualitySchema>;

export const ExplorationNodeSchema = z.object({
  id: UUIDSchema,
  sessionId: UUIDSchema,
  laneId: UUIDSchema,
  parentId: UUIDSchema.nullable(),
  nodeType: NodeTypeSchema,
  pathType: PathTypeSchema,
  question: z.string().min(1),
  context: z.string().optional(),
  answer: AnswerSchema.optional(),
  state: NodeStateSchema,
  promoted: z.boolean().default(false),
  quality: BranchQualitySchema.optional(),
  position: z.object({ x: z.number(), y: z.number() }),
  createdAt: ISODateTimeSchema,
  updatedAt: ISODateTimeSchema,
});
export type ExplorationNode = z.infer<typeof ExplorationNodeSchema>;

export const ExplorationEdgeSchema = z.object({
  id: UUIDSchema,
  sessionId: UUIDSchema,
  laneId: UUIDSchema,
  sourceNodeId: UUIDSchema,
  targetNodeId: UUIDSchema,
  label: z.string().optional(),
  createdAt: ISODateTimeSchema,
});
export type ExplorationEdge = z.infer<typeof ExplorationEdgeSchema>;
```

### Promotion + Plan Artifacts

```ts
export const PromotionReasonSchema = z.enum([
  "insightful_reframe",
  "actionable_detail",
  "risk_identification",
  "assumption_challenge",
  "cross_domain_link",
]);
export type PromotionReason = z.infer<typeof PromotionReasonSchema>;

export const PromotionSchema = z.object({
  id: UUIDSchema,
  sessionId: UUIDSchema,
  laneId: UUIDSchema,
  nodeId: UUIDSchema,
  reason: PromotionReasonSchema,
  note: z.string().max(500).optional(),
  createdAt: ISODateTimeSchema,
});
export type Promotion = z.infer<typeof PromotionSchema>;

export const PlanSectionSchema = z.object({
  goals: z.array(z.string().min(1)).min(1),
  assumptions: z.array(z.string().min(1)).min(1),
  strategy: z.array(z.string().min(1)).min(1),
  milestones: z.array(z.string().min(1)).min(1),
  risks: z.array(z.string().min(1)).min(1),
  nextActions: z.array(z.string().min(1)).min(1),
});
export type PlanSection = z.infer<typeof PlanSectionSchema>;

export const LanePlanSchema = z.object({
  id: UUIDSchema,
  sessionId: UUIDSchema,
  laneId: UUIDSchema,
  title: z.string().min(1),
  sections: PlanSectionSchema,
  sourceNodeIds: z.array(UUIDSchema).min(1),
  confidence: z.number().min(0).max(1),
  createdAt: ISODateTimeSchema,
  updatedAt: ISODateTimeSchema,
});
export type LanePlan = z.infer<typeof LanePlanSchema>;

export const UnifiedPlanSchema = z.object({
  id: UUIDSchema,
  sessionId: UUIDSchema,
  sourcePlanIds: z.array(UUIDSchema).min(3),
  title: z.string().min(1),
  sections: PlanSectionSchema,
  rationale: z.array(z.string().min(1)).min(1),
  conflictsResolved: z.array(z.string().min(1)).default([]),
  unresolvedQuestions: z.array(z.string().min(1)).default([]),
  createdAt: ISODateTimeSchema,
});
export type UnifiedPlan = z.infer<typeof UnifiedPlanSchema>;
```

### Storage Envelope (Local-first)

```ts
export const PersistedStoreSchema = z.object({
  session: PlanningSessionSchema,
  lanes: z.array(ModelLaneSchema).length(4),
  nodes: z.array(ExplorationNodeSchema),
  edges: z.array(ExplorationEdgeSchema),
  promotions: z.array(PromotionSchema),
  lanePlans: z.array(LanePlanSchema),
  unifiedPlan: UnifiedPlanSchema.optional(),
  meta: z.object({
    schemaVersion: z.literal("planning_v1"),
    savedAt: ISODateTimeSchema,
  }),
});
export type PersistedStore = z.infer<typeof PersistedStoreSchema>;
```

---

## CLI/API Surface

CLI is for local automation, testing, and future headless workflows. HTTP API is internal web-app service contract.

## CLI Commands (`wbw`)

### Session Commands

| Command | Purpose | Example |
|---|---|---|
| `wbw session create --topic <text>` | Create session with 4 default lanes | `wbw session create --topic "Build AI product strategy"` |
| `wbw session show --session-id <uuid>` | Display session summary | `wbw session show --session-id 40ac...` |
| `wbw session set-depth --session-id <uuid> --depth <gentle\|balanced\|intense>` | Update challenge depth | `wbw session set-depth --session-id 40ac... --depth intense` |
| `wbw session export --session-id <uuid> --format <md\|json>` | Export session artifacts | `wbw session export --session-id 40ac... --format md` |

### Lane Commands

| Command | Purpose | Example |
|---|---|---|
| `wbw lane list --session-id <uuid>` | List all lanes and status | `wbw lane list --session-id 40ac...` |
| `wbw lane activate --session-id <uuid> --lane-id <uuid>` | Switch active lane | `wbw lane activate --session-id 40ac... --lane-id 91af...` |
| `wbw lane regenerate-root --session-id <uuid> --lane-id <uuid> --path <type>` | Regenerate root question | `wbw lane regenerate-root --session-id 40ac... --lane-id 91af... --path challenge` |

### Exploration Commands

| Command | Purpose | Example |
|---|---|---|
| `wbw explore answer --node-id <uuid>` | Generate answer for question node | `wbw explore answer --node-id c12f...` |
| `wbw explore branch --node-id <uuid> --from <question\|answer>` | Create 2-3 branch nodes | `wbw explore branch --node-id c12f... --from answer` |
| `wbw explore promote --node-id <uuid> --reason <enum> [--note "..."]` | Mark node as plan-worthy | `wbw explore promote --node-id c12f... --reason risk_identification` |
| `wbw explore unpromote --node-id <uuid>` | Remove promotion | `wbw explore unpromote --node-id c12f...` |

### Planning Commands

| Command | Purpose | Example |
|---|---|---|
| `wbw plan draft-lane --session-id <uuid> --lane-id <uuid>` | Build lane plan from promoted nodes | `wbw plan draft-lane --session-id 40ac... --lane-id 91af...` |
| `wbw plan list --session-id <uuid>` | List lane plans | `wbw plan list --session-id 40ac...` |
| `wbw plan synthesize --session-id <uuid>` | Build unified plan (requires >=3 lane plans) | `wbw plan synthesize --session-id 40ac...` |
| `wbw plan show-unified --session-id <uuid>` | Show final unified plan | `wbw plan show-unified --session-id 40ac...` |

### Validation / Diagnostics

| Command | Purpose | Example |
|---|---|---|
| `wbw validate store --session-id <uuid>` | Validate persisted JSON against Zod | `wbw validate store --session-id 40ac...` |
| `wbw doctor providers` | Verify Gemini key + persona config | `wbw doctor providers` |
| `wbw doctor synthesis --session-id <uuid>` | Explain synthesis readiness | `wbw doctor synthesis --session-id 40ac...` |

## HTTP API Surface

### `POST /api/v1/sessions`
Create session.

```json
{
  "topic": "Build AI product strategy",
  "challengeDepth": "balanced"
}
```

Response: `201 Created`

```json
{
  "session": { "id": "...", "status": "exploring" },
  "lanes": [{ "id": "...", "label": "Gemini" }]
}
```

### `GET /api/v1/sessions/:sessionId`
Return full session envelope.

### `PATCH /api/v1/sessions/:sessionId`
Update challenge depth or active lane.

### `POST /api/v1/lanes/:laneId/explorations/root`
Generate root + initial branches for selected path type.

### `POST /api/v1/nodes/:nodeId/answer`
Generate answer for exploration node.

### `POST /api/v1/nodes/:nodeId/branches`
Payload: `{ "branchType": "question" | "answer" }`

### `POST /api/v1/nodes/:nodeId/promotions`
Payload: `{ "reason": "assumption_challenge", "note": "..." }`

### `DELETE /api/v1/nodes/:nodeId/promotions`
Remove promotion.

### `POST /api/v1/lanes/:laneId/plans`
Draft lane plan from promoted nodes.

### `POST /api/v1/sessions/:sessionId/unified-plan`
Synthesize final plan. Returns `409` if fewer than 3 lane plans.

### `GET /api/v1/sessions/:sessionId/unified-plan`
Fetch latest unified plan.

---

## Architecture Diagrams

### System Context

```text
+--------------------+        +--------------------------+
|   User (Solo)      | <----> |   Web App (React + TS)  |
+--------------------+        +------------+-------------+
                                            |
                                            v
                              +-------------+--------------+
                              | Planning Orchestrator       |
                              | (lane routing + policies)   |
                              +------+------+---------------+
                                     |      |
                     +---------------+      +----------------+
                     v                                   v
          +----------+-----------+             +-----------+----------+
          | Gemini Provider      |             | Persona Simulator     |
          | (live API)           |             | (prompt overlays)     |
          +----------+-----------+             +-----------+----------+
                     \                                   /
                      \                                 /
                       v                               v
                    +--+-------------------------------+--+
                    | Local Persistence (storage/json)    |
                    | sessions, lanes, nodes, plans       |
                    +--------------------------------------+
```

### Exploration -> Lane Plan -> Unified Plan Flow

```text
[Topic Input]
     |
     v
[Create 4 Lanes]
     |
     v
[Lane Exploration Graph]
     |
     +--> [Node Answer Generation]
     |
     +--> [Branch Generation]
     |
     +--> [Manual Promotion]
                |
                v
       [Lane Plan Drafting]
                |
                +--(x4 lanes, min 3 complete)--+
                                                 v
                                      [Unified Synthesis Agent]
                                                 |
                                                 v
                                      [Unified Structured Plan]
```

### Error-Resilient Generation Pipeline

```text
[Request Generation]
       |
       v
[Check Lane Provider]
   |                |
   | gemini_live    | persona_simulated
   v                v
[Gemini Call]     [Gemini + Persona Prompt]
   |
   +--> success -> [Validate Schema] -> [Persist] -> [Render]
   |
   +--> failure -> [Retry w/ backoff]
                     |
                     +--> exhausted -> [Fallback Mock Response]
                                      -> [Warn + Persist failure metadata]
```

---

## Error Handling

### Error Taxonomy

| Category | Example | Detection | User-facing Response | Recovery |
|---|---|---|---|---|
| Validation error | malformed provider JSON | Zod parse failure | "We could not parse this model output." | auto-retry with stricter prompt; then fallback |
| Rate limit | HTTP 429 from Gemini | status code | "Model is busy. Retrying…" | exponential backoff (1s, 2s, 4s) |
| Auth/config | missing API key | startup/provider check | "Gemini key missing. Using simulation mode." | route to simulated lane output |
| Network failure | timeout/offline | fetch error | "Connection lost." | allow manual retry; keep local draft |
| Persistence corruption | invalid local payload | schema version check + Zod | "Stored session data is incompatible." | migration attempt; else restore from last valid snapshot |
| Insufficient evidence | <3 lane plans for synthesis | business rule | "Need at least 3 lane plans." | show checklist of missing lanes |
| Race conflict | duplicate branch actions | node state lock | disable button while loading | idempotency key per request |

### Recovery Policies

1. **Generation retries**
   - Retry on transient provider errors only.
   - Maximum 3 retries per request.
   - Annotate node with failure metadata after final attempt.

2. **Schema hard gate**
   - Never persist unvalidated model output.
   - On schema failure, apply retry instruction prompt and re-request.

3. **Fallback strategy**
   - Gemini lane: fallback to mock only when explicit user setting allows.
   - Persona lanes: always available because they are simulation-first.

4. **User controls**
   - Every failed node shows `Retry` and `Discard`.
   - Promotion is disabled for unresolved/error nodes.

5. **Data safety**
   - Save snapshots on every state transition (debounced).
   - Keep last valid snapshot for rollback.

### Operational Logging (v0 local)
- Log events in local diagnostics buffer:
  - `generation_started`, `generation_failed`, `schema_invalid`, `promotion_created`, `lane_plan_drafted`, `unified_plan_generated`.
- Include correlation IDs to trace single action across provider + persistence.

---

## Implementation Roadmap

Phases are prioritized by value and dependency order.

### Phase 1: Domain + Persistence Foundation (P0)

**Goals**
- Introduce typed entities (`Session`, `Lane`, `ExplorationNode`, `LanePlan`, `UnifiedPlan`).
- Add Zod validation and storage envelope versioning (`planning_v1`).
- Add migration and restore path.

**Dependencies**
- None.

**Deliverables**
- New schemas module.
- Lane-aware store shape.
- Persistence adapter with schema validation.

### Phase 2: Multi-lane Exploration UX (P0)

**Goals**
- Add 4-lane selector and active-lane switching.
- Ensure each node/edge belongs to exactly one lane.
- Add challenge depth control affecting prompt generation.

**Dependencies**
- Phase 1 completed.

**Deliverables**
- Updated compass + lane controls.
- Prompt builder lane context + challenge depth support.

### Phase 3: Promotion + Lane Planning (P1)

**Goals**
- Add promote/unpromote interactions on resolved exploration nodes.
- Generate structured lane plan from promoted evidence.
- Display lane plan completeness status.

**Dependencies**
- Phase 2 completed.

**Deliverables**
- Promotion entity and actions.
- Lane plan generation endpoint/service.
- Plan panel UI.

### Phase 4: Unified Synthesis (P1)

**Goals**
- Enable synthesis only when >=3 lane plans exist.
- Produce structured unified plan with rationale and conflict resolution.
- Add provenance links from unified sections back to source lane plans.

**Dependencies**
- Phase 3 completed.

**Deliverables**
- Unified synthesis service.
- Unified plan UI + export.

### Phase 5: Reliability + Developer Tooling (P2)

**Goals**
- Add CLI commands for full lifecycle.
- Strengthen retries, diagnostics, and validation tooling.
- Add integration test coverage for full workflow.

**Dependencies**
- Phases 1-4 completed.

**Deliverables**
- `wbw` command set.
- Diagnostic and validation utilities.
- End-to-end test scripts.

### Milestone Dependency Graph

```text
Phase 1 -> Phase 2 -> Phase 3 -> Phase 4 -> Phase 5
```

---

## Comparison Tables

### Core Product Shape

| Option | Pros | Cons | Decision |
|---|---|---|---|
| Single-model deep workflow | simpler implementation | loses comparative intelligence; synthesis unnecessary | Rejected |
| Multi-lane with 4 fixed lanes | balanced complexity and insight diversity | less flexible than arbitrary lane count | **Chosen for v0** |
| Unlimited dynamic lanes | very flexible | high UX complexity and decision fatigue | Deferred |

### Model Integration Strategy

| Option | Pros | Cons | Decision |
|---|---|---|---|
| 4 real providers from start | realism, true differentiation | high integration and reliability overhead | Rejected for v0 |
| 1 real + 3 simulated personas | fast delivery, controlled cost, comparable UX | simulated lanes are approximate | **Chosen for v0** |
| all simulated | lowest cost and complexity | lower trust for production planning | Rejected |

### Persistence Strategy

| Option | Pros | Cons | Decision |
|---|---|---|---|
| Local-first only | zero backend ops, fast iteration, privacy | no multi-device sync | **Chosen for v0** |
| Cloud backend first | collaboration-ready, sync | larger scope, auth/security complexity | Deferred |
| Hybrid local + cloud toggle | flexibility | largest implementation surface | Deferred |

### Promotion Strategy

| Option | Pros | Cons | Decision |
|---|---|---|---|
| Manual promotion | user agency, high trust, low false positives | extra clicks | **Chosen for v0** |
| Auto-promotion | convenience | opaque ranking, trust issues | Rejected for v0 |
| Checkpoint-only promotion | structured review | interrupts flow | Deferred |

### Synthesis Triggering

| Option | Pros | Cons | Decision |
|---|---|---|---|
| Auto-synthesize once threshold met | convenience | surprise outputs, less control | Rejected |
| Manual any-time | maximal control | can synthesize too early | Rejected |
| Manual with >=3 plan gate | quality floor + user agency | requires explicit action | **Chosen for v0** |

---

## Appendix: Acceptance Checklist

- [ ] Session creation initializes exactly four lanes.
- [ ] Lane context is attached to every exploration node.
- [ ] Challenge depth visibly affects prompt tone/intensity.
- [ ] Promotion allowed only on resolved nodes.
- [ ] Lane plan generation references promoted node IDs.
- [ ] Unified plan button disabled until at least three lane plans exist.
- [ ] Unified plan includes `rationale` and `conflictsResolved`.
- [ ] Full state restores from local persistence after refresh.
- [ ] Store payload validates against `PersistedStoreSchema` on load.
