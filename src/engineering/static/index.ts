import type { SymbolIndex } from "../../context/index/types.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack } from "../../context/pack/types.js";
import { lintFile, type LintFile, type LintMessage } from "./eslint.js";
import { collectFileFacts } from "./facts.js";
import type { FileFact, StaticFacts, StaticFinding, ToolStatus } from "./types.js";

export const STATIC_FACTS_TOKEN_CAP = 400;
const MAX_FINDINGS = 25;
const SEVERITY = { error: 0, warning: 1, info: 2 };

const DEFERRED: ToolStatus[] = [
  {
    name: "dependency-cruiser",
    status: "skipped",
    reason: "deferred in v1: needs installed dependencies; cycle detection planned on the GateKeeper import graph",
    ms: 0,
  },
  { name: "npm-audit", status: "skipped", reason: "deferred in v1: needs lockfile and network", ms: 0 },
];

interface Linted {
  messages: LintMessage[];
  ms: number;
  error: string;
}

const packFiles = (pack: ContextPack): string[] => [...new Set(pack.items.map((i) => i.file))];

// Only messages inside a pack item's line range are kept.
function findingsFor(pack: ContextPack, linted: Map<string, Linted>): StaticFinding[] {
  const findings = packFiles(pack).flatMap((file) =>
    linted.get(file)!.messages.flatMap((m): StaticFinding[] => {
      const inside = pack.items.filter((i) => i.file === file && m.line >= i.startLine && m.line <= i.endLine);
      if (inside.length === 0) return [];
      const symbolId = inside.find((i) => i.symbolId !== null)?.symbolId ?? null;
      return [{ ...m, file, symbolId, source: "eslint-builtin" }];
    }),
  );
  return findings.sort(
    (a, b) =>
      SEVERITY[a.severity] - SEVERITY[b.severity] ||
      (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
      a.line - b.line ||
      (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0),
  );
}

const fileLine = (f: FileFact): string =>
  `- ${f.file} · ${f.lines} lines · tests: ${f.testFiles.join(", ") || "none"} · churn90d: ${f.churn90d ?? "unknown"}` +
  ` · uncommitted: ${f.uncommitted ? `+${f.uncommitted.added}/-${f.uncommitted.removed}` : "clean"}`;

const findingLine = (f: StaticFinding): string =>
  `- ${f.severity} ${f.rule} at ${f.file}:${f.line} (${f.symbolId ?? "file"}) ${f.message}`;

// Over the cap, findings are dropped from the end first, then file lines.
function render(
  files: FileFact[],
  findings: StaticFinding[],
  total: number,
  tools: ToolStatus[],
  counter: TokenCounter,
): string {
  let shownFiles = files.length;
  let shown = findings.length;
  for (;;) {
    const hidden = files.length - shownFiles;
    const text = [
      "### static facts",
      "Files:",
      ...files.slice(0, shownFiles).map(fileLine),
      ...(hidden > 0 ? [`- … ${hidden} files omitted`] : []),
      `Findings (${shown} of ${total}):`,
      ...findings.slice(0, shown).map(findingLine),
      `Tools: ${tools.map((t) => `${t.name} ${t.status}${t.reason ? `: ${t.reason}` : ""}`).join("; ")}`,
    ].join("\n");
    if (counter.count(text) <= STATIC_FACTS_TOKEN_CAP) return text;
    if (shown > 0) shown--;
    else if (shownFiles > 0) shownFiles--;
    else return text;
  }
}

// Each distinct file is linted and inspected once across all packs.
export async function runStaticChecksForPlan(
  repoRoot: string,
  packs: ContextPack[],
  index: SymbolIndex,
  counter: TokenCounter,
  deps: { lintFile?: LintFile } = {},
): Promise<StaticFacts[]> {
  const lint = deps.lintFile ?? lintFile;
  const files = [...new Set(packs.flatMap(packFiles))];
  const linted = new Map<string, Linted>();
  for (const file of files) {
    const began = Date.now();
    try {
      linted.set(file, { messages: await lint(repoRoot, file), ms: Date.now() - began, error: "" });
    } catch (err) {
      const error = `${file}: ${err instanceof Error ? err.message : String(err)}`.replace(/\s+/g, " ").slice(0, 160);
      linted.set(file, { messages: [], ms: Date.now() - began, error });
    }
  }
  const { facts, history } = await collectFileFacts(repoRoot, files, index);

  return packs.map((pack) => {
    const own = packFiles(pack);
    const error = own.map((f) => linted.get(f)!.error).find(Boolean) ?? "";
    const eslint: ToolStatus = {
      name: "eslint-builtin",
      status: error ? "failed" : "ran",
      reason: error,
      ms: own.reduce((sum, f) => sum + linted.get(f)!.ms, 0),
    };
    const tools = [eslint, history, ...DEFERRED];
    const fileFacts = own.map((f) => facts.get(f)!);
    const all = findingsFor(pack, linted);
    const findings = all.slice(0, MAX_FINDINGS);
    const text = render(fileFacts, findings, all.length, tools, counter);
    return { subtaskId: pack.subtaskId, findings, files: fileFacts, tools, text, tokens: counter.count(text) };
  });
}

export async function runStaticChecks(
  repoRoot: string,
  pack: ContextPack,
  index: SymbolIndex,
  counter: TokenCounter,
): Promise<StaticFacts> {
  return (await runStaticChecksForPlan(repoRoot, [pack], index, counter))[0]!;
}
