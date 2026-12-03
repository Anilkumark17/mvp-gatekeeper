import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().default(4317),
  GROQ_API_KEY: z.string().min(1, "GROQ_API_KEY missing"),
  LLM_PROVIDER: z.enum(["groq", "gemini"]).default("groq"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GK_REVIEW_DEADLINE_S: z.coerce.number().positive().default(10),
  GK_PLAN_DEADLINE_S: z.coerce.number().positive().default(60),
  GK_MAX_RETRY_WAIT_S: z.coerce.number().default(2),
  GROQ_MODEL: z.string().default("qwen/qwen3-32b"),
  GK_SEED: z.coerce.number().default(42),
  GK_CONTEXT_TOKEN_LIMIT: z.coerce.number().default(6000),
  GROQ_ITPM_LIMIT: z.coerce.number().default(7000),
  GROQ_OTPM_LIMIT: z.coerce.number().default(1000),
  GROQ_TPD_LIMIT: z.coerce.number().default(200000),
  GK_OFFLINE: z.stringbool().default(false),
  GK_ENGINE_URL: z.string().optional(), // read by the CLI
  GK_WARM_REPOS: z.string().default(""), // comma-separated absolute paths
  GK_PARALLEL_SUBTASKS: z.coerce.number().int().positive().default(1),
  GK_GRAPH_TIMEOUT_MS: z.coerce.number().default(60000),
  GK_TOKENIZER: z.string().default("Qwen/Qwen3-8B"),
});

export const config = Env.parse(process.env);

if (config.LLM_PROVIDER === "gemini" && !config.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY missing");

export const MODEL = config.LLM_PROVIDER === "gemini" ? config.GEMINI_MODEL : config.GROQ_MODEL;