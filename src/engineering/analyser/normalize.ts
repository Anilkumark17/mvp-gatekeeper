import { tokenize } from "../../context/index/tokens.js";
import type { ContextPack } from "../../context/pack/types.js";
import type { ParsedPlan } from "../../types/plan.js";
import type { RawAnalysis } from "./prompt.js";
import { LENSES, SEVERITIES, type AnalysisResult, type Evidence, type Lens, type Risk } from "./types.js";

export const MAX_RISKS = 6;
const MIN_QUOTE = 8;
const MAX_QUOTE = 120;
const MAX_EVIDENCE = 3;
const MAX_MISSING = 3;

export interface NormalizeContext {
  subtask: ParsedPlan["subtasks"][number];
  plan: ParsedPlan;
  pack: ContextPack;
  nfrIds: string[];
}

const HEADER = /^### (?:start|callee|caller|related) · .* · (.+?):\d+-\d+(?: · changed)?$/;

// The code lines actually shown, by file. Trimmed gaps are not included.
export function renderedLines(packText: string): Map<string, Map<number, string>> {
  const files = new Map<string, Map<number, string>>();
  let current: Map<number, string> | undefined;
  for (const text of packText.split("\n")) {
    if (text.startsWith("### ")) {
      const file = HEADER.exec(text)?.[1];
      current = file === undefined ? undefined : (files.get(file) ?? new Map());
      if (file !== undefined) files.set(file, current!);
      continue;
    }
    const line = /^ *(\d+)\| (.*)$/.exec(text);
    if (line && current) current.set(Number(line[1]), line[2]!);
  }
  return files;
}

export const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
const clip = (text: string, max: number): string => text.trim().slice(0, max);

type Draft = Omit<Risk, "id">;

const LENS_SYNONYMS: Record<string, Lens> = Object.fromEntries(
  (
    [
      ["behaviour", "behavior logic correctness error-handling"],
      ["contracts", "contract api compatibility"],
      ["data", "database state concurrency consistency"],
      ["security", "auth authorization authentication validation compliance"],
      ["maintainability", "performance latency complexity maintenance readability"],
    ] as const
  ).flatMap(([lens, words]) => words.split(" ").map((word) => [word, lens])),
);

function toLens(raw: string): Lens | undefined {
  const name = raw.trim().toLowerCase();
  return LENSES.find((l) => l === name) ?? LENS_SYNONYMS[name];
}

const CODE_FILE = /[\w./\-[\]]*[\w\]]\.(?:tsx|ts|jsx|js|mjs|cjs)\b/gi;
const PATH_LIKE = /[\w.\-[\]]+(?:\/[\w.\-[\]*]*)+/g;
const VERB_OBJECT = /\b(?:touch|modify|change|edit)\b\s+([^.,;:]+)/i;
const PHRASE_END = /\s+(?:and|or|when|while|unless|except|if|but|in|for|to)\b.*$/i;
const FILLER = new Set(["the", "an", "any", "this", "that", "code", "file", "module"]);

// What a scope limit's quote forbids: names to find as text, or words that must all appear.
export function forbiddenTargets(quote: string): { names: string[]; words: string[] } {
  const found = [...(quote.match(CODE_FILE) ?? []), ...(quote.match(PATH_LIKE) ?? [])];
  const names = [...new Set(found.map((n) => n.replace(/[./*]+$/, "").toLowerCase()))].filter(Boolean);
  if (names.length > 0) return { names, words: [] };
  const phrase = VERB_OBJECT.exec(quote)?.[1]?.replace(PHRASE_END, "") ?? "";
  return { names: [], words: tokenize(phrase).filter((t) => !FILLER.has(t)) };
}

const NEGATION = /\b(?:not|never|avoid|without|instead of|rather than)\b|n['’]t\b/i;
const NEGATION_WINDOW = 6;

const negated = (before: string): boolean =>
  NEGATION.test(before.split(/\s+/).filter(Boolean).slice(-NEGATION_WINDOW).join(" "));

export interface Forbidden {
  names: string[];
  words: string[];
}

// True when the text mentions the target other than to rule it out.
export function mentionsForbidden(target: Forbidden, text: string): boolean {
  const lower = text.toLowerCase();
  for (const name of target.names) {
    for (let at = lower.indexOf(name); at >= 0; at = lower.indexOf(name, at + 1)) {
      // Cut at the start of the word holding the mention, such as a directory prefix.
      if (!negated(lower.slice(0, at).replace(/\S+$/, ""))) return true;
    }
  }
  const [first] = target.words;
  if (!first) return false;
  const present = new Set(tokenize(text));
  if (!target.words.every((w) => present.has(w))) return false;
  const parts = text.split(/\s+/);
  return parts.some((part, i) => tokenize(part).includes(first) && !negated(parts.slice(0, i).join(" ")));
}

export const scopeTargets = (plan: ParsedPlan): (Forbidden & { id: string })[] =>
  plan.limits.filter((l) => l.kind === "scope").map((l) => ({ id: l.id, ...forbiddenTargets(l.quote) }));

// Code verifying the model: a mitigation that touches forbidden code breaks that limit.
function guardLimits(risks: Risk[], plan: ParsedPlan): number {
  let added = 0;
  const scopes = scopeTargets(plan);
  for (const risk of risks) {
    const conflicts = scopes.filter(
      (s) => !risk.breaks.some((b) => b.kind === "limit" && b.id === s.id) && mentionsForbidden(s, risk.mitigation),
    );
    for (const { id } of conflicts) risk.breaks.push({ kind: "limit", id });
    if (conflicts.length > 0) {
      const prefix = conflicts.map((c) => `[conflicts with ${c.id}] `).join("");
      risk.mitigation = clip(prefix + risk.mitigation, 250);
      added += conflicts.length;
    }
  }
  return added;
}

// Severity, lens, then first evidence; capped, with ids in the final order.
export function rank(drafts: Draft[], subtaskId: string): { risks: Risk[]; overCap: number } {
  const sorted = [...drafts].sort((a, b) => {
    const [x, y] = [a.evidence[0]!, b.evidence[0]!];
    return (
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
      LENSES.indexOf(a.lens) - LENSES.indexOf(b.lens) ||
      (x.file < y.file ? -1 : x.file > y.file ? 1 : 0) ||
      x.line - y.line
    );
  });
  return {
    risks: sorted.slice(0, MAX_RISKS).map((r, i) => ({ id: `${subtaskId}-R${i + 1}`, ...r })),
    overCap: Math.max(0, sorted.length - MAX_RISKS),
  };
}

export function normalizeAnalysis(
  raw: RawAnalysis,
  ctx: NormalizeContext,
): Pick<AnalysisResult, "risks" | "missingContext" | "dropped" | "limitConflictsAdded"> {
  const shown = renderedLines(ctx.pack.text);
  const packFiles = new Set(ctx.pack.items.map((i) => i.file));
  const limits = new Set(ctx.plan.limits.map((l) => l.id));
  const nfrs = new Set(ctx.nfrIds);
  const dropped = { ungrounded: 0, invalidEvidence: 0, invalidRefs: 0, overCap: 0, invalidRisks: 0 };
  const drafts = new Map<string, Draft>();

  const grounded = ({ file, line, quote }: Evidence): boolean => {
    const code = packFiles.has(file) ? shown.get(file)?.get(line) : undefined;
    const wanted = collapse(quote);
    return code !== undefined && wanted.length >= MIN_QUOTE && collapse(code).includes(wanted);
  };

  for (const risk of raw.risks) {
    const lens = toLens(risk.lens);
    const severity = SEVERITIES.find((s) => s === risk.severity);
    if (!lens || !severity) {
      dropped.invalidRisks++;
      continue;
    }
    const valid = risk.evidence.filter(grounded);
    dropped.invalidEvidence += risk.evidence.length - valid.length;
    if (valid.length === 0) {
      dropped.ungrounded++;
      continue;
    }
    const breaks = new Map<string, Risk["breaks"][number]>();
    for (const { kind, id } of risk.breaks) {
      if ((kind === "limit" && limits.has(id)) || (kind === "nfr" && nfrs.has(id))) {
        breaks.set(`${kind} ${id}`, { kind, id } as Risk["breaks"][number]);
      } else dropped.invalidRefs++;
    }
    const key = `${lens} ${valid[0]!.file}:${valid[0]!.line}`;
    if (drafts.has(key)) continue;
    drafts.set(key, {
      subtaskId: ctx.subtask.id,
      lens,
      severity,
      title: clip(risk.title, 90),
      evidence: valid.slice(0, MAX_EVIDENCE).map((e) => ({ ...e, quote: clip(e.quote, MAX_QUOTE) })),
      explanation: clip(risk.explanation, 400),
      breaks: [...breaks.values()],
      mitigation: clip(risk.mitigation, 250),
    });
  }

  const { risks, overCap } = rank([...drafts.values()], ctx.subtask.id);
  dropped.overCap = overCap;
  const missingContext = [...new Set(raw.missingContext.map((m) => m.trim()).filter(Boolean))].slice(0, MAX_MISSING);
  return { risks, missingContext, dropped, limitConflictsAdded: guardLimits(risks, ctx.plan) };
}
