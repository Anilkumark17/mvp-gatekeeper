export const LENSES = ["behaviour", "contracts", "data", "security", "maintainability"] as const;
export const SEVERITIES = ["high", "medium", "low"] as const;

export type Lens = (typeof LENSES)[number];
export type Severity = (typeof SEVERITIES)[number];

export interface Evidence {
  file: string;
  line: number;
  quote: string;
}

export interface Risk {
  id: string; // "S1-R1", assigned by code
  subtaskId: string;
  lens: Lens;
  title: string; // max 90
  severity: Severity;
  evidence: Evidence[]; // 1-3, all verified against the pack
  explanation: string; // max 400
  breaks: { kind: "limit" | "nfr"; id: string }[]; // only ids that exist
  mitigation: string; // max 250
}

export interface AnalysisResult {
  subtaskId: string;
  risks: Risk[]; // max 10
  missingContext: string[]; // max 3: what the model needed but the pack did not show
  dropped: { ungrounded: number; invalidEvidence: number; invalidRefs: number; overCap: number; invalidRisks: number };
  limitConflictsAdded: number; // breaks added by code to mitigations that touch forbidden code
  nfrApplied: string[]; // NFR ids sent in the prompt
  budgetDrops: string[]; // what was left out of the prompt to fit the input cap
  degraded: boolean;
  degradedReason: string;
  promptTokens: number;
}
