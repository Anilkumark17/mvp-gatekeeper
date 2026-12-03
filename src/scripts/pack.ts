import { writeFile } from "node:fs/promises";
import path from "node:path";
import { runContextAgent } from "../context/agent.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { estimateTokens } from "../llm/tokens.js";
import { locateWithStart, queryPlan } from "./shared.js";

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

const { packs, openQuestions } = await runContextAgent(path.resolve(repo), queryPlan(query), {
  locate: locateWithStart(wanted),
});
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
