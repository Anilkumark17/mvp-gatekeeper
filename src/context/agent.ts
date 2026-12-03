import { config } from "../config.js";
import type { ParsedPlan } from "../types/plan.js";
import { buildCallGraph } from "./graph/index.js";
import type { SymbolIndex } from "./index/types.js";
import type { ChangeReport } from "./merkle/index.js";
import { buildContextPack } from "./pack/build.js";
import { loadTokenCounter } from "./pack/tokenizer.js";
import type { ContextPack } from "./pack/types.js";
import { locate } from "./start/index.js";

const defaults = { locate, buildCallGraph, loadTokenCounter };

// The single entry point of the Context agent.
export async function runContextAgent(
  repoRoot: string,
  plan: ParsedPlan,
  deps: Partial<typeof defaults> = {},
): Promise<{ packs: ContextPack[]; openQuestions: string[]; changes: ChangeReport; index: SymbolIndex }> {
  const run = { ...defaults, ...deps };
  const located = await run.locate(repoRoot, plan);
  const counter = await run.loadTokenCounter();
  const changedFiles = [...located.changes.added, ...located.changes.modified];
  const expansion = { degraded: located.expansionFailed, degradedReason: located.expansionDegradedReason };

  const packs: ContextPack[] = [];
  // Sequential, so that the output is deterministic.
  for (const subtask of plan.subtasks) {
    const start = located.results.find((r) => r.subtaskId === subtask.id);
    if (!start) throw new Error(`locate returned no result for subtask ${subtask.id}`);
    const graph = start.start
      ? await run.buildCallGraph(repoRoot, located.index, start.start.symbol, {
          timeoutMs: config.GK_GRAPH_TIMEOUT_MS,
        })
      : null;
    packs.push(
      await buildContextPack({ repoRoot, subtask, plan, start, graph, changedFiles, counter, expansion }),
    );
  }

  const openQuestions = [...new Set(located.results.map((r) => r.question).filter(Boolean))];
  return { packs, openQuestions, changes: located.changes, index: located.index };
}
