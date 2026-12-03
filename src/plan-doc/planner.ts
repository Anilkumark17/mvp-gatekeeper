import { existsSync } from "node:fs";
import path from "node:path";
import type { SymbolIndex } from "../context/index/types.js";
import { mentionsForbidden, scopeTargets } from "../engineering/analyser/normalize.js";
import type { Risk } from "../engineering/analyser/types.js";
import { buildDigest, shortId, type DigestInput } from "../engineering/planner/digest.js";
import { inForbidden } from "../engineering/planner/normalize.js";
import { callModel } from "../llm/groq.js";
import { PLANNER_DOC_MAX_TOKENS, PLANNER_DOC_SYSTEM, PLANNER_DOC_TASK, RawDocSchema, type RawDoc } from "./prompt.js";

const MAX_STEPS = 8;
const MAX_ITEMS = 3;
const SKETCH_LINES = 8;

export interface DocStep {
  n: number;
  subtaskId: string;
  title: string;
  file: string | null; // null when the model's file failed verification
  isNew: boolean;
  symbol: string | null;
  line: number | null;
  change: string;
  sketch: string;
  test: string;
  handles: string[];
  conflicts: string[];
}

export interface DocPlan {
  overview: string;
  steps: DocStep[];
  outOfScope: string[];
  verify: string[];
  alternative: { name: string; summary: string; tradeoff: string } | null;
  unaddressedRisks: string[];
  conflicts: string[];
  dropped: { files: number; symbols: number; riskIds: number; steps: number };
  degraded: boolean;
  degradedReason: string;
}

export type DocPlannerInput = DigestInput & {
  repoRoot: string;
  index: SymbolIndex;
  exists?: (file: string) => boolean;
};

const clip = (text: string, max: number): string => text.trim().slice(0, max);
const words = (text: string, max: number): string => text.trim().split(/\s+/).slice(0, max).join(" ");

// Code verifying the model: only real files, symbols and risk ids survive.
export function normalizeDoc(raw: RawDoc, input: DocPlannerInput): Omit<DocPlan, "degraded" | "degradedReason"> {
  const exists = input.exists ?? ((file: string) => existsSync(path.join(input.repoRoot, file)));
  const packFiles = new Set(input.packs.flatMap((p) => p.items.map((i) => i.file)));
  const packDirs = new Set([...packFiles].map((f) => path.posix.dirname(f)));
  const subtasks = new Set(input.plan.subtasks.map((s) => s.id));
  const risks = input.analyses.flatMap((a) => a.risks);
  const riskIds = new Set(risks.map((r) => r.id));
  const scopes = scopeTargets(input.plan);
  const dropped = { files: 0, symbols: 0, riskIds: 0, steps: 0 };

  const steps: DocStep[] = [];
  for (const step of raw.steps) {
    if (!subtasks.has(step.subtask) || steps.length === MAX_STEPS) {
      dropped.steps++;
      continue;
    }
    const clean =
      !path.posix.isAbsolute(step.file) && path.posix.normalize(step.file) === step.file && !step.file.startsWith("..");
    const valid = step.new
      ? clean && packDirs.has(path.posix.dirname(step.file)) && !exists(step.file)
      : packFiles.has(step.file);
    if (!valid) dropped.files++;
    const wanted = step.symbol.trim().replace(/\(.*$/, "");
    const found = valid
      ? input.index.files[step.file]?.symbols.find((s) => s.name === wanted || shortId(s.id) === wanted)
      : undefined;
    const keepSymbol = wanted !== "" && (found !== undefined || (step.new && valid));
    if (wanted !== "" && !keepSymbol) dropped.symbols++;
    const handles = [...new Set(step.handles.filter((id) => riskIds.has(id)))];
    dropped.riskIds += step.handles.filter((id) => !riskIds.has(id)).length;
    const text = `${step.title}. ${step.change}. ${step.sketch}`;
    steps.push({
      n: steps.length + 1,
      subtaskId: step.subtask,
      title: words(step.title, 8),
      file: valid ? step.file : null,
      isNew: valid && step.new,
      symbol: keepSymbol ? wanted : null,
      line: found?.startLine ?? null,
      change: clip(step.change, 400),
      sketch: step.sketch.replace(/\r/g, "").replace(/^\n+|\n+$/g, "").split("\n").slice(0, SKETCH_LINES).join("\n"),
      test: clip(step.test, 200),
      handles,
      // Checked on the file the model named, even when it failed verification.
      conflicts: scopes.filter((s) => mentionsForbidden(s, text) || inForbidden(s, step.file)).map((s) => s.id),
    });
  }
  const handled = new Set(steps.flatMap((s) => s.handles));
  const list = (items: string[]) => items.map((i) => clip(i, 200)).filter(Boolean).slice(0, MAX_ITEMS);
  return {
    overview: words(raw.overview, 60),
    steps,
    outOfScope: list(raw.outOfScope),
    verify: list(raw.verify),
    alternative: raw.alternative
      ? {
          name: clip(raw.alternative.name, 60),
          summary: words(raw.alternative.summary, 30),
          tradeoff: words(raw.alternative.tradeoff, 25),
        }
      : null,
    unaddressedRisks: risks.filter((r) => r.severity !== "low" && !handled.has(r.id)).map((r) => r.id),
    conflicts: [...new Set(steps.flatMap((s) => s.conflicts))],
    dropped,
  };
}

// One step per high or medium risk, in severity order, without the model.
function mitigationFirst(input: DocPlannerInput): RawDoc {
  const order = { high: 0, medium: 1, low: 2 };
  const symbolAt = (risk: Risk): string => {
    const at = risk.evidence[0];
    const symbol = at && input.index.files[at.file]?.symbols.find((s) => at.line >= s.startLine && at.line <= s.endLine);
    return symbol ? shortId(symbol.id) : "";
  };
  const risks = input.analyses
    .flatMap((a) => a.risks)
    .filter((r) => r.severity !== "low")
    .sort((a, b) => order[a.severity] - order[b.severity]);
  const found = input.packs.some((p) => p.items.some((i) => i.role === "start"));
  return {
    overview: found
      ? "Apply the mitigation of each high and medium risk, one step at a time."
      : "No starting function was found. Name the file or function to change.",
    steps: risks.map((r) => ({
      subtask: r.subtaskId,
      title: r.title,
      file: r.evidence[0]?.file ?? "",
      new: false,
      symbol: symbolAt(r),
      change: r.mitigation,
      sketch: "",
      test: `Add a test reproducing: ${r.title}`,
      handles: [r.id],
    })),
    outOfScope: [],
    verify: [],
    alternative: null,
  };
}

export async function runDocPlanner(input: DocPlannerInput, deps = { callModel }): Promise<DocPlan> {
  const fallback = (reason: string): DocPlan => ({
    ...normalizeDoc(mitigationFirst(input), input),
    degraded: true,
    degradedReason: reason.slice(0, 150),
  });
  if (!input.packs.some((p) => p.items.some((i) => i.role === "start"))) {
    return fallback("no subtask has a starting function");
  }
  try {
    const raw = await deps.callModel({
      task: PLANNER_DOC_TASK,
      system: PLANNER_DOC_SYSTEM,
      user: buildDigest(input),
      schema: RawDocSchema,
      method: "jsonMode",
      maxTokens: PLANNER_DOC_MAX_TOKENS,
    });
    const doc = normalizeDoc(RawDocSchema.parse(raw), input);
    if (doc.steps.length === 0) throw new Error("the model returned no step");
    return { ...doc, degraded: false, degradedReason: "" };
  } catch (err) {
    return fallback(err instanceof Error ? err.message : String(err));
  }
}
