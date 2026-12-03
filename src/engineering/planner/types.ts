export interface PlanStep {
  n: number; // 1-based, assigned by code
  subtaskId: string;
  action: string; // max 160
  files: { path: string; isNew: boolean }[]; // max 4, verified by code
  test: string; // max 160; how to prove this step works
  addresses: string[]; // risk ids that exist
  conflicts: string[]; // limit ids this step violates (scope guard)
}

export interface Approach {
  name: string; // max 60
  summary: string; // max 240
  steps: PlanStep[]; // 1-8
  tradeoffs: string; // max 240
  unaddressedRisks: string[]; // high/medium risk ids no step addresses (computed by code)
  conflicts: string[]; // union of step conflicts
  missingTests: number; // steps with an empty test
}

export interface DraftPlan {
  approaches: Approach[]; // 2 normally, 1 when degraded
  recommended: number; // index into approaches, chosen by code
  modelRecommended: number | null;
  recommendationReason: string;
  dropped: { invalidFiles: number; invalidRiskRefs: number; overCap: number };
  degraded: boolean;
  degradedReason: string;
  promptTokens: number;
}
