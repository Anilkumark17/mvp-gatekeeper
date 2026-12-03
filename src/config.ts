import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().default(4317),
  GROQ_API_KEY: z.string().min(1, "GROQ_API_KEY missing"),
  GROQ_MODEL: z.string().default("qwen/qwen3-32b"),
  GK_SEED: z.coerce.number().default(42),
  GK_CONTEXT_TOKEN_LIMIT: z.coerce.number().default(6000),
  GROQ_ITPM_LIMIT: z.coerce.number().default(7000),
  GK_MAX_RETRIES: z.coerce.number().default(3),
});

export const config = Env.parse(process.env);