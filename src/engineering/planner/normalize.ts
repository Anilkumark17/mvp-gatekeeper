import path from "node:path";
import { tokenize } from "../../context/index/tokens.js";
import type { ContextPack } from "../../context/pack/types.js";
import type { ParsedPlan } from "../../types/plan.js";
import { mentionsForbidden, scopeTargets } from "../analyser/normalize.js";
import type { AnalysisResult } from "../analyser/types.js";
import type { RawDraft } from "./prompt.js";
import type { Approach, DraftPlan, PlanStep } from "./types.js";

const MAX_APPROACHES = 2;
const MAX_STEPS = 8;
const MAX_FILES = 4;

export interface PlannerContext {
  plan: ParsedPlan;
  packs: ContextPack[];
  analyses: AnalysisResult[];
  exists: (file: string) => boolean; // repo-relative path on disk
}

type Normalized = Pick<DraftPlan, "approaches" | "recommended" | "modelRecommended" | "recommendationReason" | "dropped">;

const clip = (text: string, max: number): string => text.trim().slice(0, max);
const unique = <T>(items: T[]): T[] => [...new Set(items)];

// True when the file itself lies in what a scope limit forbids.
export function inForbidden(target: { names: string[]; words: string[] }, file: string): boolean {
  const words = new Set(tokenize(file));
  return (
    target.names.some((n) => file.toLowerCase().includes(n)) ||
    (target.words.length > 0 && target.words.every((w) => words.has(w)))
  );
}

export function normalizeDraft(raw: RawDraft, ctx: PlannerContext): Normalized {
  const dropped = { invalidFiles: 0, invalidRiskRefs: 0, overCap: 0 };
  const subtasks = new Set(ctx.plan.subtasks.map((s) => s.id));
  const packFiles = new Set(ctx.packs.flatMap((p) => p.items.map((i) => i.file)));
  const packDirs = new Set([...packFiles].map((f) => path.posix.dirname(f)));
  const risks = ctx.analyses.flatMap((a) => a.risks);
  const riskIds = new Set(risks.map((r) => r.id));
  const scopes = scopeTargets(ctx.plan);

  const validFile = ({ path: file, isNew }: { path: string; isNew: boolean }): boolean => {
    if (!isNew) return packFiles.has(file);
    const clean = !path.posix.isAbsolute(file) && path.posix.normalize(file) === file && !file.startsWith("..");
    return clean && packDirs.has(path.posix.dirname(file)) && !ctx.exists(file);
  };

  const conflictsOf = (action: string, files: PlanStep["files"]): string[] =>
    scopes
      .filter((s) => mentionsForbidden(s, action) || files.some((f) => inForbidden(s, f.path)))
      .map((s) => s.id);

  const approaches = raw.approaches.slice(0, MAX_APPROACHES).map((a): Approach => {
    const steps: PlanStep[] = [];
    for (const step of a.steps) {
      if (!subtasks.has(step.subtaskId) || steps.length === MAX_STEPS) {
        dropped.overCap++;
        continue;
      }
      const files = step.files.filter(validFile);
      dropped.invalidFiles += step.files.length - files.length;
      const addresses = step.addresses.filter((id) => riskIds.has(id));
      dropped.invalidRiskRefs += step.addresses.length - addresses.length;
      const action = clip(step.action, 160);
      steps.push({
        n: steps.length + 1,
        subtaskId: step.subtaskId,
        action,
        files: files.slice(0, MAX_FILES),
        test: clip(step.test, 160),
        addresses: unique(addresses),
        // Checked on every valid file the model named, before the cap.
        conflicts: conflictsOf(action, files),
      });
    }
    const covered = new Set(steps.flatMap((s) => s.addresses));
    return {
      name: clip(a.name, 60),
      summary: clip(a.summary, 240),
      steps,
      tradeoffs: clip(a.tradeoffs, 240),
      unaddressedRisks: risks.filter((r) => r.severity !== "low" && !covered.has(r.id)).map((r) => r.id),
      conflicts: unique(steps.flatMap((s) => s.conflicts)),
      missingTests: steps.filter((s) => s.test === "").length,
    };
  });

  return { approaches, ...choose(approaches, raw), dropped };
}

// Code chooses; the model's pick only breaks a tie.
function choose(approaches: Approach[], raw: RawDraft) {
  const model = approaches[raw.recommended] ? raw.recommended : null;
  const score = (i: number): number[] => {
    const a = approaches[i]!;
    return [a.conflicts.length, a.unaddressedRisks.length, a.missingTests, i === model ? 0 : 1, i];
  };
  const order = approaches
    .map((_, i) => i)
    .sort((x, y) => {
      const [a, b] = [score(x), score(y)];
      const at = a.findIndex((v, k) => v !== b[k]);
      return at < 0 ? 0 : a[at]! - b[at]!;
    });
  const recommended = order[0] ?? 0;
  const chosen = approaches[recommended];

  let reason = clip(raw.recommendationReason, 240);
  if (model === null) reason = "chosen by code: fewest conflicts, unaddressed risks and missing tests";
  else if (model !== recommended && chosen) {
    const other = approaches[model]!;
    const name = `approach ${model + 1}`;
    if (other.conflicts.length > chosen.conflicts.length) reason = `${name} conflicts with ${other.conflicts.join(", ")}`;
    else if (other.unaddressedRisks.length > chosen.unaddressedRisks.length) {
      reason = `${name} leaves ${other.unaddressedRisks.join(", ")} unaddressed`;
    } else reason = `${name} has more steps without a test`;
  }
  return { recommended, modelRecommended: model, recommendationReason: reason };
}
