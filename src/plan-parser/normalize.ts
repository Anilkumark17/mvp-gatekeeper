import type { ParsedPlan, PlanRequest, RawPlan } from "../types/plan.js";
import { CONSTRAINT_MARKERS } from "./rules.js";

const MAX_SUBTASKS = 8;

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
  const kept = subtasks.slice(0, MAX_SUBTASKS);

  const steps = subtasks.flatMap((s) => [s.title, s.intent]).map((s) => collapse(s).toLowerCase());
  const constraints = verified.filter((l) => {
    const quote = collapse(l.quote);
    return CONSTRAINT_MARKERS.test(quote) && !steps.some((s) => s.includes(quote.toLowerCase()));
  });

  return {
    goal: raw.goal.trim(),
    limits: uniqueBy(constraints, (l) => l.text.toLowerCase()).map((l, i) => ({ id: `L${i + 1}`, ...l })),
    subtasks: kept.map((s, i) => ({ id: `S${i + 1}`, ...s })),
    openQuestions: [...new Set(raw.openQuestions.map((q) => q.trim()).filter(Boolean))],
    droppedLimits: limits.length - verified.length,
    rejectedLimits: verified.length - constraints.length,
    truncatedSubtasks: subtasks.length - kept.length,
  };
}
