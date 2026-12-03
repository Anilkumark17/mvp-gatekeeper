import path from "node:path";
import { runContextAgent } from "../context/agent.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { runStaticChecksForPlan } from "../engineering/static/index.js";
import { locateWithStart, queryPlan } from "./shared.js";

const args = process.argv.slice(2);
const at = args.indexOf("--start");
const wanted = at >= 0 ? args.splice(at, 2)[1] : undefined;
const [repo, query] = args;
if (!repo || !query) {
  console.error('usage: npm run facts -- <repo> "<query>" [--start <id substring>]');
  process.exit(1);
}

const root = path.resolve(repo);
const { packs, index } = await runContextAgent(root, queryPlan(query), { locate: locateWithStart(wanted) });
for (const facts of await runStaticChecksForPlan(root, packs, index, await loadTokenCounter())) {
  console.log(facts.text);
  console.log(`\ntokens: ${facts.tokens}`);
  for (const t of facts.tools) console.log(`${t.name} | ${t.status} | ${t.ms}ms${t.reason ? ` | ${t.reason}` : ""}`);
}
