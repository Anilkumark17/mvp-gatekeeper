// npm run bench:latency -- <repo> [--offline]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import express from "express";
import { callModel, createModelCaller, type AnswerCache } from "../llm/groq.js";
import { cacheStats, clearLocalCaches } from "../review/cache.js";
import { warmUp } from "../review/warm.js";
import { createReviewRouter, type ReviewResponse } from "../routes/review.js";

const args = process.argv.slice(2);
const offline = args.includes("--offline");
const repoArg = args.find((a) => !a.startsWith("--"));
if (!repoArg) throw new Error("usage: npm run bench:latency -- <repo> [--offline]");
const repo = path.resolve(repoArg);
const name = path.basename(repo);

const all = JSON.parse(await readFile("bench/queries.json", "utf8")) as Record<string, (string | { query: string })[]>;
const entries = all[name] ?? Object.entries(all).find(([key]) => name.toLowerCase().includes(key))?.[1];
if (!entries) throw new Error(`no queries for ${name} in bench/queries.json`);
const queries = entries.slice(0, 5).map((q) => (typeof q === "string" ? q : q.query));

// Live runs keep model answers in memory, so run 1 is uncached and run 2 cached.
const memory = new Map<string, unknown>();
const cache: AnswerCache = {
  read: async (key) => memory.get(key) ?? null,
  write: async (key, value) => void memory.set(key, value),
};
const model = offline ? callModel : createModelCaller({ cache });

const app = express();
app.use(express.json());
app.use(createReviewRouter({ callModel: model }));
const server = app.listen(0);
const port = (server.address() as { port: number }).port;

await warmUp([repo]);

const snapshot = () => structuredClone(cacheStats);
const rows: Record<string, unknown>[] = [];
for (const query of queries) {
  memory.clear();
  await clearLocalCaches(repo);
  for (const run of ["cold", "warm"]) {
    const before = snapshot();
    const began = Date.now();
    const response = await fetch(`http://localhost:${port}/review`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repoRoot: repo, prompt: query, ...(offline ? { offline: true } : {}) }),
    });
    const body = (await response.json()) as ReviewResponse & { message?: string };
    if (!response.ok) throw new Error(`${query}: ${body.message}`);
    const hits = Object.entries(cacheStats)
      .map(([kind, s]) => `${kind} ${s.hits - before[kind as keyof typeof before].hits}`)
      .join(", ");
    rows.push({
      run,
      query: query.slice(0, 30),
      total: Date.now() - began,
      ...body.timings,
      degraded: body.degraded.join(",") || "none",
      hits,
    });
  }
}
server.close();

console.table(rows);
const percentile = (values: number[], p: number) => values.sort((a, b) => a - b)[Math.ceil(p * values.length) - 1]!;
const summary = ["cold", "warm"].map((run) => {
  const totals = rows.filter((r) => r.run === run).map((r) => r.total as number);
  return { run, p50: percentile([...totals], 0.5), p90: percentile([...totals], 0.9) };
});
console.table(summary);
await mkdir("bench", { recursive: true });
const out = `bench/latency-${name}-${new Date().toISOString().slice(0, 10)}.json`;
await writeFile(out, JSON.stringify({ repo: name, offline, summary, rows }, null, 2));
console.log(`written ${out}`);
process.exit(0);
