import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { liveLine, timingTable } from "../cli/index.js";
import { runContextAgent } from "../context/agent.js";
import { cachedCallGraph } from "../context/graph/cache.js";
import type { CallGraph } from "../context/graph/types.js";
import type { IndexedSymbol, SymbolIndex } from "../context/index/types.js";
import { cachedLint } from "../engineering/static/eslint.js";
import { createTokenBudget } from "../llm/budget.js";
import { outputReservation } from "../llm/usage.js";
import { createDeadline, degradedKind } from "./deadline.js";
import { mapLimit } from "./limit.js";
import { warmState, warmUp } from "./warm.js";

let repo: string;
beforeAll(async () => {
  repo = await mkdtemp(path.join(os.tmpdir(), "gk step121 "));
});
afterAll(async () => {
  await rm(repo, { recursive: true, force: true });
});

const symbol = (name: string) => ({ id: `a.ts#${name}`, name, file: "a.ts" }) as IndexedSymbol;
const indexWith = (hash: string) => ({ files: { "a.ts": { hash }, "b.ts": { hash: "b" } } }) as unknown as SymbolIndex;
const graphFor = (start: IndexedSymbol) => ({ start, callers: [], callees: [], degraded: false }) as unknown as CallGraph;

describe("deadline", () => {
  it("shares the time, keeps reserves and skips a planner without its share", () => {
    let now = 0;
    const deadline = createDeadline(10_000, () => now);
    expect(deadline.budget("planParser")).toBe(2000);
    expect(deadline.budget("analyser")).toBe(3500);
    now = 8000;
    expect(deadline.budget("analyser")).toBe(0);
    expect(deadline.budget("planner")).toBe(0);
  });

  it("names why a stage degraded", () => {
    const reasons = ["deadline", "rate-limited (TPM)", "offline: no cached answer for x"].map(degradedKind);
    expect(reasons).toEqual(["deadline", "rate-limited", "offline"]);
  });

  it("does not let the budget wait past the call's end", async () => {
    const budget = createTokenBudget(100, () => {});
    await budget.reserve(80, "a");
    await expect(budget.reserve(80, "b", undefined, Date.now() + 1000)).rejects.toThrow("rate-limited");
  });
});

describe("output reservation", () => {
  it("uses half the cap until 5 samples, then p90 of them", () => {
    expect(outputReservation([10, 20, 30, 40], 600)).toBe(300);
    expect(outputReservation([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 600)).toBe(90);
  });
});

describe("local caches", () => {
  it("rebuilds the call graph only when an involved file changes", async () => {
    const build = vi.fn(async (_r: string, _i: SymbolIndex, start: IndexedSymbol) => graphFor(start));
    const run = { build, candidates: async () => ["b.ts"] };
    const get = (hash: string) => cachedCallGraph(repo, indexWith(hash), symbol("f"), { timeoutMs: 1 }, run);
    await get("1");
    await get("1");
    expect(build).toHaveBeenCalledTimes(1);
    await get("2");
    expect(build).toHaveBeenCalledTimes(2);
  });

  it("lints a file again only when its hash changes", async () => {
    const lint = vi.fn(async () => []);
    for (const hash of ["1", "1", "2"]) await cachedLint(repo, "a.ts", hash, lint);
    expect(lint).toHaveBeenCalledTimes(2);
  });
});

describe("speculative call graph", () => {
  const run = async (chosen: string) => {
    const built: string[] = [];
    const subtask = { id: "S1", title: "t", intent: "i", acceptance: "a" };
    await runContextAgent(
      repo,
      { goal: "g", limits: [], subtasks: [subtask] } as never,
      {
        locate: async (_r, _p, _d, onCandidate) => {
          onCandidate!(indexWith("1"), symbol("first"));
          const start = { symbol: symbol(chosen), score: 1, reasons: [] };
          return {
            results: [{ subtaskId: "S1", terms: [], ranked: [], start, question: "", degraded: false }],
            index: indexWith("1"),
            changes: { added: [], modified: [] },
          } as never;
        },
        buildCallGraph: (async (_r: string, _i: SymbolIndex, s: IndexedSymbol) => {
          built.push(s.name);
          return graphFor(s);
        }) as never,
        loadTokenCounter: async () => ({ count: () => 1, kind: "estimate" }),
      },
    ).catch(() => {}); // the stub graph is not enough for a pack
    return built;
  };

  it("reuses the speculative graph on a match and builds another on a mismatch", async () => {
    expect(await run("first")).toEqual(["first"]);
    expect((await run("other")).sort()).toEqual(["first", "other"]);
  });
});

describe("parallel subtasks", () => {
  it("keeps input order whatever finishes first", async () => {
    const slowFirst = (n: number) => new Promise<number>((resolve) => setTimeout(() => resolve(n), 30 - n * 10));
    expect(await mapLimit([0, 1, 2], 3, slowFirst)).toEqual([0, 1, 2]);
  });
});

describe("progress", () => {
  const event = { stage: "analyser", subtaskId: "S1", status: "end" as const, ms: 12, degraded: true, reason: "deadline" };

  it("renders the live line and the timing table", () => {
    expect(liveLine(event, 6200, 10)).toBe("analyser S1 · 6.2s / 10s");
    expect(timingTable([event])).toMatch(/analyser S1 +12 {2}yes +deadline/);
  });
});

describe("warm-up", () => {
  it("never throws and records each repository's state", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    await warmUp(["good", "bad"], {
      loadTokenCounter: async () => {
        throw new Error("no tokenizer");
      },
      warmRepo: async (root) => {
        if (root.endsWith("bad")) throw new Error("nope");
      },
    });
    expect(warmState).toMatchObject({ good: "ready", bad: "failed" });
    vi.restoreAllMocks();
  });
});
