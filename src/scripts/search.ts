import path from "node:path";
import { updateIndex } from "../context/index/build.js";
import { searchIndex } from "../context/index/search.js";
import { termsFromText } from "../context/index/tokens.js";

const args = process.argv.slice(2);
const expand = args.includes("--expand");
const findAt = args.indexOf("--find");
const find = findAt >= 0 ? args[findAt + 1] : undefined;
const [repo, query] = args.filter((a, i) => a !== "--expand" && (findAt < 0 || (i !== findAt && i !== findAt + 1)));
if (!repo || !query) {
  console.error('usage: npm run search -- <repoPath> "<query>" [--expand] [--find <substring>]');
  process.exit(1);
}

const { index, changes, stats } = await updateIndex(path.resolve(repo));
console.log(stats);

let terms: Parameters<typeof searchIndex>[1] = termsFromText(query);
if (expand) {
  // Loaded on demand so that plain search needs no API key.
  const { expandTerms } = await import("../context/expand/index.js");
  const expansion = await expandTerms({
    goal: query,
    limits: [],
    subtasks: [{ id: "S1", title: query, intent: query, acceptance: "" }],
    openQuestions: [],
    droppedLimits: 0,
    rejectedLimits: 0,
    truncatedSubtasks: 0,
    droppedSubtasks: 0,
  });
  terms = expansion.bySubtask.S1 ?? [];
  console.log("groups:", JSON.stringify(terms));
  console.log(`expansion failed: ${expansion.failed}`);
}

const result = searchIndex(index, terms, {
  changedFiles: [...changes.added, ...changes.modified],
});
result.candidates.slice(0, 10).forEach((c, i) => {
  const { id, startLine, endLine } = c.symbol;
  console.log(`${i + 1}. ${c.score}  ${id}  L${startLine}-${endLine}  [${c.reasons.join(", ")}]`);
});
console.log(`lowConfidence: ${result.lowConfidence}`);

if (find) {
  const hits = result.candidates.flatMap((c, i) =>
    c.symbol.id.includes(find) ? [`rank ${i + 1}  score ${c.score}  ${c.symbol.id}`] : [],
  );
  console.log(`--find "${find}" (top ${result.candidates.length}):`);
  console.log(hits.length > 0 ? hits.join("\n") : "not in top 40");
}
