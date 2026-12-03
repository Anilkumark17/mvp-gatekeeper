import { z } from "zod";
import { config } from "../../config.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack } from "../../context/pack/types.js";
import { jsonInstruction } from "../../llm/json.js";
import { renderNfr, type NfrRule } from "../nfr/index.js";

// Bump the version when the prompt changes: it is part of the cache key.
export const ANALYSER_TASK = "analyser@v2";
export const ANALYSER_INPUT_CAP = 5600;
export const ANALYSER_MAX_TOKENS = Math.min(1200, config.GROQ_OTPM_LIMIT);

// Lenient on purpose: code applies the caps and checks the enum values.
export const RawAnalysisSchema = z.object({
  risks: z
    .array(
      z.object({
        lens: z.string(),
        title: z.string(),
        severity: z.string(),
        evidence: z.array(z.object({ file: z.string(), line: z.number().int(), quote: z.string() })).max(6),
        explanation: z.string(),
        breaks: z.array(z.object({ kind: z.string(), id: z.string() })).default([]),
        mitigation: z.string(),
      }),
    )
    .max(20),
  missingContext: z.array(z.string()).max(6).default([]),
});

export type RawAnalysis = z.infer<typeof RawAnalysisSchema>;

export const ANALYSER_SYSTEM = `You are the Analyser in GateKeeper, a tool that reviews a planned code change BEFORE it is
written. The change does not exist yet. Your job is to find the risks that implementing this
subtask in this code would create, or must handle.

You receive: the subtask with the developer's limits, a context pack of real code with line
numbers ("NNNNN| code"), static facts from linters, and the team's NFR rules.

Examine the subtask through five lenses:
- behaviour: logic, edge cases, error paths the change must keep or handle
- contracts: what callers and API consumers rely on (return values, response shape, status
  codes, thrown errors) that the change could break
- data: database writes, transactions, concurrency, idempotency, partial failure
- security: authentication, authorisation, input validation, and any limit or NFR the change
  could violate
- maintainability: complexity hotspots, duplication, performance and latency costs

Rules:
1. Every risk must cite 1 to 3 evidence lines from the context pack: the file path exactly as
   shown in a block header, the line number exactly as shown, and a quote copied exactly from
   that line (at least 8 characters, at most 120). Never cite a line that is not in the pack.
2. Only report risks that this code shows. Do not report generic advice that would apply to
   any codebase.
3. If a risk would violate a developer limit (L1, L2...) or an NFR (NFR-...), list it in
   breaks. Use only ids that appear in the input.
4. Severity: high = violates a limit or NFR, loses or corrupts data, opens a security hole, or
   breaks a caller's contract. medium = a likely bug or regression in a realistic case.
   low = maintainability or minor performance cost.
5. Static facts are evidence too: a complexity or size finding on a function the subtask must
   change is a maintainability risk; cite the function's line from the pack.
6. Mitigation: one concrete action for the implementer, naming the function or file.
7. If you need code the pack does not show to judge a risk, add a short note to
   missingContext instead of guessing.
8. Report at most 6 risks, most severe first. Return an empty list if the code shows no risk.
9. Check every developer limit against the code. If the subtask can only be done by changing
   code that a limit forbids (a file, module or service the limit names), report a high risk
   in the security lens with that limit in breaks, and cite the forbidden code from the pack.
10. Every mitigation must respect every limit. Never suggest changing a file, module or
    service that a limit forbids; suggest the allowed place instead.
11. lens must be exactly one of: behaviour, contracts, data, security, maintainability.`;

// File lines are the "- " lines between the Files header and the Notes line.
function fileLineIndexes(lines: string[]): number[] {
  const header = lines.findIndex((l) => l.startsWith("Files"));
  if (header < 0) return [];
  return lines.map((l, i) => (i > header && l.startsWith("- ") ? i : -1)).filter((i) => i >= 0);
}

// Over the cap: NFR rules go first, then facts file lines. The pack is never cut.
export function buildAnalyserPrompt(pack: ContextPack, factsText: string, nfr: NfrRule[], counter: TokenCounter) {
  const rules = [...nfr];
  const facts = factsText.split("\n");
  const budgetDrops: string[] = [];
  const user = (): string => {
    const nfrBlock = rules.length === 0 && nfr.length > 0 ? "### NFRs\nomitted to fit the input cap" : renderNfr(rules);
    return [pack.text, facts.join("\n"), nfrBlock].join("\n\n");
  };
  const size = (): number => counter.count(ANALYSER_SYSTEM + jsonInstruction(RawAnalysisSchema) + user());

  while (size() > ANALYSER_INPUT_CAP && rules.length > 0) budgetDrops.push(`NFR ${rules.pop()!.id}`);
  let files = 0;
  for (let at = fileLineIndexes(facts); size() > ANALYSER_INPUT_CAP && at.length > 0; at = fileLineIndexes(facts)) {
    facts.splice(at.at(-1)!, 1);
    files++;
  }
  if (files > 0) budgetDrops.push(`${files} facts file lines`);

  return { system: ANALYSER_SYSTEM, user: user(), nfrIds: rules.map((r) => r.id), budgetDrops, tokens: size() };
}
