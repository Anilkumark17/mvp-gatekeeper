import type { CallGraph } from "../../context/graph/types.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack } from "../../context/pack/types.js";
import type { ParsedPlan } from "../../types/plan.js";
import type { AnalysisResult, Risk } from "../analyser/types.js";

export const PLANNER_INPUT_CAP = 3500;
const MAX_CALLERS = 5;
const MAX_CALLEES = 8;
const TRIMMED_CALLEES = 4;
const MAX_FILES = 10;
const SHORT_MITIGATION = 80;

export interface DigestInput {
  plan: ParsedPlan;
  packs: ContextPack[];
  graphs: (CallGraph | null)[]; // same order as the packs
  analyses: AnalysisResult[];
  nfrApplied: string[]; // "ID: title"
  counter: TokenCounter;
}

export const shortId = (id: string): string => id.slice(id.indexOf("#") + 1);

export function buildDigest(input: DigestInput, cap = PLANNER_INPUT_CAP): string {
  const { plan, packs, graphs, analyses, counter } = input;
  const dropped = new Set<Risk>();
  let mitigationLength = Number.POSITIVE_INFINITY;
  let calleeCount = MAX_CALLEES;

  const riskLine = (r: Risk): string => {
    const at = r.evidence[0];
    const mitigation = r.mitigation.slice(0, mitigationLength);
    return `- ${r.id} [${r.severity}, ${r.lens}] ${r.title} @ ${at?.file}:${at?.line} → mitigation: ${mitigation}`;
  };

  const render = (): string => {
    const limits = plan.limits.map((l) => `${l.id} [${l.kind}] ${l.text}`).join("; ") || "none";
    const lines = [`## Goal: ${plan.goal}`, `Limits: ${limits}`, `NFRs: ${input.nfrApplied.join("; ") || "none"}`];
    for (const subtask of plan.subtasks) {
      const at = packs.findIndex((p) => p.subtaskId === subtask.id);
      const pack = packs[at];
      const graph = graphs[at] ?? null;
      const start = pack?.items.find((i) => i.role === "start");
      const names = (edges: CallGraph["callers"], max: number): string[] =>
        [...new Set(edges.flatMap((e) => (e.symbol ? [shortId(e.symbol.id)] : [])))].slice(0, max);
      const files = [...new Set(pack?.items.map((i) => i.file))].slice(0, MAX_FILES);
      const risks = (analyses.find((a) => a.subtaskId === subtask.id)?.risks ?? []).filter((r) => !dropped.has(r));
      lines.push(
        `### ${subtask.id}: ${subtask.title} — ${subtask.intent}`,
        `Start: ${start ? `${start.symbolId} (${start.file}:${start.startLine})` : "none"} · entry: ${graph?.entry?.text ?? "none"}`,
        `Callers: ${names(graph?.callers ?? [], MAX_CALLERS).join(", ") || "no typed callers found"}`,
        `Callees: ${names(graph?.callees ?? [], calleeCount).join(", ") || "none"}`,
        `Files in scope: ${files.join(", ") || "none"}`,
        "Risks:",
        ...(risks.length > 0 ? risks.map(riskLine) : ["- none"]),
      );
    }
    return lines.join("\n");
  };
  const over = (): boolean => counter.count(render()) > cap;

  // Low risks go first, then long mitigations, then callees. High and medium risks stay.
  const low = analyses.flatMap((a) => a.risks).filter((r) => r.severity === "low");
  while (over() && low.length > 0) dropped.add(low.pop()!);
  if (over()) mitigationLength = SHORT_MITIGATION;
  if (over()) calleeCount = TRIMMED_CALLEES;
  return render();
}
