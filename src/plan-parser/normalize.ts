import { termsFromText } from "../context/index/tokens.js";
import type { ParsedPlan, PlanRequest, RawPlan } from "../types/plan.js";
import { CONSTRAINT_MARKERS } from "./rules.js";

const MAX_SUBTASKS = 8;
const CHECK_ONLY = /^(verify|ensure|confirm|check|validate|make sure)\b/i;
const SHARED_TOKENS = 2;

const collapse = (s: string): string => s.replace(/\s+/g, " ").trim();

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function normalizePlan(raw: RawPlan, req: PlanRequest): ParsedPlan {
  const sources = { prompt: collapse(req.prompt), plan: collapse(req.plan ?? "") };

  const limits = raw.limits.map((l) => ({
    text: l.text.trim(),
    quote: l.quote.trim(),
    source: l.source,
    kind: l.kind,
  }));
  const verified = limits.filter((l) => {
    const quote = collapse(l.quote);
    // An empty string is a substring of everything, so reject it explicitly.
    return quote !== "" && sources[l.source].includes(quote);
  });

  const subtasks = uniqueBy(
    raw.subtasks.map((s) => ({
      title: s.title.trim(),
      intent: s.intent.trim(),
      acceptance: s.acceptance.trim(),
    })),
    (s) => s.title.toLowerCase(),
  );
  // A check-only step restating a limit must not make that limit look like work.
  const work = subtasks.length > 1 ? subtasks.filter((s) => !CHECK_ONLY.test(s.title)) : subtasks;
  const steps = work.flatMap((s) => [s.title, s.intent]).map((s) => collapse(s).toLowerCase());
  const constraints = verified.filter((l) => {
    const quote = collapse(l.quote);
    return CONSTRAINT_MARKERS.test(quote) && !steps.some((s) => s.includes(quote.toLowerCase()));
  });

  // Drop subtasks that only check a limit, but never the last one.
  const limitTerms = constraints.map((l) => new Set(termsFromText(l.text)));
  const remaining = [...subtasks];
  for (const subtask of subtasks) {
    if (remaining.length === 1 || !CHECK_ONLY.test(subtask.title)) continue;
    const terms = termsFromText(`${subtask.title} ${subtask.intent}`);
    if (limitTerms.some((limit) => terms.filter((t) => limit.has(t)).length >= SHARED_TOKENS)) {
      remaining.splice(remaining.indexOf(subtask), 1);
    }
  }
  const kept = remaining.slice(0, MAX_SUBTASKS);

  return {
    goal: raw.goal.trim(),
    limits: uniqueBy(constraints, (l) => l.text.toLowerCase()).map((l, i) => ({ id: `L${i + 1}`, ...l })),
    subtasks: kept.map((s, i) => ({ id: `S${i + 1}`, ...s })),
    openQuestions: [...new Set(raw.openQuestions.map((q) => q.trim()).filter(Boolean))],
    droppedLimits: limits.length - verified.length,
    rejectedLimits: verified.length - constraints.length,
    truncatedSubtasks: remaining.length - kept.length,
    droppedSubtasks: subtasks.length - remaining.length,
  };
}
