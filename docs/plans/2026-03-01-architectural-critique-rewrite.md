# Architectural Critique: Rewriting WonderByWandering From Scratch

## Context

This is an architectural analysis comparing three documents against the actual codebase:
1. **The implementation plan** (`docs/plans/2026-03-01-unified-brainstorming-planning-surface.md`) — 5-phase incremental evolution
2. **The v0 spec** (`docs/specs/unified-planning-surface-v0.md`) — formal spec with Zod schemas, lanes, CLI
3. **The v2 vision** (`WONDER_BY_WANDERING_V1_SPEC.md`) — full rewrite vision with semantic/view decoupling

The current codebase is a well-executed v1 prototype: React 19 + Vite + Zustand + React Flow + Gemini API, with Chrome extension coupling and a monolithic store.

---

## Problem 1: The Plan Is a Patch, Not a Rewrite

The implementation plan adds dialogue, plans, synthesis, and workspaces **on top of** the existing v1 architecture. But the v1 architecture has fundamental issues that the v2 vision document *already correctly identifies*:

- Monolithic Zustand store mixing visual + semantic state
- Flat LLM context (parent-only, no graph awareness)
- Chrome storage coupling
- No undo/redo
- Hardcoded prompt-to-provider pipeline

**If rewriting from scratch**, you should start from the v2 architectural principles, not bolt features onto v1's foundation. Every new feature in the plan (dialogue with 30+ turns, plan refinement, cross-plan synthesis) will *amplify* these structural weaknesses.

---

## Problem 2: The God Store

The plan keeps adding state to `atlasStore.ts`:
- Phase 1: `DialogueTurn[]`, `dialogueState`, 3 new actions
- Phase 2: `ModelPlan[]`, plan management actions
- Phase 3: `UnifiedPlan`, `ConflictResolution[]`, synthesis actions
- Phase 4: `Workspace`, workspace management actions

This creates a single Zustand slice with 40+ actions and 15+ state fields mixing:
- **Semantic data** (questions, answers, dialogue turns, plans)
- **View state** (node positions, collapsed branches, streaming text)
- **Session state** (topic, demoMode, persona)
- **Generation state** (nodeStates, streamingText)

**Rewrite approach: Split into domain stores**

```
src/stores/
  semanticStore.ts    — graph of nodes/edges, dialogue, plans (pure data)
  viewStore.ts        — positions, collapsed, selection, animations
  sessionStore.ts     — workspace, active exploration, preferences
  generationStore.ts  — loading states, streaming, queue
```

The semantic store should be framework-agnostic (testable without React). The view store projects from the semantic store reactively.

---

## Problem 3: Context Starvation (The Biggest UX Risk)

This is the most important improvement missing from the plan entirely.

Currently, the LLM sees: `sourceText + parentQuestion`. For Socratic dialogue to work — where the model challenges your thinking across 10+ turns — the model needs to understand:
- The full conversation history (the plan adds this)
- What sibling branches exist and what the user rejected
- What ancestors established as premises
- What other explorations in the workspace concluded

The v2 spec proposes a **Graph-Aware Context Compiler** that does BFS traversal with token budgeting. This should be Phase 0 of any rewrite — it improves *every* generation call, not just dialogue.

**Rewrite approach: Context Compiler as a service**

```typescript
// src/context/compiler.ts
interface CompiledContext {
  systemPrompt: string;
  ancestors: ContextNode[];     // root → parent chain
  siblings: ContextNode[];      // alternative branches user explored
  dialogueHistory: DialogueTurn[];
  tokenEstimate: number;
}

function compileContext(
  graph: SemanticGraph,
  targetNodeId: string,
  tokenBudget: number
): CompiledContext
```

Every generation call (answer, dialogue, plan, synthesis) goes through this compiler. The generation layer never touches the graph directly.

---

## Problem 4: The Generation Layer Doesn't Scale

The plan adds `generateDialogueTurn()` to the `GenerationProvider` interface. But look at how the interface grows:

```
v1:  generatePathQuestions, generateAnswer, generateBranches, generateModelPlan, generateUnifiedPlan
v2:  + generateDialogueTurn, + refinePlanSection, + synthesizePlans
```

Each method has its own prompt construction, its own response parsing, its own streaming behavior. This is the wrong abstraction.

**Rewrite approach: Separate prompt compilation from execution**

```
Prompt Layer:  buildPrompt(type, context) → StructuredPrompt
Execution Layer:  provider.generate(prompt) → AsyncIterableIterator<string>
Parsing Layer:  parseResponse(raw, schema) → TypedResult
```

The `GenerationProvider` interface should have ONE method: `generate(prompt: string, options: StreamOptions)`. Everything else — prompt construction, response parsing, quality gates, retries — lives in a middleware pipeline around it.

---

## Problem 5: AtlasCard Is Becoming a God Component

The plan adds 4 distinct rendering modes to AtlasCard:
1. **Exploration mode** — question + answer + branch buttons
2. **Dialogue mode** — scrollable chat thread + input + suggested responses
3. **Model plan mode** — sections + confidence + refine + lock
4. **Unified plan mode** — conflict resolutions + editable sections + export

Each mode has completely different interaction patterns, state management, and layout. AtlasCard is already ~300 lines; this will push it past 800.

**Rewrite approach: Node type registry with composition**

```typescript
// src/components/nodes/registry.ts
const NODE_RENDERERS: Record<AtlasNodeType, React.FC<NodeProps>> = {
  'exploration': ExplorationNode,
  'dialogue': DialogueNode,
  'model-plan': PlanNode,
  'unified-plan': SynthesisNode,
};
```

Each node type is a self-contained component. They share a common shell (card border, path badge, persona indicator) but own their content, actions, and state.

---

## Problem 6: The Type System Is Scattered

Currently types live in:
- `src/store/atlasStore.ts` — AtlasNodeData, Session, NodeState, UiMode
- `src/generation/mockGenerator.ts` — PathType, AnswerResult, GenerationProvider, PathQuestionResult
- `src/generation/personas.ts` — PersonaId, Persona

The plan adds more locations:
- `src/types/plan.ts` — PlanSection, ModelPlan, UnifiedPlan, ConflictResolution
- `src/store/atlasStore.ts` — DialogueTurn, Workspace (types mixed into store file)

**Rewrite approach: Single domain types package**

```
src/types/
  graph.ts      — SemanticNode, SemanticEdge, NodeType, PathType
  dialogue.ts   — DialogueTurn, DialecticMode, DialogueState
  plan.ts       — PlanSection, ModelPlan, UnifiedPlan, ConflictResolution
  session.ts    — Workspace, Session, ChallengeDepth
  generation.ts — GenerationProvider, PromptConfig, StreamOptions
  persona.ts    — PersonaId, Persona
```

All with Zod schemas for runtime validation (as the v0 spec correctly proposes).

---

## Problem 7: Persistence Is Deferred Too Late

The plan defers IndexedDB persistence to Phase 4. But by then you've built:
- Multi-turn dialogues (10+ turns per node, stored in node data)
- Structured plans with sections
- Cross-plan synthesis with conflict resolution

All on `chrome.storage.local` (10MB limit) or localStorage. A single workspace with 3 explorations, each 20 nodes deep with 5-turn dialogues, could easily exceed these limits.

**Rewrite approach: Persistence-first**

Phase 0 of a rewrite should establish the persistence layer. The v0 spec's `PersistedStoreSchema` with Zod validation is the right starting point. IndexedDB with a debounced save (the plan's own suggestion) should be the foundation everything else builds on.

---

## Problem 8: No Testing Strategy

The plan's "verification" is manual: "Start app → enter topic → click Deep Dialogue → have 3+ turn conversation." No unit tests, no integration tests, no snapshot tests.

For a rewrite, the biggest win is making the semantic core testable without React:

```typescript
// This should work in Node.js with no browser
const graph = new SemanticGraph();
const root = graph.addNode({ type: 'exploration', question: 'How to fix remote work?' });
const branch = graph.addNode({ type: 'exploration', parentId: root.id, ... });
const context = compileContext(graph, branch.id, 4000);
expect(context.ancestors).toHaveLength(1);
expect(context.ancestors[0].content).toContain('remote work');
```

The v2 spec explicitly calls this out: "Build a suite of unit tests that can generate, branch, and traverse a mock graph entirely in the CLI/Node.js environment."

---

## Problem 9: The v0 Spec Is Actually Better Designed

The v0 spec (`unified-planning-surface-v0.md`) has several design decisions the implementation plan loses:

1. **Promotion system** — users manually promote branches before plan generation (user agency, evidence-based)
2. **Structured plan sections** — `goals`, `assumptions`, `strategy`, `milestones`, `risks`, `nextActions` as distinct arrays
3. **Lane-aware architecture** — nodes belong to lanes, not free-floating
4. **Minimum evidence gates** — synthesis requires >=3 lane plans
5. **Schema validation** — Zod on every persistence boundary
6. **Challenge depth** — `gentle | balanced | intense` as a session-level dial

The implementation plan reinvents some of these less rigorously (e.g., confidence levels instead of the promotion system, freeform plan sections instead of structured arrays).

---

## Recommended Rewrite Architecture (If Starting Fresh)

### Layer 1: Domain Core (no React, no browser APIs)
```
src/core/
  graph/          — SemanticGraph class, node/edge CRUD, BFS/traversal
  context/        — ContextCompiler, token budgeting, topological formatting
  types/          — All Zod schemas and TypeScript types
  validation/     — Quality gates, schema validation
```

### Layer 2: Generation Pipeline
```
src/generation/
  providers/      — GeminiProvider, MockProvider (single `generate` method each)
  prompts/        — Prompt builders per task type (exploration, dialogue, plan, synthesis)
  middleware/     — Retry, fallback, quality gate, streaming adapter
  pipeline.ts     — Orchestrates: compile context → build prompt → execute → parse → validate
```

### Layer 3: State Management
```
src/stores/
  semantic.ts     — Graph data (nodes, edges, dialogues, plans) — could be CRDT-backed
  view.ts         — Positions, collapsed, selection, streaming display
  session.ts      — Workspace, active exploration, preferences
```

### Layer 4: UI Components
```
src/components/
  nodes/          — ExplorationNode, DialogueNode, PlanNode, SynthesisNode
  edges/          — AtlasConnector (largely unchanged)
  panels/         — WorkspaceNav, PersonaPicker, PlanPanel
  overlays/       — ConversationCompass, Toolbar, TopicInput
  shared/         — PersonaBadge, ConfidenceIndicator, MarkdownRenderer
```

### Layer 5: Persistence
```
src/persistence/
  indexedDB.ts    — Read/write with Zod validation
  migration.ts    — Schema version upgrades
  export.ts       — Markdown/JSON export
```

### Key Differences from the Current Plan
1. **Context compiler exists from day 1** — every LLM call benefits
2. **Semantic/view split from day 1** — no monolithic store to refactor later
3. **Single-method generation providers** — prompt construction is separate
4. **Node type registry** — no god component
5. **Zod validation on all boundaries** — runtime safety
6. **Testable without browser** — core logic has no React dependency
7. **IndexedDB from day 1** — no storage limit surprises

---

## What the Current Plan Gets Right

To be fair, the plan gets several things right:
- **Phased delivery** — each phase is independently valuable
- **Streaming-first** — dialogue uses `callGeminiStream`
- **Dialectic modes** — 4 modes (socratic, devil's advocate, steelman, collaborative) is thoughtful
- **Suggested responses** — reducing user friction in dialogue
- **Turn type classification** — metadata on dialogue turns aids synthesis
- **Persona-driven prompts** — the persona system is well-designed
- **Quality gates** — carried forward from v1

The plan is a reasonable incremental path. The question is whether the structural debt it accumulates makes a future rewrite harder or easier.

---

## Summary: Top 5 Changes for a Rewrite

| # | Issue | Current Plan | Rewrite Approach |
|---|-------|-------------|-----------------|
| 1 | God store | Keep adding to `atlasStore.ts` | Split: semantic / view / session / generation |
| 2 | Context starvation | Not addressed | Graph-aware context compiler from day 1 |
| 3 | Generation scaling | One method per task type | Single `generate()` + prompt/parse middleware |
| 4 | God component | AtlasCard handles all node types | Node type registry with composition |
| 5 | Persistence timing | IndexedDB in Phase 4 | IndexedDB + Zod validation in Phase 0 |
