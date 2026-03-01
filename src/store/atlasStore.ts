/**
 * Atlas Store — Zustand state management for Knowledge Atlas
 * E3-2: Set up Zustand store
 */

import { create } from 'zustand';
import {
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesChange,
  applyNodeChanges,
  applyEdgeChanges,
} from '@xyflow/react';
import type { PathType, AnswerResult } from '../generation/mockGenerator';

// ============================================================
// Types
// ============================================================

export type NodeState = 'idle' | 'loading' | 'error' | 'resolved';
export type UiMode = 'compass' | 'exploring';
export type AtlasNodeType = 'exploration' | 'model-plan' | 'unified-plan';

export interface Session {
  sessionId: string;
  sourceText: string;
  coreQuestion: string;
  pathSuggestions: string[];
  demoMode: boolean;
  createdAt: number;
  personaId?: string;
}

export interface AtlasNodeData {
  question: string;
  context?: string;
  answer?: AnswerResult;
  pathType: PathType;
  sourceText: string;
  isNew?: boolean; // for spawn animation
  spawnIndex?: number; // sibling index for stagger animation
  nodeType?: AtlasNodeType;
  personaId?: string;
  [key: string]: unknown; // React Flow requires this
}

// ============================================================
// Store Interface
// ============================================================

interface AtlasState {
  // Data
  nodes: Node<AtlasNodeData>[];
  edges: Edge[];
  session: Session | null;

  // UI state
  activeNodeId: string | null;
  uiMode: UiMode;
  answerVisibility: Record<string, boolean>;
  nodeStates: Record<string, NodeState>;
  streamingText: Record<string, string>;
  collapsedBranches: Record<string, { hiddenNodeIds: string[]; hiddenEdgeIds: string[] }>;

  // Actions
  addNode: (node: Node<AtlasNodeData>) => void;
  addNodes: (nodes: Node<AtlasNodeData>[]) => void;
  addEdge: (edge: Edge) => void;
  addEdges: (edges: Edge[]) => void;
  updateNodeData: (nodeId: string, data: Partial<AtlasNodeData>) => void;
  setActiveNode: (id: string | null) => void;
  toggleAnswer: (nodeId: string) => void;
  setNodeState: (nodeId: string, state: NodeState) => void;
  setUiMode: (mode: UiMode) => void;
  setSession: (session: Session) => void;
  loadSession: (sessionId: string) => Promise<void>;
  collapseBranch: (nodeId: string) => void;
  expandBranch: (nodeId: string) => void;
  appendStreamingText: (nodeId: string, delta: string) => void;
  clearStreamingText: (nodeId: string) => void;
  resetCanvas: () => void;

  // React Flow callbacks
  onNodesChange: OnNodesChange<Node<AtlasNodeData>>;
  onEdgesChange: OnEdgesChange;
}

// ============================================================
// Initial State
// ============================================================

const initialState = {
  nodes: [] as Node<AtlasNodeData>[],
  edges: [] as Edge[],
  session: null as Session | null,
  activeNodeId: null as string | null,
  uiMode: 'compass' as UiMode,
  answerVisibility: {} as Record<string, boolean>,
  nodeStates: {} as Record<string, NodeState>,
  streamingText: {} as Record<string, string>,
  collapsedBranches: {} as Record<string, { hiddenNodeIds: string[]; hiddenEdgeIds: string[] }>,
};

// ============================================================
// Store
// ============================================================

export const useAtlasStore = create<AtlasState>()((set, get) => ({
  ...initialState,

  // --- Node/Edge mutations ---

  addNode: (node) =>
    set((state) => ({ nodes: [...state.nodes, node] })),

  addNodes: (newNodes) =>
    set((state) => ({ nodes: [...state.nodes, ...newNodes] })),

  addEdge: (edge) =>
    set((state) => ({ edges: [...state.edges, edge] })),

  addEdges: (newEdges) =>
    set((state) => ({ edges: [...state.edges, ...newEdges] })),

  updateNodeData: (nodeId, data) =>
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n
      ),
    })),

  // --- UI state ---

  setActiveNode: (id) => set({ activeNodeId: id }),

  toggleAnswer: (nodeId) =>
    set((state) => ({
      answerVisibility: {
        ...state.answerVisibility,
        [nodeId]: !state.answerVisibility[nodeId],
      },
    })),

  setNodeState: (nodeId, nodeState) =>
    set((state) => ({
      nodeStates: {
        ...state.nodeStates,
        [nodeId]: nodeState,
      },
    })),

  setUiMode: (mode) => set({ uiMode: mode }),

  // --- Session ---

  setSession: (session) => set({ session }),

  loadSession: async (sessionId) => {
    const key = `session_${sessionId}`;

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise<void>((resolve) => {
        chrome.storage.local.get([key], (result: Record<string, Session>) => {
          const data = result[key];
          if (data) {
            set({ session: data });
          }
          resolve();
        });
      });
    }
  },

  // --- Streaming ---

  appendStreamingText: (nodeId, delta) =>
    set((state) => ({
      streamingText: {
        ...state.streamingText,
        [nodeId]: (state.streamingText[nodeId] || '') + delta,
      },
    })),

  clearStreamingText: (nodeId) =>
    set((state) => {
      const { [nodeId]: _, ...rest } = state.streamingText;
      return { streamingText: rest };
    }),

  // --- Collapse / Expand Branch ---

  collapseBranch: (nodeId) => {
    const state = get();

    // BFS to find all descendant node IDs
    const descendants = new Set<string>();
    const queue = [nodeId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const childEdges = state.edges.filter((e) => e.source === current);
      for (const edge of childEdges) {
        if (!descendants.has(edge.target)) {
          descendants.add(edge.target);
          queue.push(edge.target);
        }
      }
    }

    if (descendants.size === 0) return; // leaf node, nothing to collapse

    const hiddenNodeIds = [...descendants];
    const hiddenEdgeIds = state.edges
      .filter((e) => descendants.has(e.source) || descendants.has(e.target))
      .map((e) => e.id);

    set({
      collapsedBranches: {
        ...state.collapsedBranches,
        [nodeId]: { hiddenNodeIds, hiddenEdgeIds },
      },
      nodes: state.nodes.map((n) =>
        descendants.has(n.id) ? { ...n, hidden: true } : n
      ),
      edges: state.edges.map((e) =>
        hiddenEdgeIds.includes(e.id) ? { ...e, hidden: true } : e
      ),
    });
  },

  expandBranch: (nodeId) => {
    const state = get();
    const collapsed = state.collapsedBranches[nodeId];
    if (!collapsed) return;

    const hiddenSet = new Set(collapsed.hiddenNodeIds);
    const hiddenEdgeSet = new Set(collapsed.hiddenEdgeIds);

    const { [nodeId]: _, ...remainingCollapsed } = state.collapsedBranches;

    set({
      collapsedBranches: remainingCollapsed,
      nodes: state.nodes.map((n) =>
        hiddenSet.has(n.id) ? { ...n, hidden: false } : n
      ),
      edges: state.edges.map((e) =>
        hiddenEdgeSet.has(e.id) ? { ...e, hidden: false } : e
      ),
    });
  },

  // --- Reset ---

  resetCanvas: () =>
    set({
      ...initialState,
      session: get().session, // preserve session on reset
    }),

  // --- React Flow controlled callbacks ---

  onNodesChange: (changes) =>
    set((state) => ({
      nodes: applyNodeChanges(changes, state.nodes),
    })),

  onEdgesChange: (changes) =>
    set((state) => ({
      edges: applyEdgeChanges(changes, state.edges),
    })),
}));
