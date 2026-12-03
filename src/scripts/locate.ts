import path from "node:path";
import { locate } from "../context/start/index.js";

const args = process.argv.slice(2);
const findAt = args.indexOf("--find");
const find = findAt >= 0 ? args[findAt + 1] : undefined;
const [repo, query] = args.filter((_, i) => findAt < 0 || (i !== findAt && i !== findAt + 1));
if (!repo || !query) {
  console.error('usage: npm run locate -- <repo> "<query>" [--find <substring>]');
  process.exit(1);
}

const { results, searches, stats, expansionFailed, expansionDegradedReason } = await locate(path.resolve(repo), {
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
const before = searches.S1!.candidates;

console.log(stats);
if (expansionFailed) console.log(`DEGRADED: query expansion: ${expansionDegradedReason.slice(0, 150)}`);
if (result.degraded) console.log(`DEGRADED: starting function: ${result.degradedReason.slice(0, 150)}`);
console.log("groups:", JSON.stringify(result.terms), `expansion failed: ${expansionFailed}`);
console.log("code order:");
before.slice(0, 10).forEach((c, i) => console.log(`${i + 1}. ${c.score}  ${c.symbol.id}`));
console.log("reranked:");
result.ranked.forEach((c, i) => console.log(`${i + 1}. ${c.symbol.id}  ${c.modelReason}`));
console.log(`start: ${result.start?.symbol.id ?? "none"}`);
console.log(`confidence: ${result.confidence}`);
console.log(`question: ${result.question}`);
console.log(`source: ${result.source}`);

if (find) {
  const after = result.ranked.map((c) => c.symbol.id);
  console.log(`--find "${find}" (before -> after):`);
  const hits = before.flatMap((c, i) => {
    if (!c.symbol.id.includes(find)) return [];
    const rank = after.indexOf(c.symbol.id);
    return [`${i + 1} -> ${rank >= 0 ? rank + 1 : "not in top 10"}  ${c.symbol.id}`];
  });
  console.log(hits.length > 0 ? hits.join("\n") : "not in top 40");
}
