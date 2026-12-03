import { z } from "zod";

// Bump the version when the prompt changes: it is part of the cache key.
export const PLANNER_DOC_TASK = "planner-doc@v1";
export const PLANNER_DOC_MAX_TOKENS = 1400;

// Lenient on purpose: code applies the caps and verifies references.
export const RawDocSchema = z.object({
  overview: z.string().default(""),
  steps: z
    .array(
      z.object({
        subtask: z.string(),
        title: z.string(),
        file: z.string(),
        new: z.boolean().default(false),
        symbol: z.string().default(""),
        change: z.string(),
        sketch: z.string().default(""),
        test: z.string().default(""),
        handles: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  outOfScope: z.array(z.string()).default([]),
  verify: z.array(z.string()).default([]),
  alternative: z.object({ name: z.string(), summary: z.string().default(""), tradeoff: z.string().default("") }).nullish(),
});

export type RawDoc = z.infer<typeof RawDocSchema>;

export const PLANNER_DOC_SYSTEM = `You write the implementation plan a developer will follow, like an engineering design note.
The change is not written yet. You receive the goal, limits, NFRs, and for each subtask the
starting code, its callers and callees, files in scope, static findings and risks (with
file:line evidence). Output JSON only.

Produce two approaches that differ in WHERE or HOW the change is made. For the recommended
one be complete; the alternative can be brief.

Recommended approach:
- overview: max 60 words: what will change and why this approach
- steps: max 8, ordered, each one concern:
  - subtask: S1, S2...
  - title: max 8 words
  - file: a path from "Files in scope", or a new file in a listed directory (new: true)
  - symbol: the function, method or class to change or add (name as in the code)
  - change: max 45 words: exactly what to change, referring to real names in the code
  - sketch: optional, max 8 lines of code showing the shape of the change; omit if obvious
  - test: max 20 words: the test to add or update and what it asserts
  - handles: risk ids this step handles
- outOfScope: max 3 items the plan deliberately does not do
- verify: max 3 checks to run after implementing (commands or manual checks)

Alternative approach: name, summary (max 30 words), tradeoff (max 25 words).

Rules:
- Never put a step in a file, module or service a limit forbids. If a limit blocks the
  natural place, say so in the overview and use the allowed place.
- Together the steps must handle every high and medium risk, or the overview must say why
  one is accepted.
- Use only files, symbols and risk ids from the input. Do not invent them.`;
