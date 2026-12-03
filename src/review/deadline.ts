// A review must answer in time: each model stage gets a share of what is left.
export const STAGE_BUDGET_MS = { planParser: 2000, expander: 1500, rerank: 1500, analyser: 3500, planner: 2500 };

// Time kept back for the model stages that still follow.
export const STAGE_RESERVE_MS = { planParser: 6000, expander: 6000, rerank: 6000, analyser: 2500, planner: 0 };

export type Stage = keyof typeof STAGE_BUDGET_MS;
export type Mode = "plan" | "review";

// Plan mode: quality first. These are for a 60 s deadline and scale with another one.
export const PLAN_STAGE_BUDGET_MS = { planParser: 4000, expander: 4000, rerank: 4000, analyser: 10000, planner: 20000 };
export const PLAN_STAGE_RESERVE_MS = { planParser: 30000, expander: 30000, rerank: 30000, analyser: 20000, planner: 0 };
const PLAN_BASE_MS = 60_000;

const STAGE_OF_TASK: Record<string, Stage> = {
  "plan-parser": "planParser",
  "query-expander": "expander",
  "starting-function": "rerank",
  analyser: "analyser",
  planner: "planner",
  "planner-doc": "planner",
};

export const stageOfTask = (task: string): Stage => STAGE_OF_TASK[task.split("@")[0]!] ?? "rerank";

export class DeadlineError extends Error {
  override name = "DeadlineError";
  constructor() {
    super("deadline");
  }
}

export function createDeadline(totalMs: number, now: () => number = Date.now, mode: Mode = "review") {
  const scale = mode === "plan" ? totalMs / PLAN_BASE_MS : 1;
  const share = (stage: Stage) => (mode === "plan" ? PLAN_STAGE_BUDGET_MS : STAGE_BUDGET_MS)[stage] * scale;
  const reserve = (stage: Stage) => (mode === "plan" ? PLAN_STAGE_RESERVE_MS : STAGE_RESERVE_MS)[stage] * scale;
  const began = now();
  const remaining = (): number => Math.max(0, totalMs - (now() - began));
  return {
    totalMs,
    remaining,
    elapsed: (): number => now() - began,
    // The planner needs its whole share; other stages take what there is.
    budget(stage: Stage): number {
      // In plan mode a short planner beats none, so it takes what is left.
      if (stage === "planner" && mode === "review") return remaining() >= share(stage) ? share(stage) : 0;
      return Math.round(Math.max(0, Math.min(share(stage), remaining() - reserve(stage))));
    },
  };
}

export function degradedKind(message: string): "deadline" | "rate-limited" | "offline" | "error" {
  if (/deadline|abort|timeout/i.test(message)) return "deadline";
  if (/rate-limited|daily token limit/i.test(message)) return "rate-limited";
  return /^offline/i.test(message) ? "offline" : "error";
}
