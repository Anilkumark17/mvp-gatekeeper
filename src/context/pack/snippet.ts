import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { findSymbolNode } from "../graph/nodes.js";
import type { IndexedSymbol } from "../index/types.js";

export const MAX_FULL_LINES = 150;
export const TRIM_HEAD = 40;
export const TRIM_TAIL = 10;
export const SIGNATURE_MAX_LINES = 6;
export const CALLER_WINDOW = 8;

export type Range = [from: number, to: number]; // 1-based, inclusive

export function createReader(repoRoot: string): (file: string) => Promise<string[]> {
  const cache = new Map<string, Promise<string[]>>();
  return (file) => {
    let lines = cache.get(file);
    if (!lines) {
      lines = readFile(path.join(repoRoot, file), "utf8").then((text) => text.split(/\r?\n/));
      cache.set(file, lines);
    }
    return lines;
  };
}

// The line format is a contract: the Analyser cites these numbers and the Validator checks them.
export function renderLines(lines: string[], from: number, to: number): string {
  return lines
    .slice(from - 1, to)
    .map((code, i) => `${String(from + i).padStart(5)}| ${code}`)
    .join("\n");
}

// Sorted, with overlapping and adjacent ranges joined.
export function mergeRanges(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export const touches = (a: Range[], b: Range[]): boolean =>
  a.some(([f1, t1]) => b.some(([f2, t2]) => f1 <= t2 + 1 && f2 <= t1 + 1));

// Each gap between ranges gets one marker.
export function renderRanges(lines: string[], ranges: Range[]): string {
  let previous: number | null = null;
  return mergeRanges(ranges)
    .map(([from, to]) => {
      const gap = previous === null ? "" : `     | … ${from - previous - 1} lines omitted …\n`;
      previous = to;
      return gap + renderLines(lines, from, to);
    })
    .join("\n");
}

// The line holding the body's opening "{" or "=>". Decorators can contain braces, so parse.
function bodyLine(lines: string[], symbol: IndexedSymbol): number {
  const source = ts.createSourceFile(symbol.file, lines.join("\n"), ts.ScriptTarget.Latest, true);
  const node = findSymbolNode(source, symbol)?.node;
  let position: number | undefined;
  if (node && ts.isClassDeclaration(node)) position = node.members.pos - 1;
  else if (node && ts.isArrowFunction(node)) position = node.equalsGreaterThanToken.getStart(source);
  else if (node && ts.isFunctionLike(node)) position = (node as ts.FunctionLikeDeclaration).body?.getStart(source);
  if (position !== undefined) return source.getLineAndCharacterOfPosition(position).line + 1;
  const found = lines.slice(symbol.startLine - 1, symbol.endLine).findIndex((l) => /\{|=>/.test(l));
  return symbol.startLine + Math.max(found, 0);
}

export function signatureRange(lines: string[], symbol: IndexedSymbol): Range {
  const body = bodyLine(lines, symbol);
  return [Math.max(symbol.startLine, body - SIGNATURE_MAX_LINES + 1), body];
}

export function trimmedRanges(symbol: IndexedSymbol, keep: number[] = []): Range[] {
  const { startLine, endLine } = symbol;
  const kept = keep.filter((l) => l >= startLine && l <= endLine).map((l): Range => [l, l]);
  return mergeRanges([
    [startLine, Math.min(endLine, startLine + TRIM_HEAD - 1)],
    [Math.max(startLine, endLine - TRIM_TAIL + 1), endLine],
    ...kept,
  ]);
}

export function windowRanges(lines: string[], caller: IndexedSymbol, line: number): Range[] {
  return mergeRanges([
    signatureRange(lines, caller),
    [Math.max(caller.startLine, line - CALLER_WINDOW), Math.min(caller.endLine, line + CALLER_WINDOW)],
  ]);
}
