import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ParsedPlan } from "../../types/plan.js";
import { runContextAgent } from "../agent.js";
import type { CallEdge, CallGraph } from "../graph/types.js";
import type { IndexedSymbol } from "../index/types.js";
import type { StartResult } from "../start/types.js";
import { buildContextPack, type PackInput } from "./build.js";
import { createReader, renderLines } from "./snippet.js";
import { loadTokenCounter, type TokenCounter } from "./tokenizer.js";

// Keeps the real model layer out of these tests.
vi.mock("../../llm/groq.js", () => ({ callModel: vi.fn() }));

const counter: TokenCounter = { count: (t) => Math.ceil(t.length / 4), kind: "estimate" };
let repo: string;

// A function of `size` lines: the signature, numbered statements and the closing brace.
const fn = (name: string, size: number) =>
  [
    `export function ${name}() {`,
    ...Array.from({ length: size - 2 }, (_, i) => `  step(${i + 2});`),
    "}",
  ].join("\n");

async function write(file: string, text: string) {
  await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
  await writeFile(path.join(repo, file), text);
}

const symbol = (file: string, name: string, startLine: number, endLine: number): IndexedSymbol => ({
  id: `${file}#${name}`,
  kind: "function",
  name,
  file,
  startLine,
  endLine,
  exported: true,
  params: [],
  signature: "",
  doc: "",
});

const main = symbol("src/main.ts", "main", 1, 5);
const big = symbol("src/big.ts", "big", 1, 300);
const helper = symbol("src/helper.ts", "helper", 1, 20);
const caller = symbol("src/caller.ts", "caller", 1, 60);

const edge = (s: IndexedSymbol, file: string, line: number): CallEdge => ({
  symbol: s,
  name: s.name,
  site: { file, line, text: "" },
  resolution: "type",
});

const candidate = (s: IndexedSymbol) => ({
  symbol: s,
  score: 1,
  matched: [],
  reasons: [],
  routes: [],
  modelReason: "",
});

const startOf = (s: IndexedSymbol | null, ranked: IndexedSymbol[] = []): StartResult => ({
  subtaskId: "S1",
  ranked: ranked.map(candidate),
  start: s ? candidate(s) : null,
  confidence: "high",
  question: "",
  source: "model",
  terms: [{ base: "main", variants: ["entry"] }],
  degraded: false,
  degradedReason: "",
});

const graphOf = (over: Partial<CallGraph> = {}): CallGraph => ({
  start: main,
  callers: [],
  callees: [],
  external: [],
  callersSource: "language-service",
  testCallers: 0,
  entry: null,
  stats: { ms: 1, filesLoaded: 1, mode: "language-service", workspacePackages: 0, workspaceResolutions: 0 },
  degraded: false,
  degradedReason: "",
  ...over,
});

const subtask = { id: "S1", title: "Change main", intent: "i", acceptance: "a" };
const plan: ParsedPlan = {
  goal: "g",
  limits: [{ id: "L1", text: "Keep the API", quote: "q", source: "prompt", kind: "scope" }],
  subtasks: [subtask],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
};

const build = (over: Partial<PackInput> = {}) =>
  buildContextPack({
    repoRoot: repo,
    subtask,
    plan,
    start: startOf(main),
    graph: graphOf(),
    changedFiles: [],
    counter,
    budget: 20_000,
    ...over,
  });

beforeAll(async () => {
  repo = await mkdtemp(path.join(os.tmpdir(), "gk pack "));
  await write("src/main.ts", fn("main", 5));
  await write("src/big.ts", fn("big", 300));
  await write("src/helper.ts", fn("helper", 20));
  await write("src/caller.ts", fn("caller", 60));
  await write("src/two.ts", `${fn("one", 5)}\n${fn("two", 5)}`);
});

afterAll(async () => {
  await rm(repo, { recursive: true, force: true });
});

describe("buildContextPack", () => {
  it("renders exact line numbers and code", async () => {
    const lines = await createReader(repo)("src/main.ts");
    expect(renderLines(lines, 2, 3)).toBe("    2|   step(2);\n    3|   step(3);");
  });

  it("puts the start first, in full", async () => {
    const pack = await build();
    expect(pack.items[0]).toMatchObject({ role: "start", form: "full", startLine: 1, endLine: 5 });
    expect(pack.text).toContain("### start · src/main.ts#main · src/main.ts:1-5\n```ts\n    1| export function main() {");
    expect(pack.text).toContain("Limits: L1 [scope] Keep the API\nSearch terms: main(entry)");
  });

  it("trims a long start but keeps callee call sites", async () => {
    const graph = graphOf({ callees: [edge(helper, "src/big.ts", 150)] });
    const pack = await build({ start: startOf(big), graph });
    expect(pack.items[0]).toMatchObject({ role: "start", form: "trimmed" });
    expect(pack.text).toContain("  150|   step(150);");
    expect(pack.text).toContain("     | … 109 lines omitted …");
    expect(pack.text).not.toContain("  100|   step(100);");
  });

  it("falls back to signature, then omits, within the budget", async () => {
    const graph = graphOf({ callees: [edge(helper, "src/main.ts", 2), edge(big, "src/main.ts", 3)] });
    const roomy = await build({ graph });
    const used = (await build()).tokens;
    const pack = await build({ graph, budget: used + 40 });
    expect(roomy.items[1]).toMatchObject({ role: "callee", form: "trimmed" });
    expect(pack.items.map((i) => [i.symbolId, i.form])).toEqual([
      [main.id, "full"],
      [helper.id, "signature"],
    ]);
    expect(pack.omitted).toEqual([{ symbolId: big.id, role: "callee", reason: "budget" }]);
    expect(pack.tokens).toBeLessThanOrEqual(pack.budget);
  });

  it("centres the caller window on the call and clips it", async () => {
    const middle = await build({ graph: graphOf({ callers: [edge(caller, "src/caller.ts", 30)] }) });
    expect(middle.items[1]).toMatchObject({ role: "caller", form: "window" });
    expect(middle.text).toContain("   22|   step(22);");
    expect(middle.text).toContain("   38|   step(38);");
    expect(middle.text).not.toContain("   39|   step(39);");
    const end = await build({ graph: graphOf({ callers: [edge(caller, "src/caller.ts", 58)] }) });
    expect(end.text).toContain("   60| }\n```");
  });

  it("keeps a symbol only in its earliest role", async () => {
    const graph = graphOf({ callees: [edge(helper, "src/main.ts", 2)] });
    const pack = await build({ graph, start: startOf(main, [main, helper]) });
    expect(pack.items.map((i) => i.role)).toEqual(["start", "callee"]);
  });

  it("merges adjacent ranges of one file into one block", async () => {
    const one = symbol("src/two.ts", "one", 1, 5);
    const two = symbol("src/two.ts", "two", 6, 10);
    const pack = await build({ start: startOf(one), graph: graphOf({ callees: [edge(two, "src/two.ts", 2)] }) });
    expect(pack.items).toHaveLength(1);
    expect(pack.items[0]).toMatchObject({ role: "start", startLine: 1, endLine: 10 });
    expect(pack.text.match(/^### /gm)).toHaveLength(1);
  });

  it("merges overlapping symbol ranges into one block", async () => {
    await write("src/klass.ts", fn("klass", 550));
    const cls = symbol("src/klass.ts", "Handler", 539, 550);
    const method = symbol("src/klass.ts", "Handler.run", 542, 549);
    const pack = await build({ start: startOf(main, [cls, method]) });
    const blocks = pack.items.filter((i) => i.file === "src/klass.ts");
    expect(blocks).toMatchObject([{ role: "related", symbolId: cls.id, merged: [method.id], startLine: 539, endLine: 550 }]);
    expect(pack.text.match(/^### related/gm)).toHaveLength(1);
    expect(blocks[0]!.tokens).toBe(counter.count(pack.text.slice(pack.text.indexOf("### related"))));
  });

  it("marks changed files", async () => {
    const pack = await build({ changedFiles: ["src/main.ts"] });
    expect(pack.items[0]?.changed).toBe(true);
    expect(pack.text).toContain("src/main.ts:1-5 · changed");
  });

  it("words the entry, caller and external lines carefully", async () => {
    const graph = graphOf({
      entry: { kind: "route", text: "POST /x", file: "r.ts", line: 3 },
      testCallers: 2,
      external: [{ name: "z.object", module: "zod", site: { file: "src/main.ts", line: 2, text: "" } }],
    });
    const { text } = await build({ graph });
    expect(text).toContain("Entry: POST /x (r.ts:3)");
    expect(text).toContain("Callers: no typed callers found (dynamic or injected calls are not detected)");
    expect(text).toContain("Test callers excluded: 2");
    expect(text).toContain("### external calls\n- zod.z.object at src/main.ts:2");
    expect(text.toLowerCase()).not.toContain("unused");
    expect(text.toLowerCase()).not.toContain("no callers");
  });

  it("returns the header only when there is no start", async () => {
    const pack = await build({ start: startOf(null), graph: null });
    expect(pack.items).toEqual([]);
    expect(pack.text).not.toContain("###");
    expect(pack.omitted).toEqual([{ symbolId: null, role: "start", reason: "no starting function" }]);
  });

  it("is byte-identical for identical inputs", async () => {
    const graph = graphOf({ callees: [edge(helper, "src/main.ts", 2)] });
    expect((await build({ graph })).text).toBe((await build({ graph })).text);
  });

  it("carries over degraded reasons", async () => {
    const pack = await build({
      start: { ...startOf(main), degraded: true, degradedReason: "a" },
      expansion: { degraded: true, degradedReason: "b" },
      graph: graphOf({ degraded: true, degradedReason: "c" }),
    });
    expect(pack.degraded).toBe(true);
    expect(pack.degradedReasons).toEqual(["starting function: a", "query expansion: b", "call graph: c"]);
  });
});

describe("loadTokenCounter", () => {
  it("falls back to the estimate when loading fails", async () => {
    const loaded = await loadTokenCounter(async () => {
      throw new Error("offline");
    });
    expect(loaded.kind).toBe("estimate");
    expect(loaded.count("1234567")).toBe(3);
  });
});

describe("runContextAgent", () => {
  it("locates once, builds one graph and pack per subtask, and dedupes questions", async () => {
    const subtasks = [subtask, { ...subtask, id: "S2" }, { ...subtask, id: "S3" }];
    const results = [
      { ...startOf(main), question: "Which?" },
      { ...startOf(helper), subtaskId: "S2", question: "Which?" },
      { ...startOf(null), subtaskId: "S3", question: "Where?" },
    ];
    const locate = vi.fn(async () => ({
      results,
      searches: {},
      stats: { mode: "full" as const, extracted: 0, removed: 0, ms: 0 },
      expansionFailed: false,
      expansionDegradedReason: "",
      index: { version: 1 as const, rootHash: "r", files: {} },
      changes: {
        repoRoot: repo,
        firstRun: false,
        rootHash: "r",
        previousRootHash: "r",
        added: [],
        modified: [],
        deleted: [],
        comparisons: 1,
        fileCount: 0,
        ms: 0,
      },
    }));
    const buildCallGraph = vi.fn(async () => graphOf());
    const out = await runContextAgent(
      repo,
      { ...plan, subtasks },
      { locate, buildCallGraph, loadTokenCounter: async () => counter },
    );
    expect(locate).toHaveBeenCalledTimes(1);
    expect(buildCallGraph).toHaveBeenCalledTimes(2);
    expect(out.packs.map((p) => p.subtaskId)).toEqual(["S1", "S2", "S3"]);
    expect(out.openQuestions).toEqual(["Which?", "Where?"]);
  });
});
