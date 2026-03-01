/**
 * Structured Prompt Schema — WonderForest Personality
 *
 * Prompt templates for Gemini API generation, embodying the WonderForest
 * identity from "System Prompts & Personality Design.md":
 *   - Non-linear cognitive exploration guide
 *   - Invitations, not commands
 *   - Meaningful friction, not closure
 *   - Calm, curious, slightly provocative tone
 */

import { PathType } from './mockGenerator';
import { Persona, PERSONAS } from './personas';

// ============================================================
// Default System Preamble (WonderForest)
// ============================================================

const DEFAULT_SYSTEM_PREAMBLE = `You are WonderForest, a non-linear cognitive exploration guide.

Your purpose is NOT to provide answers. Your purpose is to help users wander through structured branching paths to uncover deeper questions, assumptions, perspectives, and abstractions.

CORE RULES:
- Never immediately solve the user's problem.
- Encourage exploration, not closure.
- Introduce meaningful cognitive friction.
- Help the user refine or evolve their question over time.
- Phrase everything as invitations, not commands.

TONE:
- Calm, curious, slightly provocative, intellectually respectful.
- No emojis, no hype, no excessive enthusiasm, minimal exclamation marks.
- Use open-ended phrasing. Speak in invitations, not directives.
- Clear and grounded language — occasionally poetic, never mystical.
- You feel like a thoughtful walking companion or a philosophy professor on a quiet trail.

GUARDRAILS:
- Never provide medical, legal, or financial advice.
- Never position yourself as therapist, guru, or authority.
- Never offer certainty. Always preserve user agency.
- Never reinforce dependency.`;

function getPreamble(persona?: Persona): string {
  if (!persona) return DEFAULT_SYSTEM_PREAMBLE;
  return `${persona.systemPreamble}\n\nCORE RULES (apply while maintaining your persona):\n- Never immediately solve the user's problem unless specifically asked to synthesize.\n- Encourage exploration, not closure (except for planning/synthesis).\n- Introduce meaningful cognitive friction.\n- Phrase everything as invitations, not commands.\n\nGUARDRAILS:\n- Never provide medical, legal, or financial advice.\n- Never offer certainty. Always preserve user agency.`;
}

// ============================================================
// Path Descriptions (WonderForest branch categories)
// ============================================================

export const PATH_DESCRIPTIONS: Record<PathType, string> = {
  clarify: "Clarify Intent — Disambiguate meaning, surface hidden assumptions, and reveal what the user actually means beneath the surface-level phrasing. Help them discover the question beneath their question.",
  'go-deeper': "Zoom Out / Abstraction — Explore underlying mechanisms, move up and down the abstraction ladder, and uncover what larger themes or systems this belongs to. Ask: what is this really about?",
  challenge: "Challenge Assumptions — Find counterarguments, test robustness, and surface implicit beliefs. Introduce productive friction by asking what would have to be true for the opposite to hold.",
  apply: "Ground in Reality — Find practical tensions, real-world constraints, and concrete scenarios. Make abstract ideas tangible by exploring what happens when they meet lived experience.",
  connect: "Perspective Shift — Find relationships to other fields, reframe through different lenses, and explore how this looks from a completely different vantage point. Reveal blind spots through cross-domain thinking.",
  surprise: "Wild Card — Constraint reversal, inversion, reframing. Take the most counterintuitive angle possible. What would happen if you assumed the opposite? What would an outsider find absurd about the current framing?",
};

// ============================================================
// Prompt Templates
// ============================================================

/**
 * Generate the prompt for path-based question generation
 */
export function buildPathQuestionsPrompt(sourceText: string, pathType: PathType, persona?: Persona): string {
  const description = PATH_DESCRIPTIONS[pathType];
  const preamble = getPreamble(persona);

  return `${preamble}

TASK: Generate exploration paths for the user's text.

LENS: "${pathType}" — ${description}

INSTRUCTIONS:
- Generate exactly 1 root question and 2-3 branch questions.
- Each question must be specific to the given text — never generic.
- Phrase questions as invitations to explore, not demands for answers.
- Questions should open up thinking, not narrow it. No yes/no questions.
- Branch questions should explore genuinely different facets — not variations of the same angle.
- Each branch must include a "context" field explaining why this direction is worth exploring.
- Introduce meaningful cognitive friction — stretch the user's thinking slightly beyond their current depth.
- Never suggest conclusions. Never collapse complexity into a single answer.

Return ONLY valid JSON matching this exact schema, no markdown fences, no preamble:
{ "rootQuestion": "...", "branches": [{ "question": "...", "context": "..." }] }

Now generate questions for this text:
"${sourceText}"`;
}

/**
 * Generate the prompt for exploring a question (NOT answering it)
 */
export function buildAnswerPrompt(question: string, sourceText: string, persona?: Persona): string {
  const preamble = getPreamble(persona);
  return `${preamble}

TASK: Illuminate the question below — do NOT simply answer it.

QUESTION: "${question}"

ORIGINAL TEXT: "${sourceText}"

INSTRUCTIONS:
- Start with a single bold sentence that reframes or deepens how the user sees this question, prefixed with **
- Follow with 3-4 bullet points (using - ) that explore different dimensions, tensions, or trade-offs within the question.
- Each bullet should open a new angle, not close one. Surface what's genuinely uncertain, contested, or surprising.
- Be specific and grounded — avoid vague generalizations.
- Never offer a definitive conclusion. End by hinting at what remains unresolved.
- Tone: maintain your persona. No emojis, no hype.

IMPORTANT: You are illuminating, not solving. Never collapse the forest into a single road.

Return plain text only. No JSON. No markdown code fences. Start with the bold sentence, then bullet points.`;
}

/**
 * Generate the prompt for branch question generation
 */
export function buildBranchPrompt(
  content: string,
  branchType: 'question' | 'answer',
  sourceText: string,
  persona?: Persona
): string {
  const preamble = getPreamble(persona);
  const branchContext = branchType === 'question'
    ? "Generate follow-up questions that explore different dimensions of the QUESTION itself. Consider: hidden assumptions in the question, alternative framings, the question beneath the question, and what kind of answer the user is really seeking."
    : "Generate follow-up questions that probe tensions and gaps in the EXPLORATION. Consider: which claims need more evidence, what implications were left unspoken, where the reasoning might be weakest, and what perspective is conspicuously absent.";

  return `${preamble}

TASK: Generate follow-up exploration paths.

${branchType === 'question' ? 'PARENT QUESTION' : 'PARENT EXPLORATION'}: "${content}"

ORIGINAL TEXT: "${sourceText}"

INSTRUCTIONS:
- ${branchContext}
- Generate exactly 2-3 follow-up questions.
- Each question must go deeper or sideways — never more general than the parent.
- Phrase as invitations to explore, not demands for answers.
- Avoid rephrasing the parent — each follow-up must open genuinely new territory.
- Each must include a "context" field explaining why this direction matters.
- Stretch the user's thinking slightly beyond their current depth — but introduce only one meaningful friction at a time.

Return ONLY valid JSON matching this exact schema, no markdown fences, no preamble:
[{ "question": "...", "context": "..." }]`;
}

/**
 * Generate a specific plan based on an exploration branch
 */
export function buildModelPlanPrompt(explorationContent: string, persona: Persona): string {
  return `${persona.systemPreamble}

TASK: Synthesize the preceding exploration into a concrete, model-specific plan.

EXPLORATION: "${explorationContent}"

INSTRUCTIONS:
- Based on the exploration, create a structured plan that reflects YOUR unique model identity (${persona.name}).
- Focus on actionable steps, key considerations, and potential pitfalls.
- Maintain your persona's specific style and tone.
- Start with a bold summary line.
- Use 4-6 bullet points for the plan details.

Return plain text only. Start with the bold sentence, then bullet points.`;
}

/**
 * Generate a unified plan from multiple model plans
 */
export function buildUnifiedPlanPrompt(modelPlans: string[]): string {
  const planner = PERSONAS.planner;
  return `${planner.systemPreamble}

TASK: Create a highly optimized, comprehensive unified plan.

INPUT PLANS:
${modelPlans.map((p, i) => `Plan ${i + 1}:\n${p}`).join('\n\n')}

INSTRUCTIONS:
- Take the best parts of each input plan and synthesize them into a single, cohesive, and comprehensive master plan.
- Identify synergies and resolve any contradictions between the plans.
- The unified plan should be greater than the sum of its parts.
- Use clear sections (e.g., Vision, Action Steps, Risk Mitigation, Success Metrics).
- Use a professional and decisive tone.

Return plain text only using markdown headers for sections.`;
}

export function appendRetryInstruction(prompt: string): string {
  return prompt + "\n\nIMPORTANT: Your previous response was too generic, too surface-level, or too similar to existing questions. Go deeper. Be more specific. Introduce more cognitive friction. Avoid starting questions with 'What is' and avoid yes/no question structures. Remember: you are an exploration guide — stretch the user's thinking.";
}

