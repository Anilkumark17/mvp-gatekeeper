import ts from "typescript";
import type { IndexedRoute, IndexedSymbol, SymbolKind } from "./types.js";

const SCRIPT_KINDS: Record<string, ts.ScriptKind> = {
  ".ts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".jsx": ts.ScriptKind.JSX,
  ".mjs": ts.ScriptKind.JS,
  ".cjs": ts.ScriptKind.JS,
};
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".next"]);
const ROUTE_METHODS = new Set(["get", "post", "put", "patch", "delete", "all", "use"]);

const extension = (file: string): string => file.slice(file.lastIndexOf("."));

export function isIndexable(file: string): boolean {
  if (/\.d\.[cm]?ts$/.test(file)) return false;
  if (file.split("/").slice(0, -1).some((part) => SKIPPED_DIRS.has(part))) return false;
  return Object.hasOwn(SCRIPT_KINDS, extension(file));
}

const isFunctionValue = (node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression =>
  node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false);

// Names exported separately: `export { a, b }` and `export default a`.
function exportedNames(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) {
      names.add(statement.expression.text);
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const e of statement.exportClause.elements) names.add((e.propertyName ?? e.name).text);
    }
  }
  return names;
}

interface SymbolDetails {
  exported: boolean;
  signatureEnd: number;
  qualified?: string;
  fn?: ts.SignatureDeclaration;
  docNode?: ts.Node;
}

export function extractFile(
  file: string,
  sourceText: string,
): { symbols: IndexedSymbol[]; routes: IndexedRoute[] } {
  const source = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    SCRIPT_KINDS[extension(file)] ?? ts.ScriptKind.TS,
  );
  const symbols: IndexedSymbol[] = [];
  const routes: IndexedRoute[] = [];
  const exports = exportedNames(source);
  const seen = new Map<string, number>();

  const lineOf = (pos: number): number => source.getLineAndCharacterOfPosition(pos).line + 1;

  function docOf(node: ts.Node): string {
    const text = ts
      .getJSDocCommentsAndTags(node)
      .filter(ts.isJSDoc)
      .map((d) => ts.getTextOfJSDocComment(d.comment) ?? "")
      .join(" ");
    return text.trim().slice(0, 300);
  }

  // Adds a symbol and returns its id. Repeated names in one file get "~2", "~3".
  function add(kind: SymbolKind, name: string, node: ts.Node, details: SymbolDetails): string {
    const base = `${file}#${details.qualified ?? name}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    const id = count === 1 ? base : `${base}~${count}`;
    const start = node.getStart(source);
    symbols.push({
      id,
      kind,
      name,
      file,
      startLine: lineOf(start),
      endLine: lineOf(node.getEnd()),
      exported: details.exported,
      params: details.fn?.parameters.map((p) => p.name.getText(source)) ?? [],
      signature: sourceText.slice(start, details.signatureEnd).replace(/\s+/g, " ").trim().slice(0, 200),
      doc: docOf(details.docNode ?? node),
    });
    return id;
  }

  function bodyStart(fn: ts.FunctionLikeDeclaration): number {
    if (ts.isArrowFunction(fn)) return fn.equalsGreaterThanToken.getStart(source);
    return fn.body?.getStart(source) ?? fn.getEnd();
  }

  function addClass(node: ts.ClassDeclaration): void {
    const name = node.name?.text ?? "default";
    const exported = hasModifier(node, ts.SyntaxKind.ExportKeyword) || exports.has(name);
    // members.pos sits just after the class's opening brace.
    add("class", name, node, { exported, signatureEnd: node.members.pos - 1 });
    for (const member of node.members) {
      let fn: ts.FunctionLikeDeclaration;
      if (ts.isMethodDeclaration(member) && member.body) fn = member;
      else if (ts.isPropertyDeclaration(member) && isFunctionValue(member.initializer)) fn = member.initializer;
      else continue;
      const method = member.name!.getText(source);
      add("method", method, member, {
        qualified: `${name}.${method}`,
        exported,
        fn,
        signatureEnd: bodyStart(fn),
      });
    }
  }

  function addRoute(node: ts.CallExpression): void {
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression)) return;
    const first = node.arguments[0];
    if (!ROUTE_METHODS.has(callee.name.text) || !first || !ts.isStringLiteralLike(first)) return;

    const method = callee.name.text.toUpperCase();
    const handlers: string[] = [];
    for (const arg of node.arguments.slice(1)) {
      if (ts.isIdentifier(arg) || ts.isPropertyAccessExpression(arg)) {
        handlers.push(arg.getText(source));
      } else if (isFunctionValue(arg)) {
        const name = `route:${method} ${first.text}`;
        handlers.push(
          add("route-handler", name, arg, { exported: false, fn: arg, signatureEnd: bodyStart(arg) }),
        );
      }
    }
    routes.push({ method, path: first.text, file, line: lineOf(node.getStart(source)), handlers });
  }

  function addVariable(node: ts.VariableDeclaration): void {
    if (!ts.isIdentifier(node.name) || !isFunctionValue(node.initializer)) return;
    const list = node.parent;
    const statement = ts.isVariableDeclarationList(list) && ts.isVariableStatement(list.parent) ? list.parent : null;
    const name = node.name.text;
    // A single declaration spans its whole statement, including `export const`.
    add("arrow", name, statement && statement.declarationList.declarations.length === 1 ? statement : node, {
      exported: (statement !== null && hasModifier(statement, ts.SyntaxKind.ExportKeyword)) || exports.has(name),
      fn: node.initializer,
      signatureEnd: bodyStart(node.initializer),
      docNode: node,
    });
  }

  function visit(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.body) {
      const name = node.name?.text ?? "default";
      add("function", name, node, {
        exported: hasModifier(node, ts.SyntaxKind.ExportKeyword) || exports.has(name),
        fn: node,
        signatureEnd: bodyStart(node),
      });
    } else if (ts.isVariableDeclaration(node)) {
      addVariable(node);
    } else if (ts.isClassDeclaration(node)) {
      addClass(node);
    } else if (ts.isCallExpression(node)) {
      addRoute(node);
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return { symbols, routes };
}
