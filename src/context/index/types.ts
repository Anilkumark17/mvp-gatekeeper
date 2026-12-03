export type SymbolKind = "function" | "arrow" | "class" | "method" | "route-handler";

export interface IndexedSymbol {
  id: string; // "<file>#<name>", methods "<file>#<Class>.<method>", inline routes "<file>#route:POST /login"
  kind: SymbolKind;
  name: string;
  file: string; // repo-relative, forward slashes
  startLine: number; // 1-based
  endLine: number;
  exported: boolean;
  params: string[];
  signature: string; // source up to the body, whitespace collapsed, max 200 chars
  doc: string; // leading JSDoc text, max 300 chars, "" if none
}

export interface IndexedRoute {
  method: string; // GET | POST | PUT | PATCH | DELETE | ALL | USE
  path: string;
  file: string;
  line: number;
  handlers: string[]; // identifier names in order; inline handlers become their symbol id
}

export interface FileEntry {
  hash: string;
  symbols: IndexedSymbol[];
  routes: IndexedRoute[];
}

export interface SymbolIndex {
  version: 1;
  rootHash: string;
  files: Record<string, FileEntry>;
}
