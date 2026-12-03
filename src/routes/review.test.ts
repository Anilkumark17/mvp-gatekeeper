import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ModelCall } from "../llm/groq.js";
import { createReviewRouter, type ReviewDeps } from "./review.js";

let repo: string;
beforeAll(async () => {
  repo = await mkdtemp(path.join(os.tmpdir(), "gk review "));
});
afterAll(async () => {
  await rm(repo, { recursive: true, force: true });
});

const pack = {
  subtaskId: "S1",
  text: "PACK TEXT",
  tokens: 3,
  budget: 4000,
  tokenizer: "estimate" as const,
  items: [],
  omitted: [],
  degraded: false,
  degradedReasons: [],
};
const draft = {
  approaches: [
    { name: "A", summary: "s", steps: [], tradeoffs: "", unaddressedRisks: [], conflicts: [], missingTests: 0 },
  ],
  recommended: 0,
  modelRecommended: 0,
  recommendationReason: "r",
  dropped: { invalidFiles: 0, invalidRiskRefs: 0, overCap: 0 },
  degraded: false,
  degradedReason: "",
  promptTokens: 0,
};

function setup(over: Partial<ReviewDeps> = {}) {
  const calls: ModelCall<never>[] = [];
  const parsePlan = vi.fn<ReviewDeps["parsePlan"]>(async (req, deps) => {
    await deps!.callModel({ task: "t", system: "", user: "", schema: {} as never });
    return {
      goal: req.prompt,
      limits: [],
      subtasks: [{ id: "S1", title: "T", intent: "i", acceptance: "a" }],
      openQuestions: ["Which?"],
      droppedLimits: 0,
      rejectedLimits: 0,
      truncatedSubtasks: 0,
      droppedSubtasks: 0,
    };
  });
  const app = express();
  app.use(express.json());
  app.use(
    createReviewRouter({
      isTopLevel: async () => true,
      parsePlan,
      callModel: (async (call: ModelCall<never>) => void calls.push(call)) as unknown as ReviewDeps["callModel"],
      runContextAgent: async () => ({
        packs: [pack],
        openQuestions: ["Which?"],
        changes: {} as never,
        index: {} as never,
        graphs: [null],
      }),
      loadTokenCounter: async () => ({ count: (t: string) => t.length, kind: "estimate" }),
      runStaticChecksForPlan: async () => [],
      loadNfrRules: async () => ({ rules: [], warnings: [] }),
      runAnalyser: async () => [],
      runPlanner: async () => draft,
      getUsage: async () => ({ date: "d", inputTokens: 0, outputTokens: 0, calls: 0 }),
      ...over,
    }),
  );
  const post = (body: object) => request(app).post("/review").send(body);
  return { app, post, parsePlan, calls };
}

const body = () => ({ repoRoot: repo, prompt: "Add rate limiting" });

describe("POST /review", () => {
  it("appends answers, passes offline to the model and saves the run", async () => {
    const { post, parsePlan, calls } = setup();
    const res = await post({ ...body(), answers: [{ question: "Which?", answer: "login" }], offline: true });
    expect(res.status).toBe(200);
    expect(parsePlan.mock.calls[0]![0].prompt).toBe("Add rate limiting\n\nClarifications:\n- Q: Which?\n  A: login");
    expect(calls[0]!.offline).toBe(true);
    expect(res.body.openQuestions).toEqual(["Which?"]);
    expect(res.text).not.toContain("PACK TEXT");
    const read = (file: string) => readFile(path.join(res.body.runDir, file), "utf8");
    expect(JSON.parse(await read("review.json")).packs[0].text).toBe("PACK TEXT");
    expect(await read("packs/S1.md")).toBe("PACK TEXT");
    expect(await read("PLAN-DRAFT.md")).toContain("## Recommended: A");
  });

  it("leaves the offline setting alone when not given", async () => {
    const { post, calls } = setup();
    await post(body());
    expect(calls[0]).not.toHaveProperty("offline");
  });

  it("answers 400, 422 and 502 with the stage", async () => {
    expect((await setup().post({ repoRoot: "relative", prompt: "hello there" })).body.stage).toBe("request");
    const notRepo = await setup({ isTopLevel: async () => false }).post(body());
    expect([notRepo.status, notRepo.body.stage]).toEqual([422, "repository"]);
    const failed = await setup({
      runAnalyser: async () => {
        throw new Error("boom");
      },
    }).post(body());
    expect(failed.status).toBe(502);
    expect(failed.body).toMatchObject({ stage: "analyse", message: "boom" });
  });
});

describe("review deadline", () => {
  it("returns in time when the model hangs, and says why", async () => {
    const hang = ((call: ModelCall<never>) =>
      new Promise((_, reject) => {
        call.signal?.addEventListener("abort", () => reject(new Error("deadline")), { once: true });
      })) as unknown as ReviewDeps["callModel"];
    const { post } = setup({ callModel: hang, deadlineMs: 7000 });
    const began = Date.now();
    const res = await post(body());
    expect(res.status).toBe(200);
    expect(Date.now() - began).toBeLessThan(7500);
    expect(res.body.degraded).toContain("plan");
    expect(res.body).toMatchObject({ deadlineMs: 7000, elapsedMs: expect.any(Number) });
  }, 15_000);
});

describe("progress stream", () => {
  it("sends stage events and then the result", async () => {
    const { post } = setup();
    const res = await post(body())
      .set("accept", "application/x-ndjson")
      .buffer(true)
      .parse((r, done) => {
        let text = "";
        r.on("data", (c) => (text += c));
        r.on("end", () => done(null, text));
      });
    const lines = (res.body as string).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ stage: "plan", status: "start" });
    expect(lines.at(-1).result.runDir).toBeDefined();
  });
});

describe("POST /plan-doc", () => {
  const send = (extra: object = {}) => {
    const runContextAgent = vi.fn<ReviewDeps["runContextAgent"]>(async () => ({
      packs: [pack],
      openQuestions: [],
      changes: {} as never,
      index: { files: {} } as never,
      graphs: [null],
    }));
    const runDocPlanner: ReviewDeps["runDocPlanner"] = async () => ({
      overview: "o",
      steps: [],
      outOfScope: [],
      verify: [],
      alternative: null,
      unaddressedRisks: [],
      conflicts: [],
      dropped: { files: 0, symbols: 0, riskIds: 0, steps: 0 },
      degraded: false,
      degradedReason: "",
    });
    const { app } = setup({ runContextAgent, runDocPlanner });
    const response = request(app).post("/plan-doc").send({ ...body(), ...extra }).then((r) => r);
    return { runContextAgent, response };
  };

  it("asks before any research", async () => {
    const { response, runContextAgent } = send();
    expect((await response).body).toEqual({ questions: ["Which?"] });
    expect(runContextAgent).not.toHaveBeenCalled();
  });

  it("writes the plan once answered, and refuses to overwrite another file", async () => {
    const res = await send({ answers: [] }).response;
    expect(res.body.result.path).toContain(path.join(".gatekeeper", "plans"));
    expect(await readFile(res.body.result.path, "utf8")).toContain("## Open questions\n- Which?");
    const other = path.join(repo, "notes.md");
    await writeFile(other, "mine");
    expect((await send({ answers: [], out: other }).response).status).toBe(502);
    expect(await readFile(other, "utf8")).toBe("mine");
  });
});
