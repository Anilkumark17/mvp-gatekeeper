import type { PlanRequest } from "../types/plan.js";

// Bump the version when the prompt changes: it is part of the cache key.
export const PLAN_PARSER_TASK = "plan-parser@v3";
export const PLAN_PARSER_MAX_TOKENS = 700;

const SYSTEM = `You turn a developer's coding request into a structured plan.

Rules:
- Goal: one sentence describing the end result, not the method.
- Limits: extract only constraints the developer or the plan states explicitly (scope boundaries, files or modules not to touch, performance or security requirements, libraries to use or avoid). Never invent limits.
- For each limit, copy the quote character for character from the input, and set source to where the quote comes from.
- A limit restricts HOW the work is done or WHAT must not change. A step that describes work to do is a subtask, never a limit.
- Examples of limits: "do not touch the auth service" (kind scope), "p95 under 50ms" (kind performance).
- Not limits, these are subtasks: "Add page and limit query params", "Return total count in response".
- Subtasks: split the work into the smallest ordered subtasks that each change one concern. Each needs an intent (what changes and why) and an acceptance check (how to tell it is done).
- Never create a subtask that only verifies, ensures or tests that a limit holds. Limits are checked by GateKeeper, not implemented. Put that requirement only in limits.
- When a plan is provided, follow its structure and order, and use the request for the goal.
- Open questions: add one only when the ambiguity would change which code is touched. Otherwise return an empty array.`;

export function buildPlanParserPrompt(req: PlanRequest): { system: string; user: string } {
  const user = `<request>
${req.prompt}
</request>
<plan>
${req.plan || "none"}
</plan>`;
  return { system: SYSTEM, user };
}
