import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createModelCaller, QuotaExhaustedError, type AnswerCache, type ChainFactory } from "./groq.js";
import { localDate, memoryUsage } from "./usage.js";

const schema = z.object({ ok: z.boolean() });
const call = (task: string, chars = 35) => ({ task, system: "", user: "x".repeat(chars), schema });

const apiError = (status: number, message: string) => Object.assign(new Error(message), { status });
const good = { parsed: { ok: true }, raw: {} };

function setup(replies: (typeof good | Error)[] = [], opts: { itpmLimit?: number; maxRetries?: number } = {}) {
  const calls: { method: string | undefined; system: string; at: number }[] = [];
  const store = new Map<string, unknown>();
  const cache: AnswerCache = {
    read: async (key) => store.get(key) ?? null,
    write: async (key, value) => void store.set(key, value),
  };
  const createChain: ChainFactory = (_schema, options) => ({
    invoke: async (messages) => {
      calls.push({ method: options.method, system: messages[0]![1], at: Date.now() });
      const reply = replies.shift() ?? good;
      if (reply instanceof Error) throw reply;
      return reply;
    },
  });
  const callModel = createModelCaller({ createChain, cache, itpmLimit: 1000, otpmLimit: 1_000_000, maxRetries: 3, ...opts });
  return { callModel, calls, store };
}

describe("callModel", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("makes the second call wait for the budget, in order", async () => {
    const { callModel, calls } = setup();
    // 2000 chars is 646 tokens; two exceed 90% of 1000.
    const both = Promise.all([callModel(call("first", 2000)), callModel(call("second", 2001))]);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await both;
    expect(calls.map((c) => c.at)).toEqual([0, 60_000]);
  });

  it("throws at once for an oversized call, naming the task", async () => {
    const { callModel, calls } = setup();
    await expect(callModel(call("huge", 4000))).rejects.toThrow(/huge: estimated 1291/);
    expect(calls).toHaveLength(0);
  });

  it("waits the stated time plus 1s after a 429", async () => {
    const { callModel, calls } = setup([apiError(429, "Please try again in 2.5s.")]);
    const result = callModel(call("t"));
    await vi.advanceTimersByTimeAsync(3500);
    expect(await result).toEqual({ ok: true });
    expect(calls.map((c) => c.at)).toEqual([0, 3500]);
  });

  it("gives up after the maximum number of 429 retries", async () => {
    const limited = () => apiError(429, "try again in 1s");
    const { callModel, calls } = setup([limited(), limited(), limited(), limited()]);
    const result = expect(callModel(call("t"))).rejects.toThrow("try again");
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(calls).toHaveLength(4);
  });

  it("falls back to JSON mode on tool_use_failed and caches the result", async () => {
    const { callModel, calls, store } = setup([apiError(400, '{"code":"tool_use_failed"}')]);
    expect(await callModel(call("t"))).toEqual({ ok: true });
    expect(calls.map((c) => c.method)).toEqual([undefined, "jsonMode"]);
    expect(calls[1]?.system).toContain("matching this JSON Schema:");
    expect([...store.values()]).toEqual([{ ok: true }]);
  });

  it("throws when JSON mode also returns invalid output", async () => {
    const { callModel, calls, store } = setup([
      apiError(400, "tool_use_failed"),
      { parsed: null, raw: {} } as unknown as typeof good,
    ]);
    await expect(callModel(call("t"))).rejects.toThrow();
    expect(calls).toHaveLength(2);
    expect(store.size).toBe(0);
  });

  it("uses no budget on a cache hit", async () => {
    const { callModel, calls } = setup();
    await callModel(call("t", 2000));
    expect(await callModel(call("t", 2000))).toEqual({ ok: true });
    // Only one entry is in the window, so this smaller call does not wait.
    await callModel(call("u", 700));
    expect(calls.map((c) => c.at)).toEqual([0, 0]);
  });
});

describe("callModel token estimate", () => {
  const estimated = (counter?: { count: (t: string) => number; kind: "qwen" | "estimate" }) =>
    createModelCaller({
      createChain: () => ({ invoke: async () => good }),
      cache: { read: async () => null, write: async () => {} },
      itpmLimit: 1,
      loadedCounter: () => counter,
    })(call("count", 31));

  it("uses the qwen counter when one is loaded", async () => {
    await expect(estimated({ count: () => 777, kind: "qwen" })).rejects.toThrow("estimated 777 input tokens");
  });

  it("uses chars/3.1 otherwise", async () => {
    await expect(estimated()).rejects.toThrow("estimated 10 input tokens");
    await expect(estimated({ count: () => 777, kind: "estimate" })).rejects.toThrow("estimated 10 input tokens");
  });
});

describe("callModel method", () => {
  it("uses JSON mode when asked, under the same cache key", async () => {
    const { callModel, calls, store } = setup();
    await callModel({ ...call("m"), method: "jsonMode" });
    expect(calls.map((c) => c.method)).toEqual(["jsonMode"]);
    expect(calls[0]!.system).toContain("matching this JSON Schema:");
    await callModel(call("m"));
    expect(calls).toHaveLength(1);
    expect(store.size).toBe(1);
  });

  it("does not retry a failed JSON mode call", async () => {
    const { callModel, calls } = setup([apiError(400, "tool_use_failed")]);
    await expect(callModel({ ...call("m"), method: "jsonMode" })).rejects.toThrow("tool_use_failed");
    expect(calls).toHaveLength(1);
  });
});

describe("callModel quotas", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const make = (extra: Parameters<typeof createModelCaller>[0] = {}, output = 100) => {
    const calls: { at: number; maxOutput: unknown }[] = [];
    const caller = createModelCaller({
      createChain: () => ({
        invoke: async (_messages, options) => {
          calls.push({ at: Date.now(), maxOutput: (options as { max_completion_tokens?: number }).max_completion_tokens });
          return { parsed: { ok: true }, raw: { usage_metadata: { input_tokens: 10, output_tokens: output } } };
        },
      }),
      cache: { read: async () => null, write: async () => {} },
      itpmLimit: 100_000,
      ...extra,
    });
    return { caller, calls };
  };

  it("waits for the output window, using actual output once known", async () => {
    vi.useFakeTimers({ now: 0 });
    const { caller, calls } = make({ otpmLimit: 1000 }, 400);
    await caller({ ...call("a"), maxTokens: 400 });
    await caller({ ...call("b"), maxTokens: 400 }); // 400 + 400 fits in 900
    const third = caller({ ...call("c"), maxTokens: 400 });
    await vi.advanceTimersByTimeAsync(60_000);
    await third;
    expect(calls.map((c) => c.at)).toEqual([0, 0, 60_000]);
  });

  it("never asks for more output than the per-minute limit, and never blocks forever", async () => {
    const { caller, calls } = make({ otpmLimit: 1000 });
    await caller({ ...call("a"), maxTokens: 1200 });
    expect(calls[0]!.maxOutput).toBe(1000);
  });

  it("records daily usage and stops at the daily limit", async () => {
    const usage = memoryUsage();
    const { caller, calls } = make({ otpmLimit: 1_000_000, tpdLimit: 1200, usage });
    await caller(call("a"));
    expect(await usage.read()).toMatchObject({ date: localDate(), inputTokens: 10, outputTokens: 100, calls: 1 });
    await usage.write({ date: localDate(), inputTokens: 200, outputTokens: 0, calls: 1 });
    await expect(caller(call("b"))).rejects.toThrow(new QuotaExhaustedError("daily token limit reached: 200/1200"));
    expect(calls).toHaveLength(1);
  });

  it("resets on a new date and does not count cache hits", async () => {
    const usage = memoryUsage({ date: "2000-01-01", inputTokens: 999_999, outputTokens: 0, calls: 5 });
    const { caller } = make({ otpmLimit: 1_000_000, usage });
    await caller(call("a"));
    expect(await usage.read()).toMatchObject({ calls: 1, inputTokens: 10 });
    const hit = make({ usage, cache: { read: async () => ({ ok: true }), write: async () => {} } });
    await hit.caller(call("a"));
    expect((await usage.read())!.calls).toBe(1);
  });
});
