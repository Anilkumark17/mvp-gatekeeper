import { describe, expect, it } from "vitest";
import type { PlanRequest, RawPlan } from "../types/plan.js";
import { normalizePlan } from "./normalize.js";

const req: PlanRequest = {
  prompt: "Add rate limiting to /login. Do not touch the auth service.",
  plan: "1. Add middleware",
};

const subtask = (title: string) => ({ title, intent: "intent", acceptance: "done" });

const raw = (over: Partial<RawPlan> = {}): RawPlan => ({
  goal: "Login is rate limited.",
  limits: [],
  subtasks: [subtask("Add limiter")],
  openQuestions: [],
  ...over,
});

const limit = (quote: string, source: "prompt" | "plan" = "prompt") => ({
  text: "Leave auth alone",
  quote,
  source,
  kind: "scope" as const,
});

describe("normalizePlan", () => {
  it("keeps a limit whose quote is in the prompt", () => {
    const out = normalizePlan(raw({ limits: [limit("Do not touch the auth service")] }), req);
    expect(out.limits.map((l) => l.id)).toEqual(["L1"]);
    expect(out.droppedLimits).toBe(0);
  });

  it("drops a limit whose quote does not exist", () => {
    const out = normalizePlan(raw({ limits: [limit("Use Redis")] }), req);
    expect(out.limits).toEqual([]);
    expect(out.droppedLimits).toBe(1);
  });

  it("matches a quote with different whitespace", () => {
    const out = normalizePlan(raw({ limits: [limit("Do not   touch\nthe auth service")] }), req);
    expect(out.limits).toHaveLength(1);
  });

  it("drops a quote checked against the wrong source", () => {
    const out = normalizePlan(raw({ limits: [limit("Do not touch the auth service", "plan")] }), req);
    expect(out.limits).toEqual([]);
    expect(out.droppedLimits).toBe(1);
  });

  it("deduplicates subtask titles", () => {
    const out = normalizePlan(raw({ subtasks: [subtask("Add limiter"), subtask(" add LIMITER ")] }), req);
    expect(out.subtasks).toHaveLength(1);
    expect(out.truncatedSubtasks).toBe(0);
  });

  it("caps subtasks at 8", () => {
    const subtasks = Array.from({ length: 10 }, (_, i) => subtask(`Task ${i}`));
    const out = normalizePlan(raw({ subtasks }), req);
    expect(out.subtasks.map((s) => s.id)).toEqual(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
    expect(out.truncatedSubtasks).toBe(2);
  });

  it("rejects a work step with no constraint marker", () => {
    const prompt = "Add page and limit query params";
    const out = normalizePlan(raw({ limits: [limit(prompt)] }), { prompt });
    expect(out.limits).toEqual([]);
    expect(out.rejectedLimits).toBe(1);
    expect(out.droppedLimits).toBe(0);
  });

  it("rejects a limit whose quote equals a subtask title", () => {
    // Has a marker ("keep"), so only the subtask rule can reject it.
    const step = "Keep an audit log";
    const out = normalizePlan(raw({ limits: [limit(step)], subtasks: [subtask(step)] }), { prompt: step });
    expect(out.limits).toEqual([]);
    expect(out.rejectedLimits).toBe(1);
  });

  it("keeps a scope limit", () => {
    const out = normalizePlan(raw({ limits: [limit("Do not touch the auth service")] }), req);
    expect(out.limits).toMatchObject([{ kind: "scope" }]);
    expect(out.rejectedLimits).toBe(0);
  });

  it("keeps a performance limit", () => {
    const quote = "Must stay under 50ms p95";
    const out = normalizePlan(raw({ limits: [{ ...limit(quote), kind: "performance" }] }), { prompt: quote });
    expect(out.limits).toMatchObject([{ kind: "performance" }]);
  });

  it("removes empty and duplicate open questions", () => {
    const out = normalizePlan(raw({ openQuestions: ["Which store?", "  ", " Which store? "] }), req);
    expect(out.openQuestions).toEqual(["Which store?"]);
  });
});

describe("limit-only subtasks", () => {
  const prompt = "Add rate limiting to /login. Do not touch the auth service. Keep latency p95 under 50ms.";
  const limits = [
    { text: "Do not touch the auth service", quote: "Do not touch the auth service", source: "prompt" as const, kind: "scope" as const },
    { text: "Latency p95 under 50ms", quote: "Keep latency p95 under 50ms", source: "prompt" as const, kind: "performance" as const },
  ];
  const verify = {
    title: "Verify scope and performance constraints",
    intent: "Confirm the auth service is untouched and latency p95 stays under 50ms",
    acceptance: "done",
  };
  const run = (subtasks: RawPlan["subtasks"]) => normalizePlan(raw({ limits, subtasks }), { prompt });

  it("drops a subtask that only restates limits and renumbers", () => {
    const out = run([verify, subtask("Add limiter")]);
    expect(out.subtasks.map((s) => [s.id, s.title])).toEqual([["S1", "Add limiter"]]);
    expect(out.droppedSubtasks).toBe(1);
    expect(out.limits).toHaveLength(2);
  });

  it("keeps a checking subtask that shares no tokens with a limit", () => {
    const out = run([subtask("Add limiter"), subtask("Validate input length")]);
    expect(out.subtasks).toHaveLength(2);
    expect(out.droppedSubtasks).toBe(0);
  });

  it("never drops the only subtask", () => {
    expect(run([verify]).subtasks).toHaveLength(1);
  });
});
