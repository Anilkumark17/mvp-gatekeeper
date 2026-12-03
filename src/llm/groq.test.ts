import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createModelCaller, type AnswerCache, type ChainFactory } from "./groq.js";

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
  const callModel = createModelCaller({ createChain, cache, itpmLimit: 1000, maxRetries: 3, ...opts });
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
