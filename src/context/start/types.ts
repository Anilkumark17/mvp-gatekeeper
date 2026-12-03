import type { TermGroup } from "../expand/types.js";
import type { Candidate } from "../index/search.js";

export interface RankedCandidate extends Candidate {
  modelReason: string;
}

export interface StartResult {
  subtaskId: string;
  ranked: RankedCandidate[]; // up to 10, best first
  start: RankedCandidate | null;
  confidence: "high" | "medium" | "low";
  question: string; // "" unless confidence is low
  source: "model" | "code-fallback" | "no-candidates";
  terms: TermGroup[]; // the groups used for search, shown in reports
  degraded: boolean; // a model call was expected but failed, so the order is not model-ranked
  degradedReason: string; // "" unless degraded
}
