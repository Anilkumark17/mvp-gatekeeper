import type { IndexedSymbol } from "../index/types.js";

export type Resolution = "type" | "name" | "unresolved";

export interface CallSite {
  file: string; // repo-relative
  line: number; // 1-based line of the call expression
  text: string; // call expression source, whitespace collapsed, max 120 chars
}

export interface CallEdge {
  symbol: IndexedSymbol | null; // the caller or callee, mapped through the symbol index
  name: string; // as written, e.g. "bookingsService.cancelBooking"
  site: CallSite;
  resolution: Resolution;
}

export interface ExternalCall {
  name: string;
  module: string;
  site: CallSite;
}

export interface EntryPoint {
  kind: "decorator" | "route";
  text: string;
  file: string;
  line: number;
}

export interface CallGraph {
  start: IndexedSymbol;
  callers: CallEdge[]; // max 15
  callersSource: "language-service" | "text-fallback";
  testCallers: number; // test-file callers excluded from callers
  entry: EntryPoint | null; // how a framework reaches the start symbol
  callees: CallEdge[]; // max 20
  external: ExternalCall[]; // max 20
  stats: {
    ms: number;
    filesLoaded: number;
    mode: "language-service" | "text-fallback";
    workspacePackages: number;
    workspaceResolutions: number;
  };
  degraded: boolean;
  degradedReason: string;
}
