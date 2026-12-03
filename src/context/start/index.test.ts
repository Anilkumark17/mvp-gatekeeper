import { describe, expect, it, vi } from "vitest";
import type { callModel } from "../../llm/groq.js";
import type { Candidate, SearchResult } from "../index/search.js";
import { selectStart } from "./index.js";
import { buildRerankPrompt } from "./prompt.js";
import { expandTerms } from "../expand/index.js";

// Keeps the real model layer (and its config) out of these tests.
vi.mock("../../llm/groq.js", () => ({ callModel: vi.fn() }));

const candidate = (name: string): Candidate => ({
  symbol: {
    id: `a.ts#${name}`,
    kind: "function",
    name,
    file: "a.ts",
    startLine: 1,
    endLine: 2,
    exported: true,
    params: [],
    signature: `function ${name}()`,
    doc: "",
  },
  score: 9,
  matched: ["login"],
  reasons: ["name:signin (variant of login) +3.5"],
  routes: [],
});

const search = (...names: string[]): SearchResult => ({
  candidates: names.map(candidate),
  topScore: names.length > 0 ? 9 : 0,
  lowConfidence: names.length === 0,
  terms: ["login"],
});

const subtask = { id: "S1", title: "Limit login", intent: "i", acceptance: "a" };
const hash = () => "0123456789abcdef";
const stub = (impl: () => Promise<unknown>) => ({ callModel: vi.fn(impl) as unknown as typeof callModel });

describe("selectStart", () => {
  it("makes no model call without candidates", async () => {
    const deps = stub(async () => ({}));
    const out = await selectStart(subtask, search(), [], hash, deps);
    expect(deps.callModel).not.toHaveBeenCalled();
    expect(out).toMatchObject({ source: "no-candidates", confidence: "low", start: null });
    expect(out.question).toContain("Limit login");
  });

  it("falls back to code order when the model throws", async () => {
    const deps = stub(async () => {
      throw new Error("boom");
    });
    const out = await selectStart(subtask, search("x", "y"), [], hash, deps);
    expect(out).toMatchObject({ source: "code-fallback", confidence: "medium", question: "" });
    expect(out).toMatchObject({ degraded: true, degradedReason: "boom" });
    expect(out.ranked.map((c) => [c.symbol.name, c.modelReason])).toEqual([
      ["x", ""],
      ["y", ""],
    ]);
    expect(out.start?.symbol.name).toBe("x");
  });

  it("maps model indexes to candidates", async () => {
    const deps = stub(async () => ({
      ranked: [{ index: 1, reason: "does it" }],
      start: 1,
      confidence: "high",
      question: "",
    }));
    const out = await selectStart(subtask, search("x", "y"), [], hash, deps);
    expect(out).toMatchObject({ source: "model", subtaskId: "S1" });
    expect(out.start?.symbol.name).toBe("y");
  });
});

describe("buildRerankPrompt", () => {
  const build = () => buildRerankPrompt(subtask, search("x", "y", "z").candidates, hash).user;

  it("numbers blocks from 0, includes leaf hashes and is stable", () => {
    const user = build();
    expect([...user.matchAll(/^\[(\d+)\]/gm)].map((m) => m[1])).toEqual(["0", "1", "2"]);
    expect(user.match(/h:01234567\n/g)).toHaveLength(3);
    expect(user).toContain("matched: signin→login");
    expect(build()).toBe(user);
  });
});

describe("compact prompt", () => {
  const many = Array.from({ length: 40 }, (_, i) => {
    const c = candidate(`f${i}`);
    const file = `apps/api/src/${i % 2 ? "a" : "b"}/x.ts`;
    return { ...c, symbol: { ...c.symbol, file, id: `${file}#f${i}`, signature: "s".repeat(200) } };
  });
  const { user } = buildRerankPrompt(subtask, many, hash);

  it("sends 25 blocks at most, with the common prefix once and no empty routes", () => {
    expect(user.match(/^\[\d+\]/gm)).toHaveLength(25);
    expect(user.split("apps/api/src/")).toHaveLength(2);
    expect(user).toContain("root: apps/api/src/\n");
    expect(user).toContain("[0] b/x.ts#f0");
    expect(user).not.toContain("routes:");
    expect(user).not.toContain("s".repeat(121));
  });
});
