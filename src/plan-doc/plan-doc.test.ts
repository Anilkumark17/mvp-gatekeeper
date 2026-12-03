import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeDoc, runDocPlanner, type DocPlannerInput } from "./planner.js";
import { planStepTitles, relativeLink, renderPlanDoc, stripFrontMatter, type RenderInput } from "./render.js";

const repoRoot = path.resolve("repo");
const planPath = path.join(repoRoot, ".gatekeeper", "plans", "x.md");
const risk = (id: string, severity: "high" | "medium") => ({
  id,
  subtaskId: "S1",
  lens: "behaviour",
  severity,
  title: `title ${id}`,
  evidence: [{ file: "src/a.ts", line: 12, quote: "const a = 1;" }],
  explanation: "e",
  breaks: [],
  mitigation: "guard it",
});

const start = { role: "start", file: "src/a.ts", symbolId: "src/a.ts#run", startLine: 12 };
const limit = { id: "L1", text: "do not touch auth.ts", quote: "do not touch auth.ts", source: "prompt", kind: "scope" };
const input = {
  repoRoot,
  exists: () => false,
  plan: {
    goal: "Add retry",
    limits: [limit],
    subtasks: [{ id: "S1", title: "Retry", intent: "i", acceptance: "a" }],
    openQuestions: [],
  },
  packs: [{ subtaskId: "S1", tokens: 9, omitted: [], items: [start] }],
  graphs: [null],
  analyses: [{ subtaskId: "S1", risks: [risk("S1-R1", "high"), risk("S1-R2", "medium")] }],
  index: { files: { "src/a.ts": { symbols: [{ id: "src/a.ts#run", name: "run", startLine: 12, endLine: 20 }] } } },
  nfrApplied: [],
  counter: { count: () => 1, kind: "estimate" },
} as unknown as DocPlannerInput;

const step = {
  subtask: "S1",
  title: "Add retry",
  file: "src/a.ts",
  new: false,
  symbol: "run",
  change: "Wrap the call.",
  sketch: "",
  test: "t",
  handles: ["S1-R1"],
};
const raw = { overview: "o", steps: [step], outOfScope: [], verify: ["npm test"], alternative: null };

describe("normalizeDoc", () => {
  it("removes invented files, symbols and risk ids", () => {
    const steps = [
      { ...step, file: "src/nope.ts" },
      { ...step, symbol: "ghost", handles: ["S9-R9"] },
      { ...step, file: "src/b.ts", new: true, symbol: "added" },
    ];
    const doc = normalizeDoc({ ...raw, steps }, input);
    expect(doc.steps.map((s) => [s.file, s.symbol])).toEqual([
      [null, null],
      ["src/a.ts", null],
      ["src/b.ts", "added"],
    ]);
    expect(doc.dropped).toMatchObject({ files: 1, symbols: 2, riskIds: 1 });
  });

  it("flags conflicts, computes unaddressed risks and clips the sketch", () => {
    const sketch = Array.from({ length: 12 }, (_, i) => `line${i}`).join("\n");
    const doc = normalizeDoc({ ...raw, steps: [{ ...step, change: "Edit auth.ts too.", sketch }] }, input);
    expect(doc.conflicts).toEqual(["L1"]);
    expect(doc.unaddressedRisks).toEqual(["S1-R2"]);
    expect(doc.steps[0]!.sketch.split("\n")).toHaveLength(8);
  });
});

describe("renderPlanDoc", () => {
  const render = (doc: RenderInput["doc"]) =>
    renderPlanDoc({
      ...(input as unknown as RenderInput),
      planPath,
      created: new Date(0),
      prompt: "add retry",
      model: "p/m",
      degraded: [],
      facts: [],
      answers: [],
      openQuestions: [],
      doc,
    });

  it("links relative to the plan file", () => {
    expect(relativeLink(planPath, repoRoot, "src/a.ts", 12)).toBe("../../src/a.ts#L12");
  });

  it("writes front matter, links, checkboxes, the risk table and the footer", () => {
    const text = render({ ...normalizeDoc(raw, input), degraded: false, degradedReason: "" });
    expect(text).toMatch(/^---\ngatekeeper: plan\nstatus: draft\ncreated: /);
    expect(text).toContain("- [ ] **1. Add retry** ([S1](#)) · [`src/a.ts`](../../src/a.ts#L12) · `run`");
    expect(text).toContain("| S1-R2 title S1-R2 | medium | [src/a.ts:12](../../src/a.ts#L12) | **not handled** |");
    expect(text).toContain("- [ ] npm test");
    expect(text).toContain(`Review this plan before building: \`gk review --plan "${planPath}" "add retry"\``);
    expect(stripFrontMatter(text).startsWith("# Add retry")).toBe(true);
    expect(planStepTitles(text)).toEqual(["Add retry"]);
  });

  it("says at the top when the plan was built without the model", async () => {
    const doc = await runDocPlanner(input, {
      callModel: (async () => {
        throw new Error("deadline");
      }) as never,
    });
    expect(doc.steps.map((s) => s.handles)).toEqual([["S1-R1"], ["S1-R2"]]);
    expect(render(doc)).toContain("# Add retry\n\n> ⚠ Degraded: this plan was built by code without the model (deadline).");
  });
});
