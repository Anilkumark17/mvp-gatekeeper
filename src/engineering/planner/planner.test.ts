import { describe, expect, it, vi } from "vitest";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack, PackItem } from "../../context/pack/types.js";
import type { ParsedPlan } from "../../types/plan.js";
import type { AnalysisResult, Risk, Severity } from "../analyser/types.js";
import { buildDigest, PLANNER_INPUT_CAP } from "./digest.js";
import { runPlanner, type PlannerInput } from "./index.js";
import { normalizeDraft } from "./normalize.js";
import type { RawDraft } from "./prompt.js";
import { renderDraftPlan } from "./render.js";

// Keeps the real model layer out of these tests.
vi.mock("../../llm/groq.js", () => ({ callModel: vi.fn() }));

const counter: TokenCounter = { count: (t) => Math.ceil(t.length / 4), kind: "estimate" };
const plan: ParsedPlan = {
  goal: "Cancel reasons are validated.",
  limits: [
    { id: "L1", text: "Keep handler.ts", quote: "Do not modify handler.ts", source: "prompt", kind: "scope" },
  ],
  subtasks: [{ id: "S1", title: "Validate", intent: "check the reason", acceptance: "a" }],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
};
const item = (file: string, role: PackItem["role"] = "start"): PackItem => ({
  role,
  symbolId: `${file}#f`,
  file,
  startLine: 1,
  endLine: 9,
  form: "full",
  tokens: 0,
  changed: false,
});
const packs: ContextPack[] = [
  {
    subtaskId: "S1",
    text: "",
    tokens: 0,
    budget: 4000,
    tokenizer: "estimate",
    items: [item("src/service.ts"), item("src/lib/handler.ts", "callee")],
    omitted: [],
    degraded: false,
    degradedReasons: [],
  },
];
const risk = (n: number, severity: Severity, text = "Fix it"): Risk => ({
  id: `S1-R${n}`,
  subtaskId: "S1",
  lens: "behaviour",
  title: `risk ${n}`,
  severity,
  evidence: [{ file: "src/service.ts", line: 2, quote: "const x = 1;" }],
  explanation: "",
  breaks: [],
  mitigation: text,
});
const analysis = (risks: Risk[]): AnalysisResult[] => [
  {
    subtaskId: "S1",
    risks,
    missingContext: [],
    dropped: { ungrounded: 0, invalidEvidence: 0, invalidRefs: 0, overCap: 0, invalidRisks: 0 },
    limitConflictsAdded: 0,
    nfrApplied: [],
    budgetDrops: [],
    degraded: false,
    degradedReason: "",
    promptTokens: 0,
  },
];
const analyses = analysis([risk(1, "high"), risk(2, "medium"), risk(3, "low")]);

const step = (over: Partial<RawDraft["approaches"][number]["steps"][number]> = {}) => ({
  subtaskId: "S1",
  action: "Add the check",
  files: [{ path: "src/service.ts", isNew: false }],
  test: "unit test",
  addresses: ["S1-R1", "S1-R2"],
  ...over,
});
const approach = (...steps: ReturnType<typeof step>[]) => ({ name: "A", summary: "s", steps, tradeoffs: "t" });
const raw = (approaches: RawDraft["approaches"], recommended = 0): RawDraft => ({
  approaches,
  recommended,
  recommendationReason: "model reason",
});
const context = { plan, packs, analyses, exists: (f: string) => f === "src/existing.ts" };

describe("buildDigest", () => {
  const input = (risks: Risk[]) => ({
    plan,
    packs,
    graphs: [null],
    analyses: analysis(risks),
    nfrApplied: ["NFR-A-1: T"],
    counter,
  });

  it("lists the subtask, its files and risks", () => {
    const text = buildDigest(input([risk(1, "high")]));
    expect(text).toContain("Start: src/service.ts#f (src/service.ts:1) · entry: none");
    expect(text).toContain("Callers: no typed callers found");
    expect(text).toContain("Files in scope: src/service.ts, src/lib/handler.ts");
    expect(text).toContain("- S1-R1 [high, behaviour] risk 1 @ src/service.ts:2 → mitigation: Fix it");
  });

  it("drops low risks first, then shortens mitigations, and keeps high and medium", () => {
    const long = "m".repeat(2000);
    const some = buildDigest(input([risk(1, "high"), risk(2, "low", "x".repeat(20_000))]));
    expect(some).toContain("S1-R1");
    expect(some).not.toContain("S1-R2");
    expect(counter.count(some)).toBeLessThanOrEqual(PLANNER_INPUT_CAP);

    const many = Array.from({ length: 12 }, (_, i) => risk(i + 1, i % 2 ? "medium" : "high", long));
    const trimmed = buildDigest(input(many));
    expect(trimmed.match(/^- S1-R/gm)).toHaveLength(12);
    expect(trimmed).toContain(`mitigation: ${"m".repeat(80)}\n`);
  });
});

describe("normalizeDraft", () => {
  it("removes invented files and unknown risk ids", () => {
    const files = [
      { path: "src/invented.ts", isNew: false },
      { path: "other/new.ts", isNew: true },
      { path: "src/existing.ts", isNew: true },
      { path: "src/new.ts", isNew: true },
    ];
    const out = normalizeDraft(raw([approach(step({ files, addresses: ["S1-R1", "S9-R9"] }))]), context);
    expect(out.approaches[0]!.steps[0]!.files).toEqual([{ path: "src/new.ts", isNew: true }]);
    expect(out.approaches[0]!.steps[0]!.addresses).toEqual(["S1-R1"]);
    expect(out.dropped).toEqual({ invalidFiles: 3, invalidRiskRefs: 1, overCap: 0 });
  });

  it("marks conflicts, unaddressed risks and missing tests", () => {
    const out = normalizeDraft(
      raw([
        approach(step({ files: [{ path: "src/lib/handler.ts", isNew: false }], addresses: [], test: "  " })),
        approach(step({ action: "Validate in the service, not handler.ts" }), step({ subtaskId: "S7" })),
      ]),
      context,
    );
    const [first, second] = out.approaches;
    expect(first).toMatchObject({ conflicts: ["L1"], unaddressedRisks: ["S1-R1", "S1-R2"], missingTests: 1 });
    expect(second).toMatchObject({ conflicts: [], unaddressedRisks: [], missingTests: 0 });
    expect(second!.steps.map((s) => s.n)).toEqual([1]);
    expect(out.dropped.overCap).toBe(1);
  });

  it("overrides a model pick that conflicts, with the reason, deterministically", () => {
    const input = raw([approach(step({ action: "Edit handler.ts" })), approach(step())], 0);
    const out = normalizeDraft(input, context);
    expect(out).toMatchObject({ recommended: 1, modelRecommended: 0, recommendationReason: "approach 1 conflicts with L1" });
    expect(normalizeDraft(input, context)).toEqual(out);
    const tie = normalizeDraft(raw([approach(step()), approach(step())], 1), context);
    expect(tie).toMatchObject({ recommended: 1, recommendationReason: "model reason" });
  });
});

describe("runPlanner", () => {
  const input: PlannerInput = {
    repoRoot: ".",
    plan,
    packs,
    graphs: [null],
    analyses,
    nfrApplied: [],
    counter,
  };

  it("asks for clarification without a model call when nothing has a start", async () => {
    const callModel = vi.fn();
    const out = await runPlanner({ ...input, packs: [{ ...packs[0]!, items: [] }] }, { callModel });
    expect(callModel).not.toHaveBeenCalled();
    expect(out).toMatchObject({ degraded: true, approaches: [{ name: "Needs clarification", steps: [] }] });
  });

  it("builds the mitigation-first approach when the model fails", async () => {
    const callModel = vi.fn(async () => {
      throw new Error("boom");
    });
    const out = await runPlanner(input, { callModel });
    expect(out).toMatchObject({ degraded: true, degradedReason: "boom", recommended: 0 });
    expect(out.approaches).toHaveLength(1);
    expect(out.approaches[0]!.steps.map((s) => [s.addresses, s.files[0]!.path, s.test])).toEqual([
      [["S1-R1"], "src/service.ts", "Add a test reproducing: risk 1"],
      [["S1-R2"], "src/service.ts", "Add a test reproducing: risk 2"],
    ]);
    const markdown = renderDraftPlan(plan, out, analyses);
    expect(markdown).toContain("## Recommended: Mitigation-first  (only approach: built by code)");
    expect(markdown).toContain("handles: S1-R1");
    expect(markdown).not.toContain("conflicts with");
  });
});
