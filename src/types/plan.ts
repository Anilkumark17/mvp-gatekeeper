import { z } from "zod";

export const PlanRequestSchema = z.object({
  prompt: z.string().trim().min(5).max(4000),
  plan: z.string().max(20000).optional(),
});

const LimitSource = z.enum(["prompt", "plan"]);

const LimitKind = z.enum(["scope", "performance", "security", "dependency", "compatibility", "style"]);

const RawLimitSchema = z.object({
  text: z.string().describe("The constraint in plain words"),
  quote: z.string().describe("Exact substring copied from the input"),
  source: LimitSource,
  kind: LimitKind,
});

const RawSubtaskSchema = z.object({
  title: z.string().max(120),
  intent: z.string().max(400),
  acceptance: z.string().max(300),
});

export const RawPlanSchema = z.object({
  goal: z.string().min(5).max(300),
  limits: z.array(RawLimitSchema).max(10),
  subtasks: z.array(RawSubtaskSchema).min(1).max(12),
  openQuestions: z.array(z.string()).max(3),
});

export const ParsedPlanSchema = z.object({
  goal: z.string(),
  limits: z.array(RawLimitSchema.extend({ id: z.string() })),
  subtasks: z.array(RawSubtaskSchema.extend({ id: z.string() })),
  openQuestions: z.array(z.string()),
  droppedLimits: z.number().int().nonnegative(),
  rejectedLimits: z.number().int().nonnegative(),
  truncatedSubtasks: z.number().int().nonnegative(),
  droppedSubtasks: z.number().int().nonnegative(),
});

export type PlanRequest = z.infer<typeof PlanRequestSchema>;
export type RawPlan = z.infer<typeof RawPlanSchema>;
export type ParsedPlan = z.infer<typeof ParsedPlanSchema>;
