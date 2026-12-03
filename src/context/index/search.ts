import type { TermGroup } from "../expand/types.js";
import { tokenize } from "./tokens.js";
import type { IndexedRoute, IndexedSymbol, SymbolIndex, SymbolKind } from "./types.js";

export const LOW_CONFIDENCE_SCORE = 6;
export const VARIANT_WEIGHT = 0.7;
export const MIN_CANDIDATE_SCORE = 3;
export const TEST_PENALTY = -6;
export const TEST_PATH_PATTERNS = [
  /(^|\/)(__tests__|__mocks__|testing|tests?|e2e|playwright|fixtures?|mocks?)\//i,
  /\.(test|spec|e2e)\.[cm]?[jt]sx?$/i,
];
export const isTestPath = (file: string): boolean => TEST_PATH_PATTERNS.some((p) => p.test(file));
export const KIND_ADJUST: Record<SymbolKind, number> = {
  method: 1,
  function: 1,
  arrow: 1,
  "route-handler": 1,
  class: -1,
};
export const FILE_ROLE_PENALTY = -2;
export const FILE_ROLE_PATTERN = /\.(module|output|input|dto|types|interface|enum|constants)\./i;
const DEFAULT_LIMIT = 40;

export interface Candidate {
  symbol: IndexedSymbol;
  score: number;
  matched: string[];
  reasons: string[];
  routes: IndexedRoute[];
}

export interface SearchResult {
  candidates: Candidate[];
  topScore: number;
  lowConfidence: boolean;
  terms: string[];
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const round = (n: number): number => Math.round(n * 10) / 10;

// Lowercases, and merges groups that share a base. A plain string is a group without variants.
function toGroups(terms: string[] | TermGroup[]): TermGroup[] {
  const merged = new Map<string, Set<string>>();
  for (const term of terms) {
    const group = typeof term === "string" ? { base: term, variants: [] } : term;
    const base = group.base.toLowerCase();
    const variants = merged.get(base) ?? new Set<string>();
    for (const v of group.variants) variants.add(v.toLowerCase());
    merged.set(base, variants);
  }
  return [...merged].map(([base, variants]) => ({ base, variants: [...variants] }));
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Which routes does each symbol id handle?
export function routesBySymbol(index: SymbolIndex): Map<string, IndexedRoute[]> {
  const byName = new Map<string, IndexedSymbol[]>();
  const byId = new Map<string, IndexedSymbol>();
  for (const entry of Object.values(index.files)) {
    for (const symbol of entry.symbols) {
      byId.set(symbol.id, symbol);
      push(byName, symbol.name, symbol);
    }
  }

  const targetsOf = (handler: string, routeFile: string): IndexedSymbol[] => {
    const exact = byId.get(handler);
    if (exact) return [exact];
    if (handler.includes(".")) {
      const last = handler.slice(handler.lastIndexOf(".") + 1);
      return (byName.get(last) ?? []).filter((s) => s.kind === "method");
    }
    const named = (byName.get(handler) ?? []).filter((s) => s.kind !== "method");
    const local = named.filter((s) => s.file === routeFile);
    // Not defined in the route file, so it is imported: match exported symbols.
    return local.length > 0 ? local : named.filter((s) => s.exported);
  };

  const result = new Map<string, IndexedRoute[]>();
  for (const entry of Object.values(index.files)) {
    for (const route of entry.routes) {
      for (const handler of route.handlers) {
        for (const target of targetsOf(handler, route.file)) {
          if (!result.get(target.id)?.includes(route)) push(result, target.id, route);
        }
      }
    }
  }
  return result;
}

export function searchIndex(
  index: SymbolIndex,
  terms: string[] | TermGroup[],
  opts: { limit?: number; changedFiles?: string[] } = {},
): SearchResult {
  const groups = toGroups(terms);
  const changed = new Set(opts.changedFiles ?? []);
  const handled = routesBySymbol(index);
  const candidates: Candidate[] = [];

  for (const [file, entry] of Object.entries(index.files)) {
    const fileTokens = new Set(tokenize(file));
    const isTest = isTestPath(file);
    const role = FILE_ROLE_PATTERN.exec(file.slice(file.lastIndexOf("/") + 1))?.[1]?.toLowerCase();
    for (const symbol of entry.symbols) {
      const routes = handled.get(symbol.id) ?? [];
      const nameTokens = new Set(tokenize(symbol.name));
      const otherTokens = new Set(tokenize(`${symbol.params.join(" ")} ${symbol.doc}`));
      const routeTokens = routes.map((r) => ({ path: r.path, tokens: new Set(tokenize(r.path)) }));
      const name = symbol.name.toLowerCase();

      let score = 0;
      const matched: string[] = [];
      const reasons: string[] = [];
      const award = (label: string, points: number): void => {
        score += points;
        reasons.push(`${label} ${points > 0 ? "+" : ""}${points}`);
      };

      // The strongest way one token matches this symbol. Checked from the highest weight down.
      const match = (term: string): { label: string; points: number } | null => {
        // A phrase matches a field only if the field has all of its tokens.
        const parts = term.split(" ");
        const within = (tokens: Set<string>): boolean => parts.every((p) => tokens.has(p));
        const route = routeTokens.find((r) => within(r.tokens));
        if (route) return { label: `route:${route.path}`, points: 6 };
        if (within(nameTokens)) return { label: `name:${term}`, points: 5 };
        if (within(fileTokens)) return { label: `path:${term}`, points: 3 };
        if (parts.length === 1 && term.length >= 4 && name.includes(term)) return { label: `substring:${term}`, points: 2 };
        if (within(otherTokens)) return { label: `text:${term}`, points: 1 };
        return null;
      };

      // A group scores the maximum over its members, never the sum. The base wins ties.
      for (const group of groups) {
        let best = match(group.base);
        for (const variant of group.variants) {
          const hit = match(variant);
          if (!hit) continue;
          const points = round(hit.points * VARIANT_WEIGHT);
          if (!best || points > best.points) best = { label: `${hit.label} (variant of ${group.base})`, points };
        }
        if (!best) continue;
        award(best.label, best.points);
        matched.push(group.base);
      }
      // Bonuses alone never make a candidate.
      if (matched.length === 0) continue;

      if (symbol.exported) award("exported", 1);
      if (routes.length > 0) award("handles-route", 2);
      if (changed.has(file)) award("changed", 2);
      if (isTest) award("test-file", TEST_PENALTY);
      award(`kind:${symbol.kind}`, KIND_ADJUST[symbol.kind]);
      if (role) award(`role:${role}`, FILE_ROLE_PENALTY);
      const total = round(score);
      if (total < MIN_CANDIDATE_SCORE) continue;
      candidates.push({ symbol, score: total, matched, reasons, routes });
    }
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      compare(a.symbol.file, b.symbol.file) ||
      a.symbol.startLine - b.symbol.startLine ||
      compare(a.symbol.id, b.symbol.id),
  );
  const topScore = candidates[0]?.score ?? 0;
  return {
    candidates: candidates.slice(0, opts.limit ?? DEFAULT_LIMIT),
    topScore,
    lowConfidence: topScore < LOW_CONFIDENCE_SCORE,
    terms: groups.map((g) => g.base),
  };
}
