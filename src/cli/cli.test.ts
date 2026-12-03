import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { run, type CliDeps } from "./index.js";

const response = (openQuestions: string[] = []) => ({
  status: 200,
  text: JSON.stringify({
    plan: { goal: "g", limits: [], subtasks: [{ id: "S1", title: "T" }] },
    subtasks: [{ subtaskId: "S1", start: "a#f", entry: null, callers: [], packTokens: 1, risks: [] }],
    openQuestions,
    draftPlan: {
      approaches: [{ name: "A", steps: [], unaddressedRisks: [], conflicts: [] }],
      recommended: 0,
      recommendationReason: "r",
    },
    degraded: [],
    timings: { total: 1500 },
    runDir: "dir",
  }),
});

function setup(over: Partial<CliDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const ask = vi.fn(async () => "yes");
  const deps: Partial<CliDeps> = {
    post: async (_url, body) => {
      bodies.push(body as Record<string, unknown>);
      return response(["Which?"]);
    },
    ask,
    repoRoot: () => "/repo",
    isTTY: { stdin: true, stdout: false },
    out: (t) => void out.push(t),
    err: (t) => void err.push(t),
    engineUrl: "http://engine",
    ...over,
  };
  return { cli: (...args: string[]) => run(["review", "change it", ...args], deps), out, err, bodies, ask };
}

describe("gk review", () => {
  it("exits 3 when the engine is unreachable", async () => {
    const { cli, err } = setup({
      post: async () => {
        throw Object.assign(new Error("connect"), { code: "ECONNREFUSED" });
      },
    });
    expect(await cli()).toBe(3);
    expect(err).toEqual(["GateKeeper engine is not running. Start it with: npm run dev"]);
  });

  it("asks questions and sends answers for at most 2 rounds", async () => {
    const { cli, bodies, ask, out } = setup();
    expect(await cli()).toBe(0);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(bodies).toHaveLength(3);
    expect(bodies[1]!.answers).toEqual([{ question: "Which?", answer: "yes" }]);
    expect(out.join("\n")).toContain("Open questions:\n- Which?");
    expect(out[0]).toContain("GateKeeper review · /repo · 1.5s · degraded: none");
  });

  it("skips questions with --no-ask and passes --offline", async () => {
    const { cli, bodies, ask } = setup();
    await cli("--no-ask", "--offline");
    expect(ask).not.toHaveBeenCalled();
    expect(bodies).toEqual([{ repoRoot: "/repo", prompt: "change it", offline: true }]);
  });

  it("prints the raw response with --json", async () => {
    const { cli, out } = setup();
    await cli("--json", "--no-ask");
    expect(out).toEqual([response(["Which?"]).text]);
  });

  it("resolves the repository from --repo, and exits 3 outside one", async () => {
    const repoRoot = vi.fn((from: string) => from);
    const { cli, bodies } = setup({ repoRoot });
    await cli("--repo", "some/dir", "--no-ask");
    expect(repoRoot.mock.calls[0]![0]).toMatch(/some[\\/]dir$/);
    expect(bodies[0]!.repoRoot).toBe(repoRoot.mock.calls[0]![0]);
    const outside = setup({
      repoRoot: () => {
        throw new Error("no");
      },
    });
    expect(await outside.cli()).toBe(3);
    expect(outside.err[0]).toContain("not a git repository");
  });
});

describe("gk plan", () => {
  const summary = { goal: "g", steps: 1, high: 0, medium: 0, notHandled: 0, conflicts: [] };
  const written = { questions: [], result: { path: "/p.md", markdown: "", degraded: [], timings: {}, summary } };
  const go = async (flags: string[]) => {
    const bodies: Record<string, unknown>[] = [];
    const out: string[] = [];
    const ask = vi.fn(async () => "yes");
    const code = await run(["plan", "change it", ...flags], {
      post: async (_url, body) => {
        bodies.push(body as Record<string, unknown>);
        const answered = (body as { answers?: unknown }).answers !== undefined;
        return { status: 200, text: JSON.stringify(answered ? written : { questions: ["Which?"] }) };
      },
      ask,
      repoRoot: () => "/repo",
      isTTY: { stdin: true, stdout: false },
      out: (t) => void out.push(t),
      err: (t) => void out.push(t),
      engineUrl: "http://x",
    });
    return { code, bodies, out, ask };
  };

  it("asks the questions and sends the answers", async () => {
    const { code, bodies, out } = await go([]);
    expect(code).toBe(0);
    expect(bodies[1]!.answers).toEqual([{ question: "Which?", answer: "yes" }]);
    expect(out[0]).toContain("Plan written: /p.md\ng\nSteps: 1");
  });

  it("continues without answers under --no-ask and passes --out", async () => {
    const { bodies, ask } = await go(["--no-ask", "--out", "x.md"]);
    expect(ask).not.toHaveBeenCalled();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ answers: [] });
    expect(bodies[0]!.out).toMatch(/x\.md$/);
  });

  it("strips the front matter of a plan file it is given", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "gk cli "));
    const file = path.join(dir, "p.md");
    await writeFile(file, "---\ngatekeeper: plan\nstatus: draft\n---\n\n# Goal\n");
    const { bodies } = await go(["--no-ask", "--plan", file]);
    expect(bodies[0]!.plan).toBe("# Goal\n");
    await rm(dir, { recursive: true, force: true });
  });
});
