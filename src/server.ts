import express from "express";
import { config } from "./config.js";
import { createPlanRouter } from "./routes/plan.js";

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(createPlanRouter());

app.get("/health", (_req, res) => {
  res.json({ ok: true, model: config.GROQ_MODEL });
});

app.listen(config.PORT, () => {
  console.log(`gatekeeper engine on :${config.PORT}`);
});