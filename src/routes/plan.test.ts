import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { ParsedPlan, PlanRequest } from "../types/plan.js";
import { createPlanRouter } from "./plan.js";

// Keeps the real model layer (and its config) out of these tests.
vi.mock("../plan-parser/index.js", () => ({ parsePlan: vi.fn() }));

const plan: ParsedPlan = {
  goal: "Login is rate limited.",
  limits: [],
  subtasks: [],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
};

function appWith(parsePlan: (req: PlanRequest) => Promise<ParsedPlan>) {
  const app = express();
  app.use(express.json());
  app.use(createPlanRouter({ parsePlan }));
  return app;
}

const valid = { prompt: "Add rate limiting to /login." };

describe("POST /plan", () => {
  it("returns 200 with the parsed plan", async () => {
    const res = await request(appWith(async () => plan)).post("/plan").send(valid);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ plan });
  });

  it("returns 400 for an invalid body", async () => {
    const stub = vi.fn(async () => plan);
    const res = await request(appWith(stub)).post("/plan").send({ prompt: "hi" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_request");
    expect(stub).not.toHaveBeenCalled();
  });

  it("returns 502 when parsing throws", async () => {
    const res = await request(
      appWith(async () => {
        throw new Error("boom");
      }),
    )
      .post("/plan")
      .send(valid);
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "model_failed", message: "boom" });
  });
});
