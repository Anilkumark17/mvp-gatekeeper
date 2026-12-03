import path from "node:path";
import type { CallGraph } from "../context/graph/types.js";
import type { ContextPack } from "../context/pack/types.js";
import type { AnalysisResult } from "../engineering/analyser/types.js";
import { shortId } from "../engineering/planner/digest.js";
import type { StaticFacts } from "../engineering/static/types.js";
import type { ParsedPlan } from "../types/plan.js";
import type { DocPlan } from "./planner.js";

export interface RenderInput {
  repoRoot: string;
  planPath: string;
  created: Date;
  prompt: string;
  model: string;
  degraded: string[];
  plan: ParsedPlan;
  packs: ContextPack[];
  graphs: (CallGraph | null)[]; // same order as the packs
  analyses: AnalysisResult[];
  facts: StaticFacts[];
  nfrApplied: string[]; // "ID: title"
  answers: { question: string; answer: string }[];
  openQuestions: string[];
  doc: DocPlan;
}

const two = (n: number): string => String(n).padStart(2, "0");

function isoLocal(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const zone = `${offset < 0 ? "-" : "+"}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day}T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}${zone}`;
}

export function planFileName(goal: string, created: Date): string {
  const slug = goal.toLowerCase().match(/[a-z0-9]+/g)?.slice(0, 6).join("-").slice(0, 80) || "plan";
  const day = `${created.getFullYear()}${two(created.getMonth() + 1)}${two(created.getDate())}`;
  return `${day}-${two(created.getHours())}${two(created.getMinutes())}-${slug}.md`;
}

// Relative from the plan file, so that VS Code and Cursor open it.
export function relativeLink(planPath: string, repoRoot: string, file: string, line?: number | null): string {
  const target = path.relative(path.dirname(planPath), path.join(repoRoot, file)).split(path.sep).join("/");
  const encoded = encodeURI(target).replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/#/g, "%23");
  return `${encoded}${line ? `#L${line}` : ""}`;
}

const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\s+/g, " ");
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const sentence = (text: string): string => oneLine(text).replace(/\.$/, "");

export function renderPlanDoc(input: RenderInput): string {
  const { plan, doc, packs, graphs, analyses, facts, repoRoot, planPath } = input;
  const link = (label: string, file: string, line?: number | null): string =>
    `[\`${label}\`](${relativeLink(planPath, repoRoot, file, line)})`;
  const risks = analyses.flatMap((a) => a.risks);

  const lives = plan.subtasks.flatMap((subtask) => {
    const at = packs.findIndex((p) => p.subtaskId === subtask.id);
    const start = packs[at]?.items.find((i) => i.role === "start");
    const graph = graphs[at];
    const head = `- **${subtask.id} ${subtask.title}**:`;
    if (!start) return [`${head} no starting function found`];
    const callers = (graph?.callers ?? []).map((e) =>
      link(e.symbol ? shortId(e.symbol.id) : e.name, e.site.file, e.site.line),
    );
    const callees = (graph?.callees ?? []).flatMap((e) =>
      e.symbol ? [link(shortId(e.symbol.id), e.symbol.file, e.symbol.startLine)] : [],
    );
    const name = start.symbolId ? shortId(start.symbolId) : start.file;
    return [
      [
        `${head} starts at ${link(name, start.file, start.startLine)}`,
        `entry: ${graph?.entry ? `\`${graph.entry.text}\`` : "none"}`,
        callers.length > 0 ? `callers: ${[...new Set(callers)].join(", ")}` : "no typed callers found",
      ].join(" · "),
      `- callees: ${[...new Set(callees)].join(", ") || "none"}`,
    ];
  });

  const steps = doc.steps.flatMap((s) => [
    [
      `- [ ] **${s.n}. ${oneLine(s.title)}** ([${s.subtaskId}](#))`,
      s.file ? `${link(s.file, s.file, s.line)}${s.isNew ? " (new)" : ""}` : "file not verified",
      ...(s.symbol ? [`\`${s.symbol}\``] : []),
    ].join(" · "),
    `  ${oneLine(s.change)}`,
    ...(s.sketch ? ["  ```ts", ...s.sketch.split("\n").map((l) => `  ${l}`), "  ```"] : []),
    `  Test: ${oneLine(s.test) || "none"}`,
    `  Handles: ${
      s.handles
        .map((id) => risks.find((r) => r.id === id)!)
        .map((r) => `${r.id} (${r.severity}) ${r.title}`)
        .join("; ") || "none"
    }`,
    ...(s.conflicts.length > 0 ? [`  ⚠ Conflicts with ${s.conflicts.join(", ")}`] : []),
  ]);

  const riskRows = risks.map((r) => {
    const at = r.evidence[0];
    const where = at ? `[${at.file}:${at.line}](${relativeLink(planPath, repoRoot, at.file, at.line)})` : "unknown";
    const by = doc.steps.filter((s) => s.handles.includes(r.id)).map((s) => `step ${s.n}`);
    return `| ${r.id} ${cell(r.title)} | ${r.severity} | ${where} | ${by.join(", ") || "**not handled**"} |`;
  });

  const findings = facts.flatMap((f) => f.findings);
  const top = findings[0];
  const tokens = packs.reduce((sum, p) => sum + p.tokens, 0);
  const omitted = packs.reduce((sum, p) => sum + p.omitted.length, 0);
  const { files, symbols, riskIds, steps: removedSteps } = doc.dropped;
  const bullets = (items: string[], mark: string) =>
    items.length > 0 ? items.map((i) => `${mark} ${oneLine(i)}`) : ["none"];

  return [
    "---",
    "gatekeeper: plan",
    "status: draft",
    `created: ${isoLocal(input.created)}`,
    `repo: ${path.basename(repoRoot)}`,
    `prompt: ${JSON.stringify(input.prompt)}`,
    `model: ${input.model}`,
    `degraded: [${input.degraded.join(", ")}]`,
    "---",
    "",
    `# ${oneLine(plan.goal)}`,
    "",
    ...(doc.degraded
      ? [`> ⚠ Degraded: this plan was built by code without the model (${oneLine(doc.degradedReason)}).`, ""]
      : []),
    "## Overview",
    doc.overview || "none",
    "",
    `**Limits:** ${plan.limits.map((l) => `${l.id} (${l.kind}) ${l.text}`).join(" · ") || "none"}`,
    `**NFRs applied:** ${input.nfrApplied.map((n) => n.replace(":", "")).join(" · ") || "none"}`,
    ...(input.answers.length > 0
      ? ["**Clarifications:**", ...input.answers.map((a) => `- ${oneLine(a.question)} → ${oneLine(a.answer)}`)]
      : []),
    "",
    ...(input.openQuestions.length > 0
      ? ["## Open questions", ...input.openQuestions.map((q) => `- ${oneLine(q)}`), ""]
      : []),
    "## Where this change lives",
    ...lives,
    "",
    "## Steps",
    ...(steps.length > 0 ? steps : ["none"]),
    "",
    "## Risks",
    ...(riskRows.length > 0
      ? ["| Risk | Severity | Where | Handled by |", "|---|---|---|---|", ...riskRows]
      : ["none"]),
    "",
    "## Out of scope",
    ...bullets(doc.outOfScope, "-"),
    "",
    "## Verify",
    ...bullets(doc.verify, "- [ ]"),
    "",
    ...(doc.alternative
      ? [
          `## Alternative: ${oneLine(doc.alternative.name)}`,
          `${sentence(doc.alternative.summary)}. Trade-off: ${sentence(doc.alternative.tradeoff)}.`,
          "",
        ]
      : []),
    "---",
    `Static facts: ${findings.length} findings${top ? ` (${top.rule} ${top.file}:${top.line})` : ""} · Pack: ${tokens} tokens, ${omitted} omitted`,
    ...(files + symbols + riskIds + removedSteps > 0
      ? [`Removed by verification: ${files} files, ${symbols} symbols, ${riskIds} risk ids, ${removedSteps} steps`]
      : []),
    `Review this plan before building: \`gk review --plan "${planPath}" "${oneLine(input.prompt)}"\``,
    "",
  ].join("\n");
}

const PLAN_HEAD = /^---\r?\ngatekeeper: plan\r?\n/;
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
const STEP_LINE = /^- \[[ x]\] \*\*\d+\. (.+?)\*\*/gm;

export const isPlanDoc = (text: string): boolean => PLAN_HEAD.test(text);

// A plan written by gk plan is reviewed without its front matter.
export const stripFrontMatter = (text: string): string =>
  isPlanDoc(text) ? text.replace(FRONT_MATTER, "").trimStart() : text;

export const planStepTitles = (text: string): string[] => [...text.matchAll(STEP_LINE)].map((m) => m[1]!);
