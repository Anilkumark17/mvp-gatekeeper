import type { RunnableConfig } from "@langchain/core/runnables";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { config, MODEL } from "../config.js";
import { loadedCounter, type TokenCounter } from "../context/pack/tokenizer.js";
import { createTokenBudget, RateLimitedError, sleep } from "./budget.js";
import { jsonInstruction } from "./json.js";
import { estimateTokens } from "./tokens.js";
import {
  diskUsage,
  memoryUsage,
  OUTPUT_SAMPLES,
  outputReservation,
  QuotaExhaustedError,
  todayUsage,
  type DailyUsage,
  type UsageStore,
} from "./usage.js";

export { estimateTokens, QuotaExhaustedError, RateLimitedError };

export class OfflineCacheMissError extends Error {
  override name = "OfflineCacheMissError";
}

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

// Gemini takes the output cap on the model, not on the request.
const geminiModels = new Map<number | undefined, ChatGoogleGenerativeAI>();
function gemini(maxOutputTokens: number | undefined): ChatGoogleGenerativeAI {
  let model = geminiModels.get(maxOutputTokens);
  if (!model) {
    model = new ChatGoogleGenerativeAI({
      apiKey: config.GEMINI_API_KEY!,
      model: config.GEMINI_MODEL,
      temperature: 0,
      maxRetries: 0,
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    });
    geminiModels.set(maxOutputTokens, model);
  }
  return model;
}

// Gemini's limits are far above this project's use, so they are not paced here; its 429s still apply.
const UNPACED = { itpm: 1_000_000, otpm: 1_000_000, tpd: 1_000_000_000 };
const LIMITS =
  config.LLM_PROVIDER === "gemini"
    ? UNPACED
    : { itpm: config.GROQ_ITPM_LIMIT, otpm: config.GROQ_OTPM_LIMIT, tpd: config.GROQ_TPD_LIMIT };

function limitTypeOf(message: string): string {
  if (/\bTPD\b|tokens per day|TokensPerDay/i.test(message)) return "TPD";
  if (/\bRPD\b|requests per day|PerDay/i.test(message)) return "RPD";
  if (/\bOTPM\b|output tokens per minute/i.test(message)) return "OTPM";
  return "TPM";
}

// Rejects as soon as the signal aborts, even if the client ignores it.
function abortable<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new Error("deadline"));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

const CACHE_DIR = path.resolve(".gatekeeper/cache");

export interface ModelCall<T extends z.ZodTypeAny> {
  task: string;
  system: string;
  user: string;
  schema: T;
  method?: "functionCalling" | "jsonMode"; // default functionCalling; not part of the cache key
  maxTokens?: number; // max output tokens; not part of the cache key
  offline?: boolean; // overrides GK_OFFLINE for this call
  signal?: AbortSignal; // ends the call, including any waiting
  expiresAt?: number; // epoch ms of that end; waits that pass it fail at once
  subtaskId?: string; // for progress reports only
}

export type Messages = [string, string][];

export type ChainFactory = (
  schema: z.ZodTypeAny,
  options: { name: string; method?: "jsonMode"; maxTokens?: number },
) => { invoke(messages: Messages, options: RunnableConfig): Promise<{ parsed: unknown; raw: unknown }> };

export interface AnswerCache {
  read(key: string): Promise<unknown | null>;
  write(key: string, value: unknown): Promise<void>;
}

const BOUNDS = new Set(["$schema", "minItems", "maxItems", "minimum", "maximum", "minLength", "maxLength", "default"]);

export function unbounded(node: unknown): Record<string, unknown> {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !BOUNDS.has(key))
        .map(([key, inner]) => [key, strip(inner)]),
    );
  };
  return strip(node) as Record<string, unknown>;
}

const providerChain: ChainFactory = (schema, { maxTokens, method, name }) => {
  const typed = schema as z.ZodType<Record<string, unknown>>;
  if (config.LLM_PROVIDER === "gemini") {
    // Function calling without size bounds: Gemini rejects bounded nested arrays as "too many states".
    // callModel still validates the answer against the full schema.
    return gemini(maxTokens).withStructuredOutput(unbounded(z.toJSONSchema(schema)), { name, includeRaw: true });
  }
  return llm.withStructuredOutput(typed, { name, includeRaw: true, ...(method ? { method } : {}) });
};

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
      model: MODEL,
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
  const match = /(?:try again in|retry in|retryDelay"?:\s*")\s*(?:(\d+)m)?(\d+(?:\.\d+)?)s/i.exec(err.message ?? "");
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
    offline?: boolean;
    maxRetryWaitS?: number;
  } = {},
) {
  const createChain = deps.createChain ?? providerChain;
  const cache = deps.cache ?? diskCache;
  const maxRetries = deps.maxRetries ?? 1; // a short 429 is retried once
  const maxRetryWaitS = deps.maxRetryWaitS ?? config.GK_MAX_RETRY_WAIT_S;
  let exhausted: string | undefined; // set by a daily limit, for the life of the process
  const budget = createTokenBudget(deps.itpmLimit ?? LIMITS.itpm, log);

  const otpmLimit = deps.otpmLimit ?? LIMITS.otpm;
  const tpdLimit = deps.tpdLimit ?? LIMITS.tpd;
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

  async function recordUsage(task: string, input: number, output: number): Promise<void> {
    const today = await todayUsage(usage);
    await usage.write({
      date: today.date,
      inputTokens: today.inputTokens + input,
      outputTokens: today.outputTokens + output,
      calls: today.calls + 1,
      outputs: { ...today.outputs, [task]: [...(today.outputs?.[task] ?? []), output].slice(-OUTPUT_SAMPLES) },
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
      ...(call.maxTokens ? { maxTokens: Math.min(call.maxTokens, otpmLimit) } : {}),
    });
    // The provider never accepts more output than its per-minute limit, so no request asks for more.
    const options: RunnableConfig & { seed: number; max_completion_tokens?: number } = {
      seed: config.GK_SEED,
      ...(call.signal ? { signal: call.signal } : {}),
      ...(call.maxTokens ? { max_completion_tokens: Math.min(call.maxTokens, otpmLimit) } : {}),
    };
    const samples = (await todayUsage(usage)).outputs?.[call.task] ?? [];
    const outputReserve = outputReservation(samples, call.maxTokens ?? DEFAULT_OUTPUT_RESERVE);
    // A reservation above the cap could never be granted, so it takes the whole window.
    const outputShare = Math.min(outputReserve, Math.floor(otpmLimit * OUTPUT_SAFETY));

    for (let retry = 0; ; retry++) {
      await checkDailyQuota(estimate + outputReserve);
      const reservation = await budget.reserve(estimate, call.task, call.signal, call.expiresAt);
      const output = await outputBudget.reserve(outputShare, call.task, call.signal, call.expiresAt);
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
        await recordUsage(call.task, actual.input_tokens ?? estimate, actual.output_tokens ?? outputReserve);
        return out.parsed;
      } catch (err) {
        const apiError = asApiError(err);
        // A rejected request produced no output.
        output.release();
        if (apiError.status !== 429) throw err;
        reservation.release();
        const message = apiError.message ?? "";
        const limit = limitTypeOf(message);
        if (limit === "TPD" || limit === "RPD") {
          exhausted = limit;
          throw new RateLimitedError(limit, message.slice(0, 200));
        }
        const asked = retryAfterSeconds(apiError);
        if (asked > maxRetryWaitS || retry >= maxRetries) throw new RateLimitedError(limit, message.slice(0, 200));
        if (Date.now() + (asked + 1) * 1000 > (call.expiresAt ?? Infinity)) {
          throw new RateLimitedError(limit, "no time left to retry");
        }
        log(`429 on ${call.task}: waiting ${asked + 1}s`);
        await abortable(sleep((asked + 1) * 1000), call.signal);
      }
    }
  }

  async function answer<T extends z.ZodTypeAny>(call: ModelCall<T>): Promise<z.infer<T>> {
    const key = cacheKey(call);
    const cached = await cache.read(key);
    if (cached !== null) {
      log(`cache hit ${call.task} ${key.slice(0, 12)}`);
      return call.schema.parse(cached);
    }

    if (call.offline ?? deps.offline ?? config.GK_OFFLINE) {
      throw new OfflineCacheMissError(`offline: no cached answer for ${call.task}`);
    }

    if (exhausted) throw new RateLimitedError(exhausted, "daily limit reached earlier");
    if (call.signal?.aborted) throw new Error("deadline");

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
  }

  return function callModel<T extends z.ZodTypeAny>(call: ModelCall<T>): Promise<z.infer<T>> {
    return abortable(answer(call), call.signal);
  };
}

export const callModel = createModelCaller();
