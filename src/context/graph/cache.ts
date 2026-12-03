import { countCache, hashKey, readEntry, writeEntry } from "../../review/cache.js";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";
import { candidateFiles } from "./callers.js";
import { buildCallGraph } from "./index.js";
import type { CallGraph } from "./types.js";

interface Entry {
  files: [string, string][]; // every involved file with its leaf hash
  graph: CallGraph;
}

const deps = { build: buildCallGraph, candidates: candidateFiles };

// The key of each graph served, for the caches built on top of it.
const keys = new WeakMap<CallGraph, string>();
export const graphKey = (graph: CallGraph | null): string => (graph ? (keys.get(graph) ?? hashKey(graph.start.id)) : "");

export async function cachedCallGraph(
  repoRoot: string,
  index: SymbolIndex,
  start: IndexedSymbol,
  opts: { timeoutMs: number },
  run: typeof deps = deps,
): Promise<CallGraph> {
  const name = hashKey([start.id, opts.timeoutMs]);
  const candidates = await run.candidates(repoRoot, start);
  const involved = (graph: CallGraph): [string, string][] =>
    [
      ...new Set([
        start.file,
        ...candidates,
        ...graph.callers.map((e) => e.site.file),
        ...graph.callees.flatMap((e) => (e.symbol ? [e.symbol.file] : [])),
      ]),
    ]
      .sort()
      .map((file) => [file, index.files[file]?.hash ?? ""]);

  const stored = await readEntry<Entry>(repoRoot, "graph", name);
  if (stored && hashKey(involved(stored.graph)) === hashKey(stored.files)) {
    countCache("graph", true, start.id);
    keys.set(stored.graph, hashKey([name, stored.files]));
    return stored.graph;
  }
  countCache("graph", false, start.id);
  const graph = await run.build(repoRoot, index, start, opts);
  const files = involved(graph);
  keys.set(graph, hashKey([name, files]));
  // A degraded graph is not kept: the next run may finish it.
  if (!graph.degraded) await writeEntry(repoRoot, "graph", name, { files, graph } satisfies Entry);
  return graph;
}
