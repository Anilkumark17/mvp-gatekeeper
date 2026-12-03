import ts from "typescript";
import { workspaceOf, type Workspaces } from "./workspace.js";

const GLOBALS = new Set(
  "Error TypeError Promise JSON Math Object Array Date Number String Boolean BigInt Set Map WeakMap Symbol RegExp URL Buffer console".split(
    " ",
  ),
);

// `a` in a.b.c(), `f` in f(). Null for this.x(), "s".split() and the like.
export function rootIdentifier(expression: ts.Expression): string | null {
  let node: ts.Expression = expression;
  while (ts.isPropertyAccessExpression(node)) node = node.expression;
  return ts.isIdentifier(node) ? node.text : null;
}

// Local binding name -> module specifier, from a file's import declarations.
export function importsOf(source: ts.SourceFile): Map<string, string> {
  const imports = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause;
    const names: ts.Identifier[] = clause?.name ? [clause.name] : [];
    if (clause?.namedBindings) {
      if (ts.isNamespaceImport(clause.namedBindings)) names.push(clause.namedBindings.name);
      else names.push(...clause.namedBindings.elements.map((e) => e.name));
    }
    for (const name of names) imports.set(name.text, statement.moduleSpecifier.text);
  }
  return imports;
}

const matchesAlias = (paths: ts.MapLike<string[]> | undefined, specifier: string): boolean =>
  Object.keys(paths ?? {}).some((key) => {
    const [prefix, suffix] = key.split("*");
    if (suffix === undefined) return specifier === key;
    // A bare "*" matches everything, so it says nothing about the specifier.
    return key !== "*" && specifier.startsWith(prefix!) && specifier.endsWith(suffix);
  });

// The module an unresolved or outside-repository callee belongs to, if it can be told from the code.
export function externalModule(
  root: string | null,
  imports: Map<string, string>,
  workspaces: Workspaces,
  paths: ts.MapLike<string[]> | undefined,
): string | null {
  if (root === null) return null;
  const specifier = imports.get(root);
  if (specifier === undefined) return GLOBALS.has(root) ? "global" : null;
  if (specifier.startsWith(".") || specifier.startsWith("/")) return null;
  if (workspaceOf(workspaces, specifier) !== null || matchesAlias(paths, specifier)) return null;
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}
