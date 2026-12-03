import { commonDirectory } from "../../context/start/prompt.js";
import type { SymbolIndex } from "../../context/index/types.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack } from "../../context/pack/types.js";
import { cachedLint, type LintFile, type LintMessage } from "./eslint.js";
import { collectFileFacts } from "./facts.js";
import type { FileFact, StaticFacts, StaticFinding, ToolStatus } from "./types.js";

export const STATIC_FACTS_TOKEN_CAP = 500;
const MAX_FINDINGS = 25;
const MAX_MESSAGE = 100;
const MAX_REASON = 60;
const SEVERITY = { error: 0, warning: 1, info: 2 };

// Lower comes first. Rules not listed come last.
const RULE_WEIGHT: Record<string, number> = {
  complexity: 0,
  "max-lines-per-function": 1,
  "max-depth": 2,
  "max-params": 3,
  "no-unused-vars": 4,
  "@typescript-eslint/no-unused-vars": 4,
};
const OTHER_WEIGHT = 5;

// Where each rule's message states the measured value.
const MEASURED: Record<string, RegExp> = {
  complexity: /complexity of (\d+)/,
  "max-lines-per-function": /\((\d+)\)/,
  "max-depth": /\((\d+)\)/,
  "max-params": /\((\d+)\)/,
};

const measured = (f: StaticFinding): number => Number(MEASURED[f.rule]?.exec(f.message)?.[1] ?? 0);
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const sortFindings = (findings: StaticFinding[]): StaticFinding[] =>
  [...findings].sort(
    (a, b) =>
      SEVERITY[a.severity] - SEVERITY[b.severity] ||
      (RULE_WEIGHT[a.rule] ?? OTHER_WEIGHT) - (RULE_WEIGHT[b.rule] ?? OTHER_WEIGHT) ||
      measured(b) - measured(a) ||
      compare(a.file, b.file) ||
      a.line - b.line ||
      compare(a.rule, b.rule),
  );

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
  return sortFindings(findings);
}

function findingLine(f: StaticFinding, shorten: (file: string) => string): string {
  const name = f.symbolId?.slice(f.symbolId.indexOf("#") + 1);
  // eslint restates the function name, which the symbol name already shows.
  const message = name ? f.message.replace(` '${name.slice(name.lastIndexOf(".") + 1)}'`, (found) =>
    /\b(function|method) '/i.test(f.message) ? "" : found) : f.message;
  return `- ${f.severity} ${f.rule} ${shorten(f.file)}:${f.line} ${name ?? "file"} — ${message.slice(0, MAX_MESSAGE)}`;
}

function fileLine(f: FileFact, shorten: (file: string) => string): string {
  const only = f.testFiles.length === 1 ? ` (${shorten(f.testFiles[0]!)})` : "";
  const parts = [`- ${shorten(f.file)}`, `${f.lines}L`, `tests: ${f.testFiles.length}${only}`];
  if (f.churn90d !== null) parts.push(`churn ${f.churn90d}`);
  if (f.uncommitted) parts.push(`+${f.uncommitted.added}/-${f.uncommitted.removed}`);
  return parts.join(" · ");
}

function notes(tools: ToolStatus[]): string {
  const out: string[] = [];
  const history = tools.find((t) => t.name === "git-history");
  if (history?.status === "skipped") out.push(`churn unknown (${history.reason})`);
  const deferred = tools.filter((t) => DEFERRED.some((d) => d.name === t.name)).map((t) => t.name);
  if (deferred.length > 0) out.push(`not run: ${deferred.join(", ")} (deferred v1)`);
  for (const t of tools) {
    if (t.status === "failed") out.push(`${t.name} failed: ${t.reason.slice(0, MAX_REASON)}`);
  }
  return out.length > 0 ? `Notes: ${out.join("; ")}` : "";
}

// Findings take the budget first, then file lines while they fit, then notes. Findings are
// sorted, so dropping from the end removes info before warning before error.
export function renderFacts(
  files: FileFact[],
  findings: StaticFinding[],
  total: number,
  tools: ToolStatus[],
  counter: TokenCounter,
): string {
  const root = commonDirectory(files.map((f) => f.file));
  const shorten = (file: string): string => (file.startsWith(root) ? file.slice(root.length) : file);
  const fileLines = files.map((f) => fileLine(f, shorten));
  const note = notes(tools);

  const build = (shown: number, shownFiles: number, withNote: boolean): string =>
    [
      "### static facts",
      `Findings (${shown} of ${total}):`,
      ...findings.slice(0, shown).map((f) => findingLine(f, shorten)),
      // A prefix must be stated whenever a shortened path may appear.
      ...(root ? [`Files (paths relative to ${root}):`] : shownFiles > 0 ? ["Files:"] : []),
      ...fileLines.slice(0, shownFiles),
      ...(withNote && note ? [note] : []),
    ].join("\n");
  const fits = (text: string): boolean => counter.count(text) <= STATIC_FACTS_TOKEN_CAP;

  let shownFiles = fileLines.length;
  while (shownFiles > 0 && !fits(build(findings.length, shownFiles, true))) shownFiles--;
  if (fits(build(findings.length, shownFiles, true))) return build(findings.length, shownFiles, true);

  let shown = findings.length;
  while (shown > 0 && !fits(build(shown, 0, false))) shown--;
  return build(shown, 0, false);
}

// Each distinct file is linted and inspected once across all packs.
export async function runStaticChecksForPlan(
  repoRoot: string,
  packs: ContextPack[],
  index: SymbolIndex,
  counter: TokenCounter,
  deps: { lintFile?: LintFile } = {},
): Promise<StaticFacts[]> {
  // An injected linter is not cached; a file with no hash cannot be.
  const lint: LintFile =
    deps.lintFile ??
    ((root, file) => {
      const hash = index.files?.[file]?.hash;
      return hash ? cachedLint(root, file, hash) : cachedLint(root, file, String(Math.random()));
    });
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
    const text = renderFacts(fileFacts, findings, all.length, tools, counter);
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
