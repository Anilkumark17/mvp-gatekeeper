import { callModel } from "../llm/groq.js";
import { RawPlanSchema, type ParsedPlan, type PlanRequest } from "../types/plan.js";
import { normalizePlan } from "./normalize.js";
import { buildPlanParserPrompt, PLAN_PARSER_MAX_TOKENS, PLAN_PARSER_TASK } from "./prompt.js";

export async function parsePlan(req: PlanRequest, deps = { callModel }): Promise<ParsedPlan> {
  const { system, user } = buildPlanParserPrompt(req);
  const raw = await deps.callModel({
    task: PLAN_PARSER_TASK,
    system,
    user,
    schema: RawPlanSchema,
    maxTokens: PLAN_PARSER_MAX_TOKENS,
  });
  return normalizePlan(raw, req);
}
