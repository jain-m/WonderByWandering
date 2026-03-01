/**
 * AtlasCard — Custom React Flow Node Component
 * E3-3: Build AtlasCard custom React Flow node — the structural shell
 */

import React, { useCallback, useEffect, useMemo } from 'react';
import { Handle, Position, type NodeProps, type Node, type Edge } from '@xyflow/react';
import { useAtlasStore } from '../../store/atlasStore';
import type { AtlasNodeData } from '../../store/atlasStore';
import type { PathType, BranchType } from '../../generation/mockGenerator';
import { generateAnswer, generateBranches, generateModelPlan } from '../../generation';
import { startGeneration, markResolved, markError } from '../../utils/nodeStates';
import { DURATION } from '../../utils/motion';
import { PERSONAS } from '../../generation/personas';
import styles from './AtlasCard.module.css';
import '../AtlasConnector/AtlasConnector.css';

// ============================================================
// Path Type Color Mapping
// ============================================================

const PATH_COLORS: Record<PathType, string> = {
  clarify: 'var(--color-path-clarify)',
  'go-deeper': 'var(--color-path-go-deeper)',
  challenge: 'var(--color-path-challenge)',
  apply: 'var(--color-path-apply)',
  connect: 'var(--color-path-connect)',
  surprise: 'var(--color-path-surprise)',
};

const PATH_LABELS: Record<PathType, string> = {
  clarify: 'Clarify',
  'go-deeper': 'Go Deeper',
  challenge: 'Challenge',
  apply: 'Apply',
  connect: 'Connect',
  surprise: 'Surprise',
};

// ============================================================
// AtlasCard Component
// ============================================================

type AtlasCardNode = Node<AtlasNodeData>;

const AtlasCard: React.FC<NodeProps<AtlasCardNode>> = ({ id, data }) => {
  const nodeState = useAtlasStore((s) => s.nodeStates[id] || 'idle');
  const isAnswerVisible = useAtlasStore((s) => s.answerVisibility[id] || false);
  const activeNodeId = useAtlasStore((s) => s.activeNodeId);
  const toggleAnswer = useAtlasStore((s) => s.toggleAnswer);
  const updateNodeData = useAtlasStore((s) => s.updateNodeData);
  const addNodes = useAtlasStore((s) => s.addNodes);
  const addEdges = useAtlasStore((s) => s.addEdges);
  const setActiveNode = useAtlasStore((s) => s.setActiveNode);
  const edges = useAtlasStore((s) => s.edges);
  const isCollapsed = useAtlasStore((s) => !!s.collapsedBranches[id]);
  const collapseBranch = useAtlasStore((s) => s.collapseBranch);
  const expandBranch = useAtlasStore((s) => s.expandBranch);
  const streamingText = useAtlasStore((s) => s.streamingText[id] || '');
  const appendStreamingText = useAtlasStore((s) => s.appendStreamingText);
  const clearStreamingText = useAtlasStore((s) => s.clearStreamingText);

  const isActive = activeNodeId === id;
  const accentColor = PATH_COLORS[data.pathType];
  const nodeType = data.nodeType || 'exploration';
  const persona = data.personaId ? PERSONAS[data.personaId] : undefined;

  useEffect(() => {
    if (data.isNew) {
      const staggerDelay = (data.spawnIndex ?? 0) * DURATION.SIBLING_STAGGER;
      const totalDuration = DURATION.CARD_FADE_DELAY + staggerDelay + DURATION.CARD_FADE_IN + 50;
      const timer = setTimeout(() => {
        updateNodeData(id, { isNew: false });
      }, totalDuration);
      return () => clearTimeout(timer);
    }
  }, [data.isNew, data.spawnIndex, id, updateNodeData]);

  const isOnActiveThread = useMemo(() => {
    if (!activeNodeId) return false;
    if (id === activeNodeId) return true;
    const parentOf = new Map<string, string>();
    for (const edge of edges) {
      parentOf.set(edge.target, edge.source);
    }
    let current = activeNodeId;
    while (current) {
      if (current === id) return true;
      current = parentOf.get(current) || '';
    }
    return false;
  }, [edges, activeNodeId, id]);

  const hasChildren = useMemo(() => {
    return edges.some((e) => e.source === id);
  }, [edges, id]);

  const handleShowAnswer = useCallback(async () => {
    if (!startGeneration(id)) return;
    clearStreamingText(id);

    try {
      const result = await generateAnswer({
        question: data.question,
        context: data.context,
        pathType: data.pathType,
        sourceText: data.sourceText,
        personaId: data.personaId,
      }, (delta) => {
        appendStreamingText(id, delta);
      });

      updateNodeData(id, { answer: result });
      clearStreamingText(id);
      markResolved(id);
      if (!useAtlasStore.getState().answerVisibility[id]) {
        toggleAnswer(id);
      }
    } catch (err) {
      clearStreamingText(id);
      markError(id);
    }
  }, [id, data, updateNodeData, toggleAnswer, appendStreamingText, clearStreamingText]);

  const handleBranch = useCallback(async (branchType: BranchType) => {
    try {
      const branches = await generateBranches({
        question: data.question,
        context: data.context,
        answer: data.answer,
        pathType: data.pathType,
        sourceText: data.sourceText,
        personaId: data.personaId,
      }, branchType);

      const currentNode = useAtlasStore.getState().nodes.find((n) => n.id === id);
      const parentX = currentNode?.position?.x ?? 0;
      const parentY = currentNode?.position?.y ?? 0;

      const childCount = branches.length;
      const spacing = 320;
      const yOffset = 300;
      const startX = parentX - ((childCount - 1) * spacing) / 2;

      const newNodes: Node<AtlasNodeData>[] = branches.map((branch, index) => ({
        id: `node-${Date.now()}-branch-${index}`,
        type: 'atlasCard',
        position: { x: startX + index * spacing, y: parentY + yOffset },
        data: {
          question: branch.question,
          context: branch.context,
          pathType: data.pathType,
          sourceText: data.sourceText,
          isNew: true,
          spawnIndex: index,
          personaId: data.personaId,
          nodeType: 'exploration',
        },
      }));

      const newEdges: Edge[] = newNodes.map((node) => ({
        id: `edge-${id}-${node.id}`,
        source: id,
        target: node.id,
        type: 'atlasConnector',
      }));

      addNodes(newNodes);
      addEdges(newEdges);
      const firstNode = newNodes[0];
      if (firstNode) {
        setActiveNode(firstNode.id);
      }
    } catch (error) {
      console.error('Failed to generate branches:', error);
    }
  }, [id, data, addNodes, addEdges, setActiveNode]);

  const handleCreatePlan = useCallback(async () => {
    if (!data.answer || !data.personaId) return;
    if (!startGeneration(id)) return;

    try {
      const planContent = `${data.question}\n\n${data.answer.summary}\n${data.answer.bullets.join('\n')}`;
      const result = await generateModelPlan(planContent, data.personaId);

      const currentNode = useAtlasStore.getState().nodes.find((n) => n.id === id);
      const parentX = currentNode?.position?.x ?? 0;
      const parentY = currentNode?.position?.y ?? 0;

      const newNode: Node<AtlasNodeData> = {
        id: `plan-${Date.now()}`,
        type: 'atlasCard',
        position: { x: parentX + 400, y: parentY },
        data: {
          question: `Plan: ${PERSONAS[data.personaId].name}`,
          answer: result,
          pathType: data.pathType,
          sourceText: data.sourceText,
          personaId: data.personaId,
          nodeType: 'model-plan',
          isNew: true,
        },
      };

      const newEdge: Edge = {
        id: `edge-${id}-${newNode.id}`,
        source: id,
        target: newNode.id,
        type: 'atlasConnector',
        label: 'leads to plan',
      };

      addNodes([newNode]);
      addEdges([newEdge]);
      setActiveNode(newNode.id);
      markResolved(id);
      useAtlasStore.getState().setNodeState(newNode.id, 'resolved');
      useAtlasStore.getState().toggleAnswer(newNode.id);
    } catch (error) {
      console.error('Failed to generate plan:', error);
      markError(id);
    }
  }, [id, data, addNodes, addEdges, setActiveNode]);

  const cardClasses = [
    styles.card,
    isActive && styles.cardActive,
    !isActive && isOnActiveThread && styles.cardOnThread,
    data.isNew && styles.cardSpawn,
    nodeState === 'loading' && styles.loadingState,
    nodeState === 'error' && styles.errorState,
    nodeType === 'model-plan' && styles.cardModelPlan,
    nodeType === 'unified-plan' && styles.cardUnifiedPlan,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cardClasses} style={data.isNew ? {
      animationDelay: `${DURATION.CARD_FADE_DELAY + (data.spawnIndex ?? 0) * DURATION.SIBLING_STAGGER}ms`,
    } : undefined}>
      <Handle type="target" position={Position.Top} />

      {persona && (
        <div className={styles.personaBadge}>
          {persona.name}
        </div>
      )}

      <div className={styles.pathBadge} style={{ backgroundColor: accentColor }}>
        {nodeType === 'exploration' ? PATH_LABELS[data.pathType] : nodeType.replace('-', ' ').toUpperCase()}
      </div>

      <h3 className={styles.question}>{data.question}</h3>
      {data.context && <p className={styles.contextLine}>{data.context}</p>}

      {nodeState === 'idle' && (
        <button className={styles.showAnswerButton} style={{ backgroundColor: accentColor }} onClick={handleShowAnswer}>
          Show Answer
        </button>
      )}

      {nodeState === 'loading' && (
        <div className={styles.streamingBody}>
          {streamingText ? (
            <p className={styles.streamingText}>{streamingText}<span className={styles.streamingCursor} /></p>
          ) : (
            <div className={styles.spinner} />
          )}
        </div>
      )}

      {nodeState === 'error' && (
        <>
          <p className={styles.errorMessage}>Failed to load content</p>
          <button className={styles.retryButton} onClick={handleShowAnswer}>Retry</button>
        </>
      )}

      {nodeState === 'resolved' && data.answer && (
        <div className={`${styles.answerReveal}${isAnswerVisible ? ` ${styles.answerVisible}` : ''}`}>
          <div className={styles.answerRevealInner}>
            <div className={styles.answerBody}>
              <p className={styles.answerSummary}>{data.answer.summary}</p>
              <ul className={styles.answerBullets}>
                {data.answer.bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}
              </ul>
            </div>

            {nodeType === 'exploration' && (
              <div className={styles.branchFooter}>
                <button className={styles.branchButton} style={{ borderColor: accentColor, color: accentColor }} onClick={() => handleBranch('question')}>Branch: Q</button>
                <button className={styles.branchButton} style={{ borderColor: accentColor, color: accentColor }} onClick={() => handleBranch('answer')}>Branch: A</button>
                <button className={styles.createPlanButton} onClick={handleCreatePlan}>Create Plan</button>
              </div>
            )}
          </div>
        </div>
      )}

      <Handle type="source" position={Position.Bottom} />
    </div>
  );
};

export default React.memo(AtlasCard);

export const nodeTypes = {
  atlasCard: AtlasCard,
};
