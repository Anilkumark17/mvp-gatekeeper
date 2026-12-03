// Latency and starting-function accuracy over the labelled queries in bench/queries.json.
// Model calls are live: answers are cached in memory only, so the first pass is cold and the second warm.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runContextAgent } from "../context/agent.js";
import { buildCallGraph } from "../context/graph/index.js";
import { updateIndex } from "../context/index/build.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { locate, type LocateResult } from "../context/start/index.js";
import { runStaticChecksForPlan } from "../engineering/static/index.js";
import { createModelCaller } from "../llm/groq.js";
import { sleep } from "../llm/budget.js";
import { queryPlan } from "./shared.js";

const [repo, name, out, only] = process.argv.slice(2);
if (!repo || !name || !out) {
  console.error("usage: npm run bench -- <repo> <queries key> <out.json>");
  process.exit(1);
}
const root = path.resolve(repo);
const queries: { query: string; expected: string[] }[] = JSON.parse(await readFile("bench/queries.json", "utf8"))[name]!.filter(
  (q: { query: string }) => !only || q.query.includes(only),
);

const store = new Map<string, unknown>();
const caller = createModelCaller({
  cache: { read: async (k) => store.get(k) ?? null, write: async (k, v) => void store.set(k, v) },
});

const timed = async <T>(run: () => Promise<T>): Promise<[T, number]> => {
  const began = performance.now();
  const value = await run();
  return [value, Math.round(performance.now() - began)];
};
const hit = (id: string | undefined, expected: string[]) => !!id && expected.some((e) => id.endsWith(e));

const [first, firstIndexMs] = await timed(() => updateIndex(root));
const warmIndexMs: number[] = [];
for (let i = 0; i < 3; i++) warmIndexMs.push((await timed(() => updateIndex(root)))[1]);
const [counter, tokenizerMs] = await timed(() => loadTokenCounter());

async function pass(query: string) {
  let modelMs = 0;
  let locateMs = 0;
  let graphMs = 0;
  let degradedGraph = false;
  let located: LocateResult | undefined;
  const callModel: typeof caller = async (call) => {
    const [value, ms] = await timed(() => caller(call));
    modelMs += ms;
    return value;
  };
  const [context, contextMs] = await timed(() =>
    runContextAgent(root, queryPlan(query), {
      locate: async (r, plan) => {
        [located, locateMs] = await timed(() => locate(r, plan, { callModel }));
        return located;
      },
      buildCallGraph: async (...args) => {
        const [graph, ms] = await timed(() => buildCallGraph(...args));
        graphMs += ms;
        degradedGraph ||= graph.degraded;
        return graph;
      },
    }),
  );
  const [facts, staticMs] = await timed(() => runStaticChecksForPlan(root, context.packs, context.index, counter));
  const ms = {
    model: modelMs,
    search: locateMs - modelMs,
    graph: graphMs,
    pack: contextMs - locateMs - graphMs,
    static: staticMs,
    total: contextMs + staticMs,
  };
  return { located: located!, pack: context.packs[0]!, facts: facts[0]!, ms, degradedGraph };
}

const rows = [];
for (const [i, { query, expected }] of queries.entries()) {
  if (i > 0) await sleep(61_000); // empty the token budget window, so waits do not count as latency
  const cold = await pass(query);
  const warm = await pass(query);
  const start = cold.located.results[0]!;
  const search = cold.located.searches.S1!.candidates.map((c) => c.symbol.id);
  rows.push({
    query,
    start: start.start?.symbol.id ?? null,
    source: start.source,
    confidence: start.confidence,
    expansionFailed: cold.located.expansionFailed,
    top1: hit(start.start?.symbol.id, expected),
    searchTop1: hit(search[0], expected),
    searchTop10: search.slice(0, 10).some((id) => hit(id, expected)),
    degradedGraph: cold.degradedGraph,
    packTokens: cold.pack.tokens,
    findings: cold.facts.findings.length,
    cold: cold.ms,
    warm: warm.ms,
  });
  console.log(JSON.stringify(rows.at(-1)));
}

const result = {
  repo: name,
  files: Object.keys(first.index.files).length,
  symbols: Object.values(first.index.files).reduce((n, f) => n + f.symbols.length, 0),
  firstIndexMode: first.stats.mode,
  firstIndexMs,
  warmIndexMs,
  tokenizer: counter.kind,
  tokenizerMs,
  rows,
};
await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ...result, rows: undefined }));
