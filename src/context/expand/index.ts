import { callModel } from "../../llm/groq.js";
import type { ParsedPlan } from "../../types/plan.js";
import { normalizeExpansion } from "./normalize.js";
import { buildExpansionPrompt, QUERY_EXPANDER_MAX_TOKENS, QUERY_EXPANDER_TASK, RawExpansionSchema } from "./prompt.js";
import type { Expansion } from "./types.js";

export async function expandTerms(plan: ParsedPlan, deps = { callModel }): Promise<Expansion> {
  const { system, user } = buildExpansionPrompt(plan);
  try {
    const raw = await deps.callModel({ task: QUERY_EXPANDER_TASK, system, user, schema: RawExpansionSchema, maxTokens: QUERY_EXPANDER_MAX_TOKENS });
    return normalizeExpansion(raw, plan.subtasks);
  } catch (err) {
    if (process.env.GK_DEBUG) console.error(`[llm] ${QUERY_EXPANDER_TASK} failed: ${String(err)}`);
    const degradedReason = err instanceof Error ? err.message : String(err);
    return { ...normalizeExpansion({ subtasks: [] }, plan.subtasks), failed: true, degraded: true, degradedReason };
  }
}
