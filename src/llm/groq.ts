import type { RunnableConfig } from "@langchain/core/runnables";
import { ChatGroq } from "@langchain/groq";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { config } from "../config.js";
import { loadedCounter, type TokenCounter } from "../context/pack/tokenizer.js";
import { createTokenBudget, sleep } from "./budget.js";
import { jsonInstruction } from "./json.js";
import { estimateTokens } from "./tokens.js";
import { diskUsage, memoryUsage, QuotaExhaustedError, todayUsage, type DailyUsage, type UsageStore } from "./usage.js";

export { estimateTokens, QuotaExhaustedError };

export const getUsage = (): Promise<DailyUsage> => todayUsage(diskUsage);

const DEFAULT_OUTPUT_RESERVE = 1024;
const OUTPUT_SAFETY = 0.9;
const WARN_AT = 0.8;
let warned = false; // once per process

const llm = new ChatGroq({
  apiKey: config.GROQ_API_KEY,
  model: config.GROQ_MODEL,
  temperature: 0,
  maxRetries: 0, // callModel owns all retries
});

const CACHE_DIR = path.resolve(".gatekeeper/cache");

export interface ModelCall<T extends z.ZodTypeAny> {
  task: string;
  system: string;
  user: string;
  schema: T;
  method?: "functionCalling" | "jsonMode"; // default functionCalling; not part of the cache key
  maxTokens?: number; // max output tokens; not part of the cache key
}

export type Messages = [string, string][];

export type ChainFactory = (
  schema: z.ZodTypeAny,
  options: { name: string; method?: "jsonMode" },
) => { invoke(messages: Messages, options: RunnableConfig): Promise<{ parsed: unknown; raw: unknown }> };

export interface AnswerCache {
  read(key: string): Promise<unknown | null>;
  write(key: string, value: unknown): Promise<void>;
}

const groqChain: ChainFactory = (schema, options) =>
  llm.withStructuredOutput(schema as z.ZodType<Record<string, unknown>>, { ...options, includeRaw: true });

const diskCache: AnswerCache = {
  async read(key) {
    try {
      return JSON.parse(await readFile(path.join(CACHE_DIR, `${key}.json`), "utf8"));
    } catch {
      return null;
    }
  },
  async write(key, value) {
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(value, null, 2));
  },
};

function cacheKey(call: ModelCall<z.ZodTypeAny>): string {
  return createHash("sha256")
    .update(JSON.stringify({
      model: config.GROQ_MODEL,
      seed: config.GK_SEED,
      task: call.task,
      system: call.system,
      user: call.user,
      schema: z.toJSONSchema(call.schema),
    }))
    .digest("hex");
}

function log(message: string): void {
  if (process.env.GK_DEBUG) console.error(`[llm] ${message}`);
}

interface ApiError {
  status?: number;
  message?: string;
  headers?: { get?: (name: string) => string | null } & Record<string, unknown>;
}

const asApiError = (err: unknown): ApiError => (typeof err === "object" && err !== null ? err : {});

// Seconds to wait after a 429: the retry-after header, then the message, then 20.
function retryAfterSeconds(err: ApiError): number {
  const header = err.headers?.get ? err.headers.get("retry-after") : err.headers?.["retry-after"];
  if (typeof header === "string" && header.trim() !== "" && Number.isFinite(Number(header))) return Number(header);
  const match = /try again in (?:(\d+)m)?(\d+(?:\.\d+)?)s/i.exec(err.message ?? "");
  return match ? Number(match[1] ?? 0) * 60 + Number(match[2]) : 20;
}

function usageOf(raw: unknown): { input_tokens?: number; output_tokens?: number } {
  return (raw as { usage_metadata?: object } | null | undefined)?.usage_metadata ?? {};
}

export function createModelCaller(
  deps: {
    createChain?: ChainFactory;
    cache?: AnswerCache;
    itpmLimit?: number;
    maxRetries?: number;
    loadedCounter?: () => TokenCounter | undefined;
    otpmLimit?: number;
    tpdLimit?: number;
    usage?: UsageStore;
  } = {},
) {
  const createChain = deps.createChain ?? groqChain;
  const cache = deps.cache ?? diskCache;
  const maxRetries = deps.maxRetries ?? config.GK_MAX_RETRIES;
  const budget = createTokenBudget(deps.itpmLimit ?? config.GROQ_ITPM_LIMIT, log);

  const otpmLimit = deps.otpmLimit ?? config.GROQ_OTPM_LIMIT;
  const tpdLimit = deps.tpdLimit ?? config.GROQ_TPD_LIMIT;
  const outputBudget = createTokenBudget(otpmLimit, log);
  // An injected chain makes no real call, so it must not touch the usage file.
  const usage = deps.usage ?? (deps.createChain ? memoryUsage() : diskUsage);

  async function checkDailyQuota(estimate: number): Promise<void> {
    const today = await todayUsage(usage);
    const used = today.inputTokens + today.outputTokens;
    if (used + estimate > tpdLimit) throw new QuotaExhaustedError(`daily token limit reached: ${used}/${tpdLimit}`);
    if (used >= tpdLimit * WARN_AT && !warned) {
      warned = true;
      console.error(`[llm] warning: ${used} of ${tpdLimit} daily tokens used`);
    }
  }

  async function recordUsage(input: number, output: number): Promise<void> {
    const today = await todayUsage(usage);
    await usage.write({
      date: today.date,
      inputTokens: today.inputTokens + input,
      outputTokens: today.outputTokens + output,
      calls: today.calls + 1,
    });
  }

  const countTokens = (text: string): number => {
    const counter = (deps.loadedCounter ?? loadedCounter)();
    return counter?.kind === "qwen" ? counter.count(text) : estimateTokens(text);
  };

  // One request, within the token budget, retried on 429.
  async function request(call: ModelCall<z.ZodTypeAny>, system: string, method?: "jsonMode"): Promise<unknown> {
    const estimate = countTokens(system + call.user);
    const chain = createChain(call.schema, {
      name: call.task.replace(/[^a-zA-Z0-9_]/g, "_"),
      ...(method ? { method } : {}),
    });
    // The provider never accepts more output than its per-minute limit, so no request asks for more.
    const options: RunnableConfig & { seed: number; max_completion_tokens?: number } = {
      seed: config.GK_SEED,
      ...(call.maxTokens ? { max_completion_tokens: Math.min(call.maxTokens, otpmLimit) } : {}),
    };
    const outputReserve = call.maxTokens ?? DEFAULT_OUTPUT_RESERVE;
    // A reservation above the cap could never be granted, so it takes the whole window.
    const outputShare = Math.min(outputReserve, Math.floor(otpmLimit * OUTPUT_SAFETY));

    for (let retry = 0; ; retry++) {
      await checkDailyQuota(estimate + outputReserve);
      const reservation = await budget.reserve(estimate, call.task);
      const output = await outputBudget.reserve(outputShare, call.task);
      try {
        const out = await chain.invoke(
          [
            ["system", system],
            ["human", call.user],
          ],
          options,
        );
        const actual = usageOf(out.raw);
        reservation.record(actual.input_tokens ?? estimate);
        output.record(actual.output_tokens ?? outputShare);
        await recordUsage(actual.input_tokens ?? estimate, actual.output_tokens ?? outputReserve);
        return out.parsed;
      } catch (err) {
        const apiError = asApiError(err);
        // A rejected request produced no output.
        output.release();
        if (apiError.status !== 429) throw err;
        reservation.release();
        if (retry >= maxRetries) throw err;
        const seconds = retryAfterSeconds(apiError) + 1;
        log(`429 on ${call.task}: waiting ${seconds}s (retry ${retry + 1} of ${maxRetries})`);
        await sleep(seconds * 1000);
      }
    }
  }

  return async function callModel<T extends z.ZodTypeAny>(call: ModelCall<T>): Promise<z.infer<T>> {
    const key = cacheKey(call);
    const cached = await cache.read(key);
    if (cached !== null) {
      log(`cache hit ${call.task} ${key.slice(0, 12)}`);
      return call.schema.parse(cached);
    }

    const asJson = () => request(call, call.system + jsonInstruction(call.schema), "jsonMode");
    let out: unknown;
    if (call.method === "jsonMode") {
      out = await asJson();
    } else {
      try {
        out = await request(call, call.system);
      } catch (err) {
        const apiError = asApiError(err);
        if (apiError.status !== 400 || !apiError.message?.includes("tool_use_failed")) throw err;
        log(`tool_use_failed on ${call.task}: retrying once in JSON mode`);
        // Same cache key: the method is a transport detail, not part of the answer.
        out = await asJson();
      }
    }

    const parsed = call.schema.parse(out);
    await cache.write(key, parsed);
    log(`cache miss ${call.task} ${key.slice(0, 12)}`);
    return parsed;
  };
}

export const callModel = createModelCaller();
