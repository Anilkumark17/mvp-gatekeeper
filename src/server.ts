import express from "express";
import { config, MODEL } from "./config.js";
import { createPlanRouter } from "./routes/plan.js";
import { warmState, warmUp } from "./review/warm.js";
import { createReviewRouter } from "./routes/review.js";

const warmRepos = config.GK_WARM_REPOS.split(",").map((r) => r.trim()).filter(Boolean);

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(createPlanRouter());
app.use(createReviewRouter());

app.get("/health", (_req, res) => {
  res.json({ ok: true, provider: config.LLM_PROVIDER, model: MODEL, warm: warmState });
});

app.listen(config.PORT, () => {
  console.log(`gatekeeper engine on :${config.PORT}`);
  void warmUp(warmRepos);
});