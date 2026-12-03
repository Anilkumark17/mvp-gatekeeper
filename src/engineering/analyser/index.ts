import { config } from "../../config.js";
import { mapLimit } from "../../review/limit.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack } from "../../context/pack/types.js";
import { callModel } from "../../llm/groq.js";
import type { ParsedPlan } from "../../types/plan.js";
import { selectRules, type NfrRule } from "../nfr/index.js";
import type { StaticFacts, StaticFinding } from "../static/types.js";
import { collapse, normalizeAnalysis, rank, renderedLines } from "./normalize.js";
import { ANALYSER_MAX_TOKENS, ANALYSER_TASK, buildAnalyserPrompt, RawAnalysisSchema } from "./prompt.js";
import type { AnalysisResult, Lens, Risk, Severity } from "./types.js";

export interface AnalyseInput {
  subtask: ParsedPlan["subtasks"][number];
  plan: ParsedPlan;
  pack: ContextPack;
  facts: StaticFacts;
  nfr: NfrRule[]; // already selected for this subtask
  counter: TokenCounter;
}

const SIZE_RULES = new Set(["complexity", "max-lines-per-function"]);

function classify(finding: StaticFinding): [Lens, Severity] {
  if (SIZE_RULES.has(finding.rule) && finding.symbolId) return ["maintainability", "medium"];
  if (finding.rule.endsWith("no-unused-vars")) return ["behaviour", "low"];
  return ["maintainability", "low"];
}

// Without a model answer, the static findings on rendered lines are the risks.
function risksFromFacts(input: AnalyseInput): { risks: Risk[]; overCap: number } {
  const shown = renderedLines(input.pack.text);
  const drafts = input.facts.findings.flatMap((f) => {
    const quote = collapse(shown.get(f.file)?.get(f.line) ?? "").slice(0, 120);
    if (quote.length < 8) return [];
    const [lens, severity] = classify(f);
    const name = f.symbolId?.slice(f.symbolId.indexOf("#") + 1) ?? f.file;
    return [
      {
        subtaskId: input.subtask.id,
        lens,
        severity,
        title: `${f.rule} in ${name}`.slice(0, 90),
        evidence: [{ file: f.file, line: f.line, quote }],
        explanation: f.message,
        breaks: [],
        mitigation: `Review ${name} before changing it.`.slice(0, 250),
      },
    ];
  });
  return rank(drafts, input.subtask.id);
}

export async function analyseSubtask(input: AnalyseInput, deps = { callModel }): Promise<AnalysisResult> {
  const empty: AnalysisResult = {
    subtaskId: input.subtask.id,
    risks: [],
    missingContext: [],
    dropped: { ungrounded: 0, invalidEvidence: 0, invalidRefs: 0, overCap: 0, invalidRisks: 0 },
    limitConflictsAdded: 0,
    nfrApplied: [],
    budgetDrops: [],
    degraded: false,
    degradedReason: "",
    promptTokens: 0,
  };
  if (!input.pack.items.some((i) => i.role === "start")) {
    return { ...empty, missingContext: ["no starting function found for this subtask"] };
  }

  const prompt = buildAnalyserPrompt(input.pack, input.facts.text, input.nfr, input.counter);
  const sent = { ...empty, nfrApplied: prompt.nfrIds, budgetDrops: prompt.budgetDrops, promptTokens: prompt.tokens };
  try {
    const raw = await deps.callModel({
      task: ANALYSER_TASK,
      system: prompt.system,
      user: prompt.user,
      schema: RawAnalysisSchema,
      method: "jsonMode",
      maxTokens: ANALYSER_MAX_TOKENS,
      subtaskId: input.subtask.id,
    });
    const context = { subtask: input.subtask, plan: input.plan, pack: input.pack, nfrIds: prompt.nfrIds };
    return { ...sent, ...normalizeAnalysis(raw, context) };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (process.env.GK_DEBUG) console.error(`[llm] ${ANALYSER_TASK} failed: ${reason}`);
    const { risks, overCap } = risksFromFacts(input);
    return {
      ...sent,
      risks,
      dropped: { ...sent.dropped, overCap },
      degraded: true,
      degradedReason: reason.slice(0, 150),
    };
  }
}

export async function runAnalyser(
  plan: ParsedPlan,
  packs: ContextPack[],
  factsList: StaticFacts[],
  nfrRules: NfrRule[],
  counter: TokenCounter,
  deps = { callModel },
): Promise<AnalysisResult[]> {
  // One at a time unless configured; results keep the subtask order.
  return mapLimit(plan.subtasks, config.GK_PARALLEL_SUBTASKS, async (subtask) => {
    const pack = packs.find((p) => p.subtaskId === subtask.id);
    const facts = factsList.find((f) => f.subtaskId === subtask.id);
    if (!pack || !facts) throw new Error(`no pack or facts for subtask ${subtask.id}`);
    const nfr = selectRules(nfrRules, subtask, pack, counter);
    return analyseSubtask({ subtask, plan, pack, facts, nfr, counter }, deps);
  });
}
