import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { isIndexable } from "../index/extract.js";
import { isTestPath } from "../index/search.js";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";
import { findSymbolNode } from "./nodes.js";
import type { Project } from "./project.js";
import { dedupe, enclosingSymbol, MAX_CALLERS, MAX_CANDIDATE_FILES, siteText } from "./shared.js";
import type { CallEdge } from "./types.js";

// Inline route handlers and anonymous defaults cannot be called by name.
export const searchName = (start: IndexedSymbol): string | null =>
  start.kind === "route-handler" || start.name === "default" ? null : start.name;

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function gitGrep(repoRoot: string, name: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["grep", "-l", "-z", "-w", "-F", "--untracked", "-e", name],
      { cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        // Exit code 1 means no match.
        if (err && err.code !== 1) reject(new Error(`git grep failed: ${stderr.trim() || err.message}`));
        else resolve(stdout.split("\0").filter(Boolean));
      },
    );
  });
}

export async function candidateFiles(repoRoot: string, start: IndexedSymbol): Promise<string[]> {
  const name = searchName(start);
  if (!name) return [];
  const files = (await gitGrep(repoRoot, name)).filter((f) => isIndexable(f) && f !== start.file).sort();
  if (files.length > MAX_CANDIDATE_FILES) {
    console.error(`[graph] ${files.length} files mention ${name}; capped at ${MAX_CANDIDATE_FILES}`);
  }
  return files.slice(0, MAX_CANDIDATE_FILES);
}

export interface Callers {
  callers: CallEdge[];
  testCallers: number;
  callersSource: "language-service" | "text-fallback";
}

// Sorted by path and line; test files are counted, not listed.
function finish(edges: CallEdge[], callersSource: Callers["callersSource"]): Callers {
  const sorted = [...edges].sort(
    (a, b) => (a.site.file < b.site.file ? -1 : a.site.file > b.site.file ? 1 : 0) || a.site.line - b.site.line,
  );
  const unique = dedupe(sorted, (e) => `${e.symbol?.id ?? e.site.file}:${e.site.line}`);
  const production = unique.filter((e) => !isTestPath(e.site.file));
  return {
    callers: production.slice(0, MAX_CALLERS),
    testCallers: unique.length - production.length,
    callersSource,
  };
}

// Lines where `name` is declared (function, method or signature) rather than called.
function declarationLines(file: string, text: string, name: string): Set<number> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isMethodSignature(node)) &&
      node.name?.getText(source) === name
    ) {
      lines.add(source.getLineAndCharacterOfPosition(node.name.getStart(source)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

export async function textCallers(
  repoRoot: string,
  index: SymbolIndex,
  start: IndexedSymbol,
  files: string[],
): Promise<Callers> {
  const name = searchName(start);
  if (!name) return finish([], "text-fallback");
  const pattern = new RegExp(`((?:[\\w$]+\\??\\.)*\\b${escape(name)})\\s*\\(`);
  const edges: CallEdge[] = [];
  for (const file of files) {
    let source: string;
    try {
      source = await readFile(path.join(repoRoot, file), "utf8");
    } catch {
      continue;
    }
    const declared = declarationLines(file, source, name);
    source.split("\n").forEach((text, i) => {
      const match = pattern.exec(text);
      if (!match || declared.has(i + 1)) return;
      const symbol = enclosingSymbol(index, file, i + 1);
      edges.push({ symbol, name: match[1]!, site: { file, line: i + 1, text: siteText(text) }, resolution: "name" });
    });
  }
  return finish(edges, "text-fallback");
}

function nodeAt(source: ts.SourceFile, position: number): ts.Node {
  let node: ts.Node = source;
  for (;;) {
    const next = node.getChildren(source).find((c) => position >= c.getStart(source) && position < c.getEnd());
    if (!next) return node;
    node = next;
  }
}

// The call that has this identifier as the end of its callee, if any.
function callOf(id: ts.Node): ts.CallExpression | ts.NewExpression | null {
  const parent = id.parent;
  const target = ts.isPropertyAccessExpression(parent) && parent.name === id ? parent : id;
  const call = target.parent;
  return call && (ts.isCallExpression(call) || ts.isNewExpression(call)) && call.expression === target ? call : null;
}

export async function findCallers(
  repoRoot: string,
  project: Project,
  index: SymbolIndex,
  start: IndexedSymbol,
  files: string[],
  checkTime: () => void,
): Promise<Callers> {
  if (!searchName(start)) return finish([], "language-service");
  project.addRoots(files.map((f) => project.abs(f)));
  checkTime();

  const edges: CallEdge[] = [];
  try {
    const file = project.abs(start.file);
    const source = project.service.getProgram()?.getSourceFile(file);
    const name = source && findSymbolNode(source, start)?.name;
    if (!source || !name) throw new Error(`start symbol not found in source: ${start.id}`);

    const groups = project.service.findReferences(file, name.getStart(source));
    if (!groups) throw new Error(`no symbol at the name of ${start.id}`);
    for (const group of groups) {
      for (const ref of group.references) {
        checkTime();
        const rel = project.relative(ref.fileName);
        const refSource = project.service.getProgram()?.getSourceFile(ref.fileName);
        if (rel === null || !refSource) continue;
        const call = callOf(nodeAt(refSource, ref.textSpan.start));
        if (!call) continue;
        const line = refSource.getLineAndCharacterOfPosition(call.getStart(refSource)).line + 1;
        edges.push({
          symbol: enclosingSymbol(index, rel, line),
          name: siteText(call.expression.getText(refSource)),
          site: { file: rel, line, text: siteText(call.getText(refSource)) },
          resolution: "type",
        });
      }
    }
  } catch (err) {
    checkTime(); // a timeout is not a reason to fall back here
    if (process.env.GK_DEBUG) console.error(`[graph] findReferences failed: ${String(err)}`);
    return textCallers(repoRoot, index, start, files);
  }
  // An empty result is an answer, not a failure.
  return finish(edges, "language-service");
}
