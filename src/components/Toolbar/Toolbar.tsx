/**
 * Canvas Toolbar — floating control toolbar
 * E7-1: Build canvas toolbar
 */

import { memo } from 'react';
import { useReactFlow, type Node } from '@xyflow/react';
import { useAtlasStore, type AtlasNodeData } from '../../store/atlasStore';
import { generateUnifiedPlan } from '../../generation';
import styles from './Toolbar.module.css';

function ToolbarComponent() {
  const { fitView } = useReactFlow();
  const { activeNodeId, nodes, edges, session, resetCanvas, setActiveNode, addNodes } = useAtlasStore();

  const handleRecenter = () => {
    if (activeNodeId) {
      const node = nodes.find(n => n.id === activeNodeId);
      if (node) {
        fitView({ nodes: [node], padding: 0.5, duration: 300 });
      }
    }
  };

  const handleBackToSeed = () => {
    const targetIds = new Set(edges.map(e => e.target));
    const root = nodes.find(n => !targetIds.has(n.id));
    if (root) {
      setActiveNode(root.id);
      fitView({ nodes: [root], padding: 0.5, duration: 300 });
    }
  };

  const handleFitAll = () => {
    fitView({ padding: 0.2, duration: 300 });
  };

  const handleReset = () => {
    resetCanvas();
  };

  const handleDemoToggle = () => {
    if (!session) return;
    const updated = { ...session, demoMode: !session.demoMode };
    useAtlasStore.getState().setSession(updated);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ [`session_${session.sessionId}`]: updated });
    }
  };

  const modelPlans = nodes.filter(n => n.data.nodeType === 'model-plan' && n.data.answer);
  const canSynthesize = modelPlans.length >= 2;

  const handleSynthesize = async () => {
    if (!canSynthesize) return;
    
    try {
      const planTexts = modelPlans.map(n => `${n.data.question}\n${n.data.answer!.summary}\n${n.data.answer!.bullets.join('\n')}`);
      const result = await generateUnifiedPlan(planTexts);
      
      const maxX = Math.max(...nodes.map(n => n.position.x));
      const avgY = nodes.reduce((acc, n) => acc + n.position.y, 0) / nodes.length;
      
      const newNode: Node<AtlasNodeData> = {
        id: `unified-plan-${Date.now()}`,
        type: 'atlasCard',
        position: { x: maxX + 500, y: avgY },
        data: {
          question: 'Unified Master Plan',
          answer: result,
          pathType: 'surprise',
          sourceText: session?.sourceText || '',
          nodeType: 'unified-plan',
          isNew: true,
        },
      };
      
      addNodes([newNode]);
      setActiveNode(newNode.id);
      useAtlasStore.getState().setNodeState(newNode.id, 'resolved');
      useAtlasStore.getState().toggleAnswer(newNode.id);

      setTimeout(() => {
        fitView({ nodes: [newNode], padding: 0.3, duration: 500 });
      }, 100);
    } catch (error) {
      console.error('Failed to synthesize plan:', error);
    }
  };

  return (
    <div className={styles.toolbar}>
      <button className={styles.button} onClick={handleReset} title="Return to Compass (Reset)">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="6" />
          <path d="M8 2v3M8 11v3M2 8h3M11 8h3" />
          <circle cx="8" cy="8" r="1" fill="currentColor" />
          <path d="M10 6L6 10" strokeLinecap="round" />
        </svg>
      </button>

      <button className={styles.button} onClick={handleRecenter} title="Recenter on active node" disabled={!activeNodeId}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1v3M8 12v3M1 8h3M12 8h3" />
        </svg>
      </button>

      <button className={styles.button} onClick={handleFitAll} title="Fit all nodes">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
        </svg>
      </button>

      <button className={styles.button} onClick={handleBackToSeed} title="Back to seed node" disabled={nodes.length === 0}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="5" />
          <circle cx="8" cy="8" r="1.5" fill="currentColor" />
          <path d="M8 1v2M8 13v2M1 8h2M13 8h2" />
        </svg>
      </button>

      <div className={styles.divider} />

      <button
        className={`${styles.button} ${canSynthesize ? styles.buttonPulse : ''}`}
        onClick={handleSynthesize}
        title="Synthesize Unified Master Plan"
        disabled={!canSynthesize}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M8 2v12M2 8h12" />
          <circle cx="8" cy="8" r="4" />
          <path d="M5 5l6 6M11 5l-6 6" />
        </svg>
      </button>

      <div className={styles.divider} />

      <button
        className={`${styles.button} ${session?.demoMode ? styles.buttonActive : ''}`}
        onClick={handleDemoToggle}
        title={session?.demoMode ? 'Demo mode (ON)' : 'Demo mode (OFF)'}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M6 2L5 9h6l-1-7H6z" />
          <circle cx="8" cy="12" r="2" />
        </svg>
      </button>
    </div>
  );
}

export const Toolbar = memo(ToolbarComponent);
