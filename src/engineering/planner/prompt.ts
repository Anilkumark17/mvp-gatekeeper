import { z } from "zod";

// Bump the version when the prompt changes: it is part of the cache key.
export const PLANNER_TASK = "planner@v1";
export const PLANNER_MAX_TOKENS = 900;

// Lenient on purpose: code applies the caps and verifies references.
export const RawDraftSchema = z.object({
  approaches: z
    .array(
      z.object({
        name: z.string(),
        summary: z.string(),
        steps: z
          .array(
            z.object({
              subtaskId: z.string(),
              action: z.string(),
              files: z.array(z.object({ path: z.string(), isNew: z.boolean().default(false) })).max(8).default([]),
              test: z.string().default(""),
              addresses: z.array(z.string()).default([]),
            }),
          )
          .max(12),
        tradeoffs: z.string().default(""),
      }),
    )
    .max(4),
  recommended: z.number().int().default(0),
  recommendationReason: z.string().default(""),
});

export type RawDraft = z.infer<typeof RawDraftSchema>;

export const PLANNER_SYSTEM = `You are the Planner in GateKeeper. A developer wants to make a change; GateKeeper has found
the code involved and the risks. Write a draft implementation plan BEFORE any code is written.

Produce exactly two different approaches. They must differ in where or how the change is
made (for example: at the API boundary versus in the domain service; a new module versus
extending an existing one), not only in wording.

For each approach:
- steps: ordered, small, each changing one concern; name the subtask it serves (S1, S2...)
- files: only files listed under "Files in scope", or a new file (isNew true) placed in a
  directory that a listed file is in
- test: for every step, the concrete test that proves it works (unit, integration or e2e,
  naming what is asserted)
- addresses: the risk ids this step handles; together the steps should handle every high
  and medium risk
- tradeoffs: what this approach costs or risks compared to the other

Rules:
1. Respect every developer limit. Never place a step in a file, module or service a limit
   forbids. If a limit makes the change impossible, say so in the summary of an approach.
2. Do not invent files, functions or risk ids that are not in the input.
3. recommended: the index (0 or 1) of the approach you recommend, with a one-sentence reason.`;
