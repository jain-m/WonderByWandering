# WonderByWandering v2.0: Architectural Rewrite Vision

## 1. Executive Summary

### Problem with the Current Prototype (v1.0)
While v1.0 successfully proves the interaction model of a "Unified Brainstorming & Planning Surface," its architecture tightly couples the **Visual Layer** (React Flow coordinates, UI state) with the **Semantic Layer** (LLM content, agent provenance, graph relationships). Storing everything inside a single Zustand slice bounded to React Flow's `Node` type creates several architectural bottlenecks:
1.  **Context Starvation**: The LLM only "sees" its immediate parent. It lacks the ability to traverse the graph and understand the broader topology of the user's exploration.
2.  **Rigid State Management**: Serializing visual state (x/y coordinates) alongside deep semantic data (LLM generations) into `chrome.storage` prevents robust versioning, multi-device sync, and headless (CLI/API) execution.
3.  **Monolithic Generation**: API calls and prompt strings are hardcoded into the frontend, making it difficult to introduce complex agentic loops (e.g., an agent that searches the web before answering) or swap providers efficiently.

### Solution (The v2.0 Rewrite)
**WonderByWandering v2.0** re-architects the system from the ground up using a **Decoupled Graph Architecture** and an **Agent Middleware Pipeline**. 

**Key Pillars for the Rewrite:**
*   **Semantic / View Decoupling**: A pure data layer (Semantic Graph) representing the knowledge, and a reactive presentation layer (View Graph) representing the UI.
*   **Graph-Aware Context Compiler**: An algorithm that traverses the semantic graph to build token-optimized, topologically aware prompts for the LLMs.
*   **Pluggable Agent Middleware**: Moving from "hardcoded prompts" to a middleware pattern where agents (Socrates, Planner) can define their own context requirements and tool access.
*   **Local-First CRDTs**: Replacing raw JSON dumps with Conflict-Free Replicated Data Types (CRDTs) to enable infinite undo/redo, real-time collaboration, and safe offline execution.

---

## 2. Theory-First Feature Breakdown

### Feature A: Semantic & View Decoupling
Separate *what the data means* from *where it is drawn*.

#### 1. Schema Definition (TypeScript/Zod)
```typescript
import { z } from 'zod';

// --- 1. The Semantic Graph (Pure Knowledge) ---
export const AgentProvenanceSchema = z.object({
  agentId: z.enum(['gemini', 'claude', 'socratic', 'planner']),
  model: z.string(),
  generationMs: z.number(),
});

export const SemanticNodeSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['root', 'exploration', 'model-plan', 'unified-plan']),
  content: z.object({
    question: z.string(),
    summary: z.string().optional(),
    bullets: z.array(z.string()).optional(),
  }),
  provenance: AgentProvenanceSchema.optional(),
  parentId: z.string().uuid().nullable(), // strict tree/DAG relationship
});

// --- 2. The View Graph (Pure Presentation) ---
export const ViewNodeSchema = z.object({
  semanticId: z.string().uuid(), // Foreign key to Semantic Node
  position: z.object({ x: z.number(), y: z.number() }),
  uiState: z.enum(['idle', 'loading', 'error', 'resolved', 'stale']),
  isCollapsed: z.boolean().default(false),
});
```

#### 2. Algorithm (State Hydration)
1.  **Backend/Local DB** loads the `SemanticGraph`.
2.  **View Model** runs a projection function: mapping `SemanticNode`s to React Flow `Node`s. If a `ViewNode` lacks position data (e.g., generated headlessly), an auto-layout engine (like Dagre) calculates initial `x/y` coordinates.
3.  **UI Updates**: Dragging a node only updates the `ViewNode` store. Generating text updates the `SemanticNode` store, which reactively triggers a View projection.

#### 3. Usage Example
**Command (Headless API):**
```typescript
// We can generate plans without rendering the UI
const semanticGraph = new SemanticGraph();
const newPlan = await GraphEngine.generateNode({
  parentId: 'node-123',
  agentId: 'claude',
  type: 'model-plan'
});
semanticGraph.add(newPlan); // View updates automatically if running
```

#### 4. Implementation Notes
*   Use **Yjs** or **Automerge** for the Semantic Graph to get infinite undo/redo and local-first sync for free.
*   Zustand remains, but split into `useSemanticStore` and `useViewStore`.

---

### Feature B: Graph-Aware Context Compiler
LLMs currently only see `sourceText` + `parentQuestion`. To synthesize effectively, agents need a spatial understanding of the conversation tree.

#### 1. Schema Definition
```typescript
export const CompiledContextSchema = z.object({
  systemPrompt: z.string(),
  topologicalContext: z.array(z.object({
    distanceFromTarget: z.number(),
    role: z.enum(['ancestor', 'sibling', 'cousin']),
    content: z.string()
  })),
  tokenEstimate: z.number()
});
```

#### 2. Algorithm
1.  **Target Selection**: User triggers generation on Node `X`.
2.  **Graph Traversal (Breadth-First)**:
    *   Walk *up* to root (Ancestors: highest priority).
    *   Walk *sideways* to siblings (Alternative explorations: medium priority).
3.  **Token Budgeting**: Assign a max token budget (e.g., 4000). Pack ancestors first. If budget allows, pack siblings.
4.  **Formatting**: Serialize the collected nodes into a markdown structure that explicitly tells the LLM the topological relationship (e.g., "The user previously rejected this sibling idea...").

#### 3. Usage Example
**Output provided to the LLM (Prompt injection):**
```text
[GRAPH CONTEXT]
- Ancestor (Root): "How do we fix remote work?"
- Parent: "What if we eliminated asynchronous chat?"
- Sibling Idea (Rejected): "Ban Slack."
- Current Node: "Move entirely to voice notes."

TASK: Provide a Socratic challenge to the Current Node, knowing they already explored and rejected the Sibling Idea.
```

#### 4. Implementation Notes
*   Requires a lightweight graph traversal library (e.g., `graphology`).
*   This moves logic out of React components into a dedicated `ContextCompiler` service.

---

## 3. Progressive Elaboration: The Synthesis Pipeline

In v1.0, synthesis was a simple string concatenation of all plans passed to a zero-shot prompt. In a robust architecture, Synthesis is a **Map-Reduce pipeline**.

### Concept: Map-Reduce Synthesis
When graphs get massive, combining 10 distinct model plans into one prompt exceeds context windows and degrades LLM reasoning.

### State Expansion: The Pipeline
1.  **Map Phase (Conflict Extraction)**:
    *   The engine pairs model plans (e.g., Plan A vs Plan B) and asks a sub-agent to extract *only* the contradictions and synergies.
    *   *State Transition*: `synthesis:mapping`
2.  **Reduce Phase (Resolution)**:
    *   The Planner Agent takes the extracted conflicts and makes executive decisions on trade-offs.
    *   *State Transition*: `synthesis:reducing`
3.  **Formatting Phase**:
    *   The final strategy is structured into the Master Plan format.
    *   *State Transition*: `synthesis:formatting -> resolved`

### Deep Detail: Decay & Staleness Propagation
Because Synthesis relies on upstream plans, we must track **Dependency Staleness**.
*   If a user edits the text of `Exploration Node 2`.
*   The system traverses down. `Model Plan B` (child of Node 2) is marked `uiState: 'stale'`.
*   The system traverses down. `Unified Master Plan` (derived from Plan B) is marked `uiState: 'stale'`.
*   The UI renders a "Recalculate" badge on stale nodes.

---

## 4. Architecture & Data Flow (v2.0)

```text
                        [ REACT FLOW UI ]
                               | (Subscribes to View, Dispatches Intent)
                               v
+-------------------------------------------------------------+
|                     INTENT DISPATCHER                       |
| (e.g., "Create Plan", "Move Node", "Synthesize", "Undo")    |
+-------------------------------------------------------------+
          | (UI Intent)                     | (Semantic Intent)
          v                                 v
+--------------------+            +---------------------------+
| VIEW STORE         |            | SEMANTIC STORE (CRDT/Yjs) |
| (x,y, collapsed,   | <--------- | (Nodes, Edges, Provenance)|
|  selection state)  | Projection |                           |
+--------------------+            +---------------------------+
                                            |
                                            v
                                  +---------------------------+
                                  | GRAPH CONTEXT COMPILER    |
                                  | (Traverses DAG, budgets   |
                                  |  tokens, formats strings) |
                                  +---------------------------+
                                            |
                                            v
                                  +---------------------------+
                                  | AGENT MIDDLEWARE PIPELINE |
                                  | (Socrates, Planner, etc.) |
                                  +---------------------------+
                                            |
                                            v
                                  [ EXTERNAL LLM APIs ]
```

---

## 5. Edge Cases & Error Handling Anticipated

| Scenario | Anticipated Issue | Architectural Recovery Strategy (v2.0) |
| :--- | :--- | :--- |
| **Context Window Overflow** | Graph grows too large for the LLM to process during synthesis. | **Graph Pruning Algorithm**: The Context Compiler uses TF-IDF or vector embeddings to semantically score siblings and drop nodes with lowest relevance to the current execution path. |
| **Multi-Agent Race Conditions** | User clicks "Generate" on two different branches simultaneously. | **CRDT Auto-merging**: Because the Semantic Store uses Yjs, concurrent generations append safely to the graph history without locking the UI or causing race condition overwrites. |
| **LLM Provider Outage** | Gemini goes down while Claude is up. | **Middleware Fallback**: The Agent Pipeline is decoupled. If `gemini-pro` fails, the middleware gracefully downgrades to `claude-haiku` while appending a "Provider Fallback" badge to the node's provenance schema. |
| **Stale Rule Cascades** | Editing the root node marks the entire 500-node graph as stale. | **Semantic Diffing**: Instead of blind cascade, the system runs a fast LLM evaluation (`diff-agent`): "Did this edit fundamentally change the premise?" If No, halt the stale cascade. |

---

## 6. Implementation Roadmap (Rewrite Phasing)

### Phase 1: The Headless Semantic Core
*   **Action**: Implement `SemanticGraph`, `SemanticNode`, and `AgentProvenance` using Zod and standard TypeScript classes (no React).
*   **Validation**: Build a suite of unit tests that can generate, branch, and traverse a mock graph entirely in the CLI/Node.js environment.

### Phase 2: View Projection & UI Binding
*   **Action**: Implement the `ViewStore`. Write the projection engine that continuously maps the `SemanticGraph` to React Flow's required `Node[]` and `Edge[]` arrays.
*   **Validation**: The UI renders correctly. Dragging nodes updates the ViewStore without touching the SemanticStore.

### Phase 3: Context Compiler & Middleware
*   **Action**: Build the traversal algorithms. Abstract the LLM calls into the `Agent Middleware` pattern, migrating the hardcoded personas into injectable modules.
*   **Validation**: LLM logs show dynamically generated context strings containing ancestor and sibling data, respecting token limits.

### Phase 4: Advanced Sync & State
*   **Action**: Wrap the `SemanticGraph` in a Yjs document. Implement the Map-Reduce synthesis engine. Implement the Staleness Dependency graph.

---

## 7. Comparison Tables

### Architectural Shift: v1.0 (Current) vs. v2.0 (Proposed)

| Architectural Vector | v1.0 (Prototype) | v2.0 (Rewrite Vision) | Why it matters |
| :--- | :--- | :--- | :--- |
| **State Management** | Monolithic (Zustand + React Flow) | Decoupled (Semantic DB + View Store) | Enables headless execution, graph analysis, and clean testing. |
| **Prompt Context** | Flat (Parent text only) | Topological (Graph-Aware Traversal) | Agents understand *why* you are asking, based on paths you abandoned. |
| **Persistence** | Complete JSON Dump (`chrome.storage`) | Event-Sourced / CRDT (Yjs) | Enables infinite undo, robust version control, and multi-player. |
| **Synthesis Logic** | Zero-Shot String Concatenation | Map-Reduce Conflict Resolution Pipeline | Scales to massive graphs without hallucinations or token overflow. |
| **Agent Integration**| Hardcoded prompt strings | Middleware Pipeline | Easy to add agents with tools (e.g., Web Search Agent). |

### State Handling: Monolithic vs. Decoupled

| Metric | Monolithic (React Flow State) | Decoupled (Semantic + View) |
| :--- | :--- | :--- |
| **UI Performance** | High (React Flow is optimized) | **Highest** (UI updates skip LLM data diffing) |
| **Data Integrity** | Low (Dragging a node modifies the 'truth' object) | **High** (Visuals cannot corrupt semantic data) |
| **Extensibility** | Poor (Tied to React ecosystem) | **Excellent** (Can build a CLI interface on the same core logic) |