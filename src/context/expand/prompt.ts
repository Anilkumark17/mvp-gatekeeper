import { z } from "zod";
import type { ParsedPlan } from "../../types/plan.js";

// Bump the version when the prompt changes: it is part of the cache key.
export const QUERY_EXPANDER_TASK = "query-expander@v2";
export const QUERY_EXPANDER_MAX_TOKENS = 350;

export const RawExpansionSchema = z.object({
  subtasks: z.array(
    z.object({
      id: z.string(),
      groups: z.array(z.object({ base: z.string(), variants: z.array(z.string()).max(20) })).max(12),
    }),
  ),
});

export type RawExpansion = z.infer<typeof RawExpansionSchema>;

const SYSTEM = `You expand a developer's words into the names used in source code.

Rules:
- For each subtask, find the key nouns and verbs: the words that would appear in code names. Ignore generic words like add, update, handle or implement.
- For each key word, list the alternative names developers commonly use for the same concept in function, file, route and class names.
  Example: login -> signin, sign-in, sign_in, authenticate, auth, session, credentials.
  Example: booking -> reservation, appointment.
  Example: delete -> remove, destroy, cancel.
- Return only names that mean the SAME concept, which a developer would use interchangeably. Do not return related concepts, parts or neighbours.
  Counter-example: for "reservation", the words "slot", "hold" and "availability" are NOT synonyms; they are related concepts. "booking" and "appointment" are synonyms.
- Return at most 5 variants per word, most common in code first.
- Return names only. Do not describe behaviour, libraries or implementation steps.
- Return no explanations.`;

export function buildExpansionPrompt(plan: ParsedPlan): { system: string; user: string } {
  const subtasks = plan.subtasks.map((s) => `${s.id}: ${s.title}. ${s.intent}`).join("\n");
  return { system: SYSTEM, user: `Goal: ${plan.goal}\n\nSubtasks:\n${subtasks}` };
}
