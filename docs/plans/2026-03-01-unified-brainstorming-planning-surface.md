# Plan: Unified Brainstorming & Planning Surface

## Context

WonderByWandering is a React 19 + TypeScript + Vite app with React Flow canvas, Zustand state, and Gemini API integration. It currently offers single-model, single-shot exploration (6 paths → questions → answers → branches). The codebase already has forward-looking infrastructure: `PersonaId` (5 personas), `AtlasNodeType` (`exploration | model-plan | unified-plan`), `GenerationProvider` with `generateModelPlan`/`generateUnifiedPlan` stubs, and basic plan node rendering in AtlasCard.

**Goal:** Transform this into a unified brainstorming/planning surface where users can have deep Socratic explorations with AI agents, convert explorations into model-specific plans, and synthesize multiple plans into a comprehensive unified plan.

**Decisions:**
- Web app only (drop Chrome extension support)
- Lightweight backend proxy for future multi-model API access
- MVP: Full pipeline (explore → Socratic dialogue → plan → synthesize) with Gemini only

---

## Phase 1: Deep Socratic Dialogue System

**What:** Replace the single-shot "Show Answer" interaction with true multi-turn Socratic dialogue where the agent challenges the user's thinking.

### 1.1 Add dialogue data model to store

**File:** `src/store/atlasStore.ts`

Add types:
```typescript
export interface DialogueTurn {
  role: 'user' | 'model';
  content: string;
  timestamp: number;
  turnType?: 'challenge' | 'pushback' | 'reframe' | 'probe' | 'concede' | 'synthesize';
}

// Extend AtlasNodeData:
dialogue?: DialogueTurn[];
dialogueState?: 'idle' | 'awaiting-user' | 'model-thinking' | 'concluded';
```

Add store actions: `addDialogueTurn`, `setDialogueState`, `concludeDialogue`.

### 1.2 Create dialectic prompt system

**New file:** `src/generation/dialecticPrompts.ts`

Prompt templates that force adversarial/challenging behavior:
- `buildDialogueTurnPrompt(history, context)` — constructs multi-turn prompt with full history
- 4 dialectic modes: `socratic` (question-only), `devils-advocate` (argue opposite), `steelman` (strengthen then attack strongest version), `collaborative` (build together with pushback)
- Output format: model response + 2-3 suggested user responses + turn type classification
- Key rule: agent must never simply agree; it must find a weakness, assumption, or blind spot first

### 1.3 Add `generateDialogueTurn` to GenerationProvider

**File:** `src/generation/mockGenerator.ts` (interface + mock implementation)
**File:** `src/generation/geminiGenerator.ts` (Gemini implementation)

```typescript
generateDialogueTurn(
  history: DialogueTurn[],
  context: { sourceText, pathType, explorationDepth, dialecticMode }
): Promise<{
  modelResponse: string;
  suggestedUserPrompts: string[];
  turnType: string;
  shouldConclude: boolean;
}>
```

Uses streaming via `callGeminiStream` for real-time response display.

### 1.4 Build DialogueThread component

**New file:** `src/components/DialogueThread/DialogueThread.tsx`

Rendered inside AtlasCard when dialogue mode is active:
- Scrollable chat thread with model/user message styling
- Turn-type badges (challenge, pushback, concede, etc.)
- Streaming text display for model responses
- 2-3 suggested response buttons (from `suggestedUserPrompts`)
- Free-text input for custom responses
- "Conclude & Summarize" button — ends dialogue, generates a synthesis `AnswerResult`

### 1.5 Modify AtlasCard for dual interaction modes

**File:** `src/components/AtlasCard/AtlasCard.tsx`

Replace single "Show Answer" button with two options:
- **"Quick Explore"** — current behavior (single-shot answer)
- **"Deep Dialogue"** — activates multi-turn Socratic dialogue

After dialogue concludes, the same branch/plan footer appears.

### 1.6 Remove Chrome extension code

**Delete/modify:** `manifest.json`, `background.js`, `options.html`, `options.js`, `canvas.html`, `canvas-loader.js`
**Modify:** `src/App.tsx` — remove `chrome.storage` session loading, simplify to web-only entry
**Modify:** `src/store/atlasStore.ts` — remove `chrome.storage` in `loadSession`
**Modify:** `src/generation/geminiGenerator.ts` — remove chrome.storage API key path
**Modify:** `vite.config.ts` — remove rollup single-bundle config, remove web_accessible_resources

---

## Phase 2: Exploration → Plan Pipeline

**What:** Convert completed explorations (both quick-explore and dialogue trees) into structured, model-specific plans.

### 2.1 Define plan data types

**New file:** `src/types/plan.ts`

```typescript
export interface PlanSection {
  title: string;        // "Vision", "Goals", "Risks", "Action Steps"
  content: string;      // markdown
  confidence: 'high' | 'medium' | 'low';
  sourceNodeIds: string[];
}

export interface ModelPlan {
  id: string;
  personaId: PersonaId;
  title: string;
  createdAt: number;
  explorationNodeIds: string[];
  sections: PlanSection[];
  rawMarkdown: string;
  status: 'draft' | 'refined' | 'locked';
}
```

### 2.2 Build exploration content collector

**New file:** `src/generation/planPipeline.ts`

`collectExplorationContent(rootNodeId)` — BFS from root, collecting all node data including dialogue histories, answers, and contexts. Returns structured `ExplorationSummary` that captures:
- Key insights discovered
- Challenges raised and how they were resolved
- Open questions remaining
- User's stated preferences/positions

### 2.3 Enhance plan generation prompts

**File:** `src/generation/prompts.ts`

Enhance existing `buildModelPlanPrompt` to:
- Accept full `ExplorationSummary` (not just single node content)
- Output structured sections (Vision, Goals, Key Decisions, Action Steps, Risks, Open Questions)
- Produce confidence ratings per section based on how thoroughly the exploration covered that area
- Preserve the persona's perspective and voice

### 2.4 Improve plan node rendering

**File:** `src/components/AtlasCard/AtlasCard.tsx`

When `nodeType === 'model-plan'`:
- Show persona badge prominently
- Render plan sections with collapsible headers
- Show confidence indicators (colored dots: green/yellow/red)
- Add "Refine Section" button per section (sends section back to model for improvement)
- Add "Lock Plan" button to finalize

### 2.5 Improve "Create Plan" flow

**File:** `src/components/AtlasCard/AtlasCard.tsx` — `handleCreatePlan`

Currently only uses single node content. Enhance to:
- Collect all exploration content from the entire tree (using `collectExplorationContent`)
- Show a brief confirmation: "Create plan from N explored nodes?"
- Generate plan with streaming display
- Position plan node adjacent to the exploration root (not just the clicked node)

---

## Phase 3: Plan Synthesis (Meta-Planning)

**What:** Synthesize 2+ model-specific plans into a comprehensive unified plan.

### 3.1 Build synthesis engine

**New file:** `src/generation/synthesis.ts`

```typescript
synthesizePlans(plans: ModelPlan[], userPreferences?: {
  prioritizePersona?: PersonaId;
  focusAreas?: string[];
  conflictStrategy: 'merge' | 'best-of' | 'user-decides';
}): Promise<UnifiedPlan>
```

Pipeline:
1. **Align** sections across plans (map "Goals" from plan A to "Objectives" from plan B)
2. **Detect conflicts** where plans recommend different approaches
3. **Synthesize** using the `planner` persona — feed aligned sections + conflicts to Gemini
4. **Parse** result into `UnifiedPlan` with `ConflictResolution[]`

### 3.2 Create synthesis prompt templates

**New file:** `src/generation/synthesisPrompts.ts`

Prompt for the `planner` persona that:
- Identifies areas of agreement (high confidence)
- Highlights conflicts with both positions stated clearly
- Makes a decision on each conflict with rationale
- Adds critical elements that ALL input plans missed
- Outputs structured plan sections with confidence levels

### 3.3 Add UnifiedPlan type and store state

**File:** `src/types/plan.ts`

```typescript
export interface ConflictResolution {
  description: string;
  positions: { planId: string; personaId: PersonaId; stance: string }[];
  resolution: string;
  rationale: string;
}

export interface UnifiedPlan {
  id: string;
  title: string;
  createdAt: number;
  inputPlanIds: string[];
  sections: PlanSection[];
  conflicts: ConflictResolution[];
  rawMarkdown: string;
  status: 'draft' | 'refined' | 'final';
}
```

**File:** `src/store/atlasStore.ts`

Add: `modelPlans: ModelPlan[]`, `unifiedPlan: UnifiedPlan | null`, and actions to manage them.

### 3.4 Add "Synthesize Plans" to Toolbar

**File:** `src/components/Toolbar/Toolbar.tsx`

New button "Synthesize Plans" — active when 2+ model-plan nodes exist on canvas. Triggers synthesis pipeline, creates a unified-plan node connected to all source plan nodes.

### 3.5 Unified plan node rendering

**File:** `src/components/AtlasCard/AtlasCard.tsx`

When `nodeType === 'unified-plan'`:
- Golden/special border (CSS already has `.cardUnifiedPlan`)
- Show all conflict resolutions with expandable detail
- Editable sections
- "Finalize" button to lock the plan
- Export to markdown button

---

## Phase 4: Multi-Exploration Workspace

**What:** Support multiple explorations per topic, each potentially with a different persona, feeding into the plan pipeline.

### 4.1 Workspace data model

**File:** `src/store/atlasStore.ts`

```typescript
export interface Workspace {
  id: string;
  topic: string;
  createdAt: number;
  explorations: { id: string; personaId: PersonaId; rootNodeId: string }[];
  modelPlans: ModelPlan[];
  unifiedPlan?: UnifiedPlan;
}
```

Add workspace management actions: `createWorkspace`, `addExploration`, `switchExploration`.

### 4.2 Multi-exploration canvas

**File:** `src/App.tsx`

Support showing multiple exploration trees on the same canvas, color-coded by persona. Each exploration tree is spatially separated. Plan nodes connect to their source exploration tree.

### 4.3 Workspace navigation sidebar

**New file:** `src/components/WorkspaceNav/WorkspaceNav.tsx`

Left sidebar showing:
- Current topic
- List of explorations (color-coded by persona, showing depth/node count)
- List of model plans with status
- Unified plan status
- "New Exploration" button → persona picker
- "New Workspace" for starting a fresh topic

### 4.4 Persona picker for new explorations

**New file:** `src/components/PersonaPicker/PersonaPicker.tsx`

When starting a new exploration within a workspace:
- Show available personas with descriptions and exploration styles
- Currently all routed through Gemini API (personas are prompt-driven)
- Visually distinct cards for each persona (Gemini=blue, Claude=purple, GPT=green, Socratic=red)

### 4.5 Persistence with IndexedDB

**New file:** `src/store/indexedDBPersistence.ts`

Replace localStorage/chrome.storage with IndexedDB:
- Database: `wonder-atlas`
- Object stores: `workspaces`, `explorations`, `plans`
- Auto-save on state change (debounced 500ms, same pattern as current `persistence.ts`)
- Workspace listing on app startup

---

## Phase 5: Backend Proxy + True Multi-Model (Future)

**What:** Add lightweight API proxy and wire real Claude/OpenAI models.

### 5.1 Backend proxy

Options: Vite dev proxy + Cloudflare Worker for production, or Next.js API routes.

### 5.2 Provider registry

**New file:** `src/generation/providers/registry.ts`

Singleton that manages provider instances, API keys, and model selection.

### 5.3 Claude and OpenAI providers

Real implementations of `GenerationProvider` for Anthropic Messages API and OpenAI Chat Completions.

### 5.4 Settings UI

API key management panel for each provider.

---

## Key Files Reference

| Existing File | Changes |
|---|---|
| `src/store/atlasStore.ts` | Add dialogue types, plan state, workspace state |
| `src/generation/geminiGenerator.ts` | Add `generateDialogueTurn`, remove chrome.storage |
| `src/generation/mockGenerator.ts` | Add `generateDialogueTurn` to interface + mock |
| `src/generation/prompts.ts` | Enhance plan prompts, keep existing |
| `src/generation/index.ts` | Add `generateDialogueTurn` public function |
| `src/components/AtlasCard/AtlasCard.tsx` | Dual mode (quick/dialogue), improved plan rendering |
| `src/components/Toolbar/Toolbar.tsx` | Add synthesize button |
| `src/App.tsx` | Remove extension code, add sidebar layout |
| `src/generation/personas.ts` | Add `accentColor`, `dialecticStyle` to persona config |
| `vite.config.ts` | Simplify for web-only |

| New File | Purpose |
|---|---|
| `src/generation/dialecticPrompts.ts` | Socratic/adversarial prompt templates |
| `src/generation/planPipeline.ts` | Exploration → plan conversion |
| `src/generation/synthesis.ts` | Multi-plan synthesis engine |
| `src/generation/synthesisPrompts.ts` | Meta-planning prompts |
| `src/types/plan.ts` | Plan/UnifiedPlan/ConflictResolution types |
| `src/components/DialogueThread/DialogueThread.tsx` | Multi-turn chat within nodes |
| `src/components/WorkspaceNav/WorkspaceNav.tsx` | Left sidebar navigation |
| `src/components/PersonaPicker/PersonaPicker.tsx` | Persona selection UI |
| `src/store/indexedDBPersistence.ts` | IndexedDB persistence layer |

---

## Verification

After each phase, verify:

1. **Phase 1:** Start app → enter topic → select path → click "Deep Dialogue" on a node → have 3+ turn conversation where agent challenges thinking → conclude → see synthesis answer → branch from it
2. **Phase 2:** After exploration → click "Create Plan" → see structured plan node with sections → refine a section → lock plan
3. **Phase 3:** Create 2+ plans from different explorations → click "Synthesize Plans" → see unified plan with conflict resolutions
4. **Phase 4:** Create workspace → run 3 explorations with different personas → create plans from each → synthesize → navigate between explorations via sidebar
5. **Run:** `npm run dev` at each phase, `npm run build` should pass TypeScript checks
