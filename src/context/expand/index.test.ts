import { describe, expect, it, vi } from "vitest";
import type { callModel } from "../../llm/groq.js";
import type { ParsedPlan } from "../../types/plan.js";
import { expandTerms } from "./index.js";

// Keeps the real model layer (and its config) out of these tests.
vi.mock("../../llm/groq.js", () => ({ callModel: vi.fn() }));

const plan: ParsedPlan = {
  goal: "Login is limited.",
  limits: [],
  subtasks: [{ id: "S1", title: "Limit login", intent: "", acceptance: "" }],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
};

const stub = (impl: () => Promise<unknown>) => ({ callModel: vi.fn(impl) as unknown as typeof callModel });

describe("expandTerms", () => {
  it("normalizes the model output", async () => {
    const deps = stub(async () => ({ subtasks: [{ id: "S1", groups: [{ base: "login", variants: ["Auth"] }] }] }));
    expect(await expandTerms(plan, deps)).toEqual({
      failed: false,
      degraded: false,
      degradedReason: "",
      bySubtask: { S1: [{ base: "login", variants: ["auth"] }, { base: "limit", variants: [] }] },
    });
    expect(deps.callModel).toHaveBeenCalledTimes(1);
  });

  it("falls back to base terms when the call throws", async () => {
    const deps = stub(async () => {
      throw new Error("boom");
    });
    expect(await expandTerms(plan, deps)).toEqual({
      failed: true,
      degraded: true,
      degradedReason: "boom",
      bySubtask: { S1: [{ base: "limit", variants: [] }, { base: "login", variants: [] }] },
    });
  });
});
