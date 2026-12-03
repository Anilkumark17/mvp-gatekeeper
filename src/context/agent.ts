import { config } from "../config.js";
import type { ParsedPlan } from "../types/plan.js";
import { mapLimit } from "../review/limit.js";
import { cachedCallGraph } from "./graph/cache.js";
import { buildCallGraph } from "./graph/index.js";
import type { CallGraph } from "./graph/types.js";
import type { SymbolIndex } from "./index/types.js";
import type { ChangeReport } from "./merkle/index.js";
import { cachedContextPack } from "./pack/cache.js";
import { loadTokenCounter } from "./pack/tokenizer.js";
import type { ContextPack } from "./pack/types.js";
import { locate, type OnCandidate } from "./start/index.js";

const defaults = { locate, buildCallGraph: cachedCallGraph as typeof buildCallGraph, loadTokenCounter };

// The single entry point of the Context agent.
export async function runContextAgent(
  repoRoot: string,
  plan: ParsedPlan,
  deps: Partial<typeof defaults> = {},
): Promise<{ packs: ContextPack[]; openQuestions: string[]; changes: ChangeReport; index: SymbolIndex; graphs: (CallGraph | null)[] }> {
  const run = { ...defaults, ...deps };
  const options = { timeoutMs: config.GK_GRAPH_TIMEOUT_MS };

  // Speculation: build the graph of the code-ranked first candidate while the reranker answers.
  const speculative = new Map<string, Promise<CallGraph | null>>();
  const speculate: OnCandidate = (index, symbol) => {
    if (speculative.has(symbol.id)) return;
    // Deferred, so the rerank request is sent before the synchronous graph work starts.
    speculative.set(
      symbol.id,
      new Promise<void>((resolve) => setImmediate(resolve))
        .then(() => run.buildCallGraph(repoRoot, index, symbol, options))
        .catch(() => null),
    );
  };

  const located = await run.locate(repoRoot, plan, undefined, speculate);
  const counter = await run.loadTokenCounter();
  const changedFiles = [...located.changes.added, ...located.changes.modified];
  const expansion = { degraded: located.expansionFailed, degradedReason: located.expansionDegradedReason };

  // Results keep the subtask order, whatever the concurrency.
  const built = await mapLimit(plan.subtasks, config.GK_PARALLEL_SUBTASKS, async (subtask) => {
    const start = located.results.find((r) => r.subtaskId === subtask.id);
    if (!start) throw new Error(`locate returned no result for subtask ${subtask.id}`);
    let graph: CallGraph | null = null;
    if (start.start) {
      const { symbol } = start.start;
      graph = (await speculative.get(symbol.id)) ?? (await run.buildCallGraph(repoRoot, located.index, symbol, options));
    }
    const input = { repoRoot, subtask, plan, start, graph, changedFiles, counter, expansion };
    return { graph, pack: await cachedContextPack(input, located.index) };
  });
  const packs: ContextPack[] = built.map((b) => b.pack);
  const graphs = built.map((b) => b.graph); // same order as the packs

  const openQuestions = [...new Set(located.results.map((r) => r.question).filter(Boolean))];
  return { packs, openQuestions, changes: located.changes, index: located.index, graphs };
}
