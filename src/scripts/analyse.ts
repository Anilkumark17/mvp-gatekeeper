import path from "node:path";
import { config } from "../config.js";
import { runContextAgent } from "../context/agent.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { runAnalyser } from "../engineering/analyser/index.js";
import { loadNfrRules } from "../engineering/nfr/index.js";
import { runStaticChecksForPlan } from "../engineering/static/index.js";
import { parsePlan } from "../plan-parser/index.js";
import { getUsage } from "../llm/groq.js";
import { formatUsage, locateWithStart, queryPlan } from "./shared.js";

const args = process.argv.slice(2);
const at = args.indexOf("--start");
const wanted = at >= 0 ? args.splice(at, 2)[1] : undefined;
const parseAt = args.indexOf("--parse");
const parse = parseAt >= 0;
if (parse) args.splice(parseAt, 1);
const [repo, query] = args;
if (!repo || !query) {
  console.error('usage: npm run analyse -- <repo> "<query>" [--start <id substring>] [--parse]');
  process.exit(1);
}

const root = path.resolve(repo);
const plan = parse ? await parsePlan({ prompt: query }) : queryPlan(query);
if (parse) {
  console.log(`goal: ${plan.goal}`);
  for (const l of plan.limits) console.log(`limit ${l.id} [${l.kind}] ${l.text}`);
  console.log(`dropped limits: ${plan.droppedLimits}, rejected: ${plan.rejectedLimits}`);
  console.log(`droppedSubtasks: ${plan.droppedSubtasks}`);
  for (const s of plan.subtasks) console.log(`subtask ${s.id}: ${s.title}`);
}
const { packs, index } = await runContextAgent(root, plan, { locate: locateWithStart(wanted) });
const counter = await loadTokenCounter();
const facts = await runStaticChecksForPlan(root, packs, index, counter);
const { rules, warnings } = await loadNfrRules(root);
for (const w of warnings) console.log(`nfr warning: ${w}`);

for (const result of await runAnalyser(plan, packs, facts, rules, counter)) {
  const pack = packs.find((p) => p.subtaskId === result.subtaskId)!;
  const subtask = plan.subtasks.find((s) => s.id === result.subtaskId)!;
  console.log(`\n== ${result.subtaskId}: ${subtask.title}`);
  console.log(`start: ${pack.items.find((i) => i.role === "start")?.symbolId ?? "none"}`);
  console.log(`prompt tokens: ${result.promptTokens}`);
  console.log(`NFRs: ${result.nfrApplied.join(", ") || "none"}`);
  if (result.budgetDrops.length > 0) console.log(`left out: ${result.budgetDrops.join(", ")}`);
  console.log(`degraded: ${result.degraded} ${result.degradedReason}`);
  for (const r of result.risks) {
    console.log(`${r.id} [${r.severity}] ${r.lens}: ${r.title}`);
    for (const e of r.evidence) console.log(`  evidence: ${e.file}:${e.line} "${e.quote}"`);
    console.log(`  breaks: ${r.breaks.map((b) => b.id).join(", ") || "-"}`);
    console.log(`  mitigation: ${r.mitigation}`);
  }
  console.log(`missingContext: ${JSON.stringify(result.missingContext)}`);
  console.log(`dropped: ${JSON.stringify(result.dropped)}`);
  console.log(`limitConflictsAdded: ${result.limitConflictsAdded}`);
}
console.log(`\n${formatUsage(await getUsage(), config.GROQ_TPD_LIMIT)}`);
