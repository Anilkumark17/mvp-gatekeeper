import { locate } from "../context/start/index.js";
import type { DailyUsage } from "../llm/usage.js";
import type { ParsedPlan } from "../types/plan.js";

// A one-subtask plan made from a command-line query.
export const queryPlan = (query: string): ParsedPlan => ({
  goal: query,
  limits: [],
  subtasks: [{ id: "S1", title: query, intent: query, acceptance: "" }],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
});

export function formatUsage(usage: DailyUsage, limit: number): string {
  const used = usage.inputTokens + usage.outputTokens;
  const share = (n: number) => `${((100 * n) / limit).toFixed(1)}%`;
  return [
    `usage ${usage.date}: ${usage.calls} calls`,
    `input: ${usage.inputTokens} (${share(usage.inputTokens)}), output: ${usage.outputTokens} (${share(usage.outputTokens)})`,
    `total: ${used}/${limit} (${share(used)})`,
    `remaining: ${Math.max(0, limit - used)} (${share(Math.max(0, limit - used))})`,
    "counts only calls made by this project since tracking began; Groq uses a rolling 24 hours",
  ].join("\n");
}

// --start picks a ranked candidate in place of the chosen start.
export const locateWithStart =
  (wanted: string | undefined): typeof locate =>
  async (root, plan) => {
    const located = await locate(root, plan);
    if (!wanted) return located;
    const results = located.results.map((r) => {
      const start = r.ranked.find((c) => c.symbol.id.includes(wanted));
      if (!start) throw new Error(`no ranked candidate contains "${wanted}"`);
      return { ...r, start };
    });
    return { ...located, results };
  };
