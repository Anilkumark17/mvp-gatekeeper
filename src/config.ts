import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().default(4317),
  GROQ_API_KEY: z.string().min(1, "GROQ_API_KEY missing"),
  GROQ_MODEL: z.string().default("qwen/qwen3-32b"),
  GK_SEED: z.coerce.number().default(42),
  GK_CONTEXT_TOKEN_LIMIT: z.coerce.number().default(6000),
  GROQ_ITPM_LIMIT: z.coerce.number().default(7000),
  GROQ_OTPM_LIMIT: z.coerce.number().default(1000),
  GROQ_TPD_LIMIT: z.coerce.number().default(200000),
  GK_MAX_RETRIES: z.coerce.number().default(3),
  GK_GRAPH_TIMEOUT_MS: z.coerce.number().default(60000),
  GK_TOKENIZER: z.string().default("Qwen/Qwen3-8B"),
});

export const config = Env.parse(process.env);