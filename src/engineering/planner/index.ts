import { existsSync } from "node:fs";
import path from "node:path";
import { callModel } from "../../llm/groq.js";
import { jsonInstruction } from "../../llm/json.js";
import { buildDigest, type DigestInput } from "./digest.js";
import { normalizeDraft, type PlannerContext } from "./normalize.js";
import { PLANNER_MAX_TOKENS, PLANNER_SYSTEM, PLANNER_TASK, RawDraftSchema, type RawDraft } from "./prompt.js";
import type { DraftPlan } from "./types.js";

export type PlannerInput = DigestInput & { repoRoot: string };

const NO_DROPS = { invalidFiles: 0, invalidRiskRefs: 0, overCap: 0 };

// One step per high or medium risk, in risk order.
function mitigationFirst(input: PlannerInput): RawDraft {
  const rank = { high: 0, medium: 1, low: 2 };
  const risks = input.analyses
    .flatMap((a) => a.risks)
    .filter((r) => r.severity !== "low")
    .sort((a, b) => rank[a.severity] - rank[b.severity]);
  return {
    approaches: [
      {
        name: "Mitigation-first",
        summary: "Apply the mitigation of each high and medium risk, one step at a time.",
        steps: risks.map((r) => ({
          subtaskId: r.subtaskId,
          action: r.mitigation,
          files: r.evidence.slice(0, 1).map((e) => ({ path: e.file, isNew: false })),
          test: `Add a test reproducing: ${r.title}`,
          addresses: [r.id],
        })),
        tradeoffs: "Built by code without the model: it handles risks but does not design the change.",
      },
    ],
    recommended: 0,
    recommendationReason: "only approach: built by code",
  };
}

export async function runPlanner(input: PlannerInput, deps = { callModel }): Promise<DraftPlan> {
  const context: PlannerContext = {
    plan: input.plan,
    packs: input.packs,
    analyses: input.analyses,
    exists: (file) => existsSync(path.join(input.repoRoot, file)),
  };

  if (!input.packs.some((p) => p.items.some((i) => i.role === "start"))) {
    return {
      approaches: [
        {
          name: "Needs clarification",
          summary: "No starting function was found. Name the file or function to change.",
          steps: [],
          tradeoffs: "",
          unaddressedRisks: [],
          conflicts: [],
          missingTests: 0,
        },
      ],
      recommended: 0,
      modelRecommended: null,
      recommendationReason: "no starting function",
      dropped: { ...NO_DROPS },
      degraded: true,
      degradedReason: "no subtask has a starting function",
      promptTokens: 0,
    };
  }

  const user = buildDigest(input);
  const promptTokens = input.counter.count(PLANNER_SYSTEM + jsonInstruction(RawDraftSchema) + user);
  try {
    const raw = await deps.callModel({
      task: PLANNER_TASK,
      system: PLANNER_SYSTEM,
      user,
      schema: RawDraftSchema,
      method: "jsonMode",
      maxTokens: PLANNER_MAX_TOKENS,
    });
    const draft = normalizeDraft(raw, context);
    if (draft.approaches.length === 0) throw new Error("the model returned no approach");
    return { ...draft, degraded: false, degradedReason: "", promptTokens };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ...normalizeDraft(mitigationFirst(input), context),
      degraded: true,
      degradedReason: reason.slice(0, 150),
      promptTokens,
    };
  }
}
