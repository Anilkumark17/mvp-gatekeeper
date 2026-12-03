import { locate } from "../context/start/index.js";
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
});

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
