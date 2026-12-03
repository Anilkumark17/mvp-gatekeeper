import { z } from "zod";
import { callModel } from "../llm/groq.js";

const Schema = z.object({
  goal: z.string(),
  subtasks: z.array(z.string()).min(1),
});

const t0 = Date.now();
const out = await callModel({
  task: "ping",
  system: "You split a developer request into a goal and subtasks.",
  user: process.argv[2] ?? "Add rate limiting to the /login route in an Express app.",
  schema: Schema,
});
console.log(JSON.stringify(out, null, 2));
console.log(`${Date.now() - t0}ms`);
