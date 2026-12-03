import { Router } from "express";
import { parsePlan } from "../plan-parser/index.js";
import { PlanRequestSchema } from "../types/plan.js";

export function createPlanRouter(deps = { parsePlan }): Router {
  const router = Router();

  router.post("/plan", async (req, res) => {
    const body = PlanRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "invalid_request", issues: body.error.issues });
      return;
    }
    try {
      res.json({ plan: await deps.parsePlan(body.data) });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: "model_failed", message });
    }
  });

  return router;
}
