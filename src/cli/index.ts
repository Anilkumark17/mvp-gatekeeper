#!/usr/bin/env node
// A thin client of the engine: it needs no model key and does no analysis.
import { execFileSync, spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import dotenv from "dotenv";
import { stripFrontMatter } from "../plan-doc/render.js";
import type { PlanDocResponse, ProgressEvent, ReviewResponse } from "../routes/review.js";

const MAX_ROUNDS = 2;
const MAX_ANSWERS = 6;
const USAGE = 'usage: gk review "<prompt>" [--plan <file>] [--repo <path>] [--offline] [--deadline <s>] [--json] [--no-ask]\n' +
  '       gk plan "<prompt>" [--plan <file>] [--repo <path>] [--out <file>] [--deadline <s>] [--offline] [--no-ask] [--open]';
const NOT_RUNNING = "GateKeeper engine is not running. Start it with: npm run dev";

export interface CliDeps {
  // With onLine, asks for NDJSON and reports each line as it arrives.
  post(url: string, body: unknown, onLine?: (line: string) => void): Promise<{ status: number; text: string }>;
  ask(question: string): Promise<string>;
  repoRoot(from: string): string;
  isTTY: { stdin: boolean; stdout: boolean };
  out(text: string): void;
  err(text: string): void;
  engineUrl: string;
  open(file: string): void;
}

// Opens with the OS default, ignoring failures. Windows uses explorer.exe because
// `start` goes through cmd, which would interpret characters in the path.
function openFile(file: string): void {
  const command = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, [file], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

// node:http, because fetch gives up on responses that take more than 5 minutes.
const post: CliDeps["post"] = (url, body, onLine) =>
  new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const headers = {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(data),
      ...(onLine ? { accept: "application/x-ndjson" } : {}),
    };
    const request = http.request(url, { method: "POST", headers }, (response) => {
      let text = "";
      let rest = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        text += chunk;
        const lines = (rest + chunk).split("\n");
        rest = lines.pop()!;
        for (const line of lines) onLine?.(line);
      });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, text }));
    });
    request.on("error", reject);
    request.end(data);
  });

const gitRoot = (from: string): string =>
  path.resolve(
    execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: from, stdio: "pipe", encoding: "utf8" }).trim(),
  );

function defaultDeps(json: boolean): CliDeps {
  dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });
  return {
    open: openFile,
    post,
    ask: async (question) => {
      // Questions go to stderr under --json, so stdout stays valid JSON.
      const reader = createInterface({ input: process.stdin, output: json ? process.stderr : process.stdout });
      try {
        return await reader.question(`${question}\n> `);
      } finally {
        reader.close();
      }
    },
    repoRoot: gitRoot,
    isTTY: { stdin: Boolean(process.stdin.isTTY), stdout: Boolean(process.stdout.isTTY) },
    out: (text) => void process.stdout.write(`${text}\n`),
    err: (text) => void process.stderr.write(`${text}\n`),
    engineUrl: process.env.GK_ENGINE_URL || `http://localhost:${process.env.PORT || 4317}`,
  };
}

function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  const options = { prompt: "", plan: "", repo: "", offline: false, json: false, noAsk: false, deadline: 0, out: "", open: false };
  if (command !== "review" && command !== "plan") return null;
  const planning = command === "plan";
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg === "--offline") options.offline = true;
    else if (planning && arg === "--open") options.open = true;
    else if (planning && arg === "--out") {
      options.out = rest[++i] ?? "";
      if (!options.out) return null;
    } else if (!planning && arg === "--json") options.json = true;
    else if (arg === "--no-ask") options.noAsk = true;
    else if (arg === "--deadline") {
      options.deadline = Number(rest[++i]);
      if (!(options.deadline > 0)) return null;
    } else if (arg === "--plan" || arg === "--repo") {
      const value = rest[++i];
      if (!value) return null;
      options[arg === "--plan" ? "plan" : "repo"] = value;
    } else if (arg.startsWith("--") || options.prompt) return null;
    else options.prompt = arg;
  }
  return options.prompt ? { ...options, planning } : null;
}

export const liveLine = (event: ProgressEvent, elapsedMs: number, deadlineS: number): string =>
  `${event.stage}${event.subtaskId ? ` ${event.subtaskId}` : ""} · ${(elapsedMs / 1000).toFixed(1)}s / ${deadlineS}s`;

export function timingTable(events: ProgressEvent[]): string {
  const rows = events
    .filter((e) => e.status === "end")
    .map((e) => [
      `${e.stage}${e.subtaskId ? ` ${e.subtaskId}` : ""}`,
      String(e.ms),
      e.degraded ? "yes" : "no",
      e.reason ?? "",
    ]);
  const line = ([a, b, c, d]: string[]) => `${a!.padEnd(18)}${b!.padStart(7)}  ${c!.padEnd(10)}${d}`.trimEnd();
  return [["stage", "ms", "degraded", "reason"], ...rows].map(line).join("\n");
}

// The result is the whole body, or the last NDJSON line.
function parseResult(text: string): ReviewResponse & { stage?: string; message?: string; error?: string } {
  const last = text.trim().split("\n").at(-1)!;
  const value = JSON.parse(last);
  return "questions" in value ? value : (value.result ?? value);
}

export function formatReview(repoRoot: string, r: ReviewResponse): string {
  const limits = r.plan.limits.map((l) => `${l.id} [${l.kind}] ${l.text}`).join(", ") || "none";
  const seconds = ((r.timings.total ?? 0) / 1000).toFixed(1);
  const lines = [
    `GateKeeper review · ${repoRoot} · ${seconds}s · degraded: ${r.degraded.join(", ") || "none"}`,
    `Plan: ${r.plan.goal}   Limits: ${limits}`,
  ];
  for (const s of r.subtasks) {
    const count = (severity: string) => s.risks.filter((x) => x.severity === severity).length;
    lines.push(
      `${s.subtaskId} ${r.plan.subtasks.find((p) => p.id === s.subtaskId)?.title ?? ""}`,
      `   start: ${s.start ?? "none"}   entry: ${s.entry ?? "none"}   callers: ${s.callers.length}   pack: ${s.packTokens} tok`,
      `   risks: ${count("high")} high · ${count("medium")} medium · ${count("low")} low`,
      ...s.risks.map((x) => `     [${x.severity}] ${x.id} ${x.title} — ${x.evidence[0]?.file}:${x.evidence[0]?.line}`),
    );
  }
  const draft = r.draftPlan;
  const best = draft.approaches[draft.recommended]!;
  lines.push(
    `Draft plan → recommended: ${best.name} (${draft.recommendationReason})`,
    ...best.steps.map((s) => `   ${s.n}. [${s.subtaskId}] ${s.action} — test: ${s.test || "none"}`),
    `Unaddressed risks: ${best.unaddressedRisks.join(", ") || "none"}   Conflicts: ${best.conflicts.join(", ") || "none"}`,
    `Run saved: ${r.runDir}`,
    "Verdict: not implemented yet (Decision engine is the next step)",
  );
  return lines.join("\n");
}

export async function run(argv: string[], overrides: Partial<CliDeps> = {}): Promise<number> {
  const options = parseArgs(argv);
  const deps = { ...defaultDeps(Boolean(options?.json)), ...overrides };
  if (!options) {
    deps.err(USAGE);
    return 3;
  }

  let repoRoot: string;
  try {
    repoRoot = deps.repoRoot(path.resolve(options.repo || "."));
  } catch {
    deps.err(`not a git repository: ${path.resolve(options.repo || ".")}`);
    return 3;
  }

  try {
    const plan = options.plan ? stripFrontMatter(await readFile(options.plan, "utf8")).slice(0, 20000) : undefined;
    const answers: { question: string; answer: string }[] = [];

    let events: ProgressEvent[] = [];
    let proceed = false; // send answers even when empty, so the engine does not stop to ask
    const send = async (): Promise<{ response: ReviewResponse; text: string }> => {
      const began = Date.now();
      const live = deps.isTTY.stdout && !options.json;
      const deadlineS = options.deadline || Number(
        options.planning ? process.env.GK_PLAN_DEADLINE_S || 60 : process.env.GK_REVIEW_DEADLINE_S || 10,
      );
      let current: ProgressEvent = { stage: "plan", status: "start", ms: 0, degraded: false };
      events = [];
      const draw = () => process.stdout.write(`\r\x1b[K${liveLine(current, Date.now() - began, deadlineS)}`);
      const onLine = (line: string) => {
        const event = JSON.parse(line) as ProgressEvent;
        if (!event.status) return;
        events.push(event);
        if (event.status === "start") current = event;
        if (live) draw();
      };
      const timer = live ? setInterval(draw, 200) : undefined;
      try {
        const { status, text } = await deps.post(
          `${deps.engineUrl}/${options.planning ? "plan-doc" : "review"}`,
          {
            repoRoot,
            prompt: options.prompt,
            ...(plan === undefined ? {} : { plan }),
            ...(answers.length > 0 || proceed ? { answers: answers.slice(-MAX_ANSWERS) } : {}),
            ...(options.out ? { out: path.resolve(options.out) } : {}),
            ...(options.offline ? { offline: true } : {}),
            ...(options.deadline ? { deadlineS: options.deadline } : {}),
          },
          options.json ? undefined : onLine,
        );
        const body = parseResult(text);
        if (status !== 200 || body.error) {
          const why = body.message ?? body.error;
          throw new Error(`review failed at stage ${body.stage ?? "unknown"} (${status}): ${why}`);
        }
        return { response: body, text };
      } finally {
        if (timer) {
          clearInterval(timer);
          process.stdout.write("\r\x1b[K");
        }
      }
    };

    const mayAsk = deps.isTTY.stdin && !options.noAsk;
    if (options.planning) {
      proceed = !mayAsk;
      const reply = async () => (await send()).response as unknown as PlanDocResponse;
      let response = await reply();
      for (let round = 0; !response.result && round < MAX_ROUNDS; round++) {
        for (const question of response.questions) {
          const answer = (await deps.ask(question)).trim();
          if (answer) answers.push({ question, answer });
        }
        proceed = true;
        response = await reply();
      }
      if (!response.result) throw new Error("the engine returned no plan");
      const { path: file, summary, degraded } = response.result;
      const risks = `${summary.high} high, ${summary.medium} medium (${summary.notHandled} not handled)`;
      deps.out(
        [
          `Plan written: ${file}`,
          summary.goal,
          `Steps: ${summary.steps} · Risks: ${risks} · Conflicts: ${summary.conflicts.join(", ") || "none"}`,
          `Degraded: ${degraded.join(", ") || "none"}`,
          `Next: open the plan, edit it, then run: gk review --plan "${file}" "${options.prompt}"`,
        ].join("\n"),
      );
      if (options.open) deps.open(file);
      return 0;
    }

    let result = await send();
    for (let round = 0; mayAsk && round < MAX_ROUNDS && result.response.openQuestions.length > 0; round++) {
      const before = answers.length;
      for (const question of result.response.openQuestions) {
        const answer = (await deps.ask(question)).trim();
        if (answer) answers.push({ question, answer });
      }
      if (answers.length === before) break;
      result = await send();
    }

    if (options.json) {
      deps.out(result.text);
      return 0;
    }
    deps.out(formatReview(repoRoot, result.response));
    if (events.length > 0) deps.out(timingTable(events));
    if (result.response.openQuestions.length > 0) {
      deps.out(["Open questions:", ...result.response.openQuestions.map((q) => `- ${q}`)].join("\n"));
    }
    return 0;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    const unreachable = code === "ECONNREFUSED" || code === "ENOTFOUND";
    deps.err(unreachable ? NOT_RUNNING : err instanceof Error ? err.message : String(err));
    return 3;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await run(process.argv.slice(2));
}
