import { callModel } from "../../llm/groq.js";
import { estimateTokens } from "../../llm/tokens.js";
import type { ParsedPlan } from "../../types/plan.js";
import { expandTerms } from "../expand/index.js";
import type { TermGroup } from "../expand/types.js";
import { updateIndex, type BuildStats } from "../index/build.js";
import { config } from "../../config.js";
import { mapLimit } from "../../review/limit.js";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";
import type { ChangeReport } from "../merkle/index.js";
import { searchIndex, type SearchResult } from "../index/search.js";
import { loadSnapshot } from "../merkle/snapshot.js";
import { lookupLeaf } from "../merkle/tree.js";
import { codeFallback, defaultQuestion, normalizeRerank, type Selection } from "./normalize.js";
import { buildRerankPrompt, RawRerankSchema, RERANK_LIMIT, STARTING_FUNCTION_MAX_TOKENS, STARTING_FUNCTION_TASK } from "./prompt.js";
import type { StartResult } from "./types.js";

const MAX_CANDIDATES = 40; // recalled by search; the rerank sees RERANK_LIMIT of them

type Subtask = ParsedPlan["subtasks"][number];

export async function selectStart(
  subtask: Subtask,
  search: SearchResult,
  groups: TermGroup[],
  leafHashOf: (file: string) => string,
  deps = { callModel },
): Promise<StartResult> {
  const result = (selection: Selection): StartResult => ({ subtaskId: subtask.id, terms: groups, ...selection });
  const candidates = search.candidates.slice(0, RERANK_LIMIT);
  if (candidates.length === 0) {
    return result({
      ranked: [],
      start: null,
      confidence: "low",
      question: defaultQuestion(subtask.title),
      source: "no-candidates",
      degraded: false,
      degradedReason: "",
    });
  }

  const context = { title: subtask.title, lowConfidence: search.lowConfidence };
  const { system, user } = buildRerankPrompt(subtask, candidates, leafHashOf);
  if (process.env.GK_DEBUG) {
    console.error(`[llm] ${STARTING_FUNCTION_TASK} prompt estimate: ${estimateTokens(system + user)} tokens`);
  }
  try {
    const raw = await deps.callModel({ task: STARTING_FUNCTION_TASK, system, user, schema: RawRerankSchema, maxTokens: STARTING_FUNCTION_MAX_TOKENS, subtaskId: subtask.id });
    return result(normalizeRerank(raw, candidates, context));
  } catch (err) {
    if (process.env.GK_DEBUG) console.error(`[llm] ${STARTING_FUNCTION_TASK} failed: ${String(err)}`);
    return result(codeFallback(candidates, context, err instanceof Error ? err.message : String(err)));
  }
}

export interface LocateResult {
  results: StartResult[];
  searches: Record<string, SearchResult>; // code order before the rerank, by subtask id
  stats: BuildStats;
  index: SymbolIndex;
  changes: ChangeReport;
  expansionFailed: boolean;
  expansionDegradedReason: string;
}

export type OnCandidate = (index: SymbolIndex, symbol: IndexedSymbol) => void;

export async function locate(
  repoRoot: string,
  plan: ParsedPlan,
  deps = { callModel },
  onCandidate?: OnCandidate,
): Promise<LocateResult> {
  const { index, changes, stats } = await updateIndex(repoRoot);
  const snapshot = await loadSnapshot(repoRoot);
  if (!snapshot) throw new Error(`Merkle snapshot missing after updateIndex: ${repoRoot}`);
  const leafHashOf = (file: string): string => lookupLeaf(snapshot.tree, file) ?? "";
  const expansion = await expandTerms(plan, deps);
  const changedFiles = [...changes.added, ...changes.modified];

  const searches: LocateResult["searches"] = {};
  const found = plan.subtasks.map((subtask) => {
    const groups = expansion.bySubtask[subtask.id] ?? [];
    const search = searchIndex(index, groups, { changedFiles, limit: MAX_CANDIDATES });
    searches[subtask.id] = search;
    return { subtask, groups, search };
  });
  // One at a time unless configured, so that model calls stay deterministic; results keep order.
  const results = await mapLimit(found, config.GK_PARALLEL_SUBTASKS, ({ subtask, groups, search }) => {
    const selected = selectStart(subtask, search, groups, leafHashOf, deps);
    const first = search.candidates[0];
    if (first && onCandidate) onCandidate(index, first.symbol);
    return selected;
  });
  return { results, searches, stats, index, changes, expansionFailed: expansion.failed, expansionDegradedReason: expansion.degradedReason };
}
