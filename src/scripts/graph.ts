import path from "node:path";
import { buildCallGraph } from "../context/graph/index.js";
import type { CallEdge } from "../context/graph/types.js";
import { loadIndex } from "../context/index/store.js";
import { locate } from "../context/start/index.js";

const args = process.argv.slice(2);
const startAt = args.indexOf("--start");
const wanted = startAt >= 0 ? args[startAt + 1] : undefined;
const [repo, query] = args.filter((_, i) => startAt < 0 || (i !== startAt && i !== startAt + 1));
if (!repo || !query) {
  console.error('usage: npm run graph -- <repo> "<query>" [--start <id substring>]');
  process.exit(1);
}
const root = path.resolve(repo);

const { results } = await locate(root, {
  goal: query,
  limits: [],
  subtasks: [{ id: "S1", title: query, intent: query, acceptance: "" }],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
});
const result = results[0]!;
if (result.degraded) console.log(`DEGRADED: starting function: ${result.degradedReason.slice(0, 150)}`);
const chosen = wanted ? result.ranked.find((c) => c.symbol.id.includes(wanted)) : result.start;
const index = await loadIndex(root);
if (!chosen || !index) {
  console.error(wanted ? `no ranked candidate contains "${wanted}"` : "no starting function found");
  process.exit(1);
}

const graph = await buildCallGraph(root, index, chosen.symbol);
const line = (e: CallEdge) =>
  `  ${e.site.file}:${e.site.line}  ${e.symbol?.id ?? `${e.name} (not indexed)`}  [${e.resolution}]`;

console.log(`start: ${graph.start.id}`);
console.log(
  `entry: ${graph.entry ? `[${graph.entry.kind}] ${graph.entry.text}  ${graph.entry.file}:${graph.entry.line}` : "none"}`,
);
if (graph.callers.length === 0 && graph.entry) {
  console.log("callers: none (framework entry point)");
} else {
  console.log(`callers (${graph.callers.length}):`);
  graph.callers.forEach((e) => console.log(line(e)));
}
console.log(`callersSource: ${graph.callersSource}  testCallers: ${graph.testCallers}`);
console.log(`callees (${graph.callees.length}):`);
graph.callees.forEach((e) => console.log(line(e)));
console.log(`external (${graph.external.length}):`);
graph.external.forEach((e) => console.log(`  ${e.module}.${e.name}  ${e.site.file}:${e.site.line}`));
console.log("stats:", JSON.stringify(graph.stats));
console.log(`degraded: ${graph.degraded} ${graph.degradedReason}`);
