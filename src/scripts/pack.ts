import { writeFile } from "node:fs/promises";
import path from "node:path";
import { runContextAgent } from "../context/agent.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { locate } from "../context/start/index.js";
import { estimateTokens } from "../llm/tokens.js";

const args = process.argv.slice(2);
function flag(name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 2)[1] : undefined;
}
const wanted = flag("--start");
const out = flag("--out");
const [repo, query] = args;
if (!repo || !query) {
  console.error('usage: npm run pack -- <repo> "<query>" [--start <id substring>] [--out <file>]');
  process.exit(1);
}

// --start picks a ranked candidate in place of the chosen start.
const locateWithStart: typeof locate = async (root, plan) => {
  const located = await locate(root, plan);
  if (!wanted) return located;
  const results = located.results.map((r) => {
    const start = r.ranked.find((c) => c.symbol.id.includes(wanted));
    if (!start) throw new Error(`no ranked candidate contains "${wanted}"`);
    return { ...r, start };
  });
  return { ...located, results };
};

const { packs, openQuestions } = await runContextAgent(
  path.resolve(repo),
  {
    goal: query,
    limits: [],
    subtasks: [{ id: "S1", title: query, intent: query, acceptance: "" }],
    openQuestions: [],
    droppedLimits: 0,
    rejectedLimits: 0,
    truncatedSubtasks: 0,
  },
  { locate: locateWithStart },
);
const pack = packs[0]!;
const counter = await loadTokenCounter();

console.log(`tokenizer: ${pack.tokenizer}`);
console.log(`tokens: ${pack.tokens}/${pack.budget}`);
console.log("role | form | tokens | file:start-end | changed");
for (const i of pack.items) {
  console.log(`${i.role} | ${i.form} | ${i.tokens} | ${i.file}:${i.startLine}-${i.endLine} | ${i.changed}`);
}
console.log(`omitted (${pack.omitted.length}):`);
for (const o of pack.omitted) console.log(`  ${o.role}  ${o.symbolId ?? "-"}  ${o.reason}`);
console.log(`degraded: ${pack.degraded} ${pack.degradedReasons.join("; ").slice(0, 300)}`);
console.log(`openQuestions: ${JSON.stringify(openQuestions)}`);
if (counter.kind === "estimate") {
  console.log("qwen tokenizer unavailable");
} else {
  const estimate = estimateTokens(pack.text);
  const exact = counter.count(pack.text);
  console.log(`estimate vs qwen: ${estimate} vs ${exact} (ratio ${(exact / estimate).toFixed(2)})`);
}
if (out) {
  await writeFile(out, pack.text);
  console.log(`written: ${out}`);
} else {
  console.log(`\n${pack.text}`);
}
