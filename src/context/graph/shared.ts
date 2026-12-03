import { isTestPath } from "../index/search.js";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";

export const MAX_CALLERS = 15;
export const MAX_CALLEES = 20;
export const MAX_EXTERNAL = 20;
export const MAX_CANDIDATE_FILES = 60;

export const siteText = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, 120);

// The smallest symbol of a file whose line range contains the line.
export function enclosingSymbol(index: SymbolIndex, file: string, line: number): IndexedSymbol | null {
  if (!Object.hasOwn(index.files, file)) return null;
  let best: IndexedSymbol | null = null;
  for (const s of index.files[file]!.symbols) {
    if (line < s.startLine || line > s.endLine) continue;
    if (!best || s.endLine - s.startLine < best.endLine - best.startLine) best = s;
  }
  return best;
}

// The only production symbol with this name, or null if there are none or several.
export function uniqueByName(index: SymbolIndex, name: string): IndexedSymbol | null {
  const found = Object.entries(index.files)
    .filter(([file]) => !isTestPath(file))
    .flatMap(([, f]) => f.symbols.filter((s) => s.name === name));
  return found.length === 1 ? found[0]! : null;
}

export function dedupe<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && Boolean(seen.add(key(item))));
}

export const edgeKey = (e: { symbol: IndexedSymbol | null; name: string; site: { file: string; line: number } }): string =>
  `${e.symbol?.id ?? e.name}|${e.site.file}:${e.site.line}`;
