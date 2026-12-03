import { z } from "zod";
import type { ParsedPlan } from "../../types/plan.js";
import type { Candidate } from "../index/search.js";

// Bump the version when the prompt changes: it is part of the cache key.
export const STARTING_FUNCTION_TASK = "starting-function@v2";
export const STARTING_FUNCTION_MAX_TOKENS = 600;

export const RERANK_LIMIT = 25;
const MAX_SIGNATURE = 120;

// Lenient on purpose: code applies the caps.
export const RawRerankSchema = z.object({
  ranked: z.array(z.object({ index: z.number().int(), reason: z.string() })).max(20),
  start: z.number().int(),
  confidence: z.enum(["high", "medium", "low"]),
  question: z.string(),
});

export type RawRerank = z.infer<typeof RawRerankSchema>;

const SYSTEM = `You are the retrieval reranker in GateKeeper, a tool that reviews a planned code change
before it is implemented.

Input: one subtask (title, intent, acceptance) and up to 40 candidate symbols from the
codebase. Each candidate has a numeric index, id, kind, file, lines, signature, routes,
and the keyword score from code search.

Task: rank the candidates by how likely each one is the code that must CHANGE, or the
first code that must be READ, to implement this subtask.

Ranking rules, in order of priority:
1. Prefer code that performs the behaviour (services, handlers, controllers, domain
   functions) over code that only declares or wires it (modules, DTOs, input/output
   classes, types, constants, config).
2. Prefer the entry point the request travels through (route handler, controller method)
   when the subtask changes request handling, such as validation, rate limiting or auth.
   Prefer the service or domain function when the subtask changes business logic.
3. Prefer production code. Rank tests, fixtures, mocks, e2e and Playwright helpers last
   unless the subtask is about tests.
4. Prefer server code over UI components unless the subtask is about the UI.
5. When versions exist side by side (for example dated API folders), prefer the newest
   unless the subtask names a version.
6. The keyword score is a hint, not the answer. A lower-scored candidate that matches the
   intent beats a higher-scored one that only matches words.

Output:
- ranked: up to 10 candidate indexes, best first, each with a reason of at most 15 words
- start: the single index to begin from
- confidence: high | medium | low
- question: if confidence is low, one question asking the developer which file or
  function handles this; otherwise an empty string

Use only the indexes given. Do not invent files or symbols.`;

// "booking→reservation" when a variant matched, otherwise the base.
function matchedList(candidate: Candidate): string {
  return candidate.matched
    .map((base) => {
      const suffix = ` (variant of ${base}) `;
      const reason = candidate.reasons.find((r) => r.includes(suffix));
      if (!reason) return base;
      const label = reason.slice(0, reason.indexOf(suffix));
      return `${label.slice(label.indexOf(":") + 1)}→${base}`;
    })
    .join(", ");
}

// Longest directory path shared by every file, with a trailing slash, or "".
export function commonDirectory(files: string[]): string {
  const [first = [], ...rest] = files.map((f) => f.split("/").slice(0, -1));
  let depth = 0;
  while (depth < first.length && rest.every((parts) => parts[depth] === first[depth])) depth++;
  return depth > 0 ? `${first.slice(0, depth).join("/")}/` : "";
}

export function buildRerankPrompt(
  subtask: ParsedPlan["subtasks"][number],
  candidates: Candidate[],
  leafHashOf: (file: string) => string,
): { system: string; user: string } {
  const sent = candidates.slice(0, RERANK_LIMIT);
  const root = commonDirectory(sent.map((c) => c.symbol.file));
  const blocks = sent.map((c, i) => {
    const s = c.symbol;
    const list = c.routes.map((r) => `${r.method} ${r.path}`).join(", ");
    const routes = list ? ` · routes: ${list}` : "";
    return [
      `[${i}] ${s.id.slice(root.length)}`,
      `     kind: ${s.kind} · lines ${s.startLine}-${s.endLine} · ${s.exported ? "exported" : "internal"}${routes} · h:${leafHashOf(s.file).slice(0, 8)}`,
      `     signature: ${s.signature.slice(0, MAX_SIGNATURE)}`,
      `     code score: ${c.score} · matched: ${matchedList(c)}`,
    ].join("\n");
  });
  const user = `Subtask ${subtask.id}
title: ${subtask.title}
intent: ${subtask.intent}
acceptance: ${subtask.acceptance}

${root ? `root: ${root}\n` : ""}Candidates:
${blocks.join("\n")}`;
  return { system: SYSTEM, user };
}
