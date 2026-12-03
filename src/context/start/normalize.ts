import type { Candidate } from "../index/search.js";
import type { RawRerank } from "./prompt.js";
import type { StartResult } from "./types.js";

const MAX_RANKED = 10;
const MAX_REASON = 120;

export type Selection = Pick<StartResult, "ranked" | "start" | "confidence" | "question" | "source" | "degraded" | "degradedReason">;

export interface RerankContext {
  title: string; // subtask title, for the default question
  lowConfidence: boolean; // from code search, used by the fallback
}

export const defaultQuestion = (title: string): string =>
  `No code clearly handles '${title}'. Which file or function should GateKeeper start from?`;

export function codeFallback(candidates: Candidate[], context: RerankContext, reason: string): Selection {
  const ranked = candidates.slice(0, MAX_RANKED).map((c) => ({ ...c, modelReason: "" }));
  const confidence = context.lowConfidence ? "low" : "medium";
  return {
    ranked,
    start: ranked[0] ?? null,
    confidence,
    question: confidence === "low" ? defaultQuestion(context.title) : "",
    source: "code-fallback",
    degraded: true,
    degradedReason: reason,
  };
}

export function normalizeRerank(raw: RawRerank, candidates: Candidate[], context: RerankContext): Selection {
  const valid = (i: number): boolean => Number.isInteger(i) && i >= 0 && i < candidates.length;

  const reasons = new Map<number, string>();
  for (const { index, reason } of raw.ranked) {
    if (valid(index) && !reasons.has(index)) reasons.set(index, reason.trim().slice(0, MAX_REASON));
  }
  let order = [...reasons.keys()].slice(0, MAX_RANKED);
  if (order.length === 0) return codeFallback(candidates, context, "model ranked no valid candidate");

  const startIndex = valid(raw.start) ? raw.start : order[0]!;
  if (!order.includes(startIndex)) order = [startIndex, ...order].slice(0, MAX_RANKED);

  const ranked = order.map((i) => ({ ...candidates[i]!, modelReason: reasons.get(i) ?? "" }));
  return {
    ranked,
    start: ranked[order.indexOf(startIndex)]!,
    confidence: raw.confidence,
    question: raw.confidence === "low" ? raw.question.trim() || defaultQuestion(context.title) : "",
    source: "model",
    degraded: false,
    degradedReason: "",
  };
}
