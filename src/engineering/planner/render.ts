import type { ParsedPlan } from "../../types/plan.js";
import type { AnalysisResult } from "../analyser/types.js";
import type { Approach, DraftPlan } from "./types.js";

export function renderDraftPlan(plan: ParsedPlan, draft: DraftPlan, analyses: AnalysisResult[]): string {
  const titles = new Map(analyses.flatMap((a) => a.risks).map((r) => [r.id, r.title]));
  const limits = plan.limits.map((l) => `${l.id} [${l.kind}] ${l.text}`).join("; ") || "none";

  const body = (a: Approach): string[] => [
    a.summary,
    ...a.steps.flatMap((s) => [
      `${s.n}. [${s.subtaskId}] ${s.action}`,
      `   files: ${s.files.map((f) => `${f.path}${f.isNew ? " (new)" : ""}`).join(", ") || "none"}`,
      `   test: ${s.test || "none"}`,
      `   handles: ${s.addresses.join(", ") || "none"}`,
      ...(s.conflicts.length > 0 ? [`   ⚠ conflicts with ${s.conflicts.join(", ")}`] : []),
    ]),
    `Tradeoffs: ${a.tradeoffs || "none"}`,
    `Unaddressed risks: ${a.unaddressedRisks.map((id) => `${id} ${titles.get(id) ?? ""}`.trim()).join("; ") || "none"}`,
  ];

  const best = draft.approaches[draft.recommended]!;
  return [
    `# Draft plan: ${plan.goal}`,
    `Limits: ${limits}`,
    ...(draft.degraded ? [`Degraded: ${draft.degradedReason}`] : []),
    `## Recommended: ${best.name}  (${draft.recommendationReason})`,
    ...body(best),
    ...draft.approaches.flatMap((a, i) => (i === draft.recommended ? [] : [`## Alternative: ${a.name}`, ...body(a)])),
    "",
  ].join("\n");
}
