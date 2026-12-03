import { execFile } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { config, MODEL } from "../config.js";
import { runContextAgent } from "../context/agent.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { locate, type OnCandidate } from "../context/start/index.js";
import { runAnalyser } from "../engineering/analyser/index.js";
import { loadNfrRules } from "../engineering/nfr/index.js";
import { shortId } from "../engineering/planner/digest.js";
import { runPlanner } from "../engineering/planner/index.js";
import { renderDraftPlan } from "../engineering/planner/render.js";
import { runStaticChecksForPlan } from "../engineering/static/index.js";
import { callModel, getUsage, OfflineCacheMissError, RateLimitedError } from "../llm/groq.js";
import { runDocPlanner } from "../plan-doc/planner.js";
import { isPlanDoc, planFileName, planStepTitles, renderPlanDoc } from "../plan-doc/render.js";
import { createDeadline, DeadlineError, degradedKind, stageOfTask, type Mode } from "../review/deadline.js";
import { parsePlan } from "../plan-parser/index.js";
import type { ParsedPlan } from "../types/plan.js";

const PLAN_MAX_SUBTASKS = 4;

export const ReviewRequestSchema = z.object({
  repoRoot: z.string().refine((p) => path.isAbsolute(p), "repoRoot must be an absolute path"),
  prompt: z.string().trim().min(5).max(4000),
  plan: z.string().max(20000).optional(),
  answers: z.array(z.object({ question: z.string(), answer: z.string() })).max(6).optional(),
  offline: z.boolean().optional(),
  deadlineS: z.number().positive().max(600).optional(),
});

export const PlanDocRequestSchema = ReviewRequestSchema.extend({
  // Where to write the plan instead of the repository's plans directory.
  out: z.string().refine((p) => path.isAbsolute(p) && p.endsWith(".md"), "out must be an absolute .md path").optional(),
});

type PlanDocRequest = z.infer<typeof PlanDocRequestSchema>;

export interface PlanDocResponse {
  questions: string[];
  result?: {
    markdown: string;
    path: string;
    summary: { goal: string; steps: number; high: number; medium: number; notHandled: number; conflicts: string[] };
    degraded: string[];
    timings: Record<string, number>;
  };
}

export interface ProgressEvent {
  stage: string;
  subtaskId?: string;
  status: "start" | "end";
  ms: number;
  degraded: boolean;
  reason?: string;
}

type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

export const withClarifications = (prompt: string, answers: ReviewRequest["answers"]): string =>
  answers?.length
    ? `${prompt}\n\nClarifications:\n${answers.map((a) => `- Q: ${a.question}\n  A: ${a.answer}`).join("\n")}`
    : prompt;

const comparable = async (dir: string): Promise<string> => {
  const real = path.resolve(await realpath(dir));
  return process.platform === "win32" ? real.toLowerCase() : real;
};

async function isTopLevel(repoRoot: string): Promise<boolean> {
  try {
    const top = await new Promise<string>((resolve, reject) => {
      execFile("git", ["rev-parse", "--show-toplevel"], { cwd: repoRoot }, (err, stdout) =>
        err ? reject(err) : resolve(stdout.trim()),
      );
    });
    return (await comparable(top)) === (await comparable(repoRoot));
  } catch {
    return false;
  }
}

const defaults = {
  isTopLevel,
  parsePlan,
  runContextAgent,
  loadTokenCounter,
  runStaticChecksForPlan,
  loadNfrRules,
  runAnalyser,
  runPlanner,
  callModel,
  getUsage,
  deadlineMs: config.GK_REVIEW_DEADLINE_S * 1000,
  planDeadlineMs: config.GK_PLAN_DEADLINE_S * 1000,
  runDocPlanner,
  now: () => new Date(),
};

export type ReviewDeps = typeof defaults;

class StageError extends Error {
  constructor(
    readonly stage: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

// Without a cached parse, an offline run still covers the request, as one subtask with no limits.
const unparsed = (prompt: string, planText?: string): ParsedPlan => {
  const title = prompt.split("\n")[0]!.slice(0, 120);
  const steps = planStepTitles(planText ?? "").slice(0, 8);
  return {
    goal: title,
    limits: [],
    subtasks: (steps.length > 0 ? steps : [title]).map((t, i) => ({
      id: `S${i + 1}`,
      title: t,
      intent: t,
      acceptance: "",
    })),
    openQuestions: [],
    droppedLimits: 0,
    rejectedLimits: 0,
    truncatedSubtasks: 0,
    droppedSubtasks: 0,
  };
};

async function createRunDir(repoRoot: string): Promise<string> {
  const runs = path.join(repoRoot, ".gatekeeper", "runs");
  await mkdir(runs, { recursive: true });
  // Run output must never show up in the reviewed repository's changes.
  await writeFile(path.join(runs, ".gitignore"), "*\n");
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const stamp = `${date}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  for (let i = 1; ; i++) {
    const dir = path.join(runs, i === 1 ? stamp : `${stamp}-${i}`);
    try {
      await mkdir(dir);
      return dir;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

type Emit = (event: ProgressEvent) => void;

// The stages both modes share, up to the analyses.
async function research(body: ReviewRequest, deps: ReviewDeps, emit: Emit, mode: Mode) {
  const { repoRoot, offline } = body;
  const prompt = withClarifications(body.prompt, body.answers);
  const deadline = createDeadline(
    body.deadlineS ? body.deadlineS * 1000 : mode === "plan" ? deps.planDeadlineMs : deps.deadlineMs,
    Date.now,
    mode,
  );
  // The offline flag and the stage's time limit travel with each call; global config is not touched.
  const model: typeof callModel = async (call) => {
    const name = stageOfTask(call.task);
    const budget = deadline.budget(name);
    const at = { stage: name, ...(call.subtaskId ? { subtaskId: call.subtaskId } : {}) };
    const from = Date.now();
    emit({ ...at, status: "start", ms: 0, degraded: false });
    try {
      // A cached answer needs no time, so it is still served when none is left.
      const answer = await deps.callModel({
        ...call,
        ...(offline === undefined ? {} : { offline }),
        ...(budget > 0 ? { signal: AbortSignal.timeout(budget), expiresAt: Date.now() + budget } : { offline: true }),
      });
      emit({ ...at, status: "end", ms: Date.now() - from, degraded: false });
      return answer;
    } catch (err) {
      const late = budget === 0 && !offline && err instanceof OfflineCacheMissError;
      const reason = late ? "deadline" : degradedKind(err instanceof Error ? err.message : String(err));
      emit({ ...at, status: "end", ms: Date.now() - from, degraded: true, reason });
      throw late ? new DeadlineError() : err;
    }
  };
  const models = { callModel: model };
  const timings: Record<string, number> = {};
  const began = Date.now();
  const stage = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    const from = Date.now();
    emit({ stage: name, status: "start", ms: 0, degraded: false });
    try {
      return await run();
    } catch (err) {
      throw new StageError(name, err);
    } finally {
      timings[name] = Date.now() - from;
      emit({ stage: name, status: "end", ms: timings[name], degraded: false });
    }
  };
  const degradedDetail: { stage: string; reason: string }[] = [];

  const plan = await stage("plan", async () => {
    try {
      return await deps.parsePlan({ prompt, plan: body.plan }, models);
    } catch (err) {
      const timedOut = err instanceof DeadlineError || (err instanceof Error && err.message === "deadline");
      if (!(err instanceof OfflineCacheMissError || err instanceof RateLimitedError || timedOut)) throw err;
      degradedDetail.push({ stage: "plan", reason: `${(err as Error).message}; no limits were extracted` });
      return unparsed(prompt, body.plan);
    }
  });
  // Plan mode asks before any research.
  if (mode === "plan") {
    if (body.answers === undefined && plan.openQuestions.length > 0) return { questions: plan.openQuestions };
    plan.subtasks = plan.subtasks.slice(0, PLAN_MAX_SUBTASKS);
  }
  const context = await stage("context", () =>
    deps.runContextAgent(repoRoot, plan, { locate: (root: string, p: ParsedPlan, _d?: unknown, onCandidate?: OnCandidate) => locate(root, p, models, onCandidate) }),
  );
  const counter = await stage("tokenizer", () => deps.loadTokenCounter());
  const facts = await stage("static", () =>
    deps.runStaticChecksForPlan(repoRoot, context.packs, context.index, counter),
  );
  const nfr = await stage("nfr", () => deps.loadNfrRules(repoRoot));
  const analyses = await stage("analyse", () =>
    deps.runAnalyser(plan, context.packs, facts, nfr.rules, counter, models),
  );
  const applied = new Set(analyses.flatMap((a) => a.nfrApplied));
  const nfrApplied = nfr.rules.filter((r) => applied.has(r.id)).map((r) => `${r.id}: ${r.title}`);

  for (const pack of context.packs) {
    for (const reason of pack.degradedReasons) degradedDetail.push({ stage: "context", reason });
  }
  for (const f of facts) {
    for (const t of f.tools.filter((x) => x.status === "failed")) {
      degradedDetail.push({ stage: "static", reason: `${t.name}: ${t.reason}` });
    }
  }
  for (const a of analyses.filter((x) => x.degraded)) {
    degradedDetail.push({ stage: "analyse", reason: `${a.subtaskId}: ${a.degradedReason}` });
  }
  return {
    questions: undefined,
    prompt,
    plan,
    context,
    counter,
    facts,
    analyses,
    nfrApplied,
    model,
    models,
    stage,
    timings,
    began,
    deadline,
    degradedDetail,
  };
}

async function review(body: ReviewRequest, deps: ReviewDeps, emit: Emit = () => {}) {
  const { repoRoot } = body;
  const found = await research(body, deps, emit, "review");
  if (found.questions !== undefined) throw new Error("review mode does not stop for questions");
  const { plan, context, counter, facts, analyses, nfrApplied, models, stage } = found;
  const { timings, began, deadline, degradedDetail } = found;
  const draftPlan = await stage("planner", () =>
    deps.runPlanner(
      {
        repoRoot,
        plan,
        packs: context.packs,
        graphs: context.graphs,
        analyses,
        nfrApplied,
        counter,
      },
      models,
    ),
  );
  timings.total = Date.now() - began;

  if (draftPlan.degraded) degradedDetail.push({ stage: "planner", reason: draftPlan.degradedReason });

  const subtasks = plan.subtasks.map((s) => {
    const at = context.packs.findIndex((p) => p.subtaskId === s.id);
    const pack = context.packs[at];
    const graph = context.graphs[at];
    const fact = facts.find((f) => f.subtaskId === s.id);
    return {
      subtaskId: s.id,
      start: pack?.items.find((i) => i.role === "start")?.symbolId ?? null,
      entry: graph?.entry?.text ?? null,
      callers: [...new Set(graph?.callers.flatMap((e) => (e.symbol ? [shortId(e.symbol.id)] : [])) ?? [])],
      packTokens: pack?.tokens ?? 0,
      omitted: pack?.omitted ?? [],
      factsSummary: `${fact?.findings.length ?? 0} findings in ${fact?.files.length ?? 0} files`,
      risks: analyses.find((a) => a.subtaskId === s.id)?.risks ?? [],
    };
  });
  const summary = {
    plan,
    subtasks,
    openQuestions: [...new Set([...plan.openQuestions, ...context.openQuestions])],
    draftPlan,
    degraded: [...new Set(degradedDetail.map((d) => d.stage))],
    timings,
    usage: await deps.getUsage(),
    deadlineMs: deadline.totalMs,
    elapsedMs: deadline.elapsed(),
  };

  const runDir = await stage("save", async () => {
    const dir = await createRunDir(repoRoot);
    const full = { ...summary, degradedDetail, packs: context.packs, facts, analyses, runDir: dir };
    await writeFile(path.join(dir, "review.json"), JSON.stringify(full, null, 2));
    await mkdir(path.join(dir, "packs"));
    for (const pack of context.packs) await writeFile(path.join(dir, "packs", `${pack.subtaskId}.md`), pack.text);
    await writeFile(path.join(dir, "PLAN-DRAFT.md"), renderDraftPlan(plan, draftPlan, analyses));
    return dir;
  });
  return { ...summary, runDir };
}

// Never overwrite a file that is not a GateKeeper plan.
async function writePlan(file: string, markdown: string): Promise<void> {
  const current = await readFile(file, "utf8").catch(() => null);
  if (current !== null && !isPlanDoc(current)) {
    throw new Error(`not overwriting a file that is not a GateKeeper plan: ${file}`);
  }
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, markdown);
}

async function planDoc(body: PlanDocRequest, deps: ReviewDeps, emit: Emit = () => {}): Promise<PlanDocResponse> {
  const { repoRoot } = body;
  const found = await research(body, deps, emit, "plan");
  if (found.questions !== undefined) return { questions: found.questions };
  const { plan, context, counter, facts, analyses, nfrApplied, model, stage, timings, began, degradedDetail } = found;
  const { packs, graphs, index } = context;
  const doc = await stage("planner", () =>
    deps.runDocPlanner(
      { repoRoot, plan, packs, graphs, analyses, nfrApplied, counter, index },
      { callModel: model },
    ),
  );
  if (doc.degraded) degradedDetail.push({ stage: "planner", reason: doc.degradedReason });
  const degraded = [...new Set(degradedDetail.map((d) => d.stage))];

  const result = await stage("save", async () => {
    const created = deps.now();
    const file = body.out ?? path.join(repoRoot, ".gatekeeper", "plans", planFileName(plan.goal, created));
    const markdown = renderPlanDoc({
      repoRoot,
      planPath: file,
      created,
      prompt: body.prompt,
      model: `${config.LLM_PROVIDER}/${MODEL}`,
      degraded,
      plan,
      packs,
      graphs,
      analyses,
      facts,
      nfrApplied,
      answers: body.answers ?? [],
      openQuestions: body.answers?.length ? [] : plan.openQuestions,
      doc,
    });
    await writePlan(file, markdown);
    const risks = analyses.flatMap((a) => a.risks);
    const summary = {
      goal: plan.goal,
      steps: doc.steps.length,
      high: risks.filter((r) => r.severity === "high").length,
      medium: risks.filter((r) => r.severity === "medium").length,
      notHandled: doc.unaddressedRisks.length,
      conflicts: doc.conflicts,
    };
    return { markdown, path: file, summary, degraded, timings };
  });
  timings.total = Date.now() - began;
  return { questions: [], result };
}

export type ReviewResponse = Awaited<ReturnType<typeof review>>;

export function createReviewRouter(overrides: Partial<ReviewDeps> = {}): Router {
  const deps = { ...defaults, ...overrides };
  const router = Router();

  const route = <T extends ReviewRequest>(
    url: string,
    schema: z.ZodType<T>,
    run: (body: T, emit?: Emit) => Promise<unknown>,
  ) =>
    router.post(url, async (req, res) => {
    const body = schema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "invalid_request", stage: "request", issues: body.error.issues });
      return;
    }
    if (!(await deps.isTopLevel(body.data.repoRoot))) {
      res.status(422).json({
        error: "not_a_repository",
        stage: "repository",
        message: `not the top level of a git repository: ${body.data.repoRoot}`,
      });
      return;
    }
    const stream = req.get("accept")?.includes("application/x-ndjson") ?? false;
    const line = (value: unknown) => void res.write(`${JSON.stringify(value)}\n`);
    if (stream) res.type("application/x-ndjson");
    try {
      const result = await run(body.data, stream ? line : undefined);
      if (!stream) res.json(result);
      else {
        line({ result });
        res.end();
      }
    } catch (err) {
      const stage = err instanceof StageError ? err.stage : "response";
      const failure = { error: "stage_failed", stage, message: err instanceof Error ? err.message : String(err) };
      // A stream has already answered 200, so the failure is its last line.
      if (!stream) res.status(502).json(failure);
      else {
        line(failure);
        res.end();
      }
    }
  });

  route("/review", ReviewRequestSchema, (body, emit) => review(body, deps, emit));
  route("/plan-doc", PlanDocRequestSchema, (body, emit) => planDoc(body, deps, emit));

  return router;
}
